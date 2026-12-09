\set ON_ERROR_STOP on

begin;
insert into auth.users (id, email)
values ('88afaa2c-4abd-40d9-81c1-16e5be2cc390', 'transition@example.invalid');
insert into public.profiles (id, full_name)
values ('88afaa2c-4abd-40d9-81c1-16e5be2cc390', 'Membro transição')
on conflict (id) do nothing;
insert into public.spiritual_progress (user_id, xp, total_points, level, bible_chapters, bible_books, courses_completed, streak_days, longest_streak)
values ('88afaa2c-4abd-40d9-81c1-16e5be2cc390', 250, 725, 3, 100, 1, 1, 35, 101);

-- Exercita uma missão inacabada com meta maior que um, além do catálogo atual.
insert into public.daily_challenges
  (mission_key, title, activity_type, target_count, xp_reward, level_min, level_max, is_active)
values ('transition_hymns', 'Dois hinos', 'hymn_opened', 2, 12, 1, 10, true);

set local role authenticated;
select set_config('request.jwt.claim.sub', '88afaa2c-4abd-40d9-81c1-16e5be2cc390', true);

-- Aplique as chamadas pela RPC original, antes da migração.
do $$
declare step record; result jsonb;
begin
  for step in select * from (values
    ('daily_visit', 'sessao-original', 10),
    ('verse_of_day_read', 'versiculo-original', 10),
    ('bible_open', 'GEN', 0),
    ('hymn_opened', '12', 0),
    ('offering_made', 'oferta-A', 0),
    ('bible_open', null, 0)
  ) as actions(action_type, source_key, reward)
  loop
    result := public.record_journey_action(step.action_type, step.source_key);
    if (result ->> 'action_recorded')::boolean is distinct from true
      or (result ->> 'xp_awarded')::integer is distinct from step.reward then
      raise exception 'Pré-migração: resultado inesperado ao registrar %', step.action_type;
    end if;
    result := public.record_journey_action(step.action_type, step.source_key);
    if (result ->> 'action_recorded')::boolean is distinct from false then
      raise exception 'Pré-migração: atividade duplicada %', step.action_type;
    end if;
  end loop;
end $$;
commit;

-- Capture o estado real do mesmo dia e migre entre duas transações.
create temp table journey_transition_before as
select to_jsonb(s) as progress,
  (select jsonb_agg(to_jsonb(c) order by c.id) from public.user_daily_challenges c where c.user_id = s.user_id) as missions,
  (select jsonb_agg(to_jsonb(e) order by e.id) from public.journey_activity_events e where e.user_id = s.user_id) as events
from public.spiritual_progress s
where user_id = '88afaa2c-4abd-40d9-81c1-16e5be2cc390';

\ir ../../supabase/migrations/20261209162000_add_journey_period_ranking.sql

begin;
grant select on journey_transition_before to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', '88afaa2c-4abd-40d9-81c1-16e5be2cc390', true);
do $$
declare step record; result jsonb;
  baseline journey_transition_before%rowtype;
begin
  select * into strict baseline from journey_transition_before;
  for step in select * from (values
    ('daily_visit', ' sessao-original '),
    ('verse_of_day_read', 'versiculo-original'),
    ('bible_open', 'GEN'),
    ('hymn_opened', '12'),
    ('offering_made', 'oferta-A'),
    ('bible_open', null),
    ('bible_open', 'daily')
  ) as actions(action_type, source_key)
  loop
    result := public.record_journey_action(step.action_type, step.source_key);
    if (result ->> 'action_recorded')::boolean is distinct from false
      or (result ->> 'xp_awarded')::integer is distinct from 0 then
      raise exception 'Pós-migração: reenvio contado em %', step.action_type;
    end if;
  end loop;

  if (select to_jsonb(s) from public.spiritual_progress s where s.user_id = auth.uid()) is distinct from baseline.progress
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.user_daily_challenges c where c.user_id = auth.uid()) is distinct from baseline.missions
    or (select jsonb_agg(to_jsonb(e) - 'xp_awarded' - 'ranking_points' order by e.id)
        from public.journey_activity_events e where e.user_id = auth.uid()) is distinct from baseline.events
    or exists (select from public.journey_activity_events e where e.user_id = auth.uid()
               and (e.xp_awarded is not null or e.ranking_points is not null)) then
    raise exception 'Migração ou reenvios alteraram o histórico, missões ou progresso';
  end if;

  for step in select * from (values
    ('daily_visit', 'sessao-nova', 0),
    ('verse_of_day_read', 'versiculo-novo', 0),
    ('bible_open', 'EXO', 0),
    ('hymn_opened', '13', 12),
    ('hymn_opened', '14', 0),
    ('offering_made', 'oferta-B', 0)
  ) as actions(action_type, source_key, reward)
  loop
    result := public.record_journey_action(step.action_type, step.source_key);
    if (result ->> 'action_recorded')::boolean is distinct from true
      or (result ->> 'xp_awarded')::integer is distinct from step.reward
      or not exists (select from public.journey_activity_events e where e.user_id = auth.uid()
                     and e.activity_type = step.action_type and e.source_key = step.source_key
                     and e.ranking_points = step.reward and e.xp_awarded = step.reward) then
      raise exception 'Pós-migração: nova origem perdeu evento ou repetiu benefício em %', step.action_type;
    end if;
    result := public.record_journey_action(step.action_type, step.source_key);
    if (result ->> 'action_recorded')::boolean is distinct from false then
      raise exception 'Pós-migração: reenvio novo duplicou %', step.action_type;
    end if;
  end loop;

  if (result #>> '{progress,xp}')::integer is distinct from 282
    or (result #>> '{progress,total_points}')::integer is distinct from 757
    or (result #>> '{progress,level}')::integer is distinct from 3
    or (result #>> '{progress,bible_reads}')::integer is distinct from 3
    or (result #>> '{progress,hymns_opened}')::integer is distinct from 3
    or (result #>> '{progress,offerings}')::integer is distinct from 2
    or (result #>> '{progress,bible_chapters}')::integer is distinct from 100
    or (result #>> '{progress,courses_completed}')::integer is distinct from 1
    or (result #>> '{progress,longest_streak}')::integer is distinct from 101
    or (result ->> 'completed_count')::integer is distinct from 3
    or (public.get_journey_ranking('week') #>> '{mine,points}')::integer is distinct from 12
    or (public.get_journey_ranking('all') #>> '{mine,points}')::integer is distinct from 757
    or not exists (select from jsonb_array_elements(result -> 'missions') m
                   where m ->> 'mission_key' = 'transition_hymns'
                     and (m ->> 'current_count')::int = 2 and (m ->> 'reward_claimed')::boolean) then
    raise exception 'Contadores, limites de missão ou pontuação divergiram após a transição';
  end if;
end $$;
rollback;
