-- Galaxy ID: one-time codes that carry a galaxymc.us sign-in over to the Galaxy Business app.
CREATE TABLE IF NOT EXISTS id_codes (code_hash text PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL);
