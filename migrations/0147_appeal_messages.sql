-- Ban appeals become a conversation: the player can add details while the appeal is open,
-- and staff can ask a question before they decide. (Also applied by src/lib/autoschema.js.)
CREATE TABLE IF NOT EXISTS appeal_messages (
  id          bigserial PRIMARY KEY,
  appeal_id   bigint NOT NULL REFERENCES appeals(id) ON DELETE CASCADE,
  from_staff  boolean NOT NULL DEFAULT false,
  author_id   bigint REFERENCES users(id) ON DELETE SET NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appeal_messages_appeal_idx ON appeal_messages (appeal_id, id);
ALTER TABLE appeals ADD COLUMN IF NOT EXISTS staff_unread boolean NOT NULL DEFAULT false;
INSERT INTO schema_migrations (version) VALUES ('0147_appeal_messages') ON CONFLICT DO NOTHING;
