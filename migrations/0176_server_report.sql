-- The private server report (one row): what the server console's helper says, for checking on the server. Written every 5 minutes.
CREATE TABLE IF NOT EXISTS server_report (id integer PRIMARY KEY CHECK (id = 1), at timestamptz NOT NULL DEFAULT now(), report jsonb NOT NULL);
INSERT INTO schema_migrations (version) VALUES ('0176_server_report') ON CONFLICT DO NOTHING;
