-- Execute apenas em um banco de homologação vazio.
begin;
set local timezone = 'Pacific/Auckland';

-- Period starts use São Paulo, including dates with historical daylight saving.
do $$
begin
  if not exists (
    select from adpel_private.journey_ranking_bounds('week', '2026-12-07 02:59:59+00')
    where starts_on = '2026-11-30' and ends_at = '2026-12-07 03:00:00+00'
  ) or not exists (
    select from adpel_private.journey_ranking_bounds('week', '2026-12-07 03:00:00+00')
    where starts_on = '2026-12-07'
  ) then raise exception 'Virada semanal em São Paulo inválida'; end if;

  if not exists (
    select from adpel_private.journey_ranking_bounds('month', '2027-01-01 02:59:59+00')
    where starts_on = '2026-12-01' and ends_on = '2027-01-01'
  ) or not exists (
    select from adpel_private.journey_ranking_bounds('month', '2027-01-01 03:00:00+00')
    where starts_on = '2027-01-01'
  ) or not exists (
    select from adpel_private.journey_ranking_bounds('month', '2018-12-02 00:00:00+00')
    where starts_at = '2018-12-01 02:00:00+00'
  ) then raise exception 'Virada mensal ou regra histórica de fuso inválida'; end if;
end $$;

set local role anon;
do $$
begin
  if public.get_journey_ranking('week') -> 'members' <> '[]'::jsonb or
     public.get_journey_ranking('all') -> 'mine' <> 'null'::jsonb then
    raise exception 'Ranking vazio/visitante inválido';
  end if;
  begin
    perform public.record_journey_action('daily_visit');
    raise exception 'Visitante conseguiu registrar atividade';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

insert into auth.users (id, email, raw_user_meta_data)
select ('8c43a94b-d11f-4db3-a3af-' || lpad(n::text, 12, '0'))::uuid,
  'ranking-test-' || n || '@example.invalid', '{}'::jsonb
from generate_series(1, 56) n;

insert into public.profiles (id, full_name, public_name, show_public_profile, show_in_ranking)
select id, 'Nome restrito', 'Ranking teste', not (id::text like '%000053'), not (id::text like '%000054')
from auth.users where id::text like '8c43a94b-d11f-4db3-a3af-%'
on conflict (id) do update set full_name = excluded.full_name, public_name = excluded.public_name,
  show_public_profile = excluded.show_public_profile, show_in_ranking = excluded.show_in_ranking;

insert into public.spiritual_progress (user_id, xp, total_points, level)
select id, 320, case when n in (1, 2) then 550 when n = 55 then 0 else 550 - n end, 3
from (
  select id, right(id::text, 12)::integer as n from auth.users
  where id::text like '8c43a94b-d11f-4db3-a3af-%'
) fixture where n < 56;

with dates as (
  select (statement_timestamp() at time zone 'America/Sao_Paulo')::date as today
)
insert into public.journey_activity_events (user_id, activity_type, event_key, occurred_on, xp_awarded, ranking_points)
values
  ('8c43a94b-d11f-4db3-a3af-000000000001', 'fixture', 'fixture:current', (select today from dates), 5, 20),
  ('8c43a94b-d11f-4db3-a3af-000000000002', 'fixture', 'fixture:current', (select today from dates), 10, 20),
  ('8c43a94b-d11f-4db3-a3af-000000000003', 'fixture', 'fixture:old', (select today from dates) - 45, null, null),
  ('8c43a94b-d11f-4db3-a3af-000000000053', 'fixture', 'fixture:current', (select today from dates), 50, 50);

select set_config('request.jwt.claim.sub', '8c43a94b-d11f-4db3-a3af-000000000052', true);
set local role authenticated;
do $$
declare general jsonb := public.get_journey_ranking('all');
  weekly jsonb := public.get_journey_ranking('week');
  monthly jsonb := public.get_journey_ranking('month');
