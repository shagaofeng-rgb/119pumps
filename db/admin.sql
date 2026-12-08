BEGIN;

CREATE TABLE IF NOT EXISTS admin_sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  name text NOT NULL,
  domain text NOT NULL UNIQUE,
  locale text NOT NULL DEFAULT 'en',
  timezone text NOT NULL DEFAULT 'Asia/Shanghai',
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO admin_sites (id, slug, name, domain)
VALUES ('db06a105-a30c-44b0-97f2-3bdba8667421', '119pumps', '119pumps', 'www.119pumps.com')
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS admin_memberships (
  site_id uuid NOT NULL REFERENCES admin_sites(id),
  user_id text NOT NULL REFERENCES admin_auth_users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('super_admin','site_admin','marketing','seo_editor','sales','viewer')),
  PRIMARY KEY (site_id, user_id)
);
CREATE INDEX IF NOT EXISTS admin_memberships_user ON admin_memberships (user_id);

CREATE TABLE IF NOT EXISTS admin_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id uuid REFERENCES admin_sites(id),
  actor_id text,
  action text NOT NULL,
  target text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_audit_site_time ON admin_audit (site_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS admin_limits (
  key text PRIMARY KEY,
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_limits_expiry ON admin_limits (expires_at);

ALTER TABLE pump_inquiries ADD COLUMN IF NOT EXISTS site_id uuid REFERENCES admin_sites(id);
ALTER TABLE pump_inquiries ALTER COLUMN site_id SET DEFAULT 'db06a105-a30c-44b0-97f2-3bdba8667421'::uuid;
UPDATE pump_inquiries SET site_id = (SELECT id FROM admin_sites WHERE slug = '119pumps') WHERE site_id IS NULL;
ALTER TABLE pump_inquiries ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE pump_inquiries ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new'
  CHECK (status IN ('new','verified','contacted','qualified','quoted','negotiating','won','lost','invalid'));
ALTER TABLE pump_inquiries ADD COLUMN IF NOT EXISTS owner_id text REFERENCES admin_auth_users(id) ON DELETE SET NULL;
ALTER TABLE pump_inquiries ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE pump_inquiries ADD COLUMN IF NOT EXISTS analytics_session uuid;
CREATE INDEX IF NOT EXISTS admin_inquiries_site_time ON pump_inquiries (site_id, created_at DESC, reference);
CREATE INDEX IF NOT EXISTS admin_inquiries_owner_time ON pump_inquiries (site_id, owner_id, created_at DESC, reference);

CREATE TABLE IF NOT EXISTS admin_inquiry_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES admin_sites(id),
  reference text NOT NULL REFERENCES pump_inquiries(reference),
  actor_id text REFERENCES admin_auth_users(id) ON DELETE SET NULL,
  note text NOT NULL,
  status text NOT NULL,
  follow_up_on date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_inquiry_activity_thread ON admin_inquiry_activity (site_id, reference, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS admin_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES admin_sites(id),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 2097152),
  checksum text NOT NULL,
  name text NOT NULL,
  alt text NOT NULL DEFAULT '',
  width integer NOT NULL,
  height integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, checksum)
);

CREATE TABLE IF NOT EXISTS admin_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES admin_sites(id),
  path text NOT NULL CHECK (left(path, 1) = '/'),
  kind text NOT NULL CHECK (kind IN ('product','category','article')),
  legacy boolean NOT NULL DEFAULT false,
  draft jsonb NOT NULL,
  published jsonb,
  scheduled jsonb,
  schedule_at timestamptz,
  published_at timestamptz,
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, path),
  CHECK ((scheduled IS NULL) = (schedule_at IS NULL))
);
CREATE INDEX IF NOT EXISTS admin_content_list ON admin_content (site_id, kind, updated_at DESC, id);
CREATE INDEX IF NOT EXISTS admin_content_public ON admin_content (site_id, path)
  WHERE published IS NOT NULL OR scheduled IS NOT NULL OR archived_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS admin_content_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES admin_sites(id),
  content_id uuid NOT NULL REFERENCES admin_content(id),
  version integer NOT NULL,
  document jsonb NOT NULL,
  action text NOT NULL,
  actor_id text REFERENCES admin_auth_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, content_id, version)
);

CREATE TABLE IF NOT EXISTS admin_visits (
  site_id uuid NOT NULL REFERENCES admin_sites(id),
  id uuid NOT NULL,
  visitor_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  landing_path text NOT NULL,
  current_path text NOT NULL,
  country text NOT NULL,
  device text NOT NULL,
  channel text NOT NULL,
  campaign text NOT NULL DEFAULT '',
  PRIMARY KEY (site_id, id)
);
CREATE INDEX IF NOT EXISTS admin_visits_range ON admin_visits (site_id, started_at DESC, id);
CREATE INDEX IF NOT EXISTS admin_visits_live ON admin_visits (site_id, last_seen_at DESC, id);

CREATE TABLE IF NOT EXISTS admin_events (
  site_id uuid NOT NULL,
  id uuid NOT NULL,
  session_id uuid NOT NULL,
  view_id uuid NOT NULL,
  type text NOT NULL,
  path text NOT NULL,
  target_path text,
  placement text,
  duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms BETWEEN 0 AND 120000),
  visible_ms integer NOT NULL DEFAULT 0 CHECK (visible_ms BETWEEN 0 AND 120000),
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, id),
  FOREIGN KEY (site_id, session_id) REFERENCES admin_visits(site_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS admin_events_range ON admin_events (site_id, occurred_at, type);
CREATE INDEX IF NOT EXISTS admin_events_visit ON admin_events (site_id, session_id, occurred_at, id);

CREATE TABLE IF NOT EXISTS admin_google_reports (
  site_id uuid NOT NULL REFERENCES admin_sites(id),
  provider text NOT NULL CHECK (provider IN ('ga4','gsc')),
  property text NOT NULL,
  report_key text NOT NULL,
  data jsonb NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  data_through date,
  error_code text,
  PRIMARY KEY (site_id, provider, report_key)
);
ALTER TABLE admin_google_reports ADD COLUMN IF NOT EXISTS attempted_at timestamptz NOT NULL DEFAULT now();

COMMIT;
