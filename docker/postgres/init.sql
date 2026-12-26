-- NgitiTap PostgreSQL 18 Dual-Role Multi-Tenant Bootstrap
-- Roles:
--   1. ngititap_migrator: Privileged schema owner used ONLY for migrations and seeders.
--   2. ngititap_app:      Non-superuser, NOBYPASSRLS runtime role used by Laravel API, queues, and RLS tests.

-- 1. Create roles
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ngititap_migrator') THEN
        CREATE ROLE ngititap_migrator
            LOGIN
            PASSWORD 'ngititap_migrator_dev_password'
            NOSUPERUSER
            CREATEDB
            CREATEROLE
            BYPASSRLS;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ngititap_app') THEN
        CREATE ROLE ngititap_app
            LOGIN
            PASSWORD 'ngititap_app_dev_password'
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOBYPASSRLS;
    END IF;
END
$$;

-- 2. Create primary and test databases owned by ngititap_migrator
CREATE DATABASE ngititap OWNER ngititap_migrator;
CREATE DATABASE ngititap_test OWNER ngititap_migrator;

-- 3. Configure ngititap database permissions & default privileges
\connect ngititap

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER SCHEMA public OWNER TO ngititap_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO ngititap_migrator;
GRANT USAGE ON SCHEMA public TO ngititap_app;

GRANT CONNECT ON DATABASE ngititap TO ngititap_app;

ALTER DEFAULT PRIVILEGES FOR ROLE ngititap_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ngititap_app;

ALTER DEFAULT PRIVILEGES FOR ROLE ngititap_migrator IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO ngititap_app;

ALTER DEFAULT PRIVILEGES FOR ROLE ngititap_migrator IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO ngititap_app;

-- 4. Configure ngititap_test database permissions & default privileges
\connect ngititap_test

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER SCHEMA public OWNER TO ngititap_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO ngititap_migrator;
GRANT USAGE ON SCHEMA public TO ngititap_app;

GRANT CONNECT ON DATABASE ngititap_test TO ngititap_app;

ALTER DEFAULT PRIVILEGES FOR ROLE ngititap_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ngititap_app;

ALTER DEFAULT PRIVILEGES FOR ROLE ngititap_migrator IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO ngititap_app;

ALTER DEFAULT PRIVILEGES FOR ROLE ngititap_migrator IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO ngititap_app;
