-- One consent per verified account link. Unlinking discards the permission.
-- The existing voluntary day/month is exclusively for the private greeting.
ALTER TABLE public.member_account_links
  ADD COLUMN birthday_name_allowed_at timestamptz;
REVOKE INSERT (birthday_name_allowed_at), UPDATE (birthday_name_allowed_at)
  ON public.member_account_links FROM PUBLIC, anon, authenticated;

-- Legacy imports have no congregation_id. Never mix them across active churches.
CREATE VIEW adpel_private.birthday_roster WITH (security_invoker=true) AS
SELECT m.id AS member_id, m.birth_date, l.user_id,
       CASE WHEN l.birthday_name_allowed_at IS NOT NULL THEN
         initcap(substring(btrim(m.full_name) from '^([[:alpha:]][[:alpha:]''’-]{0,39})(?:[[:space:]]|$)'))
       END AS first_name
FROM public.members m
JOIN public.congregations g ON g.active AND g.slug='adpel-santo-andre'
 AND (m.congregation_id=g.id OR (m.congregation_id IS NULL AND NOT EXISTS (
       SELECT 1 FROM public.congregations other WHERE other.active AND other.id<>g.id)))
LEFT JOIN public.member_account_links l ON l.member_id=m.id
WHERE m.status='ativo' AND m.role<>'visitante';

CREATE VIEW adpel_private.birthday_recipients WITH (security_invoker=true) AS
SELECT p.id AS user_id, (p.role='master') AS is_master
FROM public.profiles p JOIN auth.users u ON u.id=p.id
WHERE u.confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND u.is_anonymous IS NOT TRUE
  AND (u.banned_until IS NULL OR u.banned_until <= now())
  AND (p.role='master' OR EXISTS (
        SELECT 1 FROM adpel_private.birthday_roster r WHERE r.user_id=p.id));
REVOKE ALL ON adpel_private.birthday_roster, adpel_private.birthday_recipients
  FROM PUBLIC, anon, authenticated, service_role;

