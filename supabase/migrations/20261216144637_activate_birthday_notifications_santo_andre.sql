-- Release approved for Santo André after the isolated notification tests.
-- This is an operator deployment, not an action attributed to a member account.
DO $release$
DECLARE target_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.congregations WHERE slug='adpel-santo-andre' AND active) THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(661825,2);
  SELECT jobid INTO STRICT target_id FROM cron.job
    WHERE jobname='adpel-birthday-greetings-v1'
      AND command='SELECT adpel_private.dispatch_birthday_greetings();'
      AND schedule='*/10 10-12 * * *';
  UPDATE adpel_private.automation_release_controls SET approved=true WHERE automation_key='birthdays';
  IF NOT FOUND THEN RAISE EXCEPTION 'Birthday release control missing'; END IF;
  PERFORM cron.alter_job(target_id, active:=true);
END;
$release$;
