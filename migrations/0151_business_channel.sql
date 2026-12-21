-- #Business is now the Galaxy Business network (Feed, People, Jobs, Companies, Market).
UPDATE channels SET topic = 'The GalaxySMP professional network: posts, people, jobs, companies and the stock market.' WHERE slug = 'business' AND kind = 'companies';
INSERT INTO schema_migrations (version) VALUES ('0151_business_channel') ON CONFLICT DO NOTHING;
