-- Run a company from Galaxy Business while away from the game:
--   factory orders that keep making the same thing, wholesale "wanted" buy orders (money held from the buyer's bank account),
--   and the last time each person opened a company's HQ (for "While you were away").
ALTER TABLE biz_factory_orders ADD COLUMN IF NOT EXISTS repeat boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS biz_wholesale_wants (id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, item text NOT NULL, unit_cents bigint NOT NULL, want_count integer NOT NULL, left_count integer NOT NULL CHECK (left_count >= 0), held_cents bigint NOT NULL DEFAULT 0 CHECK (held_cents >= 0), open boolean NOT NULL DEFAULT true, by_name text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
CREATE INDEX IF NOT EXISTS biz_wholesale_wants_open ON biz_wholesale_wants (open, item);
CREATE TABLE IF NOT EXISTS biz_hq_visits (company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, xuid text NOT NULL, seen_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (company_id, xuid));
INSERT INTO schema_migrations (version) VALUES ('0164_remote_business') ON CONFLICT DO NOTHING;
