BEGIN;

CREATE TABLE IF NOT EXISTS pump_inquiries (
    reference text PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    product_path text,
    product_name text NOT NULL,
    email text NOT NULL,
    requirements text NOT NULL,
    fingerprint text NOT NULL,
    source_hash text NOT NULL,
    notification_attempts integer NOT NULL DEFAULT 0,
    notification_first_attempt_at timestamptz,
    notification_retry_at timestamptz NOT NULL DEFAULT now(),
    notification_accepted_at timestamptz,
    notification_provider_id text,
    notification_last_error text
);

CREATE INDEX IF NOT EXISTS pump_inquiries_email_created ON pump_inquiries (lower(email), created_at DESC);
CREATE INDEX IF NOT EXISTS pump_inquiries_source_created ON pump_inquiries (source_hash, created_at DESC);

COMMIT;