-- No member ID, user ID, name or date crosses the RPC boundary.
CREATE FUNCTION adpel_private.my_birthday_name_consent(p_allow boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  account uuid := auth.uid();
  enabled boolean;
BEGIN
  IF account IS NULL THEN RAISE insufficient_privilege; END IF;
  IF p_allow IS NOT NULL THEN
    UPDATE public.member_account_links l
       SET birthday_name_allowed_at=CASE WHEN p_allow THEN coalesce(l.birthday_name_allowed_at,now()) END
     WHERE l.user_id=account AND (NOT p_allow OR EXISTS (
       SELECT 1 FROM adpel_private.birthday_roster r
       WHERE r.user_id=account AND r.member_id=l.member_id));
  END IF;
  SELECT l.birthday_name_allowed_at IS NOT NULL INTO enabled
  FROM public.member_account_links l WHERE l.user_id=account AND
    (l.birthday_name_allowed_at IS NOT NULL OR EXISTS (
       SELECT 1 FROM adpel_private.birthday_roster r WHERE r.user_id=account));
  RETURN CASE WHEN NOT FOUND THEN 'unlinked' WHEN enabled THEN 'on' ELSE 'off' END;
END;
$$;
CREATE FUNCTION public.my_birthday_name_consent(p_allow boolean DEFAULT NULL)
RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT adpel_private.my_birthday_name_consent(p_allow);
$$;
REVOKE ALL ON FUNCTION adpel_private.my_birthday_name_consent(boolean),
  public.my_birthday_name_consent(boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION adpel_private.my_birthday_name_consent(boolean),
  public.my_birthday_name_consent(boolean) TO authenticated;

-- One birthday message per local day, even if a personal greeting and a
-- congregational notice coincide. Dismissing a message never resets the key.
CREATE UNIQUE INDEX app_notifications_birthday_day_once
  ON public.app_notifications (recipient_id, ((created_at AT TIME ZONE 'America/Sao_Paulo')::date))
  WHERE type IN ('birthday_greeting','birthday_today');
CREATE UNIQUE INDEX app_notifications_birthday_week_once
  ON public.app_notifications (recipient_id, (date_trunc('week',created_at AT TIME ZONE 'America/Sao_Paulo')))
  WHERE type='birthday_week_admin';

CREATE FUNCTION adpel_private.birthday_matches(d date, birth_month integer, birth_day integer)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT extract(month FROM d)=birth_month AND (
    extract(day FROM d)=birth_day OR
    (birth_month=2 AND birth_day=29 AND extract(day FROM d)=28 AND extract(month FROM d+1)=3));
$$;

CREATE OR REPLACE FUNCTION adpel_private.plan_birthday_greetings(p_now timestamptz)
RETURNS TABLE(recipient_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
  WITH clock AS (SELECT p_now AT TIME ZONE 'America/Sao_Paulo' AS ts)
  SELECT p.user_id FROM public.birthday_reminder_preferences p
  JOIN adpel_private.birthday_recipients r ON r.user_id=p.user_id
  CROSS JOIN clock c
  WHERE extract(hour FROM c.ts)=8
    AND adpel_private.birthday_matches(c.ts::date,p.birth_month,p.birth_day)
    AND NOT EXISTS (SELECT 1 FROM public.app_notifications n
      WHERE n.recipient_id=p.user_id AND n.type='birthday_greeting'
        AND extract(year FROM n.created_at AT TIME ZONE 'America/Sao_Paulo')=extract(year FROM c.ts));
$$;

CREATE FUNCTION adpel_private.plan_birthday_notifications(p_now timestamptz)
RETURNS TABLE(recipient_id uuid, kind text, title text, body text, url text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
  WITH clock AS (
    SELECT (p_now AT TIME ZONE 'America/Sao_Paulo')::date AS today,
           extract(hour FROM p_now AT TIME ZONE 'America/Sao_Paulo') AS hr
  ), audience AS MATERIALIZED (
    SELECT * FROM adpel_private.birthday_recipients
  ), days AS (
    SELECT c.today+i AS d, c.hr FROM clock c CROSS JOIN generate_series(0,6) i
    WHERE (c.hr=8 AND i=0) OR (c.hr=9 AND extract(isodow FROM c.today)=1)
  ), celebrations AS (
    SELECT days.d, days.hr, CASE WHEN a.user_id IS NOT NULL THEN m.first_name END AS name
    FROM days JOIN adpel_private.birthday_roster m ON m.birth_date<=days.d
     AND adpel_private.birthday_matches(days.d,extract(month FROM m.birth_date)::int,extract(day FROM m.birth_date)::int)
    LEFT JOIN audience a ON a.user_id=m.user_id
  ), daily AS (
    SELECT count(*) AS total, count(name) AS shared,
           string_agg(name, ', ' ORDER BY name) AS names
    FROM celebrations WHERE hr=8
  ), public_message AS (
    SELECT CASE WHEN total=0 THEN NULL
      WHEN shared=0 OR char_length(names)>500
        THEN 'Hoje tem aniversário na nossa igreja! Que Deus abençoe quem celebra mais um ano de vida.'
      ELSE 'Parabéns, ' || names || CASE WHEN shared<total THEN ' e demais aniversariantes' ELSE '' END ||
           '! Que Deus abençoe cada novo ano de vida.' END AS message
    FROM daily
  ), weekly AS (
    SELECT sum(qty) AS total, string_agg(to_char(d,'DD/MM') || ' (' || qty || ')', ', ' ORDER BY d) AS agenda
    FROM (SELECT d,count(*) AS qty FROM celebrations WHERE hr=9 GROUP BY d) counts
  ), candidates AS (
    SELECT a.user_id,
      CASE WHEN g.recipient_id IS NOT NULL THEN 'birthday_greeting' ELSE 'birthday_today' END AS kind,
      CASE WHEN g.recipient_id IS NOT NULL THEN 'Feliz aniversário!' WHEN x.total=1 THEN 'Aniversário de hoje' ELSE 'Aniversariantes de hoje' END AS title,
      CASE WHEN g.recipient_id IS NULL THEN s.message
         ELSE 'A família ADPEL celebra sua vida! Que o Senhor renove suas forças e guie seus passos.' ||
              CASE WHEN s.message IS NOT NULL AND x.shared>0 AND char_length(x.names)<=500
                   THEN ' ' || s.message ELSE '' END END AS body,
      '#community'::text AS url
    FROM audience a CROSS JOIN clock c CROSS JOIN public_message s CROSS JOIN daily x
    LEFT JOIN adpel_private.plan_birthday_greetings(p_now) g ON g.recipient_id=a.user_id
    WHERE c.hr=8 AND (g.recipient_id IS NOT NULL OR s.message IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM public.app_notifications n WHERE n.recipient_id=a.user_id
        AND n.type IN ('birthday_greeting','birthday_today')
        AND (n.created_at AT TIME ZONE 'America/Sao_Paulo')::date=c.today)
    UNION ALL
    SELECT a.user_id,'birthday_week_admin','Aniversariantes da semana',
      'De ' || to_char(c.today,'DD/MM') || ' a ' || to_char(c.today+6,'DD/MM') || ', ' ||
      w.total || CASE WHEN w.total=1 THEN ' pessoa faz' ELSE ' pessoas fazem' END ||
      ' aniversário. ' || w.agenda || '. Abra a lista no painel da igreja.',
      '/admin.html?aniversarios=' || to_char(c.today,'YYYY-MM-DD')
    FROM audience a CROSS JOIN clock c CROSS JOIN weekly w
    WHERE a.is_master AND c.hr=9 AND extract(isodow FROM c.today)=1 AND w.total>0
      AND NOT EXISTS (SELECT 1 FROM public.app_notifications n WHERE n.recipient_id=a.user_id
        AND n.type='birthday_week_admin' AND date_trunc('week',n.created_at AT TIME ZONE 'America/Sao_Paulo')=c.today::timestamp)
  )
  SELECT * FROM candidates ORDER BY user_id;
$$;

CREATE OR REPLACE FUNCTION adpel_private.dispatch_birthday_greetings()
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE inserted_count integer;
BEGIN
  IF NOT pg_try_advisory_xact_lock(661825,2) THEN RETURN 0; END IF;
  IF NOT EXISTS (SELECT 1 FROM adpel_private.automation_release_controls c
                 WHERE c.automation_key='birthdays' AND c.approved)
     OR NOT EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname='adpel-birthday-greetings-v1' AND j.active)
    THEN RETURN 0; END IF;
  INSERT INTO public.app_notifications(recipient_id,type,title,body,entity_type,url)
    SELECT p.recipient_id,p.kind,p.title,p.body,'birthday',p.url
    FROM adpel_private.plan_birthday_notifications(now()) p
    ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS inserted_count=ROW_COUNT;
  RETURN inserted_count;
END;
$$;
REVOKE ALL ON FUNCTION adpel_private.birthday_matches(date,integer,integer),
  adpel_private.plan_birthday_greetings(timestamptz),
  adpel_private.plan_birthday_notifications(timestamptz),
  adpel_private.dispatch_birthday_greetings() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION adpel_private.get_automation_status()
 RETURNS TABLE(automation_key text, scheduler_exists boolean, active boolean, opted_in bigint, eligible_now bigint, generated_total bigint, last_run_at timestamp with time zone, last_run_status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_master() THEN
    RAISE EXCEPTION 'Acesso restrito ao administrador master' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  WITH metrics AS (
    SELECT 'events'::text AS key,'adpel-event-reminders-v1'::text AS job_name,
      (SELECT count(*) FROM public.event_reminder_preferences p WHERE p.enabled) AS opted,
      (SELECT count(*) FROM adpel_private.plan_event_reminders(now())) AS eligible,
      (SELECT count(*) FROM public.app_notifications n WHERE n.type='event_reminder') AS generated
    UNION ALL
    SELECT 'birthdays','adpel-birthday-greetings-v1',
      (SELECT count(*) FROM adpel_private.birthday_recipients),
      (SELECT count(*) FROM adpel_private.plan_birthday_notifications(now())),
      (SELECT count(*) FROM public.app_notifications n WHERE n.type IN ('birthday_greeting','birthday_today','birthday_week_admin'))
  )
  SELECT m.key,j.jobid IS NOT NULL,coalesce(j.active,false),m.opted,m.eligible,m.generated,r.start_time,r.status
  FROM metrics m
  LEFT JOIN cron.job j ON j.jobname=m.job_name
  LEFT JOIN LATERAL (
    SELECT d.start_time,d.status FROM cron.job_run_details d
    WHERE d.jobid=j.jobid ORDER BY d.runid DESC LIMIT 1
  ) r ON true
  ORDER BY m.key;
END;
$function$;
-- Cron is UTC in this project. Check the local hour again inside the planner.
-- Schedule retries in the same hour, including UTC-2 if DST ever resumes.
-- Preserve the existing pause switch. Activation is a separate release operation.
DO $$
DECLARE job_id bigint;
BEGIN
  SELECT jobid INTO STRICT job_id FROM cron.job WHERE jobname='adpel-birthday-greetings-v1';
  PERFORM cron.alter_job(job_id, schedule:='*/10 10-12 * * *');
END;
$$;
NOTIFY pgrst, 'reload schema';
