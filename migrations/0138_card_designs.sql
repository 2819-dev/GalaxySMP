-- Card designer: a player's own design for a card, and a bank's default design for a card type.
-- Also in src/lib/autoschema.js ("0138_card_designs").
ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS design jsonb;
ALTER TABLE bank_card_products ADD COLUMN IF NOT EXISTS design jsonb;
INSERT INTO schema_migrations (version) VALUES ('0138_card_designs') ON CONFLICT DO NOTHING;
