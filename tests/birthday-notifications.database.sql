-- Exercise the installed SQL against temporary tables. No real member, outbox,
-- job or push is modified. Run as the migration owner after installation.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL statement_timeout='12s';
CREATE TEMP TABLE congregations(id int PRIMARY KEY,slug text,active boolean);
CREATE TEMP TABLE members(id int PRIMARY KEY,full_name text,birth_date date,status text DEFAULT 'ativo',
                           role text DEFAULT 'membro',congregation_id int);
CREATE TEMP TABLE member_account_links(member_id int PRIMARY KEY,user_id uuid UNIQUE,birthday_name_allowed_at timestamptz);
CREATE TEMP TABLE profiles(id uuid PRIMARY KEY,role text DEFAULT 'user');
CREATE TEMP TABLE users(id uuid PRIMARY KEY,confirmed_at timestamptz DEFAULT now(),deleted_at timestamptz,
                        is_anonymous boolean DEFAULT false,banned_until timestamptz);
CREATE TEMP TABLE birthday_reminder_preferences(user_id uuid PRIMARY KEY,birth_month smallint,birth_day smallint);
CREATE TEMP TABLE automation_release_controls(automation_key text,approved boolean);
CREATE TEMP TABLE job(jobname text,active boolean);
CREATE TEMP TABLE app_notifications (LIKE public.app_notifications INCLUDING DEFAULTS INCLUDING INDEXES INCLUDING CONSTRAINTS);
ALTER TABLE pg_temp.app_notifications ALTER COLUMN created_at SET DEFAULT current_setting('adpel.test_clock')::timestamptz;
INSERT INTO pg_temp.automation_release_controls VALUES('birthdays',true);
INSERT INTO pg_temp.job VALUES('adpel-birthday-greetings-v1',true);

-- Compile the same definitions with only relation names and the clock changed.
DO $fixtures$
DECLARE obj text; ddl text;
BEGIN
  IF has_function_privilege('anon','public.my_birthday_name_consent(boolean)','EXECUTE')
    OR has_column_privilege('authenticated','public.member_account_links','birthday_name_allowed_at','INSERT')
    OR has_column_privilege('authenticated','public.member_account_links','birthday_name_allowed_at','UPDATE')
    OR has_table_privilege('authenticated','adpel_private.birthday_roster','SELECT')
    OR has_function_privilege('authenticated','adpel_private.plan_birthday_notifications(timestamptz)','EXECUTE')
    OR has_function_privilege('authenticated','adpel_private.dispatch_birthday_greetings()','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.my_birthday_name_consent(boolean)','EXECUTE')
    THEN RAISE EXCEPTION 'Unexpected grants'; END IF;
  FOREACH obj IN ARRAY ARRAY['birthday_roster','birthday_recipients'] LOOP
    ddl:=pg_get_viewdef(('adpel_private.'||obj)::regclass,true);
    ddl:=replace(replace(replace(ddl,'public.','pg_temp.'),'adpel_private.','pg_temp.'),'auth.users','pg_temp.users');
    EXECUTE 'CREATE TEMP VIEW '||quote_ident(obj)||' AS '||ddl;
  END LOOP;
  FOREACH obj IN ARRAY ARRAY['birthday_matches(date,integer,integer)','my_birthday_name_consent(boolean)',
      'plan_birthday_greetings(timestamptz)','plan_birthday_notifications(timestamptz)','dispatch_birthday_greetings()'] LOOP
    ddl:=pg_get_functiondef(('adpel_private.'||obj)::regprocedure);
    IF obj='dispatch_birthday_greetings()' AND position('INSERT INTO public.app_notifications' in ddl)=0
      THEN RAISE EXCEPTION 'Review target before running'; END IF;
    ddl:=replace(replace(replace(ddl,'adpel_private.','pg_temp.'),'public.','pg_temp.'),'cron.job','pg_temp.job');
    IF obj='dispatch_birthday_greetings()' THEN
      ddl:=replace(ddl,'now()','current_setting(''adpel.test_clock'')::timestamptz');
      IF position('INSERT INTO pg_temp.app_notifications' in ddl)=0 OR position('public.' in ddl)>0
        THEN RAISE EXCEPTION 'Outbox not isolated'; END IF;
    END IF;
    EXECUTE ddl;
  END LOOP;
