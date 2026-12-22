-- Page Finance : charges saisies à la main (production, transport, emballage, ads HT, autre).
-- amount = toujours en MAD. usd + rate : montant d'origine si saisi en dollars. article_ids : JSON des articles concernés, NULL = tous.
CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, category TEXT NOT NULL,
  amount REAL NOT NULL, usd REAL, rate REAL, article_ids TEXT, date TEXT NOT NULL, note TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_expenses_brand_date ON expenses (brand_id, date);
