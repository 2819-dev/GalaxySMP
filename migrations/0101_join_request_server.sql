-- Join requests can be for another GalaxySMP network server (bvs.galaxymc.us = Brighter Visuals Experience).
ALTER TABLE join_requests ADD COLUMN IF NOT EXISTS server text NOT NULL DEFAULT 'main';
INSERT INTO schema_migrations (version) VALUES ('0101_join_request_server') ON CONFLICT DO NOTHING;
