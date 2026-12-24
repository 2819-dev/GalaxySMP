-- First Steps, the guided start in game (newplayer.py): {done: [step ids], total, finished}, null when never started.
ALTER TABLE players ADD COLUMN IF NOT EXISTS first_steps jsonb;
INSERT INTO schema_migrations (version) VALUES ('0174_first_steps') ON CONFLICT DO NOTHING;
