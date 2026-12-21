-- Places on the server map: landmarks (staff), business pins (founders) and player places.
-- Also in src/lib/autoschema.js ("0140_map_places").
CREATE TABLE IF NOT EXISTS map_places (id bigserial PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('landmark', 'business', 'place')), name text NOT NULL, about text NOT NULL DEFAULT '', x integer NOT NULL, z integer NOT NULL, user_id bigint REFERENCES users(id) ON DELETE SET NULL, maker_name text NOT NULL DEFAULT '', company_id bigint REFERENCES companies(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz, removed_by bigint);
CREATE INDEX IF NOT EXISTS map_places_live ON map_places (kind) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS map_places_user ON map_places (user_id) WHERE removed_at IS NULL;
INSERT INTO schema_migrations (version) VALUES ('0140_map_places') ON CONFLICT DO NOTHING;
