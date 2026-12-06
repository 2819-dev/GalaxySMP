-- Network Servers can be shown on the /partner page (name and a short description), switched on from the Control Panel.
ALTER TABLE partner_servers ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE partner_servers ADD COLUMN IF NOT EXISTS listed boolean NOT NULL DEFAULT false;
INSERT INTO schema_migrations (version) VALUES ('0101_network_listing') ON CONFLICT DO NOTHING;
