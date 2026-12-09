begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- The mission writer already uses updated_at. Some older installations
-- created user_daily_challenges from the original schema without the column.
alter table public.user_daily_challenges
  add column if not exists updated_at timestamptz;

-- NULL indicates an old activity without an auditable reward. Zero is a
-- recorded activity that earned no reward under the active mission rules.
alter table public.journey_activity_events
  add column xp_awarded integer check (xp_awarded >= 0),
  add column ranking_points integer check (ranking_points >= 0),
  add constraint journey_activity_reward_pair_check
    check ((xp_awarded is null) = (ranking_points is null));

create index journey_activity_events_rank_period_idx
  on public.journey_activity_events (occurred_on, user_id)
  include (ranking_points)
  where ranking_points > 0;

create table adpel_private.journey_ranking_coverage (
  singleton boolean primary key default true check (singleton),
  starts_at timestamptz not null
);
alter table adpel_private.journey_ranking_coverage enable row level security;
revoke all on adpel_private.journey_ranking_coverage from public, anon, authenticated;

-- Keep the existing XP thresholds for both reward writes and ranking display.
create function adpel_private.journey_career_level(xp integer)
returns integer language sql immutable set search_path = pg_catalog as $$
  select greatest(1, width_bucket(coalesce(xp, 0), array[0, 100, 250, 500, 850, 1300, 1850, 2500, 3300, 4300]));
$$;
revoke all on function adpel_private.journey_career_level(integer) from public, anon, authenticated;

