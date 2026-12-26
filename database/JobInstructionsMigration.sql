-- WorkGuard360 - Job Instructions Migration
-- Run in workguard360 as postgres.
-- No existing business records are changed.

BEGIN;

CREATE TABLE IF NOT EXISTS public.wg_job_instructions (

    id uuid PRIMARY KEY,

    scope text NOT NULL
        CHECK (scope IN ('artwork', 'sample', 'production')),

    job_key text NOT NULL,
    source_job_id text NOT NULL,
    job_label text NOT NULL,

    recipient_employee_id uuid NOT NULL,
    recipient_name text NOT NULL,

    sender_user_id uuid NOT NULL,
    sender_name text NOT NULL,

    priority text NOT NULL
        CHECK (priority IN ('normal', 'important')),

    message text NOT NULL
        CHECK (length(btrim(message)) BETWEEN 1 AND 24000),

    attachment_name text,
    attachment_content bytea,

    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    notified_at timestamptz,
    read_at timestamptz,
    acknowledged_at timestamptz,
    completed_at timestamptz,

    CHECK (
        (attachment_name IS NULL) =
        (attachment_content IS NULL)
    ),

    CHECK (
        attachment_content IS NULL
        OR octet_length(attachment_content) <= 5242880
    ),

    CHECK (
        acknowledged_at IS NULL
        OR read_at IS NOT NULL
    ),

    CHECK (
        completed_at IS NULL
        OR (
            read_at IS NOT NULL
            AND (
                priority = 'normal'
                OR acknowledged_at IS NOT NULL
            )
        )
    )
);

CREATE INDEX IF NOT EXISTS wg_job_instructions_job_idx
ON public.wg_job_instructions (
    scope,
    job_key,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS wg_job_instructions_recipient_idx
ON public.wg_job_instructions (
    recipient_employee_id,
    created_at DESC
);

-- Application database permissions.

GRANT SELECT, INSERT
ON TABLE public.wg_job_instructions
TO workguard;

GRANT UPDATE (
    notified_at,
    read_at,
    acknowledged_at,
    completed_at
)
ON TABLE public.wg_job_instructions
TO workguard;

COMMIT;