-- Stocks move out of the Marketplace into their own #Companies channel in the Market category.
ALTER TABLE channels DROP CONSTRAINT IF EXISTS channels_kind_check;
ALTER TABLE channels ADD CONSTRAINT channels_kind_check CHECK (kind IN ('text', 'info', 'events', 'auction', 'suggestions', 'voice', 'support', 'news', 'polls', 'builds', 'team', 'timeline', 'applications', 'stafflogs', 'reports', 'shifts', 'jobs', 'streams', 'marketplace', 'companies'));
INSERT INTO channels (category_id, slug, name, topic, position, min_post_power, kind) SELECT (SELECT id FROM categories WHERE name = 'Market'), 'companies', 'Companies', 'Start a company or shop, buy shares and grow your money.', 1, 100, 'companies' WHERE EXISTS (SELECT 1 FROM categories WHERE name = 'Market') ON CONFLICT (slug) DO NOTHING;
INSERT INTO schema_migrations (version) VALUES ('0107_companies_channel') ON CONFLICT DO NOTHING;
