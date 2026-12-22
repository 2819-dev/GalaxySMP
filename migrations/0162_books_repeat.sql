-- Galaxy Business Books: an expense or income entry can repeat every month (the cron logs the next one on the same day next month).
ALTER TABLE biz_expenses ADD COLUMN IF NOT EXISTS repeat_monthly boolean NOT NULL DEFAULT false;
INSERT INTO schema_migrations (version) VALUES ('0162_books_repeat') ON CONFLICT DO NOTHING;
