-- Build jobs for construction companies. Each stage of an approved plan is a row in bank_contracts (held money, review, auto-pay and staff decisions are the same as for contracts).
CREATE TABLE IF NOT EXISTS build_jobs (id bigserial PRIMARY KEY, client_xuid text NOT NULL, client_name text NOT NULL DEFAULT '', client_company_id bigint REFERENCES companies(id) ON DELETE SET NULL, title text NOT NULL, description text NOT NULL DEFAULT '', budget_cents bigint NOT NULL, days integer NOT NULL DEFAULT 14, place text NOT NULL DEFAULT 'other' CHECK (place IN ('plot', 'public', 'other')), place_note text NOT NULL DEFAULT '', plot_id text, plot_label text NOT NULL DEFAULT '', dim text, x integer, y integer, z integer, images jsonb NOT NULL DEFAULT '[]', status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'building', 'done', 'ended', 'closed')), company_id bigint REFERENCES companies(id) ON DELETE SET NULL, plan_id bigint, price_cents bigint, note text NOT NULL DEFAULT '', late_told boolean NOT NULL DEFAULT false, deadline_at timestamptz, started_at timestamptz, closed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS build_jobs_status ON build_jobs (status, created_at DESC);
CREATE INDEX IF NOT EXISTS build_jobs_client ON build_jobs (client_xuid, status);
CREATE INDEX IF NOT EXISTS build_jobs_company ON build_jobs (company_id, status);
CREATE TABLE IF NOT EXISTS build_plans (id bigserial PRIMARY KEY, job_id bigint NOT NULL REFERENCES build_jobs(id) ON DELETE CASCADE, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, by_xuid text NOT NULL, by_name text NOT NULL DEFAULT '', body text NOT NULL, price_cents bigint NOT NULL, days integer NOT NULL, stages jsonb NOT NULL, images jsonb NOT NULL DEFAULT '[]', version integer NOT NULL DEFAULT 1, status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'changes', 'approved', 'declined', 'withdrawn')), note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (job_id, company_id));
CREATE INDEX IF NOT EXISTS build_plans_company ON build_plans (company_id, status);
ALTER TABLE bank_contracts ALTER COLUMN company_id DROP NOT NULL;
ALTER TABLE bank_contracts ADD COLUMN IF NOT EXISTS client_xuid text;
ALTER TABLE bank_contracts ADD COLUMN IF NOT EXISTS payee_company_id bigint;
ALTER TABLE bank_contracts ADD COLUMN IF NOT EXISTS build_job_id bigint;
ALTER TABLE bank_contracts ADD COLUMN IF NOT EXISTS stage integer;
CREATE INDEX IF NOT EXISTS bank_contracts_build ON bank_contracts (build_job_id, stage) WHERE build_job_id IS NOT NULL;
INSERT INTO schema_migrations (version) VALUES ('0175_build_jobs') ON CONFLICT DO NOTHING;
