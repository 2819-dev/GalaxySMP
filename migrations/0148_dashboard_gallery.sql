-- Website dashboard, gallery and notifications center (2026-12-21).
-- Camera photos from in-game phones are marked so the Gallery can put them in their own album.
ALTER TABLE message_images ADD COLUMN IF NOT EXISTS source text;
CREATE INDEX IF NOT EXISTS messages_image_idx ON messages (id DESC) WHERE image_id IS NOT NULL AND deleted_at IS NULL;
INSERT INTO schema_migrations (version) VALUES ('0148_dashboard_gallery') ON CONFLICT DO NOTHING;
