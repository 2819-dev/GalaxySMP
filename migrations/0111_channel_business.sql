-- Rename the #Companies channel to #Business.
UPDATE channels SET slug = 'business', name = 'Business', topic = 'Start a company or shop, trade shares, hire a team and do business with other companies.' WHERE kind = 'companies' AND NOT EXISTS (SELECT 1 FROM channels WHERE slug = 'business');
INSERT INTO schema_migrations (version) VALUES ('0111_channel_business') ON CONFLICT DO NOTHING;
