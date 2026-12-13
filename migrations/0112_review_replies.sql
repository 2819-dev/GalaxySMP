-- Companies can reply to customer reviews.
ALTER TABLE company_reviews ADD COLUMN IF NOT EXISTS reply text NOT NULL DEFAULT '';
INSERT INTO schema_migrations (version) VALUES ('0112_review_replies') ON CONFLICT DO NOTHING;
