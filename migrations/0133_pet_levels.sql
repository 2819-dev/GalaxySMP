-- Pet levels (GalaxyLink 2.130.0): each tamed pet's level, shown under My Pets on profiles.
ALTER TABLE game_pets ADD COLUMN IF NOT EXISTS level int NOT NULL DEFAULT 1;
INSERT INTO schema_migrations (version) VALUES ('0133_pet_levels') ON CONFLICT DO NOTHING;
