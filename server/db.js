import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIDEO_PACKAGES } from './packages-seed.js';
import { hashPassword, generateCode } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(__dirname, '..', 'boss_bundle.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      whatsapp TEXT DEFAULT '',
      business_name TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      store_access INTEGER NOT NULL DEFAULT 0,
      api_access INTEGER NOT NULL DEFAULT 0,
      wallet_balance REAL NOT NULL DEFAULT 0.0,
      referral_code TEXT UNIQUE NOT NULL,
      referred_by_user_id INTEGER,
      api_key TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      network TEXT NOT NULL,
      volume_gb INTEGER NOT NULL,
      label TEXT NOT NULL,
      supplier_cost REAL NOT NULL DEFAULT 0,
      base_price REAL NOT NULL,
      non_agent_price REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id INTEGER UNIQUE NOT NULL,
      store_name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      buy_code TEXT UNIQUE NOT NULL,
      tagline TEXT DEFAULT 'Fast Delivery',
      custom_domain TEXT DEFAULT '',
      support_whatsapp TEXT DEFAULT '',
      whatsapp_community_link TEXT DEFAULT '',
      logo_url TEXT DEFAULT '',
      announcement TEXT DEFAULT '',
      accent_color TEXT DEFAULT '#4f46e5',
      status TEXT NOT NULL DEFAULT 'active',
      admin_approved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS store_packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL,
      package_id INTEGER NOT NULL,
      sale_price REAL NOT NULL,
      sub_agent_price REAL,
      active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(store_id, package_id),
      FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
      FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT UNIQUE NOT NULL,
      user_id INTEGER,
      buyer_email TEXT DEFAULT '',
      store_id INTEGER,
      agent_id INTEGER,
      package_id INTEGER NOT NULL,
      network TEXT NOT NULL,
      package_label TEXT NOT NULL,
      volume_gb INTEGER NOT NULL,
      beneficiary_phone TEXT NOT NULL,
      supplier_cost REAL NOT NULL DEFAULT 0,
      base_price REAL NOT NULL,
      sale_price REAL NOT NULL,
      agent_profit REAL NOT NULL DEFAULT 0,
      platform_profit REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL,
      payment_reference TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      fulfillment_source TEXT DEFAULT 'sandbox',
      fulfillment_response TEXT DEFAULT '',
      customer_notice TEXT DEFAULT '',
      supplier_dispatched_at TEXT DEFAULT '',
      retry_count INTEGER NOT NULL DEFAULT 0,
      last_retry_at TEXT DEFAULT '',
      next_retry_at TEXT DEFAULT '',
      refunded INTEGER NOT NULL DEFAULT 0,
      refund_method TEXT DEFAULT '',
      refund_reference TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      order_code TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      recipient_email TEXT DEFAULT '',
      recipient_phone TEXT DEFAULT '',
      event_type TEXT NOT NULL,
      channel TEXT NOT NULL,
      subject TEXT DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      provider TEXT DEFAULT '',
      provider_response TEXT DEFAULT '',
      order_code TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_referral_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      created_by_user_id INTEGER NOT NULL,
      note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      used_by_user_id INTEGER,
      used_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS afa_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT UNIQUE NOT NULL,
      transaction_code TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      id_number TEXT NOT NULL,
      dob TEXT NOT NULL,
      location TEXT NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      source TEXT NOT NULL,
      amount REAL NOT NULL,
      balance_before REAL NOT NULL,
      balance_after REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      order_code TEXT DEFAULT '',
      reference TEXT DEFAULT '',
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_number TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      order_code TEXT DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      admin_reply TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Resolving',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS role_upgrade_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      business_name TEXT NOT NULL,
      requested_store_name TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      reviewed_by INTEGER,
      admin_note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS withdrawals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id INTEGER NOT NULL,
      withdrawal_type TEXT NOT NULL,
      momo_network TEXT DEFAULT '',
      momo_number TEXT DEFAULT '',
      momo_name TEXT DEFAULT '',
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      admin_note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payment_gateways (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'sandbox',
      config_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS supplier_apis (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      base_url TEXT NOT NULL DEFAULT '',
      auth_type TEXT NOT NULL DEFAULT 'bearer',
      auth_header_name TEXT DEFAULT 'Authorization',
      api_key TEXT DEFAULT '',
      api_secret TEXT DEFAULT '',
      endpoint_path TEXT DEFAULT '/orders',
      test_endpoint_path TEXT DEFAULT '',
      balance_endpoint_path TEXT DEFAULT '',
      http_method TEXT DEFAULT 'POST',
      payload_template TEXT DEFAULT '{"network":"{{network_code}}","volume":"{{volume_gb}}","phone":"{{phone}}","reference":"{{reference}}"}',
      network_map_json TEXT DEFAULT '{"AT - iShare":"ishare","TELECEL":"telecel","MTN":"mtn","AT - BigTime":"bigtime"}',
      last_test_status TEXT DEFAULT '',
      last_test_at TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      provider TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      status_code INTEGER DEFAULT 200,
      success INTEGER NOT NULL DEFAULT 1,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_intents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT UNIQUE NOT NULL,
      purpose TEXT NOT NULL,
      user_id INTEGER,
      provider TEXT NOT NULL,
      amount REAL NOT NULL,
      metadata_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );
  `);

  // Safe column migrations for existing databases
  const pkgCols = db.prepare("PRAGMA table_info(packages)").all().map((c) => c.name);
  if (!pkgCols.includes('supplier_cost')) {
    db.exec('ALTER TABLE packages ADD COLUMN supplier_cost REAL NOT NULL DEFAULT 0;');
    db.exec('UPDATE packages SET supplier_cost = ROUND(base_price * 0.92, 2) WHERE supplier_cost = 0;');
  }
  const ordCols = db.prepare("PRAGMA table_info(orders)").all().map((c) => c.name);
  if (!ordCols.includes('supplier_cost')) {
    db.exec('ALTER TABLE orders ADD COLUMN supplier_cost REAL NOT NULL DEFAULT 0;');
  }
  if (!ordCols.includes('platform_profit')) {
    db.exec('ALTER TABLE orders ADD COLUMN platform_profit REAL NOT NULL DEFAULT 0;');
  }
  if (!ordCols.includes('supplier_dispatched_at')) {
    db.exec("ALTER TABLE orders ADD COLUMN supplier_dispatched_at TEXT DEFAULT '';");
  }
  if (!ordCols.includes('refunded')) {
    db.exec('ALTER TABLE orders ADD COLUMN refunded INTEGER NOT NULL DEFAULT 0;');
  }
  if (!ordCols.includes('customer_notice')) {
    db.exec("ALTER TABLE orders ADD COLUMN customer_notice TEXT DEFAULT '';");
  }
  if (!ordCols.includes('retry_count')) {
    db.exec('ALTER TABLE orders ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;');
  }
  if (!ordCols.includes('last_retry_at')) {
    db.exec("ALTER TABLE orders ADD COLUMN last_retry_at TEXT DEFAULT '';");
  }
  if (!ordCols.includes('next_retry_at')) {
    db.exec("ALTER TABLE orders ADD COLUMN next_retry_at TEXT DEFAULT '';");
  }
  if (!ordCols.includes('refund_method')) {
    db.exec("ALTER TABLE orders ADD COLUMN refund_method TEXT DEFAULT '';");
  }
  if (!ordCols.includes('refund_reference')) {
    db.exec("ALTER TABLE orders ADD COLUMN refund_reference TEXT DEFAULT '';");
  }
  const storeCols = db.prepare("PRAGMA table_info(stores)").all().map((c) => c.name);
  if (!storeCols.includes('custom_domain')) db.exec("ALTER TABLE stores ADD COLUMN custom_domain TEXT DEFAULT '';");
  if (!storeCols.includes('whatsapp_community_link')) db.exec("ALTER TABLE stores ADD COLUMN whatsapp_community_link TEXT DEFAULT '';");
  if (!storeCols.includes('logo_url')) db.exec("ALTER TABLE stores ADD COLUMN logo_url TEXT DEFAULT '';");
  if (!storeCols.includes('announcement')) db.exec("ALTER TABLE stores ADD COLUMN announcement TEXT DEFAULT '';");

  const spCols = db.prepare("PRAGMA table_info(store_packages)").all().map((c) => c.name);
  if (!spCols.includes('sub_agent_price')) db.exec("ALTER TABLE store_packages ADD COLUMN sub_agent_price REAL;");

  const supCols = db.prepare("PRAGMA table_info(supplier_apis)").all().map((c) => c.name);
  if (!supCols.includes('test_endpoint_path')) db.exec("ALTER TABLE supplier_apis ADD COLUMN test_endpoint_path TEXT DEFAULT '';");
  if (!supCols.includes('balance_endpoint_path')) db.exec("ALTER TABLE supplier_apis ADD COLUMN balance_endpoint_path TEXT DEFAULT '';");

  const piCols = db.prepare("PRAGMA table_info(payment_intents)").all().map((c) => c.name);
  if (!piCols.includes('webhook_verified')) db.exec('ALTER TABLE payment_intents ADD COLUMN webhook_verified INTEGER NOT NULL DEFAULT 0;');
  if (!piCols.includes('server_verified')) db.exec('ALTER TABLE payment_intents ADD COLUMN server_verified INTEGER NOT NULL DEFAULT 0;');
  if (!piCols.includes('verified_amount')) db.exec('ALTER TABLE payment_intents ADD COLUMN verified_amount REAL NOT NULL DEFAULT 0;');
  if (!piCols.includes('paystack_status')) db.exec("ALTER TABLE payment_intents ADD COLUMN paystack_status TEXT DEFAULT '';");
  if (!piCols.includes('failure_reason')) db.exec("ALTER TABLE payment_intents ADD COLUMN failure_reason TEXT DEFAULT '';");
  if (!piCols.includes('verified_at')) db.exec("ALTER TABLE payment_intents ADD COLUMN verified_at TEXT DEFAULT '';");
  if (!piCols.includes('result_json')) db.exec("ALTER TABLE payment_intents ADD COLUMN result_json TEXT DEFAULT '{}';");

  // Auto-upgrade legacy placeholder "Primary Telecom Supplier API" (example-supplier.com) to OrderMart GH v1
  db.prepare(
    `UPDATE supplier_apis
     SET name = 'OrderMart GH',
         base_url = 'https://ordermartgh.com/api/v1',
         auth_type = 'x-api-key',
         endpoint_path = '/orders',
         test_endpoint_path = '/bundles',
         balance_endpoint_path = '/balance',
         payload_template = '{"phone_number":"{{phone}}","bundle":"{{bundle_code}}","reference":"{{reference}}"}',
         network_map_json = '{"MTN":"MTN","TELECEL":"TELECEL","AT - iShare":"AT","AT - BigTime":"ATBT"}'
     WHERE LOWER(base_url) LIKE '%example-supplier.com%'
        OR LOWER(name) = 'primary telecom supplier api'`
  ).run();

  // Auto-upgrade legacy OrderMart supplier configs from broken /bundle/purchase (404) to OrderMart v1 /orders
  db.prepare(
    `UPDATE supplier_apis
     SET endpoint_path = '/orders'
     WHERE LOWER(base_url) LIKE '%ordermartgh.com%'
       AND LOWER(TRIM(endpoint_path)) IN ('', '/bundle/purchase', '/api/v1/bundle/purchase')`
  ).run();
  db.prepare(
    `UPDATE supplier_apis
     SET test_endpoint_path = '/bundles'
     WHERE LOWER(base_url) LIKE '%ordermartgh.com%'
       AND TRIM(COALESCE(test_endpoint_path, '')) = ''`
  ).run();
  db.prepare(
    `UPDATE supplier_apis
     SET balance_endpoint_path = '/balance'
     WHERE LOWER(base_url) LIKE '%ordermartgh.com%'
       AND TRIM(COALESCE(balance_endpoint_path, '')) = ''`
  ).run();
  db.prepare(
    `UPDATE supplier_apis
     SET payload_template = '{"phone_number":"{{phone}}","bundle":"{{bundle_code}}","reference":"{{reference}}"}'
     WHERE LOWER(base_url) LIKE '%ordermartgh.com%'
       AND payload_template LIKE '%"network":"{{network_code}}"%'`
  ).run();
  db.prepare(
    `UPDATE supplier_apis
     SET network_map_json = '{"MTN":"MTN","TELECEL":"TELECEL","AT - iShare":"AT","AT - BigTime":"ATBT"}'
     WHERE LOWER(base_url) LIKE '%ordermartgh.com%'
       AND (network_map_json LIKE '%"ishare"%' OR network_map_json LIKE '%"mtn"%')`
  ).run();

  seedInitialData();
}

function seedInitialData() {
  const now = new Date().toISOString();

  // 1. Seed exact packages from video if empty
  const pkgCount = db.prepare('SELECT COUNT(*) as c FROM packages').get().c;
  if (pkgCount === 0) {
    const insertPkg = db.prepare(
      'INSERT INTO packages (network, volume_gb, label, supplier_cost, base_price, non_agent_price, active, sort_order) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
    );
    VIDEO_PACKAGES.forEach((p, idx) => {
      const supplierCost = Number((p.base_price * 0.92).toFixed(2));
      insertPkg.run(p.network, p.volume_gb, p.label, supplierCost, p.base_price, p.non_agent_price, idx + 1);
    });
  }

  // 2. Seed platform settings
  const defaultSettings = {
    site_name: 'BOSS_BUNDLE',
    afa_price: '15.00',
    withdrawal_maturity_goal: '100.00',
    withdrawal_fee_pct: '2.0',
    agent_upgrade_fee: '0.00',
    auto_grant_agent_store: 'false',
    fulfillment_mode: 'auto',
    require_store_approval: 'false',
    auto_approve_agent_upgrades: 'false',
    max_agent_markup_pct: '100',
    referral_bonus_amount: '5.00',
    community_whatsapp_url: 'https://wa.me/233536072060',
    whatsapp_channel_phone: '0536072060',
    support_phone: '0536072060',
    ticker_text:
      "🔥 WELCOME TO BOSS_BUNDLE — GHANA'S #1 INSTANT NON-EXPIRY DATA PLUG! ⚡ Fast MTN, Telecel & AirtelTigo Bundles at Unbeatable Prices • 💳 Pay Directly Per Order via Paystack MoMo Prompt (No Wallet Funding Needed!) • 🛡️ Auto-Retry & 100% Paystack Refund Guarantee • 📦 Track Any Order Live Anytime • 📢 Official WhatsApp Updates: 0536072060",
    notify_email_enabled: 'true',
    notify_sms_enabled: 'true',
    notify_whatsapp_enabled: 'true',
    email_provider: 'disabled',
    email_api_key: '',
    email_from: 'BOSS_BUNDLE <onboarding@resend.dev>',
    email_webhook_url: '',
    sms_provider: 'disabled',
    sms_api_key: '',
    sms_sender_id: 'BOSSBUNDLE',
    sms_webhook_url: '',
    whatsapp_provider: 'disabled',
    whatsapp_api_key: '',
    whatsapp_phone_number_id: '',
    whatsapp_instance_id: '',
    whatsapp_webhook_url: '',
    momo_network: 'MTN MoMo',
    momo_number: '',
    momo_account_name: '',
  };
  const upsertSetting = db.prepare(
    'INSERT OR IGNORE INTO platform_settings (key, value) VALUES (?, ?)'
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, v);
  }

  // Upgrade legacy placeholder WhatsApp channel/support settings to 0536072060
  db.prepare(
    "UPDATE platform_settings SET value = 'https://wa.me/233536072060' WHERE key = 'community_whatsapp_url' AND (value = '' OR value = 'https://chat.whatsapp.com/')"
  ).run();
  db.prepare(
    "UPDATE platform_settings SET value = '0536072060' WHERE key IN ('support_phone', 'whatsapp_channel_phone') AND value IN ('', '0200000000')"
  ).run();
  db.prepare(
    "UPDATE platform_settings SET value = 'BOSS_BUNDLE <onboarding@resend.dev>' WHERE key = 'email_from' AND value = 'BOSS_BUNDLE <no-reply@bossbundle.com>'"
  ).run();

  // 3. Seed payment gateways (Automatic Ghana MoMo via Paystack / Hubtel)
  const gatewayDefaults = [
    {
      provider: 'paystack',
      display_name: 'Paystack (Ghana MoMo & Card)',
      enabled: 1,
      mode: 'sandbox',
      config: {
        publicKey: process.env.PAYSTACK_PUBLIC_KEY || '',
        secretKey: process.env.PAYSTACK_SECRET_KEY || '',
        webhookSecret: process.env.PAYSTACK_WEBHOOK_SECRET || '',
        currency: 'GHS',
      },
    },
    {
      provider: 'hubtel',
      display_name: 'Hubtel (Ghana Mobile Money)',
      enabled: 0,
      mode: 'sandbox',
      config: {
        clientId: process.env.HUBTEL_CLIENT_ID || '',
        clientSecret: process.env.HUBTEL_CLIENT_SECRET || '',
        merchantAccountNumber: process.env.HUBTEL_MERCHANT_ACCOUNT || '',
        webhookSecret: process.env.HUBTEL_WEBHOOK_SECRET || '',
      },
    },
    {
      provider: 'flutterwave',
      display_name: 'Flutterwave',
      enabled: 0,
      mode: 'sandbox',
      config: {
        publicKey: '',
        secretKey: '',
        encryptionKey: '',
        currency: 'GHS',
      },
    },
    {
      provider: 'custom_payment',
      display_name: 'Custom Payment API',
      enabled: 0,
      mode: 'sandbox',
      config: {
        name: 'Custom Gateway',
        initUrl: '',
        verifyUrl: '',
        apiKey: '',
        authHeader: 'Authorization',
      },
    },
  ];
  const insertGw = db.prepare(
    'INSERT OR IGNORE INTO payment_gateways (provider, display_name, enabled, mode, config_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const gw of gatewayDefaults) {
    insertGw.run(gw.provider, gw.display_name, gw.enabled, gw.mode, JSON.stringify(gw.config), now);
  }

  // Retire legacy manual_momo gateway in favor of automatic Paystack / Hubtel confirmation
  db.prepare("UPDATE payment_gateways SET enabled = 0 WHERE provider = 'manual_momo'").run();
  db.prepare("UPDATE payment_gateways SET display_name = 'Paystack (Ghana MoMo & Card)' WHERE provider = 'paystack'").run();
  db.prepare("UPDATE payment_gateways SET display_name = 'Hubtel (Ghana Mobile Money)' WHERE provider = 'hubtel'").run();

  // 4. Seed default supplier API template if none
  const supplierCount = db.prepare('SELECT COUNT(*) as c FROM supplier_apis').get().c;
  if (supplierCount === 0) {
    db.prepare(
      `INSERT INTO supplier_apis (name, enabled, base_url, auth_type, auth_header_name, api_key, endpoint_path, test_endpoint_path, balance_endpoint_path, http_method, payload_template, network_map_json, updated_at)
       VALUES (?, 0, ?, 'x-api-key', 'Authorization', '', '/orders', '/bundles', '/balance', 'POST', '{"phone_number":"{{phone}}","bundle":"{{bundle_code}}","reference":"{{reference}}"}', '{"MTN":"MTN","TELECEL":"TELECEL","AT - iShare":"AT","AT - BigTime":"ATBT"}', ?)`
    ).run('OrderMart GH', 'https://ordermartgh.com/api/v1', now);
  }

  // 5. Ensure fresh Super Admin account exists (boss@bossbundle.com / BossAdmin@2026)
  const freshAdmin = db.prepare("SELECT id FROM users WHERE email = 'boss@bossbundle.com'").get();
  if (!freshAdmin) {
    db.prepare(
      `INSERT INTO users (username, email, first_name, last_name, phone, whatsapp, business_name, password_hash, role, status, store_access, api_access, wallet_balance, referral_code, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'super_admin', 'active', 1, 1, 0.0, ?, ?)`
    ).run(
      'bossadmin',
      'boss@bossbundle.com',
      'Boss',
      'Admin',
      '0200000000',
      '0200000000',
      'BOSS_BUNDLE HQ',
      hashPassword('BossAdmin@2026'),
      generateCode('', 8),
      now
    );
  }
}

export function getSettingsMap() {
  const rows = db.prepare('SELECT key, value FROM platform_settings').all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export function logApiActivity(category, provider, endpoint, statusCode, success, summary) {
  db.prepare(
    'INSERT INTO api_logs (category, provider, endpoint, status_code, success, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(category, provider, endpoint, statusCode || 0, success ? 1 : 0, summary, new Date().toISOString());
}

export function createAdminNotification(type, title, message, orderCode = '') {
  db.prepare(
    'INSERT INTO admin_notifications (type, title, message, order_code, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)'
  ).run(type, title, message, orderCode, new Date().toISOString());
}
