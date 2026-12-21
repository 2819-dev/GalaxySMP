-- The Street Sign isn't for sale: correct the update post that said so.
UPDATE news_posts SET body = replace(replace(body, ' Buy them for $150 with **/street**; they can''t be crafted.', ' Only admins can get them; they can''t be bought or crafted.'), 'GalaxyLink 2.162.0', 'GalaxyLink 2.163.0') WHERE title = 'Streets, addresses and GPS' AND tag = 'release';
INSERT INTO schema_migrations (version) VALUES ('0155_street_sign_note') ON CONFLICT DO NOTHING;
