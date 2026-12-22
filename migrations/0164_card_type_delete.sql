-- A bank can delete a card type for everyone (src/routes/banks.js deleteProduct).
ALTER TABLE bank_card_products ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
