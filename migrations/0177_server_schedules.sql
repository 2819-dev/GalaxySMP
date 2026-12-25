-- The server console's Schedules tab: things the server does by itself at set times (New York time).
CREATE TABLE IF NOT EXISTS server_schedules (id serial PRIMARY KEY, kind text NOT NULL, text text NOT NULL DEFAULT '', days int[] NOT NULL, times text[] NOT NULL, enabled boolean NOT NULL DEFAULT true, changed_at timestamptz NOT NULL DEFAULT now(), last_at timestamptz, last_result text);
INSERT INTO schema_migrations (version) VALUES ('0177_server_schedules') ON CONFLICT DO NOTHING;
