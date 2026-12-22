-- Page Finance : charges saisies à la main (production, transport, ads HT, autre).
CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, category TEXT NOT NULL,
  amount REAL NOT NULL, date TEXT NOT NULL, note TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_expenses_brand_date ON expenses (brand_id, date);
