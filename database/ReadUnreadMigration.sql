-- WorkGuard360 - Read / Unread Migration
-- Run once in the existing WorkGuard360 database.
-- Re-running preserves the original installation time and receipts.

BEGIN;

CREATE TABLE IF NOT EXISTS public.wg_read_installation (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    installed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

INSERT INTO public.wg_read_installation (singleton)
VALUES (true)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.wg_read_scopes (
    user_id text NOT NULL,
    scope text NOT NULL,
    PRIMARY KEY (user_id, scope)
);

CREATE TABLE IF NOT EXISTS public.wg_read_observed (
    user_id text NOT NULL,
    scope text NOT NULL,
    record_key text NOT NULL,
    PRIMARY KEY (user_id, scope, record_key)
);

CREATE TABLE IF NOT EXISTS public.wg_read_receipts (
    user_id text NOT NULL,
    scope text NOT NULL,
    record_key text NOT NULL,
    revision text NOT NULL,
    read_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, scope, record_key, revision)
);

CREATE TABLE IF NOT EXISTS public.wg_read_legacy_versions (
    scope text NOT NULL,
    record_key text NOT NULL,
    version text NOT NULL,
    PRIMARY KEY (scope, record_key)
);

-- Stable version fingerprint for database views.

CREATE OR REPLACE FUNCTION public.wg_read_view_version(
    row_value anyelement
)
RETURNS text
LANGUAGE sql
STABLE
SET TimeZone = 'UTC'
SET DateStyle = 'ISO, YMD'
AS $version$
    SELECT md5(to_jsonb($1)::text)
$version$;

-- Capture existing records only during the first installation.

DO $migration$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.wg_read_scopes
        WHERE scope = '__baseline__'
        AND user_id = '__system__'
    ) THEN

        INSERT INTO public.wg_read_legacy_versions
        SELECT 'holiday', id::text, xmin::text
        FROM public.company_holidays;

        INSERT INTO public.wg_read_legacy_versions
        SELECT 'production-product', id::text, xmin::text
        FROM public.production_designs;

        INSERT INTO public.wg_read_legacy_versions
        SELECT 'account', id::text, xmin::text
        FROM public.app_users;

        INSERT INTO public.wg_read_legacy_versions
        SELECT 'responsibility', id::text, xmin::text
        FROM public.employee_responsibilities;

        INSERT INTO public.wg_read_legacy_versions
        SELECT
            'responsibility-entry',
            responsibility_id::text || ':' || work_date::text,
            xmin::text
        FROM public.employee_responsibility_entries;

        INSERT INTO public.wg_read_legacy_versions
        SELECT
            'library',
            'sample:' || m.master_id::text,
            public.wg_read_view_version(m)
        FROM public.pre_order_master_library m;

        INSERT INTO public.wg_read_legacy_versions
        SELECT
            'library',
            'artwork:' || a.id::text,
            a.xmin::text || ':' || p.xmin::text
        FROM public.pre_order_approved_records a
        JOIN public.pre_order_products p
            ON p.id = a.product_id
        WHERE NOT a.sample_required;

        INSERT INTO public.wg_read_legacy_versions
        SELECT 'department-checklist', id::text, xmin::text
        FROM public.daily_checklist_templates;

        INSERT INTO public.wg_read_legacy_versions
        SELECT 'department-checklist-entry', id::text, xmin::text
        FROM public.daily_checklist_entries;

        INSERT INTO public.wg_read_scopes
        VALUES ('__system__', '__baseline__');

    END IF;
END;
$migration$;

-- Application database permissions.

GRANT SELECT ON TABLE
    public.wg_read_installation,
    public.wg_read_legacy_versions
TO workguard;

GRANT SELECT, INSERT ON TABLE
    public.wg_read_scopes,
    public.wg_read_observed,
    public.wg_read_receipts
TO workguard;

GRANT EXECUTE ON FUNCTION
    public.wg_read_view_version(anyelement)
TO workguard;

COMMIT;