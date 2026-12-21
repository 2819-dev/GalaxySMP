-- Trades can carry money from the person offering, and ask for an item back.
ALTER TABLE trades ADD COLUMN IF NOT EXISTS offer_cents bigint NOT NULL DEFAULT 0;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS want_id text;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS want_amount integer NOT NULL DEFAULT 0;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS want_label text NOT NULL DEFAULT '';
INSERT INTO schema_migrations (version) VALUES ('0154_trade_extras') ON CONFLICT DO NOTHING;
