CREATE TABLE IF NOT EXISTS stock_watch (user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, company_id));
ALTER TABLE stock_orders DROP CONSTRAINT IF EXISTS stock_orders_kind_check;
ALTER TABLE stock_orders ADD CONSTRAINT stock_orders_kind_check CHECK (kind IN ('found', 'buy', 'dividend', 'limit_buy', 'limit_sell', 'stop_loss'));
INSERT INTO schema_migrations (version) VALUES ('0104_stock_extras') ON CONFLICT DO NOTHING;
