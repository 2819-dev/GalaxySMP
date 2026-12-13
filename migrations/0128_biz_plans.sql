-- Galaxy Business plans: passes bought with game money (BIZ Studio, BIZ Creator), grants (staff, trial, Founder), staff overrides, an order log.
CREATE TABLE IF NOT EXISTS biz_plan_passes (xuid text NOT NULL, plan text NOT NULL, term text NOT NULL DEFAULT 'month', started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, auto_renew boolean NOT NULL DEFAULT false, reminded_for timestamptz, ended_notified timestamptz, renew_try_at timestamptz, last_paid_cents bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (xuid, plan));
CREATE INDEX IF NOT EXISTS biz_plan_passes_expiry ON biz_plan_passes (expires_at);
CREATE TABLE IF NOT EXISTS biz_plan_grants (id bigserial PRIMARY KEY, xuid text NOT NULL, plan text NOT NULL, kind text NOT NULL DEFAULT 'staff', starts_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz, reason text NOT NULL DEFAULT '', granted_by bigint, revoked_at timestamptz, revoked_by bigint, revoke_reason text NOT NULL DEFAULT '', notified_at timestamptz, ended_notified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS biz_plan_grants_xuid ON biz_plan_grants (xuid);
CREATE UNIQUE INDEX IF NOT EXISTS biz_plan_grants_one_trial ON biz_plan_grants (xuid) WHERE kind = 'trial';
CREATE UNIQUE INDEX IF NOT EXISTS biz_plan_grants_one_founder ON biz_plan_grants (xuid) WHERE kind = 'founder';
CREATE TABLE IF NOT EXISTS biz_plan_orders (id bigserial PRIMARY KEY, xuid text NOT NULL, plan text NOT NULL, term text NOT NULL, kind text NOT NULL DEFAULT 'buy', cents bigint NOT NULL, status text NOT NULL DEFAULT 'pending', message text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS biz_plan_orders_xuid ON biz_plan_orders (xuid, created_at DESC);
CREATE TABLE IF NOT EXISTS biz_plan_overrides (key text PRIMARY KEY, data jsonb NOT NULL DEFAULT '{}'::jsonb, updated_by bigint, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS biz_plan_loyalty (xuid text PRIMARY KEY, plan text NOT NULL, since timestamptz NOT NULL DEFAULT now(), last_seen timestamptz NOT NULL DEFAULT now());
INSERT INTO schema_migrations (version) VALUES ('0128_biz_plans') ON CONFLICT DO NOTHING;
