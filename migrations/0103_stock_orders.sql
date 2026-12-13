CREATE TABLE IF NOT EXISTS stock_orders (
  id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('found', 'buy', 'dividend')), company_id bigint, params jsonb NOT NULL DEFAULT '{}'::jsonb, what text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'working', 'done', 'failed', 'cancelled')), message text,
  created_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz);
CREATE INDEX IF NOT EXISTS stock_orders_user_idx ON stock_orders (user_id, id DESC);
CREATE INDEX IF NOT EXISTS stock_orders_status_idx ON stock_orders (status, id);
INSERT INTO schema_migrations (version) VALUES ('0103_stock_orders') ON CONFLICT DO NOTHING;
