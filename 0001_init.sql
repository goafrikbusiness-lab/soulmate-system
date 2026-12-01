CREATE TABLE brands (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT DEFAULT '#0B6B5D', logo_url TEXT,
  ozon_customer_id TEXT, ozon_api_key_enc TEXT, ozon_api_url TEXT DEFAULT 'https://api.ozonexpress.ma', ozon_mode TEXT DEFAULT 'live',
  default_delivery_fee REAL DEFAULT 0, default_return_fee REAL DEFAULT 0, low_stock_days INTEGER DEFAULT 7, stuck_days INTEGER DEFAULT 5,
  order_moves_stock INTEGER DEFAULT 1, commission_pct REAL DEFAULT 0, below_min_commission REAL DEFAULT 0, tl_bonus REAL DEFAULT 0,
  youcan_store_url TEXT, youcan_token_enc TEXT, webhook_token TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT UNIQUE, role TEXT NOT NULL CHECK (role IN ('owner','admin','office','agent')),
  brand_ids TEXT DEFAULT '[]', is_active INTEGER DEFAULT 1, team_lead_id INTEGER, weekly_objective INTEGER, weekly_salary REAL DEFAULT 0, pages TEXT, password_hash TEXT NOT NULL);
CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, code TEXT NOT NULL, style TEXT, style_category TEXT, colour TEXT,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0), unit_cost REAL DEFAULT 0, selling_price REAL DEFAULT 0, min_price REAL DEFAULT 0, coupon_price REAL,
  commission_override REAL, archived_at TEXT, UNIQUE (brand_id, code));
CREATE TABLE combos (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, items_json TEXT NOT NULL, price REAL NOT NULL);
CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, tracking_code TEXT UNIQUE, source TEXT DEFAULT 'order_form', agent_id INTEGER,
  order_date TEXT NOT NULL, customer_name TEXT, phone TEXT, city TEXT, city_id TEXT, address TEXT, note TEXT, items_json TEXT NOT NULL, is_exchange INTEGER DEFAULT 0, open_parcel INTEGER DEFAULT 1,
  cod_amount REAL, amount_paid REAL, delivery_fee REAL, return_fee REAL, commission_amount REAL DEFAULT 0, team_lead_bonus REAL DEFAULT 0,
  price_reason TEXT, price_approved INTEGER DEFAULT 1,
  status TEXT DEFAULT 'waiting_pickup', ozon_status_raw TEXT, status_changed_at TEXT, pickup_date TEXT, delivery_date TEXT, returned_at TEXT,
  stock_deducted INTEGER DEFAULT 0, return_received_at TEXT, delivery_man TEXT, delivery_phone TEXT, form_nonce TEXT UNIQUE, delivery_note_ref TEXT,
  deleted_at TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX idx_orders_brand_date ON orders (brand_id, order_date); CREATE INDEX idx_orders_status ON orders (status);
CREATE TABLE stock_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, article_id INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('out_order','in_return','in_restock','adjustment')), quantity_delta INTEGER NOT NULL, balance_after INTEGER NOT NULL,
  order_id INTEGER, note TEXT, created_by INTEGER, movement_date TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX idx_mov_article ON stock_movements (article_id, movement_date);
CREATE TABLE website_leads (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, external_id TEXT, customer_name TEXT, phone TEXT, city TEXT, address TEXT,
  products_json TEXT, price REAL, status TEXT DEFAULT 'new', agent_id INTEGER, attempts INTEGER DEFAULT 0, callback_at TEXT, order_id INTEGER, needs_product INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), UNIQUE (brand_id, external_id));
CREATE TABLE lead_activities (id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id INTEGER NOT NULL, user_id INTEGER, action TEXT, from_status TEXT, to_status TEXT, note TEXT, at TEXT DEFAULT (datetime('now')));
CREATE TABLE delivery_notes (ref TEXT PRIMARY KEY, brand_id INTEGER NOT NULL, tracking_codes TEXT NOT NULL, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')), status TEXT DEFAULT 'closed');
CREATE TABLE reclamations (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, kind TEXT, new_values TEXT, state TEXT DEFAULT 'waiting', attempts INTEGER DEFAULT 0, ozon_claim_id TEXT, thread TEXT DEFAULT '[]', created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE daily_reports (brand_id INTEGER, agent_id INTEGER, date TEXT, ad_spend REAL DEFAULT 0, notes TEXT, PRIMARY KEY (brand_id, agent_id, date));
CREATE TABLE weekly_reports (week_start TEXT, agent_id INTEGER, brand_id INTEGER, data_json TEXT NOT NULL, frozen_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (week_start, agent_id, brand_id));
CREATE TABLE team_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, brand_id INTEGER, amount REAL, date TEXT, method TEXT, reference TEXT, note TEXT);
CREATE TABLE fixed_costs (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER, category TEXT, description TEXT, amount REAL, month TEXT);
CREATE TABLE virements (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER, uploaded_at TEXT DEFAULT (datetime('now')), total_paid REAL);
CREATE TABLE virement_lines (id INTEGER PRIMARY KEY AUTOINCREMENT, virement_id INTEGER, tracking_code TEXT, crbt REAL, fees REAL, net REAL, order_id INTEGER);
CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT);
