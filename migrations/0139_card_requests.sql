-- Players ask a bank for an invite-only card, with a short back-and-forth (the bank's side always shows as the bank).
-- Players ask a bank for an invite-only card; the bank approves (an invite) or declines.
-- Also in src/lib/autoschema.js ("0139_card_requests").
CREATE TABLE IF NOT EXISTS bank_card_requests (id bigserial PRIMARY KEY, product_id bigint NOT NULL REFERENCES bank_card_products(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')), decided_by text, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (product_id, xuid));
CREATE TABLE IF NOT EXISTS bank_card_request_msgs (id bigserial PRIMARY KEY, request_id bigint NOT NULL REFERENCES bank_card_requests(id) ON DELETE CASCADE, from_bank boolean NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS bank_card_request_msgs_req ON bank_card_request_msgs (request_id);
CREATE INDEX IF NOT EXISTS bank_card_requests_open ON bank_card_requests (product_id) WHERE status = 'pending';
INSERT INTO schema_migrations (version) VALUES ('0139_card_requests') ON CONFLICT DO NOTHING;
