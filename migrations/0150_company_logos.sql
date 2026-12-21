-- Company logos (a picture path) shown in Galaxy Business instead of the emoji. Hillel's bank and card network companies get theirs.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS logo text NOT NULL DEFAULT '';
UPDATE companies SET logo = '/img/networks/galaxy-bank.svg' WHERE name = 'Galaxy Bank' AND logo = '';
UPDATE companies SET logo = '/img/networks/space-express.svg' WHERE name = 'Space Express' AND logo = '';
UPDATE companies SET logo = '/img/networks/pm-bank.svg' WHERE name = 'PM Bank' AND logo = '';
UPDATE companies SET logo = '/img/networks/maple-international.svg' WHERE name = 'Maple International' AND logo = '';
UPDATE companies SET logo = '/img/networks/paymaster.svg' WHERE name = 'Paymaster' AND logo = '';
INSERT INTO schema_migrations (version) VALUES ('0150_company_logos') ON CONFLICT DO NOTHING;
