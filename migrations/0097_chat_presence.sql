-- "Steve joined the game" lines in #Chat (messages with kind = 'presence'): a small index for their clean-up.
CREATE INDEX IF NOT EXISTS messages_presence_idx ON messages (created_at) WHERE kind = 'presence';
INSERT INTO schema_migrations (version) VALUES ('0097_chat_presence') ON CONFLICT DO NOTHING;