END $fixtures$;

DO $test$
DECLARE
  admin_id uuid:=gen_random_uuid(); active_id uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid();
  another uuid:=gen_random_uuid(); visitor uuid:=gen_random_uuid(); archived uuid:=gen_random_uuid();
  disabled uuid:=gen_random_uuid(); other_church uuid:=gen_random_uuid();
  morning timestamptz:='2026-12-28 08:00:00-03'; -- Monday, week ends on Jan 3
  notice text; n integer;
BEGIN
  INSERT INTO pg_temp.congregations VALUES (1,'adpel-santo-andre',true),(2,'other',false);
  INSERT INTO pg_temp.profiles(id) VALUES(admin_id),(active_id),(another),(stranger),(visitor),(archived),(disabled),(other_church);
  UPDATE pg_temp.profiles SET role='master' WHERE id=admin_id;
  INSERT INTO pg_temp.users(id) SELECT id FROM pg_temp.profiles;
  UPDATE pg_temp.users SET banned_until='infinity' WHERE id=disabled;
  INSERT INTO pg_temp.members(id,full_name,birth_date,congregation_id) VALUES
    (1,'Ágata Silva','1990-12-28',1),(2,'Bruno Duarte','1997-01-03',1),
    (3,'Visitante','1980-12-28',1),(4,'Arquivado','1990-12-28',1),(5,'Outra Igreja','1980-12-28',2),
    (6,'Sem vínculo','1980-12-28',NULL),(7,'Fevereiro','2000-02-29',1),
    (8,'Outra Semana','1970-01-04',1),(9,'Sem data',NULL,1);
  UPDATE pg_temp.members SET role='visitante' WHERE id=3;
  UPDATE pg_temp.members SET status='removido' WHERE id=4;
  INSERT INTO pg_temp.member_account_links(member_id,user_id) VALUES
    (1,active_id),(2,another),(3,visitor),(4,archived),(5,other_church),(9,disabled);
  INSERT INTO pg_temp.birthday_reminder_preferences VALUES(active_id,12,28),(stranger,12,28);
  IF (SELECT count(*) FROM pg_temp.birthday_recipients)<>3 OR
     EXISTS (SELECT FROM pg_temp.birthday_recipients WHERE user_id NOT IN (admin_id,active_id,another))
    THEN RAISE EXCEPTION 'Recipients outside scope'; END IF;
  IF EXISTS (SELECT FROM pg_temp.plan_birthday_notifications(morning-interval '1 second')) OR
     EXISTS (SELECT FROM pg_temp.plan_birthday_notifications('2026-12-29 08:00-03')) OR
     EXISTS (SELECT FROM pg_temp.plan_birthday_notifications('2026-12-29 09:00-03')) OR
     EXISTS (SELECT FROM pg_temp.plan_birthday_notifications('2027-03-08 09:00-03'))
    THEN RAISE EXCEPTION 'Early, empty day or empty week'; END IF;
  SELECT count(*) INTO n FROM pg_temp.plan_birthday_notifications(morning)
    WHERE body NOT LIKE '%Ágata%' AND body NOT LIKE '%vínculo%' AND body NOT LIKE '%1990%'
      AND ((recipient_id=active_id AND kind='birthday_greeting') OR (recipient_id<>active_id AND kind='birthday_today'));
  IF n<>3 THEN RAISE EXCEPTION 'Private preference leaked or missing'; END IF;
  PERFORM set_config('request.jwt.claim.sub',stranger::text,true);
  IF pg_temp.my_birthday_name_consent(true)<>'unlinked' THEN RAISE EXCEPTION 'Unlinked opt-in'; END IF;
  PERFORM set_config('request.jwt.claim.sub',active_id::text,true);
  IF pg_temp.my_birthday_name_consent(NULL)<>'off' THEN RAISE EXCEPTION 'Opted in by default'; END IF;
  IF pg_temp.my_birthday_name_consent(true)<>'on' THEN RAISE EXCEPTION 'Consent failed'; END IF;
  SELECT body INTO STRICT notice FROM pg_temp.plan_birthday_notifications(morning) WHERE recipient_id=another;
  IF notice NOT LIKE '%Ágata%' OR notice NOT LIKE '%demais%' OR notice ~ 'Silva|1990|Arquivado|Visitante|vínculo|Outra Igreja'
    THEN RAISE EXCEPTION 'Name disclosure'; END IF;
  IF pg_temp.my_birthday_name_consent(false)<>'off' OR EXISTS (
       SELECT FROM pg_temp.member_account_links WHERE user_id=another AND birthday_name_allowed_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Consent mutation'; END IF;
  IF EXISTS (SELECT FROM pg_temp.plan_birthday_notifications(morning) WHERE body LIKE '%Ágata%')
    THEN RAISE EXCEPTION 'Revocation ignored'; END IF;
  IF (SELECT count(*) FROM pg_temp.plan_birthday_notifications('2028-02-29 08:00-03'))<>3 OR
     (SELECT count(*) FROM pg_temp.plan_birthday_notifications('2027-02-28 08:00-03'))<>3 OR
     EXISTS (SELECT FROM pg_temp.plan_birthday_notifications('2028-02-28 08:00-03'))
    THEN RAISE EXCEPTION 'Leap day'; END IF;
  SELECT body INTO STRICT notice FROM pg_temp.plan_birthday_notifications(morning+interval '1 hour')
   WHERE kind='birthday_week_admin' AND recipient_id=admin_id AND url='/admin.html?aniversarios=2026-12-28';
  IF notice NOT LIKE '%28/12 (2)%03/01 (1)%' OR notice ~ '04/01|Ágata|Duarte|1990'
    THEN RAISE EXCEPTION 'Dates outside the week or wrong counts'; END IF;
  UPDATE pg_temp.congregations SET active=true WHERE id=2;
  IF EXISTS(SELECT FROM pg_temp.birthday_roster WHERE member_id IN(5,6)) THEN RAISE EXCEPTION 'Cross-congregation'; END IF;
  UPDATE pg_temp.congregations SET active=false WHERE id=2;
  PERFORM set_config('adpel.test_clock',morning::text,true);
  UPDATE pg_temp.job SET active=false;
  IF pg_temp.dispatch_birthday_greetings()<>0 THEN RAISE EXCEPTION 'Pause ignored'; END IF;
  UPDATE pg_temp.job SET active=true;
  UPDATE pg_temp.automation_release_controls SET approved=false;
  IF pg_temp.dispatch_birthday_greetings()<>0 THEN RAISE EXCEPTION 'Release ignored'; END IF;
  UPDATE pg_temp.automation_release_controls SET approved=true;
  IF pg_temp.dispatch_birthday_greetings()<>3 THEN RAISE EXCEPTION 'Daily dispatch'; END IF;
  UPDATE pg_temp.app_notifications SET dismissed_at=morning;
  IF pg_temp.dispatch_birthday_greetings()<>0 THEN RAISE EXCEPTION 'Repeated after dismissal'; END IF;
  PERFORM set_config('adpel.test_clock',(morning+interval '1 hour')::text,true);
  IF pg_temp.dispatch_birthday_greetings()<>1 THEN RAISE EXCEPTION 'Admin only'; END IF;
  IF pg_temp.dispatch_birthday_greetings()<>0 THEN RAISE EXCEPTION 'Duplicate weekly'; END IF;
  IF (SELECT count(*) FROM pg_temp.app_notifications)<>4 THEN RAISE EXCEPTION 'Unexpected total'; END IF;
END $test$;
SELECT 'PASS - isolated birthday notifications' AS result;
ROLLBACK;
