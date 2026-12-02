-- Control Panel > Moderation > Plot photos: stop a player adding plot photos for a while (until = when they can add them again).
CREATE TABLE IF NOT EXISTS plot_photo_blocks (
  xuid        text PRIMARY KEY,
  until       timestamptz NOT NULL,
  reason      text NOT NULL DEFAULT '',
  by_user     bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO schema_migrations (version) VALUES ('0098_plot_photo_blocks') ON CONFLICT DO NOTHING;