begin
  if jsonb_array_length(general -> 'members') <> 50 or
     (general #>> '{mine,position}')::integer <> 52 or
     (general #>> '{mine,points}')::integer <> 498 or
     (general #>> '{mine,points_to_advance}')::integer <> 2 or
     (general #>> '{members,0,position}')::integer <> 1 or
     (general #>> '{members,1,position}')::integer <> 1 or
     (general #>> '{members,2,position}')::integer <> 3 then
    raise exception 'Acumulado, empates ou posição pessoal fora do top 50 inválidos';
  end if;
  if jsonb_array_length(weekly -> 'members') <> 2 or
     jsonb_array_length(monthly -> 'members') <> 2 or
     (weekly #>> '{members,0,points}')::integer <> 20 or
     (monthly #>> '{mine,points}')::integer <> 0 or
     monthly #> '{mine,position}' <> 'null'::jsonb or
     (weekly ->> 'partial')::boolean is not true then
    raise exception 'Cobertura temporal, privacidade ou classificação sem pontos inválida';
  end if;
  if (weekly #> '{members,0}') ?| array['xp','email','role','source_key','streak_days'] then
    raise exception 'Projeção pública ampla demais';
  end if;
  if (select count(*) from public.journey_activity_events) <> 0 or
     exists (select from public.spiritual_progress where user_id <> auth.uid()) then
    raise exception 'RLS revelou linhas privadas';
  end if;
  begin
    update public.spiritual_progress set xp = xp + 100000 where user_id = auth.uid();
    raise exception 'Escrita de XP pelo cliente';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.journey_activity_events set ranking_points = 999;
    raise exception 'Escrita de pontos pelo cliente';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_journey_ranking(null);
    raise exception 'Período inválido aceito';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '8c43a94b-d11f-4db3-a3af-000000000053', true);
set local role authenticated;
do $$
declare result jsonb := public.get_journey_ranking('week');
begin
  if (result #>> '{mine,visible}')::boolean is not false or
     result #> '{mine,position}' <> 'null'::jsonb or
     (result #>> '{mine,points}')::integer <> 50 or
     exists (select from public.public_profiles where id = auth.uid()) then
    raise exception 'Participante oculto foi classificado ou perdeu sua pontuação pessoal';
  end if;
end $$;
reset role;

-- Previous week deliberately uses a clearly bounded, fully covered fixture.
update adpel_private.journey_ranking_coverage set starts_at = statement_timestamp() - interval '90 days';
insert into public.journey_activity_events (user_id, activity_type, event_key, occurred_on, xp_awarded, ranking_points)
select user_id, 'fixture', 'fixture:previous', starts_on - 1, 0, points
from adpel_private.journey_ranking_bounds('week', statement_timestamp())
cross join (values
  ('8c43a94b-d11f-4db3-a3af-000000000001'::uuid, 5),
  ('8c43a94b-d11f-4db3-a3af-000000000002'::uuid, 15)
) fixture(user_id, points);

insert into public.bible_reading_progress (user_id, book_id, chapter, is_read)
values ('8c43a94b-d11f-4db3-a3af-000000000001', 'GEN', 1, true),
       ('8c43a94b-d11f-4db3-a3af-000000000001', 'GEN', 2, true);

insert into public.journey_activity_events (user_id, activity_type, source_key, event_key, occurred_on)
values ('8c43a94b-d11f-4db3-a3af-000000000001', 'bible_chapter_read', 'GEN:001', 'bible_chapter_read:GEN:001', current_date - 7);

insert into public.courses (id, title, is_paid, lesson_count, price_cents)
values ('2ba978d2-63ff-445c-8e6d-82ce8104aa11', 'Curso teste ranking', true, 1, 100);
insert into public.user_lesson_progress (user_id, course_id, lesson_index, completed)
values ('8c43a94b-d11f-4db3-a3af-000000000001', '2ba978d2-63ff-445c-8e6d-82ce8104aa11', 0, true);

select set_config('request.jwt.claim.sub', '8c43a94b-d11f-4db3-a3af-000000000001', true);
set local role authenticated;
do $$
declare result jsonb;
  history jsonb := public.get_journey_ranking('week');
begin
  if (history #>> '{mine,best_position}')::integer <> 2 or
     (history #>> '{mine,position_change}')::integer <> 1 or
     (history #>> '{members,0,position_change}')::integer <> 1 then
    raise exception 'Evolução histórica com período completo incorreta';
  end if;
  begin
    perform public.record_journey_action('lesson_watched', '2ba978d2-63ff-445c-8e6d-82ce8104aa11:0');
    raise exception 'Aula de curso pago sem acesso concedeu atividade';
  exception when raise_exception then
    if sqlerrm <> 'A aula precisa estar concluida no curso.' then raise; end if;
  end;
  if (public.record_journey_action('bible_chapter_read', 'GEN:1') ->> 'action_recorded')::boolean is not false then
    raise exception 'Origem antiga duplicou recompensa';
  end if;
  result := public.record_journey_action('bible_chapter_read', 'GEN:02');
  if (result ->> 'xp_awarded')::integer <> 20 or
     (result #>> '{progress,xp}')::integer <> 340 or
     (result #>> '{progress,total_points}')::integer <> 570 then
    raise exception 'Recompensa bíblica ou saldos anteriores alterados';
  end if;
  if (public.record_journey_action('bible_chapter_read', 'GEN:2') ->> 'action_recorded')::boolean is not false then
    raise exception 'Capítulo foi creditado duas vezes';
  end if;
  perform public.record_journey_action('daily_visit');
  if (public.record_journey_action('daily_visit', 'daily') ->> 'action_recorded')::boolean is distinct from false then
    raise exception 'Uma origem equivalente duplicou a visita sem origem';
  end if;
  result := public.record_journey_action('daily_visit', 'nova-origem');
  if (result ->> 'action_recorded')::boolean is distinct from true or (result ->> 'xp_awarded')::integer is distinct from 0 then
    raise exception 'Uma nova origem deve manter o evento sem repetir XP da missão';
  end if;
  perform public.record_journey_action('verse_of_day_read');
end $$;
reset role;

insert into public.course_access (user_id, course_id, status)
values ('8c43a94b-d11f-4db3-a3af-000000000001', '2ba978d2-63ff-445c-8e6d-82ce8104aa11', 'active');

set local role authenticated;
do $$
declare result jsonb;
begin
  result := public.record_journey_action('lesson_watched', '2BA978D2-63FF-445C-8E6D-82CE8104AA11:00');
  if (result ->> 'xp_awarded')::integer <> 30 or
     (result ->> 'day_completed')::boolean is not true or
     (result ->> 'day_completed_now')::boolean is not true or
     (result #>> '{progress,streak_days}')::integer <> 1 then
    raise exception 'Recompensa de curso ou conclusão das missões divergiu';
  end if;
  if (public.record_journey_action('lesson_watched', '2ba978d2-63ff-445c-8e6d-82ce8104aa11:0') ->> 'action_recorded')::boolean is not false
    or (public.record_journey_action('course_completed', '2ba978d2-63ff-445c-8e6d-82ce8104aa11') ->> 'action_recorded')::boolean is not true then
    raise exception 'Deduplicação da aula ou conclusão de curso falhou';
  end if;
  if not exists (select from public.journey_activity_events where event_key = 'bible_chapter_read:GEN:2'
      and ranking_points = 20 and xp_awarded = 20 and occurred_on = (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'Registro de recompensa divergiu da missão';
  end if;
end $$;
rollback;
