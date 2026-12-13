-- Stock market (Marketplace > Stocks): companies are a cash pool plus shares; holdings; trade log.
CREATE TABLE IF NOT EXISTS companies (
       id bigserial PRIMARY KEY, owner_xuid text NOT NULL, owner_user_id bigint REFERENCES users(id) ON DELETE SET NULL, owner_name text NOT NULL,
       name text NOT NULL, ticker text NOT NULL UNIQUE, kind text NOT NULL DEFAULT 'company' CHECK (kind IN ('company', 'shop')),
       description text NOT NULL DEFAULT '', shares_total integer NOT NULL DEFAULT 1000, pool_shares integer NOT NULL, reserve_cents bigint NOT NULL,
       status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'delisted')), last_dividend_at timestamptz,
       created_at timestamptz NOT NULL DEFAULT now(), delisted_at timestamptz);
CREATE INDEX IF NOT EXISTS companies_owner_idx ON companies (owner_xuid);
CREATE TABLE IF NOT EXISTS stock_holdings (
       company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL DEFAULT '',
       shares integer NOT NULL CHECK (shares >= 0), cost_cents bigint NOT NULL DEFAULT 0, PRIMARY KEY (company_id, xuid));
CREATE INDEX IF NOT EXISTS stock_holdings_xuid_idx ON stock_holdings (xuid);
CREATE TABLE IF NOT EXISTS stock_trades (
       id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL DEFAULT '',
       side text NOT NULL CHECK (side IN ('found', 'buy', 'sell', 'dividend', 'delist')), shares integer NOT NULL DEFAULT 0, cents bigint NOT NULL DEFAULT 0,
       price_after numeric(16, 4) NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS stock_trades_company_idx ON stock_trades (company_id, id DESC);
CREATE INDEX IF NOT EXISTS stock_trades_xuid_idx ON stock_trades (xuid, id DESC);
INSERT INTO schema_migrations (version) VALUES ('0102_stock_market') ON CONFLICT DO NOTHING;
