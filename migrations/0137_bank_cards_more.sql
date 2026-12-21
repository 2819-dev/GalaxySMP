-- Charge cards and invite-only cards (like a black card), daily spending limits on cards, a primary bank.
-- Also in src/lib/autoschema.js ("0137_bank_cards_more").
DO $$ DECLARE def text; BEGIN SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conname = 'bank_card_products_kind_check'; IF def IS NOT NULL AND position('''charge''' IN def) = 0 THEN ALTER TABLE bank_card_products DROP CONSTRAINT bank_card_products_kind_check; ALTER TABLE bank_card_products ADD CONSTRAINT bank_card_products_kind_check CHECK (kind IN ('debit', 'credit', 'charge', 'prepaid', 'business')); END IF; END $$;
ALTER TABLE bank_card_products ADD COLUMN IF NOT EXISTS invite_only boolean NOT NULL DEFAULT false;
ALTER TABLE bank_card_products ADD COLUMN IF NOT EXISTS perks text NOT NULL DEFAULT '';
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS daily_limit_cents bigint;
CREATE TABLE IF NOT EXISTS bank_card_invites (id bigserial PRIMARY KEY, product_id bigint NOT NULL REFERENCES bank_card_products(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL DEFAULT '', invited_by text NOT NULL DEFAULT '', used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (product_id, xuid));
CREATE INDEX IF NOT EXISTS bank_card_invites_xuid ON bank_card_invites (xuid);
INSERT INTO schema_migrations (version) VALUES ('0137_bank_cards_more') ON CONFLICT DO NOTHING;