-- Replaces the current mission writer so the existing event records both
-- rewards in the same transaction as the balance, using the same rule values.
create or replace function public.record_journey_action(
  action_type text,
  source_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  requesting_user uuid := auth.uid();
  local_today date := (timezone('America/Sao_Paulo', now()))::date;
  normalized_source text := nullif(btrim(coalesce(source_key, '')), '');
  unique_event_key text;
  inserted_event uuid;
  mission_reward integer := 0;
  completed_day_id uuid;
  snapshot jsonb;
  book_id_value text;
  chapter_value integer;
  course_id_value uuid;
  lesson_index_value integer;
begin
  if requesting_user is null then
    raise exception 'Autenticacao obrigatoria.' using errcode = '42501';
  end if;

  if action_type is null or action_type not in (
    'daily_visit',
    'verse_of_day_read',
    'bible_open',
    'bible_chapter_read',
    'bible_book_completed',
    'hymn_opened',
    'lesson_watched',
    'course_completed',
    'offering_made'
  ) then
    raise exception 'Acao de caminhada invalida.' using errcode = '22023';
  end if;

  if length(coalesce(normalized_source, '')) > 180 then
    raise exception 'Identificador de origem invalido.' using errcode = '22023';
  end if;

  perform public.get_daily_missions();

  perform 1
  from public.spiritual_progress sp
  where sp.user_id = requesting_user
  for update;

  if action_type = 'bible_chapter_read' then
    if normalized_source is null or normalized_source !~ '^[A-Z0-9]{3}:[0-9]{1,3}$' then
      raise exception 'Leitura biblica sem origem valida.' using errcode = '22023';
    end if;
    book_id_value := split_part(normalized_source, ':', 1);
    chapter_value := split_part(normalized_source, ':', 2)::integer;
    normalized_source := book_id_value || ':' || chapter_value;
    if not exists (
      select 1 from public.bible_reading_progress brp
      where brp.user_id = requesting_user
        and brp.book_id = book_id_value
        and brp.chapter = chapter_value
        and brp.is_read is true
    ) then
      raise exception 'A leitura precisa estar registrada na Biblia.' using errcode = 'P0001';
    end if;
  elsif action_type = 'lesson_watched' then
    if normalized_source is null or normalized_source !~ '^[0-9a-fA-F-]{36}:[0-9]+$' then
      raise exception 'Aula sem origem valida.' using errcode = '22023';
    end if;
    course_id_value := split_part(normalized_source, ':', 1)::uuid;
    lesson_index_value := split_part(normalized_source, ':', 2)::integer;
    normalized_source := course_id_value || ':' || lesson_index_value;
    if not exists (
      select 1
      from public.user_lesson_progress ulp
      join public.courses c on c.id = ulp.course_id
      where c.is_published is true
        and lesson_index_value >= 0 and lesson_index_value < c.lesson_count
        and (c.is_paid is false or public.is_admin_master() or exists (
          select 1 from public.course_access ca
          where ca.course_id = c.id and ca.user_id = requesting_user and ca.status = 'active'
        ))
        and ulp.user_id = requesting_user
        and ulp.course_id = course_id_value
        and ulp.lesson_index = lesson_index_value
        and coalesce(ulp.completed, true) is true
    ) then
      raise exception 'A aula precisa estar concluida no curso.' using errcode = 'P0001';
    end if;
  elsif action_type = 'course_completed' then
    if normalized_source is null or normalized_source !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Curso sem origem valida.' using errcode = '22023';
    end if;
    course_id_value := normalized_source::uuid;
    normalized_source := course_id_value::text;
    if not exists (
      select 1
      from public.courses c
      where c.id = course_id_value
        and c.is_published is true
        and c.lesson_count > 0
        and (c.is_paid is false or public.is_admin_master() or exists (
          select 1 from public.course_access ca
          where ca.course_id = c.id and ca.user_id = requesting_user and ca.status = 'active'
        ))
        and not exists (
          select 1 from generate_series(0, c.lesson_count - 1) expected(lesson_index)
          where not exists (
            select 1 from public.user_lesson_progress ulp
            where ulp.user_id = requesting_user
              and ulp.course_id = c.id
              and ulp.lesson_index = expected.lesson_index
              and ulp.completed is true
          )
        )
    ) then
      raise exception 'O curso ainda nao foi concluido.' using errcode = 'P0001';
    end if;
  elsif action_type = 'bible_book_completed' then
    if normalized_source is null or normalized_source !~ '^[A-Z0-9]{3}$' then
      raise exception 'Livro biblico sem origem valida.' using errcode = '22023';
    end if;
    if not exists (
      select 1 from public.bible_completed_books bcb
      where bcb.user_id = requesting_user
        and bcb.book_id = normalized_source
    ) then
      raise exception 'A conclusao do livro precisa estar registrada.' using errcode = 'P0001';
    end if;
  end if;

  -- These actions are recorded once per member/day, independent of client input.
  if action_type in ('daily_visit', 'verse_of_day_read', 'bible_open', 'hymn_opened', 'offering_made') then
    normalized_source := null;
  end if;

  unique_event_key := case
    when action_type in ('bible_chapter_read', 'lesson_watched', 'course_completed', 'bible_book_completed')
      then action_type || ':' || normalized_source
    else action_type || ':' || local_today::text || ':daily'
  end;

  -- Preserve idempotency for historical keys written before source normalization.
  -- The progress row lock above serializes this check with reward calculation.
  if action_type in ('bible_chapter_read', 'lesson_watched', 'course_completed') and exists (
    select 1 from public.journey_activity_events e
    where e.user_id = requesting_user and e.activity_type = action_type
      and e.ranking_points is null
      and case action_type
        when 'bible_chapter_read' then regexp_replace(e.source_key, ':0+([0-9])', ':\1') = normalized_source
        when 'lesson_watched' then
          replace(lower(split_part(e.source_key, ':', 1)), '-', '') = replace(course_id_value::text, '-', '')
          and regexp_replace(split_part(e.source_key, ':', 2), '^0+([0-9])', '\1') = lesson_index_value::text
        when 'course_completed' then replace(lower(e.source_key), '-', '') = replace(normalized_source, '-', '')
      end
  ) then
    return public.get_daily_missions() || jsonb_build_object('action_recorded', false, 'xp_awarded', 0);
  end if;

  insert into public.journey_activity_events (
    user_id,
    activity_type,
    source_key,
    event_key,
    occurred_on
  )
  values (
    requesting_user,
    action_type,
    normalized_source,
    unique_event_key,
    local_today
  )
  on conflict (user_id, event_key) do nothing
  returning id into inserted_event;

  if inserted_event is null then
    snapshot := public.get_daily_missions();
    return snapshot || jsonb_build_object('action_recorded', false, 'xp_awarded', 0);
  end if;

  select coalesce(sum(dc.xp_reward), 0)
  into mission_reward
  from public.user_daily_challenges udc
  join public.daily_challenges dc on dc.id = udc.challenge_id
  where udc.user_id = requesting_user
    and udc.challenge_date = local_today
    and dc.is_active is true
    and dc.cadence = 'daily'
    and dc.activity_type = action_type
    and coalesce(udc.completed, false) is false
    and coalesce(udc.current_count, 0) + 1 >= greatest(1, udc.target_count);

  update public.user_daily_challenges udc
  set current_count = least(greatest(1, udc.target_count), coalesce(udc.current_count, 0) + 1),
      completed = coalesce(udc.current_count, 0) + 1 >= greatest(1, udc.target_count),
      reward_claimed = case
        when coalesce(udc.current_count, 0) + 1 >= greatest(1, udc.target_count) then true
        else coalesce(udc.reward_claimed, false)
      end,
      completed_at = case
        when coalesce(udc.current_count, 0) + 1 >= greatest(1, udc.target_count) then now()
        else udc.completed_at
      end,
      updated_at = now()
  from public.daily_challenges dc
  where dc.id = udc.challenge_id
    and udc.user_id = requesting_user
    and udc.challenge_date = local_today
    and dc.is_active is true
    and dc.cadence = 'daily'
    and dc.activity_type = action_type
    and coalesce(udc.completed, false) is false;

  update public.spiritual_progress sp
  set bible_reads = coalesce(sp.bible_reads, 0) + case when action_type = 'bible_open' then 1 else 0 end,
      bible_chapters = coalesce(sp.bible_chapters, 0) + case when action_type = 'bible_chapter_read' then 1 else 0 end,
      bible_books = coalesce(sp.bible_books, 0) + case when action_type = 'bible_book_completed' then 1 else 0 end,
      hymns_opened = coalesce(sp.hymns_opened, 0) + case when action_type = 'hymn_opened' then 1 else 0 end,
      courses_completed = coalesce(sp.courses_completed, 0) + case when action_type = 'course_completed' then 1 else 0 end,
      offerings = coalesce(sp.offerings, 0) + case when action_type = 'offering_made' then 1 else 0 end,
      xp = coalesce(sp.xp, 0) + mission_reward,
      total_points = coalesce(sp.total_points, 0) + mission_reward,
      level = adpel_private.journey_career_level(coalesce(sp.xp, 0) + mission_reward),
      updated_at = now()
  where sp.user_id = requesting_user;

  -- The evidence and both reward amounts commit with the progress update.
  update public.journey_activity_events e
  set xp_awarded = mission_reward, ranking_points = mission_reward
  where e.id = inserted_event;

  if exists (
    select 1
    from public.user_daily_challenges udc
    join public.daily_challenges dc on dc.id = udc.challenge_id
    where udc.user_id = requesting_user
      and udc.challenge_date = local_today
      and dc.is_active is true
      and dc.cadence = 'daily'
  ) and not exists (
    select 1
    from public.user_daily_challenges udc
    join public.daily_challenges dc on dc.id = udc.challenge_id
    where udc.user_id = requesting_user
      and udc.challenge_date = local_today
      and dc.is_active is true
      and dc.cadence = 'daily'
      and coalesce(udc.completed, false) is false
  ) then
    insert into public.journey_daily_completions (user_id, completion_date, xp_earned)
    select
      requesting_user,
      local_today,
      coalesce(sum(dc.xp_reward), 0)
    from public.user_daily_challenges udc
    join public.daily_challenges dc on dc.id = udc.challenge_id
    where udc.user_id = requesting_user
      and udc.challenge_date = local_today
      and dc.is_active is true
      and dc.cadence = 'daily'
    on conflict (user_id, completion_date) do nothing
    returning id into completed_day_id;

    if completed_day_id is not null then
      update public.spiritual_progress sp
      set streak_days = case
            when sp.last_activity = local_today - 1 then coalesce(sp.streak_days, 0) + 1
            when sp.last_activity = local_today then greatest(1, coalesce(sp.streak_days, 0))
            else 1
          end,
          longest_streak = greatest(
            coalesce(sp.longest_streak, 0),
            case
              when sp.last_activity = local_today - 1 then coalesce(sp.streak_days, 0) + 1
              when sp.last_activity = local_today then greatest(1, coalesce(sp.streak_days, 0))
              else 1
            end
          ),
          missions_completed = coalesce(sp.missions_completed, 0) + 1,
          last_activity = local_today,
          updated_at = now()
      where sp.user_id = requesting_user;
    end if;
  end if;

  snapshot := public.get_daily_missions();
  return snapshot || jsonb_build_object(
    'action_recorded', true,
    'xp_awarded', mission_reward,
    'day_completed_now', completed_day_id is not null
  );
end;
$$;

-- SQL language and a fixed path keep period calculations independent of the
-- requesting device and of the connection's timezone.
create function adpel_private.journey_ranking_bounds(period text, as_of timestamptz)
returns table (starts_on date, ends_on date, starts_at timestamptz, ends_at timestamptz)
language sql stable set search_path = pg_catalog as $$
  select first_day::date, after_last_day::date,
    first_day at time zone 'America/Sao_Paulo',
    after_last_day at time zone 'America/Sao_Paulo'
  from (
    select date_trunc(period, as_of at time zone 'America/Sao_Paulo') as first_day
    where period in ('week', 'month')
  ) bounds
  cross join lateral (
    select first_day + case period when 'week' then interval '1 week' else interval '1 month' end
      as after_last_day
  ) next_period;
$$;

revoke all on function adpel_private.journey_ranking_bounds(text, timestamptz)
  from public, anon, authenticated;

create function public.get_journey_ranking(p_period text default 'all')
returns jsonb
language plpgsql stable security definer set search_path = pg_catalog as $$
declare
  requester uuid := auth.uid();
  as_of timestamptz := statement_timestamp();
  period_start date;
  period_end date;
  previous_start date;
  first_full_period date;
  starts_at timestamptz;
  ends_at timestamptz;
  coverage_at timestamptz;
  payload jsonb;
begin
  if p_period is null or p_period not in ('week', 'month', 'all') then
    raise exception 'Período de ranking inválido.' using errcode = '22023';
  end if;

  if p_period <> 'all' then
    select b.starts_on, b.ends_on, b.starts_at, b.ends_at
      into strict period_start, period_end, starts_at, ends_at
      from adpel_private.journey_ranking_bounds(p_period, as_of) b;
    select c.starts_at into strict coverage_at from adpel_private.journey_ranking_coverage c;
    select b.starts_on into strict previous_start
      from adpel_private.journey_ranking_bounds(p_period, starts_at - interval '1 microsecond') b;
    select case when coverage_at = b.starts_at then b.starts_on else b.ends_on end
      into strict first_full_period
      from adpel_private.journey_ranking_bounds(p_period, coverage_at) b;
  end if;

  with period_points as (
    select e.user_id, sum(e.ranking_points) as points
    from public.journey_activity_events e
    where p_period <> 'all'
      and e.occurred_on >= period_start and e.occurred_on < period_end
      and e.ranking_points > 0
    group by e.user_id
  ), historical_points as (
    -- Reconstruct closed, fully covered periods using current public eligibility.
    select date_trunc(p_period, e.occurred_on::timestamp)::date as period_date,
      e.user_id, sum(e.ranking_points) as points
    from public.journey_activity_events e
    join public.profiles p on p.id = e.user_id
      and p.show_public_profile is not false and p.show_in_ranking is not false
    where p_period <> 'all'
      and e.occurred_on >= greatest(first_full_period,
        case when requester is null then previous_start else first_full_period end)
      and e.occurred_on < period_start and e.ranking_points > 0
    group by period_date, e.user_id
  ), historical_rank as (
    select period_date, user_id, rank() over (partition by period_date order by points desc) as position
    from historical_points
  ), previous_rank as (
    select user_id, position from historical_rank where period_date = previous_start
  ), public_scores as (
    select r.user_id, r.user_name, r.avatar_url,
      adpel_private.journey_career_level(r.xp) as career_level,
      case when p_period = 'all' then r.total_points::bigint else pp.points end as points
    from adpel_private.get_public_spiritual_ranking() r
    left join period_points pp on pp.user_id = r.user_id
    where case when p_period = 'all' then r.total_points > 0 else pp.points > 0 end
  ), ranked as (
    select public_scores.*, rank() over (order by points desc) as position
    from public_scores
  ), top_members as (
    select r.*, prev.position - r.position as position_change
    from ranked r
    left join previous_rank prev on prev.user_id = r.user_id
    order by r.points desc, r.user_id limit 50
  ), mine as (
    select career.position,
      adpel_private.journey_career_level(s.xp) as career_level,
      case when p_period = 'all' then coalesce(s.total_points, 0)::bigint else coalesce(pp.points, 0) end as points,
      p.id is not null and p.show_public_profile is not false and p.show_in_ranking is not false as visible
    from (select requester as id where requester is not null) member
    left join public.profiles p on p.id = member.id
    left join public.spiritual_progress s on s.user_id = member.id
    left join period_points pp on pp.user_id = member.id
    left join ranked career on career.user_id = member.id
  )
  select jsonb_build_object(
    'period', p_period,
    'server_now', as_of,
    'starts_on', period_start,
    'ends_at', ends_at,
    'ends_on', period_end,
    'coverage_at', coverage_at,
    'partial', coalesce(coverage_at > starts_at, false),
    'members', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.points desc, m.user_id) from top_members m
    ), '[]'::jsonb),
    'mine', (
      select to_jsonb(m) || jsonb_build_object(
        'best_position', (select min(h.position) from historical_rank h where h.user_id = requester),
        'position_change', (select prev.position - m.position from previous_rank prev where prev.user_id = requester),
        'points_to_advance', (
          select min(r.points) - m.points + 1
          from ranked r where r.points > m.points and m.position is not null
        )
      ) from mine m
    )
  ) into payload;

  return payload;
end;
$$;

revoke all on function public.get_journey_ranking(text) from public, anon, authenticated;
grant execute on function public.get_journey_ranking(text) to anon, authenticated;

insert into adpel_private.journey_ranking_coverage (starts_at) values (clock_timestamp());

notify pgrst, 'reload schema';
commit;
