-- Mall buildings and levels, malls by industry, license renewals that wait for approval (same as src/lib/autoschema.js).
CREATE TABLE IF NOT EXISTS biz_mall_buildings (id bigserial PRIMARY KEY, mall_id bigint NOT NULL REFERENCES biz_malls(company_id) ON DELETE CASCADE, name text NOT NULL, levels integer NOT NULL DEFAULT 1, basements integer NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS biz_mall_buildings_name_idx ON biz_mall_buildings (mall_id, lower(name));
ALTER TABLE biz_mall_units ADD COLUMN IF NOT EXISTS building_id bigint REFERENCES biz_mall_buildings(id);
INSERT INTO biz_mall_buildings (mall_id, name, levels) SELECT m.company_id, v.name, v.levels FROM biz_malls m JOIN companies c ON c.id = m.company_id AND c.name = 'Galaxy Mall' CROSS JOIN (VALUES ('B1', 3), ('B2', 5)) v(name, levels) ON CONFLICT DO NOTHING;
UPDATE companies SET industry = 'mall' WHERE id IN (SELECT company_id FROM biz_malls);
ALTER TABLE biz_licenses ADD COLUMN IF NOT EXISTS renew_fee_cents bigint;
ALTER TABLE biz_licenses ADD COLUMN IF NOT EXISTS renew_at timestamptz;
UPDATE biz_licenses SET status = 'pending', note = 'Open before Mall licenses started', decided_by = '', decided_at = NULL, expires_at = NULL WHERE kind = 'mall' AND status = 'active' AND decided_by = 'GalaxySMP';
INSERT INTO schema_migrations (version) VALUES ('0157_mall_buildings') ON CONFLICT DO NOTHING;
