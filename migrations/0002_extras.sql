ALTER TABLE orders ADD COLUMN last_sync_at TEXT;
ALTER TABLE orders ADD COLUMN ozon_history_json TEXT;
ALTER TABLE orders ADD COLUMN lead_id INTEGER;
ALTER TABLE website_leads ADD COLUMN raw_json TEXT;
