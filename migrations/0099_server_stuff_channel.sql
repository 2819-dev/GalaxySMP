-- TEMPORARY #Server Stuff channel (Information, right under #Announcements): the team posts news about the server and its status here
-- (restarts, maintenance, fixes). Staff post, everyone reads and reacts.
-- To take it away later (messages are kept): UPDATE channels SET hidden = true WHERE slug = 'server-stuff';
UPDATE channels SET position = position + 1
 WHERE category_id = (SELECT category_id FROM channels WHERE slug = 'announcements') AND position >= 2
   AND NOT EXISTS (SELECT 1 FROM channels WHERE slug = 'server-stuff');
INSERT INTO channels (category_id, slug, name, topic, position, min_post_power, kind)
SELECT category_id, 'server-stuff', 'Server Stuff', 'News about the server and its status: restarts, maintenance and fixes. Only the GalaxySMP team posts here.', 2, 100, 'text'
  FROM channels WHERE slug = 'announcements'
ON CONFLICT (slug) DO NOTHING;
INSERT INTO schema_migrations (version) VALUES ('0099_server_stuff_channel') ON CONFLICT DO NOTHING;
