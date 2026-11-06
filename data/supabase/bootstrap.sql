-- Execute in a transaction using scripts/bootstrap.mjs. Role passwords arrive
-- through transaction-local settings and never appear in this source file.
DO $$
DECLARE
  role_name TEXT;
  role_password TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['today_menu_migrator', 'today_menu_runtime']
  LOOP
    role_password := current_setting('today_menu.' || role_name || '_password', true);
    IF role_password IS NULL OR length(role_password) < 24 THEN
      RAISE EXCEPTION 'A bootstrap role password of at least 24 characters is required';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', role_name, role_password);
    END IF;
  END LOOP;
  -- PostgreSQL 16+ separates membership from permission to SET ROLE.
  -- Supabase can give the creator ADMIN membership without SET permission.
  IF current_setting('server_version_num')::integer >= 160000 THEN
    EXECUTE format('GRANT today_menu_migrator TO %I WITH SET TRUE', current_user);
  ELSE
    EXECUTE format('GRANT today_menu_migrator TO %I', current_user);
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO today_menu_migrator, today_menu_runtime', current_database());
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO today_menu_migrator;
GRANT USAGE ON SCHEMA public TO today_menu_runtime;

DO $$
DECLARE
  object_name TEXT;
BEGIN
  FOREACH object_name IN ARRAY ARRAY[
    'actors', 'recommendation_sessions', 'session_answers', 'foods',
    'food_attributes', 'recommendation_results', 'recommendation_feedback',
    'meal_logs', 'meal_log_photos', 'uploaded_files',
    'guest_access_tokens', 'idempotency_records', '_prisma_migrations'
  ]
  LOOP
    IF to_regclass(format('public.%I', object_name)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I OWNER TO today_menu_migrator', object_name);
      IF object_name <> '_prisma_migrations' THEN
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO today_menu_runtime', object_name);
      END IF;
    END IF;
  END LOOP;
  -- ALTER TYPE has no IF EXISTS form; test for existence before altering it.
  FOREACH object_name IN ARRAY ARRAY[
    'actor_kind', 'recommendation_mode', 'recommendation_session_status',
    'food_attribute_dimension', 'feedback_action_type', 'meal_log_source',
    'upload_status', 'guest_token_hash_algorithm', 'idempotency_scope_type',
    'idempotency_status'
  ]
  LOOP
    IF to_regtype(format('public.%I', object_name)) IS NOT NULL THEN
      EXECUTE format('ALTER TYPE public.%I OWNER TO today_menu_migrator', object_name);
    END IF;
  END LOOP;
END
$$;

ALTER DEFAULT PRIVILEGES FOR ROLE today_menu_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO today_menu_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE today_menu_migrator IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO today_menu_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE today_menu_migrator IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE today_menu_migrator IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC;

DO $$
DECLARE
  data_api_role TEXT;
BEGIN
  FOREACH data_api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = data_api_role) THEN
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE today_menu_migrator IN SCHEMA public REVOKE ALL ON TABLES FROM %I', data_api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE today_menu_migrator IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', data_api_role);
    END IF;
  END LOOP;
END
$$;
