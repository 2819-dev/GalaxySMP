-- Company business tools: profile, products, news, job board and applications.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS emoji text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS tagline text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS company_products (id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, name text NOT NULL, price_cents bigint NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS company_products_idx ON company_products (company_id);
CREATE TABLE IF NOT EXISTS company_news (id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, author text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS company_news_idx ON company_news (company_id, id DESC);
CREATE TABLE IF NOT EXISTS company_jobs (id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, title text NOT NULL, wage_cents bigint NOT NULL DEFAULT 0, description text NOT NULL DEFAULT '', open boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS company_applications (id bigserial PRIMARY KEY, job_id bigint NOT NULL REFERENCES company_jobs(id) ON DELETE CASCADE, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL, message text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (job_id, xuid));
INSERT INTO schema_migrations (version) VALUES ('0109_company_business') ON CONFLICT DO NOTHING;
