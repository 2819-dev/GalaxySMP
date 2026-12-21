-- The logo maker: finished logos (with their recipe) and sign pictures. A company's logo is /api/biz/logos/<key>.
CREATE TABLE IF NOT EXISTS biz_designs (id bigserial PRIMARY KEY, key text NOT NULL UNIQUE, user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE, company_id bigint REFERENCES companies(id) ON DELETE SET NULL, kind text NOT NULL DEFAULT 'logo', name text NOT NULL DEFAULT '', spec jsonb, w integer NOT NULL, h integer NOT NULL, data bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS biz_designs_user ON biz_designs (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS biz_designs_company ON biz_designs (company_id) WHERE company_id IS NOT NULL;
INSERT INTO schema_migrations (version) VALUES ('0153_biz_designs') ON CONFLICT DO NOTHING;
