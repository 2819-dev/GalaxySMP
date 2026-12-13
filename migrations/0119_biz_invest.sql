-- Galaxy Business investor tools: share splits, buybacks, dividend policy, shareholder votes.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS share_scale integer NOT NULL DEFAULT 1;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS last_split_at timestamptz;
CREATE TABLE IF NOT EXISTS stock_splits (id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, factor integer NOT NULL, scale_after integer NOT NULL, shares_before integer NOT NULL, shares_after integer NOT NULL, price_before numeric(16, 4) NOT NULL, price_after numeric(16, 4) NOT NULL, created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS stock_splits_company_idx ON stock_splits (company_id, id DESC);
CREATE TABLE IF NOT EXISTS stock_buybacks (id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, shares integer NOT NULL, cents bigint NOT NULL, price_before numeric(16, 4) NOT NULL DEFAULT 0, price_after numeric(16, 4) NOT NULL DEFAULT 0, created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS stock_buybacks_company_idx ON stock_buybacks (company_id, created_at DESC);
CREATE TABLE IF NOT EXISTS dividend_policy (company_id bigint PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE, per_cents integer NOT NULL, every_days integer NOT NULL DEFAULT 7, enabled boolean NOT NULL DEFAULT true, next_run_at timestamptz NOT NULL DEFAULT now(), last_run_at timestamptz, last_result text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS dividend_policy_due_idx ON dividend_policy (next_run_at) WHERE enabled;
CREATE TABLE IF NOT EXISTS biz_proposals (id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, title text NOT NULL, description text NOT NULL DEFAULT '', options jsonb NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')), slot smallint NOT NULL DEFAULT 1, created_by text NOT NULL, created_by_name text NOT NULL DEFAULT '', opened_at timestamptz NOT NULL DEFAULT now(), closes_at timestamptz NOT NULL, closed_at timestamptz, winner integer, outcome text NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS biz_proposals_company_idx ON biz_proposals (company_id, id DESC);
CREATE INDEX IF NOT EXISTS biz_proposals_open_idx ON biz_proposals (closes_at) WHERE status = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS biz_proposals_slot_uq ON biz_proposals (company_id, slot) WHERE status = 'open';
CREATE TABLE IF NOT EXISTS proposal_snapshot (proposal_id bigint NOT NULL REFERENCES biz_proposals(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL DEFAULT '', shares integer NOT NULL CHECK (shares > 0), PRIMARY KEY (proposal_id, xuid));
CREATE TABLE IF NOT EXISTS proposal_votes (proposal_id bigint NOT NULL REFERENCES biz_proposals(id) ON DELETE CASCADE, xuid text NOT NULL, choice integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (proposal_id, xuid));
INSERT INTO schema_migrations (version) VALUES ('0119_biz_invest') ON CONFLICT DO NOTHING;
