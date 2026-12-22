-- Galaxy Business Store > Customers: a coupon can be for one customer only (a thank-you coupon sent from the customer list).
ALTER TABLE biz_coupons ADD COLUMN IF NOT EXISTS for_xuid text;
CREATE INDEX IF NOT EXISTS biz_sales_buyer_co ON biz_sales (company_id, buyer_xuid);
INSERT INTO schema_migrations (version) VALUES ('0163_customer_coupons') ON CONFLICT DO NOTHING;
