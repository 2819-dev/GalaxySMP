-- Banks, card networks and the government (companies only the server owner can found), card types from each bank,
-- several cards per player, ATMs and bank branches in game, standing orders. Also in src/lib/autoschema.js ("0136_banks").
ALTER TABLE companies ADD COLUMN IF NOT EXISTS institution text CHECK (institution IN ('bank', 'network', 'government'));
ALTER TABLE companies ADD COLUMN IF NOT EXISTS inst_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS bank_id bigint REFERENCES companies(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS bank_card_products (id bigserial PRIMARY KEY, bank_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, network_id bigint REFERENCES companies(id) ON DELETE SET NULL, name text NOT NULL, kind text NOT NULL CHECK (kind IN ('debit', 'credit', 'prepaid', 'business')), color text NOT NULL DEFAULT '#2457eb', weekly_fee_cents bigint NOT NULL DEFAULT 0, cashback_bp integer NOT NULL DEFAULT 0, limit_pct integer NOT NULL DEFAULT 100, min_score integer NOT NULL DEFAULT 300, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS bank_card_products_bank ON bank_card_products (bank_id);
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS id bigserial;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_cards_pkey' AND conrelid = 'bank_cards'::regclass AND pg_get_constraintdef(oid) LIKE '%(xuid)%') THEN ALTER TABLE bank_cards DROP CONSTRAINT bank_cards_pkey; ALTER TABLE bank_cards ADD PRIMARY KEY (id); END IF; END $$;
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS product_id bigint REFERENCES bank_card_products(id) ON DELETE SET NULL;
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'combo';
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS bank_id bigint REFERENCES companies(id) ON DELETE SET NULL;
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS network_id bigint REFERENCES companies(id) ON DELETE SET NULL;
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS company_id bigint REFERENCES companies(id) ON DELETE SET NULL;
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS balance_cents bigint NOT NULL DEFAULT 0 CHECK (balance_cents >= 0);
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT 'Galaxy Card';
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT '#2457eb';
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS is_primary boolean NOT NULL DEFAULT true;
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS fee_at timestamptz;
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS closed_at timestamptz;
CREATE INDEX IF NOT EXISTS bank_cards_xuid ON bank_cards (xuid) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bank_cards_last4 ON bank_cards (xuid, last4) WHERE closed_at IS NULL;
ALTER TABLE bank_card_tx ADD COLUMN IF NOT EXISTS card_id bigint;
ALTER TABLE bank_loans ADD COLUMN IF NOT EXISTS bank_id bigint REFERENCES companies(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS bank_places (key text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('atm', 'branch')), bank_id bigint REFERENCES companies(id) ON DELETE SET NULL, dim text NOT NULL DEFAULT 'overworld', x integer NOT NULL, y integer NOT NULL, z integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS bank_standing (id bigserial PRIMARY KEY, xuid text NOT NULL, to_xuid text, to_company bigint REFERENCES companies(id) ON DELETE CASCADE, to_name text NOT NULL, cents bigint NOT NULL CHECK (cents > 0), every_days integer NOT NULL, memo text NOT NULL DEFAULT '', next_at timestamptz NOT NULL, fails integer NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true, last_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS bank_standing_due ON bank_standing (next_at) WHERE active;
CREATE INDEX IF NOT EXISTS bank_standing_xuid ON bank_standing (xuid);
INSERT INTO schema_migrations (version) VALUES ('0136_banks') ON CONFLICT DO NOTHING;
