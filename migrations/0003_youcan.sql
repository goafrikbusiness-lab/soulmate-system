-- Intégration YouCan : tokens OAuth chiffrés + lien commande ↔ commande YouCan + file des statuts à renvoyer.
ALTER TABLE brands ADD COLUMN youcan_access_enc TEXT;
ALTER TABLE brands ADD COLUMN youcan_refresh_enc TEXT;
ALTER TABLE brands ADD COLUMN youcan_expires_at TEXT;
ALTER TABLE brands ADD COLUMN youcan_connected_at TEXT;
ALTER TABLE orders ADD COLUMN youcan_order_id TEXT;
CREATE TABLE youcan_updates (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, youcan_order_id TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL,
  tracking TEXT, attempts INTEGER DEFAULT 0, last_error TEXT, done_at TEXT, created_at TEXT DEFAULT (datetime('now')), UNIQUE (youcan_order_id, kind, value));
CREATE INDEX idx_youcan_updates_pending ON youcan_updates (done_at, id);
