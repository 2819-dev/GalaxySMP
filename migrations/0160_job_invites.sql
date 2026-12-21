-- Galaxy Business: Founders and Co-Founders can invite a person to apply for an open job (once per job and person)
CREATE TABLE IF NOT EXISTS biz_job_invites (job_id bigint NOT NULL, xuid text NOT NULL, invited_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (job_id, xuid));
CREATE INDEX IF NOT EXISTS biz_job_invites_by ON biz_job_invites (invited_by, created_at);
INSERT INTO schema_migrations (version) VALUES ('0160_job_invites') ON CONFLICT DO NOTHING;
