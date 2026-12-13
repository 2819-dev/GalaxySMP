-- Galaxy Business insights: price alerts, weekly digests, digest preference, de-duplicated company visit tracking.
CREATE TABLE IF NOT EXISTS biz_price_alerts (id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, kind text NOT NULL CHECK (kind IN ('above', 'below', 'up_pct', 'down_pct')), value numeric NOT NULL, created_price numeric NOT NULL DEFAULT 0, triggered_at timestamptz, triggered_price numeric, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS biz_price_alerts_user_idx ON biz_price_alerts (user_id);
CREATE INDEX IF NOT EXISTS biz_price_alerts_open_idx ON biz_price_alerts (company_id) WHERE triggered_at IS NULL;
CREATE TABLE IF NOT EXISTS biz_digests (user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE, week text NOT NULL, summary jsonb NOT NULL DEFAULT '{}', notified boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, week));
CREATE TABLE IF NOT EXISTS biz_prefs (user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, digest boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS biz_visits (company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, day date NOT NULL, visitor text NOT NULL, kind text NOT NULL CHECK (kind IN ('view', 'product')), product_id bigint NOT NULL DEFAULT 0, source text NOT NULL DEFAULT 'direct', hour smallint NOT NULL DEFAULT 0, PRIMARY KEY (company_id, day, visitor, kind, product_id));
CREATE INDEX IF NOT EXISTS biz_visits_day_idx ON biz_visits (day);
INSERT INTO schema_migrations (version) VALUES ('0118_biz_insights') ON CONFLICT DO NOTHING;
