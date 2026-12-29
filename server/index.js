import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, DB_PATH, initDatabase, getSettingsMap, logApiActivity } from './db.js';
import { hashPassword, verifyPassword, signToken, verifyToken, generateCode } from './auth.js';
import {
  getGateway,
  getPaystackCredentials,
  getHubtelCredentials,
  getEnabledGatewaysPublic,
  initializePayment,
  verifyExternalPayment,
  submitPaystackChargeOtp,
  verifyPaystackWebhookSignature,
  mapGhanaMomoProvider,
  dispatchOrderToSupplier,
  buildSupplierAuthHeaders,
  joinSupplierUrl,
  isOrderMartSupplier,
  normalizeSupplierConfig,
  resolveSupplierOrderRequest,
  fetchWithTimeout,
  sanitizeLogText,
} from './services/integrations.js';
import {
  recordTransaction,
  createAndDispatchOrder,
  settlePaymentIntent,
  refundOrderWalletIfNeeded,
  refundOrderAutomatically,
  retryOrderDispatch,
  processAwaitingApprovalQueue,
} from './settlement.js';
import { getMessagingConfig, notifyCustomerEvent } from './services/notifications.js';
import {
  clearNetworkMonitorCache,
  getNetworkMonitorStatus,
  sanitizePublicNetworkStatus,
} from './services/networkMonitor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
initDatabase();

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 5000);

function getPublicOrigin(req) {
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  const protoHeader = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim().toLowerCase();
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const proto = isLocal ? (protoHeader || 'http') : 'https';
  return `${proto}://${host}`;
}

app.use(cors());

// Capture raw body for Paystack webhook signature verification
app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

function sanitizeUser(user) {
  if (!user) return null;
  const { password_hash, ...safe } = user;
  return {
    ...safe,
    store_access: Boolean(safe.store_access),
    api_access: Boolean(safe.api_access),
    wallet_balance: Number(safe.wallet_balance || 0),
  };
}

function getAuthUser(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const payload = verifyToken(auth.slice(7));
  if (!payload?.userId) return null;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId);
  if (!user || user.status !== 'active') return null;
  return user;
}

function requireAuth(req, res, next) {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required' });
  req.user = user;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    if (!roles.includes(user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    req.user = user;
    next();
  };
}

function getEffectivePackagePrice(pkg, role) {
  if (role === 'agent' || role === 'super_admin') {
    return Number(pkg.base_price);
  }
  return Number(pkg.non_agent_price);
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `store-${generateCode('', 4).toLowerCase()}`;
}

function buildDateFilterSql(range, column = 'created_at') {
  if (range === 'today') {
    return `AND date(${column}) = date('now')`;
  }
  if (range === '7d') {
    return `AND datetime(${column}) >= datetime('now', '-7 days')`;
  }
  if (range === '30d') {
    return `AND datetime(${column}) >= datetime('now', '-30 days')`;
  }
  return '';
}

function resolveWhatsappChannelUrl(rawValue, fallbackPhone = '0536072060') {
  const clean = String(rawValue || '').trim();
  if (/^https?:\/\//i.test(clean) && clean !== 'https://chat.whatsapp.com/') {
    return clean;
  }
  const phoneDigits = (clean || fallbackPhone).replace(/\D/g, '');
  if (phoneDigits.startsWith('0') && phoneDigits.length === 10) {
    return `https://wa.me/233${phoneDigits.slice(1)}`;
  }
  if (phoneDigits.length >= 9) {
    return `https://wa.me/${phoneDigits}`;
  }
  return 'https://wa.me/233536072060';
}

// ==========================================
// PUBLIC CONFIG & HEALTH
// ==========================================
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'BOSS_BUNDLE', timestamp: new Date().toISOString() });
});

app.get('/api/network-status', async (req, res) => {
  try {
    const authUser = getAuthUser(req);
    const isAdmin = authUser?.role === 'super_admin';
    const forceRefresh = isAdmin && (req.query.refresh === '1' || req.query.refresh === 'true');
    const status = await getNetworkMonitorStatus(forceRefresh);
    res.json(sanitizePublicNetworkStatus(status, isAdmin));
  } catch (err) {
    res.status(200).json({
      hasAlert: false,
      overallStatus: 'operational',
      severity: 'ok',
      affectedNetworks: [],
      networks: {},
      headline: 'All Telecom Networks Operating Normally',
      message: '',
      reassurancePoints: [],
      checkedAt: new Date().toISOString(),
    });
  }
});

app.get('/api/public/config', (_req, res) => {
  const settings = getSettingsMap();
  const whatsappChannelPhone = settings.whatsapp_channel_phone || settings.support_phone || '0536072060';
  const whatsappChannelUrl = resolveWhatsappChannelUrl(settings.community_whatsapp_url, whatsappChannelPhone);
  res.json({
    siteName: settings.site_name || 'BOSS_BUNDLE',
    afaPrice: Number(settings.afa_price || 15),
    maturityGoal: Number(settings.withdrawal_maturity_goal || 100),
    communityWhatsappUrl: whatsappChannelUrl,
    whatsappChannelUrl,
    whatsappChannelPhone,
    supportPhone: whatsappChannelPhone,
    tickerText:
      settings.ticker_text ||
      "🔥 WELCOME TO BOSS_BUNDLE — GHANA'S #1 INSTANT NON-EXPIRY DATA PLUG! ⚡ Fast MTN, Telecel & AirtelTigo Bundles • 💳 Paystack MoMo Instant Prompt • 🛡️ 100% Refund Guarantee • 📢 Official WhatsApp Updates: 0536072060",
    momoSettings: {
      network: settings.momo_network || 'MTN MoMo',
      number: settings.momo_number || '',
      accountName: settings.momo_account_name || '',
    },
    paymentGateways: getEnabledGatewaysPublic(),
  });
});

// ==========================================
// AUTHENTICATION & PROFILE
// ==========================================
app.post('/api/auth/register', async (req, res) => {
  const {
    firstName,
    lastName,
    username,
    email,
    phone,
    whatsapp = '',
    password,
    referralCode,
    businessName,
    requestedStoreName = '',
    accountType = 'user',
  } = req.body || {};
  if (!firstName || !lastName || !email || !phone || !password) {
    return res.status(400).json({ error: 'Please fill in all required fields.' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const cleanUsername = slugify(username || cleanEmail.split('@')[0]).replace(/-/g, '');

  const existing = db.prepare('SELECT id FROM users WHERE email = ? OR username = ?').get(cleanEmail, cleanUsername);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email or username already exists.' });
  }

  const settings = getSettingsMap();
  const isAgentSignup = accountType === 'agent';
  const assignedRole = isAgentSignup ? 'agent' : 'user';
  const autoStore = isAgentSignup && settings.auto_grant_agent_store === 'true' ? 1 : 0;

  const cleanRefCode = String(referralCode || '').trim().toUpperCase();
  let referredBy = null;
  let matchedInviteId = null;

  if (cleanRefCode) {
    const inviteRow = db
      .prepare(
        `SELECT arc.id, arc.created_by_user_id, u.role as creator_role, u.status as creator_status
         FROM agent_referral_codes arc
         JOIN users u ON u.id = arc.created_by_user_id
         WHERE upper(arc.code) = ? AND arc.status = 'active'`
      )
      .get(cleanRefCode);

    if (inviteRow && inviteRow.creator_status === 'active' && ['agent', 'super_admin'].includes(inviteRow.creator_role)) {
      referredBy = inviteRow.created_by_user_id;
      matchedInviteId = inviteRow.id;
    } else {
      const refUser = db
        .prepare("SELECT id, role, status FROM users WHERE upper(referral_code) = ? AND status = 'active'")
        .get(cleanRefCode);
      if (refUser) {
        if (isAgentSignup && !['agent', 'super_admin'].includes(refUser.role)) {
          return res.status(400).json({
            error: 'Only a referral code generated by an existing BOSS_BUNDLE Agent can be used to register as an Agent.',
          });
        }
        referredBy = refUser.id;
      }
    }
  }

  if (isAgentSignup && !referredBy) {
    return res.status(400).json({
      error: cleanRefCode
        ? 'Invalid or already used Agent Referral Code. Ask an existing BOSS_BUNDLE Agent to generate a valid referral code.'
        : 'An Agent Referral Code from an existing BOSS_BUNDLE Agent is required to register as an Agent.',
    });
  }

  const now = new Date().toISOString();
  const newRefCode = generateCode('', 8);

  const info = db.prepare(
    `INSERT INTO users (username, email, first_name, last_name, phone, whatsapp, business_name, password_hash, role, status, store_access, api_access, wallet_balance, referral_code, referred_by_user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 0, 0.0, ?, ?, ?)`
  ).run(
    cleanUsername,
    cleanEmail,
    String(firstName).trim(),
    String(lastName).trim(),
    String(phone).trim(),
    String(whatsapp || phone).trim(),
    String(businessName || '').trim(),
    hashPassword(password),
    assignedRole,
    autoStore,
    newRefCode,
    referredBy,
    now
  );

  if (matchedInviteId) {
    db.prepare(
      "UPDATE agent_referral_codes SET status = 'used', used_by_user_id = ?, used_at = ? WHERE id = ?"
    ).run(info.lastInsertRowid, now, matchedInviteId);
  }

  // If registering as Agent and store access requires Super Admin approval, queue a request
  if (isAgentSignup && !autoStore) {
    db.prepare(
      "INSERT INTO role_upgrade_requests (user_id, business_name, requested_store_name, reason, status, created_at) VALUES (?, ?, ?, ?, 'Pending', ?)"
    ).run(
      info.lastInsertRowid,
      String(businessName || `${firstName} Bundle Store`).trim(),
      String(requestedStoreName || '').trim(),
      'Registered as Agent — requesting Super Admin Store Access',
      now
    );
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  await notifyCustomerEvent(
    'welcome',
    {
      userId: user.id,
      email: user.email,
      phone: user.phone,
      whatsapp: user.whatsapp || user.phone,
      firstName: user.first_name,
      username: user.username,
      role: user.role,
    },
    {
      orderCode: `WELCOME-${user.id}`,
      firstName: user.first_name,
      username: user.username,
      role: user.role,
    }
  ).catch(() => {});

  const token = signToken({ userId: user.id, role: user.role });
  res.status(201).json({ token, user: sanitizeUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  const cleanInput = String(email).trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ?').get(cleanInput, cleanInput);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (user.status !== 'active') {
    return res.status(403).json({ error: 'Your account has been suspended by Super Admin.' });
  }
  const token = signToken({ userId: user.id, role: user.role });
  res.json({ token, user: sanitizeUser(user) });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const store = db.prepare('SELECT * FROM stores WHERE agent_id = ?').get(req.user.id);
  const stats = db.prepare(`
    SELECT
      COUNT(*) as totalOrders,
      SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) as completedOrders,
      COALESCE(SUM(sale_price), 0) as lifetimeSpent
    FROM orders WHERE user_id = ?
  `).get(req.user.id);

  const monthSpent = db.prepare(`
    SELECT COALESCE(SUM(sale_price), 0) as total
    FROM orders WHERE user_id = ? AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')
  `).get(req.user.id).total;

  const yearSpent = db.prepare(`
    SELECT COALESCE(SUM(sale_price), 0) as total
    FROM orders WHERE user_id = ? AND strftime('%Y', created_at) = strftime('%Y', 'now')
  `).get(req.user.id).total;

  res.json({
    user: sanitizeUser(req.user),
    store: store || null,
    stats: {
      totalOrders: stats.totalOrders || 0,
      completedOrders: stats.completedOrders || 0,
      successRate: stats.totalOrders ? Number((((stats.completedOrders || 0) / stats.totalOrders) * 100).toFixed(1)) : 0,
      lifetimeSpent: Number((stats.lifetimeSpent || 0).toFixed(2)),
      monthSpent: Number((monthSpent || 0).toFixed(2)),
      yearSpent: Number((yearSpent || 0).toFixed(2)),
    },
  });
});

app.put('/api/profile', requireAuth, (req, res) => {
  const { firstName, lastName, phone, whatsapp, businessName } = req.body || {};
  db.prepare(
    'UPDATE users SET first_name = ?, last_name = ?, phone = ?, whatsapp = ?, business_name = ? WHERE id = ?'
  ).run(
    firstName ?? req.user.first_name,
    lastName ?? req.user.last_name,
    phone ?? req.user.phone,
    whatsapp ?? req.user.whatsapp,
    businessName ?? req.user.business_name,
    req.user.id
  );
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

app.post('/api/profile/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!verifyPassword(currentPassword || '', req.user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  if (!newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user.id);
  res.json({ ok: true, message: 'Password updated successfully.' });
});

app.post('/api/profile/api-key', requireAuth, (req, res) => {
  if (req.user.role === 'user') {
    return res.status(403).json({ error: 'Only approved Agents or Super Admin can generate API keys.' });
  }
  if (req.user.role === 'agent' && !req.user.api_access) {
    return res.status(403).json({ error: 'API access has not been enabled for your account by Super Admin.' });
  }
  const key = `bb_live_${generateCode('', 24).toLowerCase()}`;
  db.prepare('UPDATE users SET api_key = ? WHERE id = ?').run(key, req.user.id);
  res.json({ apiKey: key });
});

// ==========================================
// DATA PACKAGES & DASHBOARD SUMMARY
// ==========================================
app.get('/api/packages', (req, res) => {
  const user = getAuthUser(req);
  const role = user?.role || 'user';
  const rows = db.prepare('SELECT * FROM packages WHERE active = 1 ORDER BY sort_order ASC, id ASC').all();
  const packages = rows.map((p) => ({
    ...p,
    price: getEffectivePackagePrice(p, role),
    base_price: role === 'agent' || role === 'super_admin' ? Number(p.base_price) : undefined,
  }));
  res.json({ packages });
});

app.get('/api/dashboard/summary', requireAuth, (req, res) => {
  const todayOrders = db.prepare(`
    SELECT
      COUNT(*) as totalCount,
      SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) as completedCount,
      COALESCE(SUM(CASE WHEN status = 'Delivered' THEN volume_gb ELSE 0 END), 0) as completedGb,
      COALESCE(SUM(CASE WHEN status = 'Delivered' THEN sale_price ELSE 0 END), 0) as completedGhs,
      SUM(CASE WHEN status IN ('Pending', 'Processing', 'Awaiting approval') THEN 1 ELSE 0 END) as pendingCount,
      COALESCE(SUM(CASE WHEN status IN ('Pending', 'Processing', 'Awaiting approval') THEN volume_gb ELSE 0 END), 0) as pendingGb,
      COALESCE(SUM(CASE WHEN status IN ('Pending', 'Processing', 'Awaiting approval') THEN sale_price ELSE 0 END), 0) as pendingGhs,
      COALESCE(SUM(sale_price), 0) as totalSpent
    FROM orders
    WHERE user_id = ? AND date(created_at) = date('now')
  `).get(req.user.id);

  const todayAfa = db.prepare(`
    SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as ghs
    FROM afa_orders
    WHERE user_id = ? AND date(created_at) = date('now')
  `).get(req.user.id);

  const todayCredit = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM transactions
    WHERE user_id = ? AND amount > 0 AND date(created_at) = date('now')
  `).get(req.user.id).total;

  res.json({
    walletBalance: Number(req.user.wallet_balance || 0),
    todayWalletCredit: Number((todayCredit || 0).toFixed(2)),
    todayOrders: {
      totalCount: todayOrders.totalCount || 0,
      completedCount: todayOrders.completedCount || 0,
      completedGb: todayOrders.completedGb || 0,
      completedGhs: Number((todayOrders.completedGhs || 0).toFixed(2)),
      pendingCount: todayOrders.pendingCount || 0,
      pendingGb: todayOrders.pendingGb || 0,
      pendingGhs: Number((todayOrders.pendingGhs || 0).toFixed(2)),
      afaCount: todayAfa.count || 0,
      afaGhs: Number((todayAfa.ghs || 0).toFixed(2)),
      spentGhs: Number((todayOrders.totalSpent || 0).toFixed(2)),
    },
  });
});

// ==========================================
// ORDERS & BULK ORDERS
// ==========================================
app.post('/api/orders/purchase', requireAuth, async (req, res) => {
  try {
    if (req.user.role === 'super_admin') {
      return res.status(403).json({
        error: 'Super Admin accounts manage and monetize BOSS_BUNDLE and do not purchase data bundles.',
      });
    }
    const { items, paymentMethod = 'paystack', callbackUrl, momoPhone = '', momoNetwork = '', directMomo } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one bundle item is required.' });
    }

    const resolvedItems = [];
    let totalCost = 0;

    for (const item of items) {
      const phone = String(item.beneficiaryPhone || '').replace(/\s+/g, '');
      if (!/^\d{9,15}$/.test(phone)) {
        return res.status(400).json({ error: `Invalid beneficiary phone number: ${item.beneficiaryPhone}` });
      }
      const pkg = db.prepare('SELECT * FROM packages WHERE id = ? AND active = 1').get(item.packageId);
      if (!pkg) {
        return res.status(404).json({ error: `Package #${item.packageId} is unavailable.` });
      }
      const price = getEffectivePackagePrice(pkg, req.user.role);
      totalCost += price;
      resolvedItems.push({ pkg, packageId: pkg.id, beneficiaryPhone: phone, salePrice: price });
    }

    totalCost = Number(totalCost.toFixed(2));

    if (paymentMethod === 'wallet') {
      const currentUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (Number(currentUser.wallet_balance) < totalCost) {
        return res.status(400).json({
          error: `Insufficient wallet balance (GHS ${Number(currentUser.wallet_balance).toFixed(2)}). Need GHS ${totalCost.toFixed(2)}.`,
        });
      }

      let runningBalance = Number(currentUser.wallet_balance);
      const createdOrders = [];

      for (const item of resolvedItems) {
        const before = runningBalance;
        const after = Number((before - item.salePrice).toFixed(2));
        runningBalance = after;

        // Debit wallet & record purchase before dispatching so auto-refunds on vendor rejection stay consistent
        db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(after, currentUser.id);
        const orderCodePreview = 'pending';

        const walletRef = generateCode('WLT-', 8);
        await notifyCustomerEvent(
          'payment_confirmed',
          {
            userId: currentUser.id,
            email: currentUser.email,
            phone: item.beneficiaryPhone || currentUser.phone,
            whatsapp: currentUser.whatsapp || item.beneficiaryPhone || currentUser.phone,
            firstName: currentUser.first_name,
          },
          {
            reference: walletRef,
            amount: item.salePrice,
            summary: `${item.pkg.network} ${item.pkg.label} to ${item.beneficiaryPhone}`,
          }
        ).catch(() => {});

        const order = await createAndDispatchOrder({
          userId: currentUser.id,
          buyerEmail: currentUser.email,
          pkg: item.pkg,
          beneficiaryPhone: item.beneficiaryPhone,
          salePrice: item.salePrice,
          basePrice: Number(item.pkg.base_price),
          paymentMethod: 'wallet',
          paymentReference: walletRef,
        });
        createdOrders.push(order);

        recordTransaction({
          userId: currentUser.id,
          type: 'BUNDLE PURCHASE',
          source: 'WALLET',
          amount: -item.salePrice,
          balanceBefore: before,
          balanceAfter: after,
          status: 'COMPLETED',
          orderCode: order.order_code,
          description: `${item.pkg.network} ${item.pkg.label} to ${item.beneficiaryPhone}`,
        });

        // Re-sync runningBalance in case an auto-refund just credited the wallet
        runningBalance = Number(db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get(currentUser.id).wallet_balance);
      }

      return res.json({ paid: true, orders: createdOrders, walletBalance: runningBalance });
    }

    // External payment gateway checkout (Direct Paystack MoMo by default; unique reference per order)
    const reference = `BB-PS-${generateCode('', 12)}`;
    const cleanMomoPhone = String(momoPhone || resolvedItems[0]?.beneficiaryPhone || '').replace(/\D/g, '');
    const effectiveMomoNetwork = momoNetwork || resolvedItems[0]?.pkg?.network || 'MTN';
    const isDirectMomo = paymentMethod === 'paystack' ? directMomo !== false && Boolean(cleanMomoPhone) : false;
    const metadata = {
      buyerEmail: req.user.email,
      payeeName: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim() || req.user.username,
      directMomo: isDirectMomo,
      momoPhone: cleanMomoPhone,
      momoNetwork: effectiveMomoNetwork,
      momoProvider: mapGhanaMomoProvider(effectiveMomoNetwork, cleanMomoPhone),
      description: `BOSS_BUNDLE order (${resolvedItems.length} item)`,
      items: resolvedItems.map((i) => ({
        packageId: i.packageId,
        beneficiaryPhone: i.beneficiaryPhone,
        salePrice: i.salePrice,
      })),
    };

    db.prepare(
      'INSERT INTO payment_intents (reference, purpose, user_id, provider, amount, metadata_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(reference, 'bundle_checkout', req.user.id, paymentMethod, totalCost, JSON.stringify(metadata), 'pending', new Date().toISOString());

    const origin = getPublicOrigin(req);
    const init = await initializePayment({
      provider: paymentMethod,
      email: req.user.email,
      amount: totalCost,
      reference,
      callbackUrl: callbackUrl || `${origin}/?payment_ref=${reference}`,
      webhookUrl: `${origin}/api/payments/${paymentMethod}/webhook`,
      metadata,
    });

    res.json({ paid: false, amount: totalCost, ...init });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/orders/bulk/validate', requireAuth, (req, res) => {
  const { network, rawText } = req.body || {};
  if (!network) return res.status(400).json({ error: 'Please select a network first.' });
  if (!rawText || !String(rawText).trim()) {
    return res.status(400).json({ error: 'Please upload a CSV file or enter phone & GB lines.' });
  }

  const networkPkgs = db.prepare('SELECT * FROM packages WHERE network = ? AND active = 1').all(network);
  const pkgByGb = new Map(networkPkgs.map((p) => [Number(p.volume_gb), p]));

  const lines = String(rawText)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const valid = [];
  const invalid = [];

  lines.forEach((line, idx) => {
    // Skip header line
    if (idx === 0 && /phone|number|beneficiary/i.test(line)) return;
    const parts = line.split(/[,\s;\t]+/).filter(Boolean);
    if (parts.length < 2) {
      invalid.push({ line: idx + 1, raw: line, reason: 'Expected format: Phone,VolumeGB' });
      return;
    }
    const phone = parts[0].replace(/\D/g, '');
    const gb = Number(String(parts[1]).replace(/[^0-9.]/g, ''));
    if (!/^\d{9,15}$/.test(phone)) {
      invalid.push({ line: idx + 1, raw: line, reason: 'Invalid phone number' });
      return;
    }
    const pkg = pkgByGb.get(gb);
    if (!pkg) {
      invalid.push({ line: idx + 1, raw: line, reason: `No ${gb}GB package found for ${network}` });
      return;
    }
    const price = getEffectivePackagePrice(pkg, req.user.role);
    valid.push({
      line: idx + 1,
      packageId: pkg.id,
      network: pkg.network,
      label: pkg.label,
      volumeGb: pkg.volume_gb,
      beneficiaryPhone: phone,
      price,
    });
  });

  const totalCost = Number(valid.reduce((sum, v) => sum + v.price, 0).toFixed(2));
  res.json({ valid, invalid, totalCost });
});

function buildOrderTrackingPayload(o, revealPhone = true) {
  const digits = String(o.beneficiary_phone || '').replace(/\D/g, '');
  const maskedPhone =
    digits.length >= 7 ? `${digits.slice(0, 3)}****${digits.slice(-3)}` : String(o.beneficiary_phone || '');

  const isFailed = o.status === 'Failed';
  const isRefunded = o.status === 'Refunded';
  const isAwaiting = o.status === 'Awaiting approval';
  const isDelivered = o.status === 'Delivered';

  const steps = [
    {
      label: 'Order Created',
      done: true,
      detail: `${o.network} ${o.package_label}`,
    },
    {
      label: 'Payment Confirmed',
      done: true,
      detail: o.payment_method === 'paystack' ? 'Verified via Paystack' : `Paid via ${o.payment_method}`,
    },
    {
      label: 'Sent to Network Supplier',
      done: isDelivered || isAwaiting || o.status === 'Processing' || isRefunded || isFailed,
      detail: isAwaiting
        ? 'Waiting for MTN number approval (auto-retries every 10m)'
        : isDelivered
          ? 'Accepted by supplier'
          : o.status,
    },
    {
      label: isRefunded || isFailed ? 'Refunded' : 'Bundle Delivered',
      done: isDelivered || isRefunded || (isFailed && Boolean(o.refunded)),
      detail: isDelivered
        ? 'Data bundle delivered'
        : isRefunded || (isFailed && o.refunded)
          ? `Refunded via ${o.refund_method || o.payment_method}`
          : 'In progress',
    },
  ];

  return {
    id: o.id,
    order_code: o.order_code,
    payment_reference: o.payment_reference || '',
    network: o.network,
    package_label: o.package_label,
    volume_gb: o.volume_gb,
    beneficiary_phone: revealPhone ? o.beneficiary_phone : maskedPhone,
    sale_price: o.sale_price,
    payment_method: o.payment_method,
    status: o.status,
    customer_notice: o.customer_notice || '',
    retry_count: o.retry_count || 0,
    next_retry_at: o.next_retry_at || '',
    refunded: Boolean(o.refunded),
    refund_method: o.refund_method || '',
    refund_reference: o.refund_reference || '',
    store_name: o.store_name || '',
    store_slug: o.store_slug || '',
    is_store_order: Boolean(o.store_id),
    created_at: o.created_at,
    updated_at: o.updated_at,
    steps,
  };
}

// Universal order tracker for both Agents (own + storefront orders) and Non-Agents / Guests
app.get('/api/orders/track', (req, res) => {
  const authUser = getAuthUser(req);
  const rawQuery = String(req.query.q || '').trim();

  if (!rawQuery) {
    if (!authUser) {
      return res.json({ orders: [], requiresQuery: true });
    }
    const rows =
      authUser.role === 'super_admin'
        ? db
            .prepare(
              `SELECT o.*, s.store_name, s.slug as store_slug
               FROM orders o
               LEFT JOIN stores s ON s.id = o.store_id
               ORDER BY o.id DESC LIMIT 40`
            )
            .all()
        : db
            .prepare(
              `SELECT o.*, s.store_name, s.slug as store_slug
               FROM orders o
               LEFT JOIN stores s ON s.id = o.store_id
               WHERE o.user_id = ? OR o.agent_id = ?
               ORDER BY o.id DESC LIMIT 40`
            )
            .all(authUser.id, authUser.id);
    return res.json({ orders: rows.map((r) => buildOrderTrackingPayload(r, true)) });
  }

  if (rawQuery.length < 4) {
    return res.status(400).json({ error: 'Enter at least 4 characters (Order Code, Reference, or Phone Number).' });
  }

  const upperQ = rawQuery.toUpperCase();
  const digitsQ = rawQuery.replace(/\D/g, '');
  const tail9 = digitsQ.length >= 9 ? digitsQ.slice(-9) : '';

  let rows = db
    .prepare(
      `SELECT o.*, s.store_name, s.slug as store_slug
       FROM orders o
       LEFT JOIN stores s ON s.id = o.store_id
       WHERE upper(o.order_code) = ? OR upper(o.payment_reference) = ?
       ORDER BY o.id DESC LIMIT 25`
    )
    .all(upperQ, upperQ);

  const exactCodeOrRefMatch = rows.length > 0;

  if (rows.length === 0 && tail9) {
    rows = db
      .prepare(
        `SELECT o.*, s.store_name, s.slug as store_slug
         FROM orders o
         LEFT JOIN stores s ON s.id = o.store_id
         WHERE o.beneficiary_phone LIKE ?
         ORDER BY o.id DESC LIMIT 25`
      )
      .all(`%${tail9}`);
  }

  if (rows.length === 0 && authUser) {
    const likeQ = `%${rawQuery}%`;
    rows = db
      .prepare(
        `SELECT o.*, s.store_name, s.slug as store_slug
         FROM orders o
         LEFT JOIN stores s ON s.id = o.store_id
         WHERE (o.user_id = ? OR o.agent_id = ? OR ? = 'super_admin')
           AND (o.order_code LIKE ? OR o.payment_reference LIKE ? OR o.beneficiary_phone LIKE ? OR o.package_label LIKE ?)
         ORDER BY o.id DESC LIMIT 25`
      )
      .all(authUser.id, authUser.id, authUser.role, likeQ, likeQ, likeQ, likeQ);
  }

  const orders = rows.map((o) => {
    const isOwnerOrAgent = Boolean(
      authUser && (authUser.id === o.user_id || authUser.id === o.agent_id || authUser.role === 'super_admin')
    );
    return buildOrderTrackingPayload(o, isOwnerOrAgent || exactCodeOrRefMatch);
  });

  res.json({ orders });
});

app.get('/api/orders', requireAuth, (req, res) => {
  const { network = '', status = '', range = 'all', search = '' } = req.query;
  const dateSql = buildDateFilterSql(range, 'created_at');

  let sql = `SELECT * FROM orders WHERE user_id = ? ${dateSql}`;
  const params = [req.user.id];

  if (network) {
    sql += ' AND network = ?';
    params.push(network);
  }
  if (status) {
    sql += ' AND status = ?';
    params.push(status);
  }
  if (search) {
    sql += ' AND (order_code LIKE ? OR beneficiary_phone LIKE ? OR package_label LIKE ?)';
    const q = `%${search}%`;
    params.push(q, q, q);
  }
  sql += ' ORDER BY id DESC LIMIT 200';

  const orders = db.prepare(sql).all(...params);
  const summary = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN status IN ('Pending', 'Processing', 'Awaiting approval') THEN 1 ELSE 0 END) as processing,
      SUM(CASE WHEN status IN ('Failed', 'Refunded') THEN 1 ELSE 0 END) as failed
    FROM orders WHERE user_id = ?
  `).get(req.user.id);

  res.json({
    orders,
    summary: {
      total: summary.total || 0,
      completed: summary.completed || 0,
      processing: summary.processing || 0,
      failed: summary.failed || 0,
    },
  });
});

// ==========================================
// AFA ORDERS
// ==========================================
app.get('/api/afa-orders', requireAuth, (req, res) => {
  const orders = db.prepare('SELECT * FROM afa_orders WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  const summary = {
    total: orders.length,
    pending: orders.filter((o) => o.status === 'Pending').length,
    processing: orders.filter((o) => o.status === 'Processing').length,
    delivered: orders.filter((o) => o.status === 'Delivered').length,
    cancelled: orders.filter((o) => o.status === 'Cancelled').length,
  };
  res.json({ orders, summary });
});

app.post('/api/afa-orders', requireAuth, async (req, res) => {
  try {
    const { fullName, phone, idNumber, dob, location, paymentMethod = 'paystack', callbackUrl, momoPhone = '', momoNetwork = 'MTN' } = req.body || {};
    if (!fullName || !phone || !idNumber || !dob || !location) {
      return res.status(400).json({ error: 'All AFA registration fields are required.' });
    }
    const fee = Number(getSettingsMap().afa_price || 15);

    if (paymentMethod === 'wallet') {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (Number(user.wallet_balance) < fee) {
        return res.status(400).json({ error: `Insufficient wallet balance. AFA registration costs GHS ${fee.toFixed(2)}.` });
      }
      const before = Number(user.wallet_balance);
      const after = Number((before - fee).toFixed(2));
      db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(after, user.id);

      const orderCode = `AFA-${generateCode('', 8)}`;
      const txCode = generateCode('TX-', 8);
      db.prepare(
        `INSERT INTO afa_orders (order_code, transaction_code, user_id, full_name, phone, id_number, dob, location, amount, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`
      ).run(orderCode, txCode, user.id, fullName, phone, idNumber, dob, location, fee, new Date().toISOString());

      recordTransaction({
        userId: user.id,
        type: 'AFA REGISTRATION',
        source: 'WALLET',
        amount: -fee,
        balanceBefore: before,
        balanceAfter: after,
        status: 'COMPLETED',
        orderCode,
        description: `MTN AFA Registration for ${fullName}`,
      });

      return res.status(201).json({ paid: true, orderCode, walletBalance: after });
    }

    const reference = `BB-AFA-${generateCode('', 12)}`;
    const cleanMomo = String(momoPhone || phone).replace(/\D/g, '');
    const metadata = {
      fullName,
      payeeName: fullName,
      phone,
      idNumber,
      dob,
      location,
      description: `MTN AFA Registration (${fullName})`,
      directMomo: paymentMethod === 'paystack' && Boolean(cleanMomo),
      momoPhone: cleanMomo,
      momoNetwork,
    };
    db.prepare(
      'INSERT INTO payment_intents (reference, purpose, user_id, provider, amount, metadata_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(reference, 'afa_order', req.user.id, paymentMethod, fee, JSON.stringify(metadata), 'pending', new Date().toISOString());

    const origin = getPublicOrigin(req);
    const init = await initializePayment({
      provider: paymentMethod,
      email: req.user.email,
      amount: fee,
      reference,
      callbackUrl: callbackUrl || `${origin}/?payment_ref=${reference}`,
      webhookUrl: `${origin}/api/payments/${paymentMethod}/webhook`,
      metadata,
    });

    res.json({ paid: false, amount: fee, ...init });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ==========================================
// TRANSACTIONS & WALLET & PAYMENTS
// ==========================================
app.get('/api/transactions', requireAuth, (req, res) => {
  const { type = '', source = '', range = 'all', statsDate = '' } = req.query;
  const dateSql = buildDateFilterSql(range, 'created_at');

  let sql = `SELECT * FROM transactions WHERE user_id = ? ${dateSql}`;
  const params = [req.user.id];
  if (type) {
    sql += ' AND type = ?';
    params.push(type);
  }
  if (source) {
    sql += ' AND source = ?';
    params.push(source);
  }
  sql += ' ORDER BY id DESC LIMIT 200';
  const transactions = db.prepare(sql).all(...params);

  const targetDate = statsDate || new Date().toISOString().slice(0, 10);
  const dayStats = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN amount > 0 AND type != 'REFUND' THEN amount ELSE 0 END), 0) as income,
      COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) as expenses,
      COALESCE(SUM(CASE WHEN type = 'REFUND' THEN amount ELSE 0 END), 0) as refunds
    FROM transactions
    WHERE user_id = ? AND date(created_at) = ?
  `).get(req.user.id, targetDate);

  const totalCount = db.prepare('SELECT COUNT(*) as c FROM transactions WHERE user_id = ?').get(req.user.id).c;

  res.json({
    transactions,
    balance: Number(req.user.wallet_balance || 0),
    totalTransactions: totalCount,
    dayStats: {
      income: Number((dayStats.income || 0).toFixed(2)),
      expenses: Number((dayStats.expenses || 0).toFixed(2)),
      refunds: Number((dayStats.refunds || 0).toFixed(2)),
    },
  });
});

app.post('/api/wallet/topup/init', requireAuth, async (req, res) => {
  try {
    const { amount, provider = 'paystack', callbackUrl } = req.body || {};
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount < 1) {
      return res.status(400).json({ error: 'Minimum top-up amount is GHS 1.00.' });
    }

    const reference = `BB-TOP-${generateCode('', 10)}`;
    db.prepare(
      'INSERT INTO payment_intents (reference, purpose, user_id, provider, amount, metadata_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(reference, 'wallet_topup', req.user.id, provider, numAmount, JSON.stringify({ email: req.user.email }), 'pending', new Date().toISOString());

    const origin = getPublicOrigin(req);
    const init = await initializePayment({
      provider,
      email: req.user.email,
      amount: numAmount,
      reference,
      callbackUrl: callbackUrl || `${origin}/?payment_ref=${reference}`,
      webhookUrl: `${origin}/api/payments/${provider}/webhook`,
      metadata: {
        purpose: 'wallet_topup',
        userId: req.user.id,
        payeeName: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim() || req.user.username,
        phone: req.user.phone || '',
        description: `BOSS_BUNDLE Wallet Top-up (${reference})`,
      },
    });

    res.json({ amount: numAmount, ...init });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Read-only status endpoint polled by frontend while awaiting Paystack webhook confirmation
app.get('/api/payments/status/:reference', (req, res) => {
  const reference = String(req.params.reference || '').trim();
  const intent = db.prepare('SELECT * FROM payment_intents WHERE reference = ?').get(reference);
  if (!intent) return res.status(404).json({ error: 'Payment reference not found.' });

  const orders = db.prepare('SELECT * FROM orders WHERE payment_reference = ? ORDER BY id ASC').all(reference);
  res.json({
    reference: intent.reference,
    purpose: intent.purpose,
    provider: intent.provider,
    amount: Number(intent.amount),
    status: intent.status,
    webhookVerified: Boolean(intent.webhook_verified),
    serverVerified: Boolean(intent.server_verified),
    paystackStatus: intent.paystack_status || '',
    failureReason: intent.failure_reason || '',
    verifiedAt: intent.verified_at || '',
    orders,
  });
});

app.post('/api/payments/paystack/submit-otp', async (req, res) => {
  try {
    const { reference, otp } = req.body || {};
    if (!reference || !otp) {
      return res.status(400).json({ error: 'Reference and OTP are required.' });
    }
    const intent = db.prepare('SELECT * FROM payment_intents WHERE reference = ?').get(reference);
    if (!intent) return res.status(404).json({ error: 'Payment reference not found.' });
    const result = await submitPaystackChargeOtp(reference, otp);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/payments/verify', async (req, res) => {
  try {
    const { reference } = req.body || {};
    if (!reference) return res.status(400).json({ error: 'Payment reference is required.' });

    const intent = db.prepare('SELECT * FROM payment_intents WHERE reference = ?').get(reference);
    if (!intent) return res.status(404).json({ error: 'Payment reference not found.' });

    const existingOrders = db.prepare('SELECT * FROM orders WHERE payment_reference = ? ORDER BY id ASC').all(reference);

    if (intent.status === 'completed' && (intent.webhook_verified || intent.provider !== 'paystack')) {
      return res.json({ verified: true, webhookVerified: Boolean(intent.webhook_verified), alreadyCompleted: true, orders: existingOrders });
    }

    if (intent.status === 'failed') {
      return res.status(400).json({ verified: false, error: intent.failure_reason || 'Payment failed or was declined on Paystack.' });
    }

    if (intent.provider === 'manual_momo') {
      return res.status(400).json({
        verified: false,
        error: 'Manual MoMo is disabled. Please pay via Paystack Ghana Mobile Money.',
      });
    }

    // Do NOT trust the frontend to settle Paystack orders: require Paystack signed webhook + server verify
    if (intent.provider === 'paystack') {
      const check = await verifyExternalPayment('paystack', reference).catch(() => null);
      return res.status(202).json({
        verified: false,
        awaitingWebhook: true,
        status: intent.status,
        paystackVerified: Boolean(check?.verified),
        message: check?.verified
          ? 'Payment seen on Paystack; waiting for signed webhook confirmation before dispatching...'
          : 'Waiting for you to approve the Mobile Money prompt and Paystack webhook confirmation...',
      });
    }

    const verification = await verifyExternalPayment(intent.provider, reference);
    if (verification.amount !== undefined && Number(verification.amount) + 0.01 < Number(intent.amount)) {
      return res.status(400).json({ error: 'Verified payment amount is less than order total.' });
    }

    db.prepare(
      `UPDATE payment_intents
       SET server_verified = 1, verified_amount = COALESCE(NULLIF(?, 0), amount),
           paystack_status = COALESCE(?, paystack_status), verified_at = ?
       WHERE id = ?`
    ).run(Number(verification.amount || intent.amount), verification.status || 'paid', new Date().toISOString(), intent.id);

    const settled = await settlePaymentIntent(reference, intent.provider.toUpperCase(), {
      fromVerifiedWebhook: Boolean(intent.webhook_verified),
      serverVerified: true,
    });
    res.json({ verified: true, webhookVerified: Boolean(intent.webhook_verified), ...settled });
    res.json({ verified: true, ...settled });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/payments/paystack/webhook', async (req, res) => {
  try {
    const gw = getGateway('paystack');
    const creds = getPaystackCredentials(gw?.config || {});
    const secret = creds.webhookSecret || creds.secretKey || '';
    const sig = req.headers['x-paystack-signature'];
    if (!secret) {
      return res.status(401).json({ error: 'Paystack webhook secret is not configured.' });
    }
    if (!verifyPaystackWebhookSignature(req.rawBody || '', sig, secret)) {
      logApiActivity('payment', 'paystack', '/webhook', 401, false, 'Rejected Paystack webhook: invalid x-paystack-signature');
      return res.status(401).json({ error: 'Invalid Paystack signature' });
    }

    const event = req.body || {};
    const ref = event?.data?.reference;

    if (event?.event === 'charge.failed' && ref) {
      const reason = String(event.data?.gateway_response || event.data?.message || 'Mobile Money payment failed');
      db.prepare(
        "UPDATE payment_intents SET status = 'failed', paystack_status = 'failed', failure_reason = ? WHERE reference = ? AND status = 'pending'"
      ).run(reason, ref);
      logApiActivity('payment', 'paystack', '/webhook/charge.failed', 200, false, `Payment failed for ${ref}: ${reason}`);
      return res.json({ received: true, status: 'failed' });
    }

    if (event?.event === 'charge.success' && ref) {
      const intent = db.prepare('SELECT * FROM payment_intents WHERE reference = ?').get(ref);
      if (!intent) {
        logApiActivity('payment', 'paystack', '/webhook/charge.success', 404, false, `Unknown reference ${ref}`);
        return res.status(404).json({ error: 'Payment reference not found' });
      }

      if (intent.status === 'completed') {
        return res.json({ received: true, alreadyCompleted: true });
      }

      const webhookCurrency = String(event.data.currency || 'GHS').toUpperCase();
      if (webhookCurrency !== (creds.currency || 'GHS')) {
        logApiActivity('payment', 'paystack', '/webhook/charge.success', 400, false, `Currency mismatch for ${ref}: ${webhookCurrency}`);
        return res.status(400).json({ error: 'Payment currency mismatch' });
      }

      const paidAmountGhs = Number(event.data.amount || 0) / 100;
      if (paidAmountGhs + 0.01 < Number(intent.amount)) {
        logApiActivity('payment', 'paystack', '/webhook/charge.success', 400, false, `Underpayment for ${ref}: ${paidAmountGhs} < ${intent.amount}`);
        return res.status(400).json({ error: 'Payment amount mismatch' });
      }

      // Mandatory server-side Paystack verify API call in addition to signed webhook
      const serverCheck = await verifyExternalPayment('paystack', ref);
      if (!serverCheck.verified || Number(serverCheck.amount) + 0.01 < Number(intent.amount) || (serverCheck.currency && serverCheck.currency !== (creds.currency || 'GHS'))) {
        logApiActivity('payment', 'paystack', '/webhook/charge.success', 400, false, `Server-side Paystack verify failed for ${ref}`);
        return res.status(400).json({ error: 'Server-side Paystack verification failed' });
      }

      db.prepare(
        "UPDATE payment_intents SET webhook_verified = 1, server_verified = 1, verified_amount = ?, paystack_status = 'success', verified_at = ? WHERE id = ?"
      ).run(Number(serverCheck.amount), new Date().toISOString(), intent.id);

      const settled = await settlePaymentIntent(ref, 'PAYSTACK', { fromVerifiedWebhook: true, serverVerified: true });
      logApiActivity('payment', 'paystack', '/webhook/charge.success', 200, true, `Signed webhook + server verify settled ${ref} & dispatched to supplier`);
      return res.json({ received: true, settled });
    }
    res.json({ received: true });
  } catch (err) {
    logApiActivity('payment', 'paystack', '/webhook', 500, false, err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/payments/hubtel/webhook', async (req, res) => {
  try {
    const gw = getGateway('hubtel');
    const webhookSecret = gw?.config?.webhookSecret || '';
    if (webhookSecret && req.headers['x-hubtel-secret'] !== webhookSecret && req.query.secret !== webhookSecret) {
      return res.status(401).json({ error: 'Invalid Hubtel webhook secret' });
    }

    const body = req.body || {};
    const data = body.Data || body.data || body;
    const ref = String(data.ClientReference || data.clientReference || '').trim();
    const statusStr = String(data.Status || data.status || body.Status || '').trim().toLowerCase();
    const responseCode = String(body.ResponseCode || body.responseCode || data.ResponseCode || '');

    if (!ref) {
      return res.json({ received: true });
    }

    const intent = db.prepare('SELECT * FROM payment_intents WHERE reference = ?').get(ref);
    if (!intent) {
      return res.status(404).json({ error: 'Payment reference not found' });
    }

    if (['failed', 'cancelled', 'canceled', 'declined', 'expired'].includes(statusStr)) {
      db.prepare("UPDATE payment_intents SET status = 'failed', paystack_status = ?, failure_reason = ? WHERE id = ? AND status = 'pending'").run(
        statusStr,
        data.Description || body.Message || `Hubtel payment ${statusStr}`,
        intent.id
      );
      logApiActivity('payment', 'hubtel', '/webhook', 200, false, `Hubtel webhook reported ${statusStr} for ${ref}`);
      return res.json({ received: true, failed: true });
    }

    if (['success', 'paid', 'successful', 'completed'].includes(statusStr) || (responseCode === '0000' && statusStr !== 'unpaid')) {
      const paidAmount = Number(data.Amount ?? data.amount ?? intent.amount);
      if (paidAmount + 0.01 < Number(intent.amount)) {
        return res.status(400).json({ error: 'Payment amount mismatch' });
      }

      let serverVerified = true;
      if (gw?.config?.clientId && gw?.config?.clientSecret && gw?.config?.merchantAccountNumber) {
        const serverCheck = await verifyExternalPayment('hubtel', ref).catch((e) => {
          logApiActivity('payment', 'hubtel', '/webhook/verify', 400, false, e.message);
          return null;
        });
        if (!serverCheck?.verified) {
          return res.status(400).json({ error: 'Hubtel server-side verification failed' });
        }
        serverVerified = true;
      }

      db.prepare(
        `UPDATE payment_intents
         SET webhook_verified = 1, server_verified = ?, verified_amount = ?, paystack_status = ?, verified_at = ?
         WHERE id = ?`
      ).run(serverVerified ? 1 : 0, paidAmount, statusStr || 'success', new Date().toISOString(), intent.id);

      const settled = await settlePaymentIntent(ref, 'HUBTEL', { fromVerifiedWebhook: true, serverVerified });
      logApiActivity('payment', 'hubtel', '/webhook', 200, true, `Verified Hubtel webhook settled ${ref} & auto-dispatched to active supplier`);
      return res.json({ received: true, settled });
    }
    res.json({ received: true });
  } catch (err) {
    logApiActivity('payment', 'hubtel', '/webhook', 500, false, err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/wallet/transfer', requireAuth, (req, res) => {
  const { recipientIdentifier, amount } = req.body || {};
  const numAmount = Number(amount);
  if (!recipientIdentifier || !Number.isFinite(numAmount) || numAmount < 1) {
    return res.status(400).json({ error: 'Valid recipient and amount (>= GHS 1.00) are required.' });
  }
  const clean = String(recipientIdentifier).trim().toLowerCase();
  const recipient = db.prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ?').get(clean, clean);
  if (!recipient) {
    return res.status(404).json({ error: 'Recipient user not found on BOSS_BUNDLE.' });
  }
  if (recipient.id === req.user.id) {
    return res.status(400).json({ error: 'Cannot transfer funds to yourself.' });
  }

  const sender = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (Number(sender.wallet_balance) < numAmount) {
    return res.status(400).json({ error: 'Insufficient wallet balance for transfer.' });
  }

  const ref = generateCode('TRF-', 8);
  const sBefore = Number(sender.wallet_balance);
  const sAfter = Number((sBefore - numAmount).toFixed(2));
  const rBefore = Number(recipient.wallet_balance);
  const rAfter = Number((rBefore + numAmount).toFixed(2));

  db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(sAfter, sender.id);
  db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(rAfter, recipient.id);

  recordTransaction({
    userId: sender.id,
    type: 'TRANSFER SENT',
    source: 'WALLET',
    amount: -numAmount,
    balanceBefore: sBefore,
    balanceAfter: sAfter,
    reference: ref,
    description: `Sent to ${recipient.username} (${recipient.email})`,
  });
  recordTransaction({
    userId: recipient.id,
    type: 'TRANSFER RECEIVED',
    source: 'WALLET',
    amount: numAmount,
    balanceBefore: rBefore,
    balanceAfter: rAfter,
    reference: ref,
    description: `Received from ${sender.username} (${sender.email})`,
  });

  res.json({ ok: true, reference: ref, walletBalance: sAfter });
});

// ==========================================
// COMPLAINTS, REFERRALS & ROLE UPGRADE
// ==========================================
app.get('/api/complaints', requireAuth, (req, res) => {
  const complaints = db.prepare('SELECT * FROM complaints WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({
    complaints,
    summary: {
      total: complaints.length,
      resolving: complaints.filter((c) => c.status === 'Resolving').length,
      resolved: complaints.filter((c) => c.status === 'Resolved').length,
      cancelled: complaints.filter((c) => c.status === 'Cancelled').length,
    },
  });
});

app.post('/api/complaints', requireAuth, (req, res) => {
  const { orderCode = '', subject, message } = req.body || {};
  if (!subject || !message) {
    return res.status(400).json({ error: 'Subject and complaint details are required.' });
  }
  const ticket = `TKT-${generateCode('', 8)}`;
  db.prepare(
    'INSERT INTO complaints (ticket_number, user_id, order_code, subject, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(ticket, req.user.id, orderCode, subject, message, 'Resolving', new Date().toISOString());

  res.status(201).json({ ticketNumber: ticket });
});

app.get('/api/referrals', requireAuth, (req, res) => {
  const referrals = db.prepare(
    'SELECT id, username, first_name, last_name, role, created_at FROM users WHERE referred_by_user_id = ? ORDER BY id DESC'
  ).all(req.user.id);

  const bonuses = db.prepare(
    "SELECT * FROM transactions WHERE user_id = ? AND type = 'REFERRAL BONUS' ORDER BY id DESC"
  ).all(req.user.id);

  const generatedCodes = db.prepare(
    `SELECT arc.*, u.username as used_by_username, u.first_name as used_by_first_name, u.last_name as used_by_last_name
     FROM agent_referral_codes arc
     LEFT JOIN users u ON u.id = arc.used_by_user_id
     WHERE arc.created_by_user_id = ?
     ORDER BY arc.id DESC`
  ).all(req.user.id);

  const totalBonuses = bonuses.reduce((sum, b) => sum + Number(b.amount || 0), 0);

  res.json({
    referralCode: req.user.referral_code,
    canGenerateAgentCodes: ['agent', 'super_admin'].includes(req.user.role),
    generatedCodes,
    referrals,
    bonuses,
    summary: {
      totalReferrals: referrals.length,
      totalBonuses: Number(totalBonuses.toFixed(2)),
      pendingBonuses: 0,
    },
  });
});

app.post('/api/referrals/generate', requireRole('agent', 'super_admin'), (req, res) => {
  const { note = '' } = req.body || {};
  const code = `BB-AG-${generateCode('', 6)}`;
  const now = new Date().toISOString();
  const info = db.prepare(
    "INSERT INTO agent_referral_codes (code, created_by_user_id, note, status, created_at) VALUES (?, ?, ?, 'active', ?)"
  ).run(code, req.user.id, String(note || '').trim(), now);
  const created = db.prepare('SELECT * FROM agent_referral_codes WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ok: true, referralCode: code, codeRecord: created });
});

app.delete('/api/referrals/codes/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM agent_referral_codes WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Referral code not found.' });
  if (row.created_by_user_id !== req.user.id && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Permission denied.' });
  }
  if (row.status === 'used') {
    return res.status(409).json({ error: 'Used referral codes cannot be deleted.' });
  }
  db.prepare('DELETE FROM agent_referral_codes WHERE id = ?').run(row.id);
  res.json({ ok: true });
});

app.get('/api/role-upgrade', requireAuth, (req, res) => {
  const requests = db.prepare('SELECT * FROM role_upgrade_requests WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({ currentRole: req.user.role, storeAccess: Boolean(req.user.store_access), requests });
});

app.post('/api/role-upgrade', requireAuth, (req, res) => {
  if (req.user.role !== 'user') {
    return res.status(400).json({ error: 'You already have Agent or Super Admin privileges.' });
  }
  const pending = db.prepare("SELECT id FROM role_upgrade_requests WHERE user_id = ? AND status = 'Pending'").get(req.user.id);
  if (pending) {
    return res.status(409).json({ error: 'You already have a pending Agent upgrade request.' });
  }

  const { businessName, requestedStoreName = '', reason = '' } = req.body || {};
  if (!businessName) {
    return res.status(400).json({ error: 'Business or brand name is required.' });
  }

  const settings = getSettingsMap();
  const autoApprove = settings.auto_approve_agent_upgrades === 'true';
  const now = new Date().toISOString();

  if (autoApprove) {
    db.prepare("UPDATE users SET role = 'agent', store_access = 1, business_name = ? WHERE id = ?").run(businessName, req.user.id);
    db.prepare(
      "INSERT INTO role_upgrade_requests (user_id, business_name, requested_store_name, reason, status, admin_note, created_at) VALUES (?, ?, ?, ?, 'Approved', 'Auto-approved by platform settings', ?)"
    ).run(req.user.id, businessName, requestedStoreName, reason, now);
    return res.status(201).json({ approved: true, message: 'Congratulations! You are now an Agent with Store Access.' });
  }

  db.prepare(
    "INSERT INTO role_upgrade_requests (user_id, business_name, requested_store_name, reason, status, created_at) VALUES (?, ?, ?, ?, 'Pending', ?)"
  ).run(req.user.id, businessName, requestedStoreName, reason, now);

  res.status(201).json({
    approved: false,
    message: 'Your Agent upgrade request has been submitted to the Super Admin for approval.',
  });
});

// ==========================================
// AGENT STORE, SUB-AGENTS & WITHDRAWALS
// ==========================================
const DEFAULT_STORE_PRICES = {
  'MTN|1': 5.00,
  'AT - iShare|2': 9.00,
  'MTN|2': 10.00,
  'AT - iShare|3': 14.00,
  'MTN|3': 15.00,
  'AT - iShare|4': 18.00,
  'MTN|4': 20.00,
  'AT - iShare|5': 21.00,
  'MTN|5': 25.00,
  'TELECEL|5': 25.00,
  'MTN|6': 30.00,
  'AT - iShare|8': 33.00,
  'MTN|8': 36.00,
  'AT - iShare|10': 42.00,
  'TELECEL|10': 45.00,
  'MTN|10': 45.00,
  'AT - iShare|15': 63.00,
  'TELECEL|15': 61.00,
  'MTN|15': 65.00,
  'TELECEL|20': 77.00,
  'MTN|20': 85.00,
  'TELECEL|25': 96.00,
  'MTN|25': 105.00,
  'TELECEL|30': 115.00,
  'MTN|30': 125.00,
  'MTN|40': 158.00,
};

function getDefaultStoreSalePrice(pkg) {
  const key = `${pkg.network}|${pkg.volume_gb}`;
  if (DEFAULT_STORE_PRICES[key]) return DEFAULT_STORE_PRICES[key];
  const base = Number(pkg.base_price);
  return Number(Math.ceil(base + Math.max(1.5, base * 0.08)).toFixed(2));
}

function ensureAgentStorePackages(storeId) {
  const existingCount = db.prepare('SELECT COUNT(*) as c FROM store_packages WHERE store_id = ?').get(storeId).c;
  if (existingCount > 0) return; // Don't re-add packages the agent intentionally deleted!
  const packages = db.prepare('SELECT id, network, volume_gb, base_price FROM packages WHERE active = 1').all();
  const insert = db.prepare(
    'INSERT OR IGNORE INTO store_packages (store_id, package_id, sale_price, sub_agent_price, active) VALUES (?, ?, ?, NULL, 1)'
  );
  for (const p of packages) {
    insert.run(storeId, p.id, getDefaultStoreSalePrice(p));
  }
}

app.post('/api/agent/request-store-access', requireRole('agent'), (req, res) => {
  if (req.user.store_access) {
    return res.json({ ok: true, message: 'You already have Store Access.' });
  }
  const existing = db.prepare("SELECT id FROM role_upgrade_requests WHERE user_id = ? AND status = 'Pending'").get(req.user.id);
  if (existing) {
    return res.status(409).json({ error: 'Your Store Access request is already pending Super Admin approval.' });
  }
  const { businessName = req.user.business_name || req.user.username, requestedStoreName = '', reason = '' } = req.body || {};
  db.prepare(
    "INSERT INTO role_upgrade_requests (user_id, business_name, requested_store_name, reason, status, created_at) VALUES (?, ?, ?, ?, 'Pending', ?)"
  ).run(req.user.id, businessName, requestedStoreName, reason || 'Agent requesting Store Access', new Date().toISOString());
  res.status(201).json({ ok: true, message: 'Store Access request sent to Super Admin!' });
});

app.get('/api/agent/store', requireRole('agent', 'super_admin'), (req, res) => {
  if (req.user.role === 'agent' && !req.user.store_access) {
    return res.json({
      storeAccess: false,
      store: null,
      message: 'Store access is controlled by the Super Admin. Request store access from Super Admin to launch your bundle site.',
    });
  }

  const store = db.prepare('SELECT * FROM stores WHERE agent_id = ?').get(req.user.id);
  if (!store) {
    return res.json({ storeAccess: true, store: null, packages: [], recentEarnings: [] });
  }

  ensureAgentStorePackages(store.id);

  const storePackages = db.prepare(`
    SELECT sp.id as store_package_id, sp.package_id, sp.sale_price, sp.sub_agent_price, sp.active,
           p.network, p.volume_gb, p.label, p.base_price
    FROM store_packages sp
    JOIN packages p ON p.id = sp.package_id
    WHERE sp.store_id = ? AND p.active = 1
    ORDER BY sp.sale_price ASC, p.sort_order ASC
  `).all(store.id);

  const catalogPackages = db.prepare('SELECT id, network, volume_gb, label, base_price FROM packages WHERE active = 1 ORDER BY sort_order ASC').all();

  const recentEarnings = db.prepare(`
    SELECT id, order_code, network, package_label, sale_price, base_price, agent_profit, status, created_at
    FROM orders
    WHERE store_id = ?
    ORDER BY id DESC
    LIMIT 30
  `).all(store.id);

  const totalEarnings = db.prepare(`
    SELECT COALESCE(SUM(agent_profit), 0) as total
    FROM orders
    WHERE store_id = ? AND status != 'Failed'
  `).get(store.id).total;

  res.json({
    storeAccess: true,
    store,
    recruitmentCode: req.user.referral_code,
    packages: storePackages,
    catalogPackages,
    recentEarnings,
    stats: {
      totalPackages: storePackages.length,
      activePackages: storePackages.filter((p) => p.active).length,
      totalEarnings: Number((totalEarnings || 0).toFixed(2)),
    },
  });
});

app.post('/api/agent/store', requireRole('agent', 'super_admin'), (req, res) => {
  if (req.user.role === 'agent' && !req.user.store_access) {
    return res.status(403).json({ error: 'Super Admin has not granted Store Access to your account.' });
  }

  const {
    storeName,
    slug,
    tagline,
    description,
    customDomain = '',
    supportWhatsapp,
    whatsappCommunityLink = '',
    logoUrl = '',
    announcement,
    accentColor,
  } = req.body || {};
  if (!storeName) {
    return res.status(400).json({ error: 'Store name is required.' });
  }

  const finalTagline = description ?? tagline ?? 'Fast Delivery';
  const cleanSlug = slugify(slug || storeName);
  const existing = db.prepare('SELECT * FROM stores WHERE agent_id = ?').get(req.user.id);
  const settings = getSettingsMap();
  const requireApproval = settings.require_store_approval === 'true' && req.user.role !== 'super_admin';

  if (existing) {
    const conflict = db.prepare('SELECT id FROM stores WHERE slug = ? AND id != ?').get(cleanSlug, existing.id);
    if (conflict) return res.status(409).json({ error: 'This store URL slug is already taken.' });

    db.prepare(
      `UPDATE stores SET
        store_name = ?, slug = ?, tagline = ?, custom_domain = ?,
        support_whatsapp = ?, whatsapp_community_link = ?, logo_url = ?,
        announcement = ?, accent_color = ?
       WHERE id = ?`
    ).run(
      String(storeName).trim(),
      cleanSlug,
      finalTagline || existing.tagline,
      customDomain ?? existing.custom_domain,
      supportWhatsapp ?? existing.support_whatsapp,
      whatsappCommunityLink ?? existing.whatsapp_community_link,
      logoUrl !== undefined && logoUrl !== '' ? logoUrl : existing.logo_url,
      announcement !== undefined ? announcement : existing.announcement,
      accentColor || existing.accent_color,
      existing.id
    );
    const updated = db.prepare('SELECT * FROM stores WHERE id = ?').get(existing.id);
    return res.json({ store: updated });
  }

  const conflict = db.prepare('SELECT id FROM stores WHERE slug = ?').get(cleanSlug);
  if (conflict) return res.status(409).json({ error: 'This store URL slug is already taken.' });

  const buyCode = generateCode('', 8);
  const info = db.prepare(
    `INSERT INTO stores (
      agent_id, store_name, slug, buy_code, tagline, custom_domain,
      support_whatsapp, whatsapp_community_link, logo_url, announcement,
      accent_color, status, admin_approved, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    req.user.id,
    String(storeName).trim(),
    cleanSlug,
    buyCode,
    finalTagline || 'Your personal data package store',
    customDomain,
    supportWhatsapp || req.user.whatsapp || req.user.phone || '',
    whatsappCommunityLink,
    logoUrl,
    announcement || '',
    accentColor || '#4f46e5',
    requireApproval ? 'pending_approval' : 'active',
    requireApproval ? 0 : 1,
    new Date().toISOString()
  );

  ensureAgentStorePackages(info.lastInsertRowid);
  const created = db.prepare('SELECT * FROM stores WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ store: created });
});

app.put('/api/agent/store/announcement', requireRole('agent', 'super_admin'), (req, res) => {
  const store = db.prepare('SELECT * FROM stores WHERE agent_id = ?').get(req.user.id);
  if (!store) return res.status(404).json({ error: 'Create your store first.' });
  const { announcement = '' } = req.body || {};
  db.prepare('UPDATE stores SET announcement = ? WHERE id = ?').run(String(announcement), store.id);
  res.json({ ok: true, announcement: String(announcement) });
});

app.post('/api/agent/store/packages', requireRole('agent', 'super_admin'), (req, res) => {
  if (req.user.role === 'agent' && !req.user.store_access) {
    return res.status(403).json({ error: 'Super Admin has not granted Store Access.' });
  }
  const store = db.prepare('SELECT * FROM stores WHERE agent_id = ?').get(req.user.id);
  if (!store) return res.status(404).json({ error: 'Create your store first.' });

  const { packageId, salePrice, subAgentPrice = null, active = true } = req.body || {};
  const pkg = db.prepare('SELECT * FROM packages WHERE id = ? AND active = 1').get(packageId);
  if (!pkg) return res.status(404).json({ error: 'Package not found.' });

  const base = Number(pkg.base_price);
  const maxMarkupPct = Number(getSettingsMap().max_agent_markup_pct || 100);
  const maxAllowed = Number((base * (1 + maxMarkupPct / 100)).toFixed(2));
  const price = Number(salePrice);
  if (!Number.isFinite(price) || price < base) {
    return res.status(400).json({ error: `Your price cannot be lower than base price (GHS ${base.toFixed(2)}).` });
  }
  if (price > maxAllowed) {
    return res.status(400).json({ error: `Price exceeds Super Admin max markup (${maxMarkupPct}%).` });
  }

  db.prepare(
    `INSERT INTO store_packages (store_id, package_id, sale_price, sub_agent_price, active)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(store_id, package_id) DO UPDATE SET
       sale_price = excluded.sale_price,
       sub_agent_price = excluded.sub_agent_price,
       active = excluded.active`
  ).run(store.id, pkg.id, Number(price.toFixed(2)), subAgentPrice ? Number(subAgentPrice) : null, active ? 1 : 0);

  res.status(201).json({ ok: true });
});

app.put('/api/agent/store/packages/:packageId', requireRole('agent', 'super_admin'), (req, res) => {
  if (req.user.role === 'agent' && !req.user.store_access) {
    return res.status(403).json({ error: 'Super Admin has not granted Store Access.' });
  }
  const store = db.prepare('SELECT * FROM stores WHERE agent_id = ?').get(req.user.id);
  if (!store) return res.status(404).json({ error: 'Store not found.' });

  const pkg = db.prepare('SELECT base_price FROM packages WHERE id = ?').get(req.params.packageId);
  if (!pkg) return res.status(404).json({ error: 'Package not found.' });

  const { salePrice, subAgentPrice = null, active = true } = req.body || {};
  const base = Number(pkg.base_price);
  const maxMarkupPct = Number(getSettingsMap().max_agent_markup_pct || 100);
  const maxAllowed = Number((base * (1 + maxMarkupPct / 100)).toFixed(2));
  const price = Number(salePrice);

  if (!Number.isFinite(price) || price < base) {
    return res.status(400).json({ error: `Your price cannot be lower than base price (GHS ${base.toFixed(2)}).` });
  }
  if (price > maxAllowed) {
    return res.status(400).json({ error: `Price exceeds Super Admin max markup (${maxMarkupPct}%).` });
  }

  db.prepare(
    'UPDATE store_packages SET sale_price = ?, sub_agent_price = ?, active = ? WHERE store_id = ? AND package_id = ?'
  ).run(Number(price.toFixed(2)), subAgentPrice ? Number(subAgentPrice) : null, active ? 1 : 0, store.id, req.params.packageId);

  res.json({ ok: true });
});

app.delete('/api/agent/store/packages/:packageId', requireRole('agent', 'super_admin'), (req, res) => {
  const store = db.prepare('SELECT * FROM stores WHERE agent_id = ?').get(req.user.id);
  if (!store) return res.status(404).json({ error: 'Store not found.' });
  db.prepare('DELETE FROM store_packages WHERE store_id = ? AND package_id = ?').run(store.id, req.params.packageId);
  res.json({ ok: true });
});

app.put('/api/agent/store/packages', requireRole('agent', 'super_admin'), (req, res) => {
  if (req.user.role === 'agent' && !req.user.store_access) {
    return res.status(403).json({ error: 'Super Admin has not granted Store Access.' });
  }
  const store = db.prepare('SELECT * FROM stores WHERE agent_id = ?').get(req.user.id);
  if (!store) return res.status(404).json({ error: 'Create your store first.' });

  const { updates } = req.body || {};
  if (!Array.isArray(updates)) return res.status(400).json({ error: 'updates array is required.' });

  const maxMarkupPct = Number(getSettingsMap().max_agent_markup_pct || 100);
  const updateStmt = db.prepare(
    'UPDATE store_packages SET sale_price = ?, active = ? WHERE store_id = ? AND package_id = ?'
  );

  for (const item of updates) {
    const pkg = db.prepare('SELECT base_price FROM packages WHERE id = ?').get(item.packageId);
    if (!pkg) continue;
    const base = Number(pkg.base_price);
    const maxAllowed = Number((base * (1 + maxMarkupPct / 100)).toFixed(2));
    const price = Number(item.salePrice);
    if (!Number.isFinite(price) || price < base) {
      return res.status(400).json({ error: `Sale price cannot be lower than platform base price (GHS ${base.toFixed(2)}).` });
    }
    if (price > maxAllowed) {
      return res.status(400).json({ error: `Sale price exceeds Super Admin max markup limit of ${maxMarkupPct}% (max GHS ${maxAllowed.toFixed(2)}).` });
    }
    updateStmt.run(Number(price.toFixed(2)), item.active ? 1 : 0, store.id, item.packageId);
  }

  res.json({ ok: true });
});

app.get('/api/agent/sub-agents', requireRole('agent', 'super_admin'), (req, res) => {
  const recruits = db.prepare(`
    SELECT u.id, u.username, u.email, u.role, u.status, u.created_at,
           s.store_name, s.slug,
           (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id OR o.agent_id = u.id) as sales_count,
           (SELECT COALESCE(SUM(o.sale_price), 0) FROM orders o WHERE o.user_id = u.id OR o.agent_id = u.id) as ghs_sold,
           (SELECT MAX(o.created_at) FROM orders o WHERE o.user_id = u.id OR o.agent_id = u.id) as last_sale
    FROM users u
    LEFT JOIN stores s ON s.agent_id = u.id
    WHERE u.referred_by_user_id = ?
    ORDER BY u.id DESC
  `).all(req.user.id);

  const generatedCodes = db.prepare(
    `SELECT arc.*, u.username as used_by_username
     FROM agent_referral_codes arc
     LEFT JOIN users u ON u.id = arc.used_by_user_id
     WHERE arc.created_by_user_id = ?
     ORDER BY arc.id DESC`
  ).all(req.user.id);

  res.json({
    recruitmentCode: req.user.referral_code,
    generatedCodes,
    recruits,
  });
});

app.get('/api/agent/withdrawals', requireRole('agent', 'super_admin'), (req, res) => {
  const settings = getSettingsMap();
  const maturityGoal = Number(settings.withdrawal_maturity_goal || 100);

  const storeSales = db.prepare(`
    SELECT order_code, network, package_label, agent_profit, status, created_at
    FROM orders
    WHERE agent_id = ? AND agent_profit > 0 AND status != 'Failed'
    ORDER BY id DESC
  `).all(req.user.id);

  const totalStoreEarnings = storeSales.reduce((s, r) => s + Number(r.agent_profit || 0), 0);
  const referralBonuses = db.prepare(
    "SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE user_id = ? AND type = 'REFERRAL BONUS'"
  ).get(req.user.id).total;

  const withdrawnRows = db.prepare(
    "SELECT * FROM withdrawals WHERE agent_id = ? ORDER BY id DESC"
  ).all(req.user.id);

  const reservedOrPaid = withdrawnRows
    .filter((w) => w.status !== 'Rejected')
    .reduce((s, w) => s + Number(w.amount || 0), 0);

  const totalEarned = Number((totalStoreEarnings + Number(referralBonuses || 0)).toFixed(2));
  const availableEarnings = Math.max(0, Number((totalEarned - reservedOrPaid).toFixed(2)));
  const progressPct = maturityGoal > 0 ? Math.min(100, Math.round((availableEarnings / maturityGoal) * 100)) : 100;

  res.json({
    availableEarnings,
    withdrawalBalance: availableEarnings,
    maturityGoal,
    progressPct,
    storeEarningsTotal: Number(totalStoreEarnings.toFixed(2)),
    referralBonusesTotal: Number((referralBonuses || 0).toFixed(2)),
    storeSales,
    withdrawals: withdrawnRows,
  });
});

app.post('/api/agent/withdrawals', requireRole('agent', 'super_admin'), (req, res) => {
  const { withdrawalType = 'Mobile Money', momoNetwork = '', momoNumber = '', momoName = '', amount } = req.body || {};
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'Enter a valid withdrawal amount.' });
  }

  const settings = getSettingsMap();
  const maturityGoal = Number(settings.withdrawal_maturity_goal || 100);

  const storeProfit = db.prepare("SELECT COALESCE(SUM(agent_profit), 0) as total FROM orders WHERE agent_id = ? AND status != 'Failed'").get(req.user.id).total;
  const refBonuses = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE user_id = ? AND type = 'REFERRAL BONUS'").get(req.user.id).total;
  const reserved = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM withdrawals WHERE agent_id = ? AND status != 'Rejected'").get(req.user.id).total;
  const available = Math.max(0, Number(storeProfit) + Number(refBonuses) - Number(reserved));

  if (available < maturityGoal) {
    return res.status(400).json({ error: `Maturity goal not reached. Minimum available balance required is GHS ${maturityGoal.toFixed(2)}.` });
  }
  if (numAmount > available) {
    return res.status(400).json({ error: 'Requested amount exceeds available earnings.' });
  }
  if (withdrawalType === 'Mobile Money' && (!momoNetwork || !momoNumber)) {
    return res.status(400).json({ error: 'Mobile Money network and number are required.' });
  }

  db.prepare(
    "INSERT INTO withdrawals (agent_id, withdrawal_type, momo_network, momo_number, momo_name, amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?)"
  ).run(req.user.id, withdrawalType, momoNetwork, momoNumber, momoName, Number(numAmount.toFixed(2)), new Date().toISOString());

  res.status(201).json({ ok: true, message: 'Withdrawal request submitted for Super Admin processing.' });
});

// ==========================================
// PUBLIC AGENT STOREFRONT (FOR BUYERS & NON-AGENTS)
// ==========================================
app.get('/api/public/store/:identifier', (req, res) => {
  const { identifier } = req.params;
  const store = db.prepare(`
    SELECT s.*, u.status as agent_status, u.store_access, u.first_name, u.last_name
    FROM stores s
    JOIN users u ON u.id = s.agent_id
    WHERE lower(s.slug) = lower(?) OR upper(s.buy_code) = upper(?)
  `).get(identifier, identifier);

  if (!store) {
    return res.status(404).json({ error: 'Store not found.' });
  }
  if (store.agent_status !== 'active' || !store.store_access || !store.admin_approved || store.status !== 'active') {
    return res.status(403).json({ error: 'This store is currently paused or awaiting Super Admin approval.' });
  }

  ensureAgentStorePackages(store.id);

  const packages = db.prepare(`
    SELECT p.id, p.network, p.volume_gb, p.label, sp.sale_price as price
    FROM store_packages sp
    JOIN packages p ON p.id = sp.package_id
    WHERE sp.store_id = ? AND sp.active = 1 AND p.active = 1
    ORDER BY p.sort_order ASC
  `).all(store.id);

  res.json({
    store: {
      id: store.id,
      storeName: store.store_name,
      slug: store.slug,
      buyCode: store.buy_code,
      tagline: store.tagline,
      supportWhatsapp: store.support_whatsapp,
      whatsappCommunityLink: store.whatsapp_community_link,
      logoUrl: store.logo_url,
      announcement: store.announcement,
      accentColor: store.accent_color,
      ownerName: `${store.first_name} ${store.last_name}`,
    },
    packages,
    paymentGateways: getEnabledGatewaysPublic(),
  });
});

app.post('/api/public/store/:identifier/checkout', async (req, res) => {
  try {
    const { identifier } = req.params;
    const { packageId, beneficiaryPhone, buyerEmail, paymentMethod = 'paystack', callbackUrl, momoPhone = '', momoNetwork = '', directMomo } = req.body || {};

    const store = db.prepare(`
      SELECT s.*, u.status as agent_status, u.store_access
      FROM stores s
      JOIN users u ON u.id = s.agent_id
      WHERE lower(s.slug) = lower(?) OR upper(s.buy_code) = upper(?)
    `).get(identifier, identifier);

    if (!store || store.agent_status !== 'active' || !store.store_access || !store.admin_approved || store.status !== 'active') {
      return res.status(403).json({ error: 'This store is unavailable.' });
    }

    const phone = String(beneficiaryPhone || '').replace(/\D/g, '');
    if (!/^\d{9,15}$/.test(phone)) {
      return res.status(400).json({ error: 'Please enter a valid recipient phone number.' });
    }

    const storePkg = db.prepare(`
      SELECT sp.sale_price, p.*
      FROM store_packages sp
      JOIN packages p ON p.id = sp.package_id
      WHERE sp.store_id = ? AND sp.package_id = ? AND sp.active = 1 AND p.active = 1
    `).get(store.id, packageId);

    if (!storePkg) {
      return res.status(404).json({ error: 'Selected package is not available in this store.' });
    }

    const authUser = getAuthUser(req);
    const cleanEmailInput = (authUser?.email || buyerEmail || '').trim();
    const email = cleanEmailInput || `momo_${phone}@bossbundle.com`;

    const salePrice = Number(storePkg.sale_price);

    if (paymentMethod === 'wallet') {
      if (!authUser) return res.status(401).json({ error: 'Please log in to pay with wallet balance.' });
      if (Number(authUser.wallet_balance) < salePrice) {
        return res.status(400).json({ error: 'Insufficient wallet balance.' });
      }
      const before = Number(authUser.wallet_balance);
      const after = Number((before - salePrice).toFixed(2));
      db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(after, authUser.id);

      const storeWalletRef = generateCode('WLT-', 8);
      await notifyCustomerEvent(
        'payment_confirmed',
        {
          userId: authUser.id,
          email: authUser.email,
          phone: phone || authUser.phone,
          whatsapp: authUser.whatsapp || phone || authUser.phone,
          firstName: authUser.first_name,
        },
        {
          reference: storeWalletRef,
          amount: salePrice,
          summary: `${storePkg.network} ${storePkg.label} to ${phone}`,
        }
      ).catch(() => {});

      const order = await createAndDispatchOrder({
        userId: authUser.id,
        buyerEmail: authUser.email,
        storeId: store.id,
        agentId: store.agent_id,
        pkg: storePkg,
        beneficiaryPhone: phone,
        salePrice,
        basePrice: Number(storePkg.base_price),
        paymentMethod: 'wallet',
        paymentReference: storeWalletRef,
      });

      recordTransaction({
        userId: authUser.id,
        type: 'STORE PURCHASE',
        source: 'WALLET',
        amount: -salePrice,
        balanceBefore: before,
        balanceAfter: after,
        orderCode: order.order_code,
        description: `${store.store_name}: ${storePkg.network} ${storePkg.label} to ${phone}`,
      });

      const finalBalance = Number(db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get(authUser.id).wallet_balance);
      return res.json({ paid: true, order, walletBalance: finalBalance });
    }

    const reference = `BB-STR-${generateCode('', 12)}`;
    const cleanMomoPhone = String(momoPhone || phone).replace(/\D/g, '');
    const effectiveMomoNetwork = momoNetwork || storePkg.network || 'MTN';
    const isDirectMomo = paymentMethod === 'paystack' ? directMomo !== false && Boolean(cleanMomoPhone) : false;
    const metadata = {
      buyerEmail: email,
      storeId: store.id,
      agentId: store.agent_id,
      directMomo: isDirectMomo,
      momoPhone: cleanMomoPhone,
      momoNetwork: effectiveMomoNetwork,
      momoProvider: mapGhanaMomoProvider(effectiveMomoNetwork, cleanMomoPhone),
      description: `${store.store_name}: ${storePkg.network} ${storePkg.label}`,
      items: [{ packageId: storePkg.id, beneficiaryPhone: phone, salePrice }],
    };

    db.prepare(
      'INSERT INTO payment_intents (reference, purpose, user_id, provider, amount, metadata_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(reference, 'bundle_checkout', authUser?.id || null, paymentMethod, salePrice, JSON.stringify(metadata), 'pending', new Date().toISOString());

    const origin = getPublicOrigin(req);
    const init = await initializePayment({
      provider: paymentMethod,
      email,
      amount: salePrice,
      reference,
      callbackUrl: callbackUrl || `${origin}/store/${store.slug}?payment_ref=${reference}`,
      webhookUrl: `${origin}/api/payments/${paymentMethod}/webhook`,
      metadata,
    });

    res.json({ paid: false, amount: salePrice, ...init });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ==========================================
// SUPER ADMIN CONTROL CENTER
// ==========================================
app.get('/api/admin/referral-codes', requireRole('super_admin'), (_req, res) => {
  const codes = db.prepare(`
    SELECT arc.*,
           c.username as creator_username, c.role as creator_role,
           u.username as used_by_username, u.email as used_by_email
    FROM agent_referral_codes arc
    JOIN users c ON c.id = arc.created_by_user_id
    LEFT JOIN users u ON u.id = arc.used_by_user_id
    ORDER BY arc.id DESC
    LIMIT 100
  `).all();
  res.json({ codes });
});

app.post('/api/admin/referral-codes', requireRole('super_admin'), (req, res) => {
  const { note = '' } = req.body || {};
  const code = `BB-AG-${generateCode('', 6)}`;
  const now = new Date().toISOString();
  const info = db.prepare(
    "INSERT INTO agent_referral_codes (code, created_by_user_id, note, status, created_at) VALUES (?, ?, ?, 'active', ?)"
  ).run(code, req.user.id, String(note || '').trim() || 'Super Admin Invite', now);
  const created = db.prepare('SELECT * FROM agent_referral_codes WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ok: true, referralCode: code, codeRecord: created });
});

app.get('/api/admin/overview', requireRole('super_admin'), (_req, res) => {
  const settings = getSettingsMap();
  const feePct = Number(settings.withdrawal_fee_pct || 0);

  const orderStats = db.prepare(`
    SELECT
      COUNT(*) as totalOrders,
      SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) as deliveredOrders,
      SUM(CASE WHEN status IN ('Pending', 'Processing', 'Awaiting approval') THEN 1 ELSE 0 END) as pendingOrders,
      SUM(CASE WHEN status = 'Awaiting approval' THEN 1 ELSE 0 END) as awaitingApprovalOrders,
      SUM(CASE WHEN status IN ('Awaiting approval', 'Pending', 'Failed', 'Refunded') THEN 1 ELSE 0 END) as pendingOrFailedOrders,
      COALESCE(SUM(CASE WHEN status NOT IN ('Failed', 'Refunded', 'Awaiting approval') THEN sale_price ELSE 0 END), 0) as grossSales,
      COALESCE(SUM(CASE WHEN status NOT IN ('Failed', 'Refunded', 'Awaiting approval') THEN supplier_cost ELSE 0 END), 0) as supplierCost,
      COALESCE(SUM(CASE WHEN status NOT IN ('Failed', 'Refunded', 'Awaiting approval') THEN agent_profit ELSE 0 END), 0) as agentCommissions,
      COALESCE(SUM(CASE WHEN status NOT IN ('Failed', 'Refunded', 'Awaiting approval') THEN platform_profit ELSE 0 END), 0) as netPlatformProfit
    FROM orders
  `).get();

  const afaRevenue = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM afa_orders WHERE status != 'Cancelled'").get().total;
  const paidWithdrawals = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM withdrawals WHERE status = 'Paid'").get().total;
  const withdrawalFees = Number(((Number(paidWithdrawals || 0) * feePct) / 100).toFixed(2));

  const userStats = db.prepare(`
    SELECT
      COUNT(*) as totalUsers,
      SUM(CASE WHEN role = 'user' THEN 1 ELSE 0 END) as nonAgents,
      SUM(CASE WHEN role = 'agent' THEN 1 ELSE 0 END) as agents,
      COALESCE(SUM(wallet_balance), 0) as totalWalletFloat
    FROM users WHERE role != 'super_admin'
  `).get();

  const activeStores = db.prepare("SELECT COUNT(*) as c FROM stores WHERE status = 'active' AND admin_approved = 1").get().c;
  const pendingUpgrades = db.prepare("SELECT COUNT(*) as c FROM role_upgrade_requests WHERE status = 'Pending'").get().c;
  const pendingWithdrawals = db.prepare("SELECT COUNT(*) as c FROM withdrawals WHERE status = 'Pending'").get().c;
  const openComplaints = db.prepare("SELECT COUNT(*) as c FROM complaints WHERE status = 'Resolving'").get().c;
  const pendingManualPayments = db.prepare("SELECT COUNT(*) as c FROM payment_intents WHERE provider = 'manual_momo' AND status = 'pending'").get().c;
  const unreadNotifications = db.prepare('SELECT COUNT(*) as c FROM admin_notifications WHERE is_read = 0').get().c;
  const notifications = db.prepare('SELECT * FROM admin_notifications ORDER BY id DESC LIMIT 20').all();

  const recentOrders = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 10').all();
  const totalMonetization = Number((Number(orderStats.netPlatformProfit || 0) + Number(afaRevenue || 0) + withdrawalFees).toFixed(2));

  res.json({
    orders: {
      total: orderStats.totalOrders || 0,
      delivered: orderStats.deliveredOrders || 0,
      pending: orderStats.pendingOrders || 0,
      awaitingApproval: orderStats.awaitingApprovalOrders || 0,
      pendingOrFailed: orderStats.pendingOrFailedOrders || 0,
      grossSales: Number((orderStats.grossSales || 0).toFixed(2)),
      supplierCost: Number((orderStats.supplierCost || 0).toFixed(2)),
      agentCommissions: Number((orderStats.agentCommissions || 0).toFixed(2)),
      netPlatformProfit: Number((orderStats.netPlatformProfit || 0).toFixed(2)),
    },
    monetization: {
      netPlatformProfit: Number((orderStats.netPlatformProfit || 0).toFixed(2)),
      afaRevenue: Number((afaRevenue || 0).toFixed(2)),
      withdrawalFees,
      totalMonetization,
      withdrawalFeePct: feePct,
      agentUpgradeFee: Number(settings.agent_upgrade_fee || 0),
    },
    users: {
      total: userStats.totalUsers || 0,
      nonAgents: userStats.nonAgents || 0,
      agents: userStats.agents || 0,
      totalWalletFloat: Number((userStats.totalWalletFloat || 0).toFixed(2)),
    },
    queues: {
      activeStores,
      pendingUpgrades,
      pendingWithdrawals,
      openComplaints,
      pendingManualPayments,
      awaitingApprovalOrders: orderStats.awaitingApprovalOrders || 0,
      pendingOrFailedOrders: orderStats.pendingOrFailedOrders || 0,
      unreadNotifications,
    },
    notifications,
    recentOrders,
    runtimeInfo: {
      isRender: Boolean(process.env.RENDER || process.env.RENDER_SERVICE_ID || process.env.RENDER_EXTERNAL_URL),
      hasPersistentDbPath: Boolean(process.env.DATABASE_PATH),
      dbPath: DB_PATH,
      hasOrderMartEnvKey: Boolean(String(process.env.ORDERMART_API_KEY || process.env.SUPPLIER_API_KEY || '').trim()),
      hasPaystackEnvKey: Boolean(String(process.env.PAYSTACK_SECRET_KEY || '').trim()),
      hasHubtelEnvCreds: Boolean(
        String(process.env.HUBTEL_CLIENT_ID || '').trim() &&
          String(process.env.HUBTEL_CLIENT_SECRET || '').trim() &&
          String(process.env.HUBTEL_MERCHANT_ACCOUNT || '').trim()
      ),
    },
  });
});

app.get('/api/admin/backup', requireRole('super_admin'), (_req, res) => {
  const backup = {
    exportedAt: new Date().toISOString(),
    version: 1,
    settings: db.prepare('SELECT key, value FROM platform_settings').all(),
    suppliers: db.prepare('SELECT * FROM supplier_apis').all(),
    gateways: db.prepare('SELECT * FROM payment_gateways').all(),
    packages: db.prepare('SELECT * FROM packages').all(),
  };
  res.json(backup);
});

app.post('/api/admin/restore', requireRole('super_admin'), (req, res) => {
  const b = req.body || {};
  if (!b || (!Array.isArray(b.settings) && !Array.isArray(b.suppliers) && !Array.isArray(b.gateways) && !Array.isArray(b.packages))) {
    return res.status(400).json({ error: 'Invalid backup JSON file.' });
  }
  const now = new Date().toISOString();
  if (Array.isArray(b.settings)) {
    const upsertSetting = db.prepare('INSERT INTO platform_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const s of b.settings) {
      if (s?.key) upsertSetting.run(String(s.key), String(s.value ?? ''));
    }
  }
  if (Array.isArray(b.suppliers)) {
    for (const sup of b.suppliers) {
      if (!sup?.name || !sup?.base_url) continue;
      const existing = db.prepare('SELECT id FROM supplier_apis WHERE id = ?').get(sup.id);
      if (existing) {
        db.prepare(
          `UPDATE supplier_apis SET
            name = ?, enabled = ?, base_url = ?, auth_type = ?, auth_header_name = ?,
            api_key = ?, api_secret = ?, endpoint_path = ?, test_endpoint_path = ?, balance_endpoint_path = ?,
            http_method = ?, payload_template = ?, network_map_json = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          sup.name,
          sup.enabled ? 1 : 0,
          sup.base_url,
          sup.auth_type || 'x-api-key',
          sup.auth_header_name || 'Authorization',
          sup.api_key || '',
          sup.api_secret || '',
          sup.endpoint_path || '/orders',
          sup.test_endpoint_path || '/bundles',
          sup.balance_endpoint_path || '/balance',
          sup.http_method || 'POST',
          sup.payload_template || '{"phone_number":"{{phone}}","bundle":"{{bundle_code}}","reference":"{{reference}}"}',
          sup.network_map_json || '{"MTN":"MTN","TELECEL":"TELECEL","AT - iShare":"AT","AT - BigTime":"ATBT"}',
          now,
          existing.id
        );
      } else {
        db.prepare(
          `INSERT INTO supplier_apis (name, enabled, base_url, auth_type, auth_header_name, api_key, api_secret, endpoint_path, test_endpoint_path, balance_endpoint_path, http_method, payload_template, network_map_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          sup.name,
          sup.enabled ? 1 : 0,
          sup.base_url,
          sup.auth_type || 'x-api-key',
          sup.auth_header_name || 'Authorization',
          sup.api_key || '',
          sup.api_secret || '',
          sup.endpoint_path || '/orders',
          sup.test_endpoint_path || '/bundles',
          sup.balance_endpoint_path || '/balance',
          sup.http_method || 'POST',
          sup.payload_template || '{"phone_number":"{{phone}}","bundle":"{{bundle_code}}","reference":"{{reference}}"}',
          sup.network_map_json || '{"MTN":"MTN","TELECEL":"TELECEL","AT - iShare":"AT","AT - BigTime":"ATBT"}',
          now
        );
      }
    }
  }
  if (Array.isArray(b.gateways)) {
    for (const gw of b.gateways) {
      if (!gw?.provider) continue;
      db.prepare('UPDATE payment_gateways SET enabled = ?, mode = ?, config_json = ?, updated_at = ? WHERE provider = ?').run(
        gw.enabled ? 1 : 0,
        gw.mode || 'live',
        typeof gw.config_json === 'string' ? gw.config_json : JSON.stringify(gw.config_json || {}),
        now,
        gw.provider
      );
    }
  }
  clearNetworkMonitorCache();
  res.json({ ok: true, message: 'Settings, gateways & supplier APIs restored successfully.' });
});

app.get('/api/admin/users', requireRole('super_admin'), (_req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.username, u.email, u.first_name, u.last_name, u.phone, u.business_name,
           u.role, u.status, u.store_access, u.api_access, u.wallet_balance, u.created_at,
           s.store_name, s.slug as store_slug, s.status as store_status,
           (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) as order_count
    FROM users u
    LEFT JOIN stores s ON s.agent_id = u.id
    ORDER BY u.id DESC
  `).all();
  res.json({ users: users.map((u) => ({ ...u, store_access: Boolean(u.store_access), api_access: Boolean(u.api_access) })) });
});

app.patch('/api/admin/users/:id', requireRole('super_admin'), (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });

  const { role, status, storeAccess, apiAccess } = req.body || {};
  const nextRole = role ?? target.role;
  const nextStatus = status ?? target.status;
  const nextStoreAccess = storeAccess !== undefined ? (storeAccess ? 1 : 0) : target.store_access;
  const nextApiAccess = apiAccess !== undefined ? (apiAccess ? 1 : 0) : target.api_access;

  db.prepare('UPDATE users SET role = ?, status = ?, store_access = ?, api_access = ? WHERE id = ?').run(
    nextRole,
    nextStatus,
    nextStoreAccess,
    nextApiAccess,
    target.id
  );
  res.json({ ok: true });
});

app.post('/api/admin/users/:id/wallet', requireRole('super_admin'), (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });

  const { action = 'credit', amount, note = 'Super Admin adjustment' } = req.body || {};
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) {
    return res.status(400).json({ error: 'Amount must be greater than zero.' });
  }

  const before = Number(target.wallet_balance);
  const delta = action === 'debit' ? -num : num;
  const after = Number((before + delta).toFixed(2));
  if (after < 0) return res.status(400).json({ error: 'Cannot debit below GHS 0.00.' });

  db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(after, target.id);
  recordTransaction({
    userId: target.id,
    type: action === 'debit' ? 'ADMIN DEBIT' : 'ADMIN CREDIT',
    source: 'SUPER ADMIN',
    amount: delta,
    balanceBefore: before,
    balanceAfter: after,
    description: note,
  });

  res.json({ ok: true, walletBalance: after });
});

app.get('/api/admin/role-upgrades', requireRole('super_admin'), (_req, res) => {
  const requests = db.prepare(`
    SELECT r.*, u.username, u.email, u.first_name, u.last_name, u.phone
    FROM role_upgrade_requests r
    JOIN users u ON u.id = r.user_id
    ORDER BY r.id DESC
  `).all();
  res.json({ requests });
});

app.post('/api/admin/role-upgrades/:id/review', requireRole('super_admin'), (req, res) => {
  const reqRow = db.prepare('SELECT * FROM role_upgrade_requests WHERE id = ?').get(req.params.id);
  if (!reqRow) return res.status(404).json({ error: 'Request not found' });

  const { decision, grantStoreAccess = true, grantApiAccess = false, adminNote = '' } = req.body || {};
  if (!['Approved', 'Rejected'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
  }

  db.prepare('UPDATE role_upgrade_requests SET status = ?, reviewed_by = ?, admin_note = ? WHERE id = ?').run(
    decision,
    req.user.id,
    adminNote,
    reqRow.id
  );

  if (decision === 'Approved') {
    db.prepare("UPDATE users SET role = 'agent', store_access = ?, api_access = ?, business_name = ? WHERE id = ?").run(
      grantStoreAccess ? 1 : 0,
      grantApiAccess ? 1 : 0,
      reqRow.business_name,
      reqRow.user_id
    );
  }

  res.json({ ok: true });
});

app.get('/api/admin/stores', requireRole('super_admin'), (_req, res) => {
  const stores = db.prepare(`
    SELECT s.*, u.username, u.email, u.store_access, u.status as agent_status,
           (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id) as total_orders,
           (SELECT COALESCE(SUM(o.sale_price), 0) FROM orders o WHERE o.store_id = s.id) as gross_sales,
           (SELECT COALESCE(SUM(o.agent_profit), 0) FROM orders o WHERE o.store_id = s.id) as agent_earnings
    FROM stores s
    JOIN users u ON u.id = s.agent_id
    ORDER BY s.id DESC
  `).all();
  res.json({ stores });
});

app.patch('/api/admin/stores/:id', requireRole('super_admin'), (req, res) => {
  const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.params.id);
  if (!store) return res.status(404).json({ error: 'Store not found' });

  const { status, adminApproved } = req.body || {};
  db.prepare('UPDATE stores SET status = ?, admin_approved = ? WHERE id = ?').run(
    status ?? store.status,
    adminApproved !== undefined ? (adminApproved ? 1 : 0) : store.admin_approved,
    store.id
  );
  res.json({ ok: true });
});

app.get('/api/admin/packages', requireRole('super_admin'), (_req, res) => {
  const packages = db.prepare('SELECT * FROM packages ORDER BY sort_order ASC, id ASC').all();
  res.json({ packages });
});

app.post('/api/admin/packages', requireRole('super_admin'), (req, res) => {
  const { network, volumeGb, label, supplierCost, basePrice, nonAgentPrice } = req.body || {};
  if (!network || !volumeGb || !basePrice || !nonAgentPrice) {
    return res.status(400).json({ error: 'Network, volume, base price, and non-agent price are required.' });
  }
  const sCost = supplierCost !== undefined && supplierCost !== '' ? Number(supplierCost) : Number((Number(basePrice) * 0.92).toFixed(2));
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM packages').get().m;
  const info = db.prepare(
    'INSERT INTO packages (network, volume_gb, label, supplier_cost, base_price, non_agent_price, active, sort_order) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
  ).run(network, Number(volumeGb), label || `${volumeGb}GB`, sCost, Number(basePrice), Number(nonAgentPrice), maxSort + 1);
  res.status(201).json({ id: info.lastInsertRowid });
});

app.patch('/api/admin/packages/:id', requireRole('super_admin'), (req, res) => {
  const pkg = db.prepare('SELECT * FROM packages WHERE id = ?').get(req.params.id);
  if (!pkg) return res.status(404).json({ error: 'Package not found' });
  const { supplierCost, basePrice, nonAgentPrice, active } = req.body || {};
  db.prepare('UPDATE packages SET supplier_cost = ?, base_price = ?, non_agent_price = ?, active = ? WHERE id = ?').run(
    supplierCost !== undefined ? Number(supplierCost) : pkg.supplier_cost,
    basePrice !== undefined ? Number(basePrice) : pkg.base_price,
    nonAgentPrice !== undefined ? Number(nonAgentPrice) : pkg.non_agent_price,
    active !== undefined ? (active ? 1 : 0) : pkg.active,
    pkg.id
  );
  res.json({ ok: true });
});

app.get('/api/admin/orders', requireRole('super_admin'), (req, res) => {
  const { status = '', network = '' } = req.query;
  let sql = `
    SELECT o.*, u.email as user_email, u.username as user_name, s.store_name
    FROM orders o
    LEFT JOIN users u ON u.id = o.user_id
    LEFT JOIN stores s ON s.id = o.store_id
    WHERE 1=1
  `;
  const params = [];
  if (status) {
    sql += ' AND o.status = ?';
    params.push(status);
  }
  if (network) {
    sql += ' AND o.network = ?';
    params.push(network);
  }
  sql += ' ORDER BY o.id DESC LIMIT 250';
  const orders = db.prepare(sql).all(...params);
  res.json({ orders });
});

app.patch('/api/admin/orders/:id', requireRole('super_admin'), async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const { status, refundWallet = true } = req.body || {};
  if (!['Pending', 'Processing', 'Awaiting approval', 'Delivered', 'Failed', 'Refunded'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  // Refund customer once if transitioning to Failed or Refunded
  if ((status === 'Failed' || status === 'Refunded') && order.status !== status && refundWallet) {
    const refunded = await refundOrderAutomatically(
      order.id,
      'SUPER ADMIN',
      `Refund for ${status.toLowerCase()} order ${order.order_code}`,
      status
    );
    return res.json({ ok: true, refunded });
  }

  db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), order.id);
  if (status === 'Delivered' && order.status !== 'Delivered') {
    await notifyCustomerEvent(
      'order_delivered',
      {
        userId: order.user_id || null,
        email: order.buyer_email || '',
        phone: order.beneficiary_phone || '',
        whatsapp: order.beneficiary_phone || '',
      },
      {
        orderCode: order.order_code,
        network: order.network,
        packageLabel: order.package_label,
        beneficiaryPhone: order.beneficiary_phone,
        amount: order.sale_price,
      }
    ).catch(() => {});
  }
  res.json({ ok: true });
});

app.post('/api/admin/orders/:id/dispatch', requireRole('super_admin'), async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  if (order.supplier_dispatched_at || ['Delivered', 'Processing', 'Failed', 'Refunded'].includes(order.status)) {
    return res.status(409).json({
      error: `Order ${order.order_code} was already dispatched/finalized (${order.status}) and cannot be re-sent.`,
    });
  }

  if (order.status === 'Awaiting approval') {
    try {
      const updatedOrder = await retryOrderDispatch(order.id);
      return res.json({
        ok: true,
        order: updatedOrder,
        result: {
          status: updatedOrder.status,
          source: updatedOrder.fulfillment_source,
          response: updatedOrder.fulfillment_response,
        },
      });
    } catch (err) {
      return res.status(409).json({ error: err?.message || 'Unable to retry order' });
    }
  }

  const result = await dispatchOrderToSupplier(order);
  if (result.blocked) {
    return res.status(409).json({ error: result.response });
  }

  db.prepare('UPDATE orders SET status = ?, fulfillment_source = ?, fulfillment_response = ?, customer_notice = ?, next_retry_at = ?, updated_at = ? WHERE id = ?').run(
    result.status,
    result.source,
    result.response,
    result.customerNotice || '',
    result.status === 'Awaiting approval' ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : '',
    new Date().toISOString(),
    order.id
  );

  if (result.status === 'Failed' && result.shouldRefund) {
    await refundOrderAutomatically(order.id, 'AUTO REFUND', `Auto-refund (${order.order_code}): ${result.response}`, 'Failed');
  }

  res.json({ ok: true, result });
});

app.post('/api/admin/orders/:id/retry', requireRole('super_admin'), async (req, res) => {
  try {
    const updatedOrder = await retryOrderDispatch(req.params.id);
    res.json({
      ok: true,
      order: updatedOrder,
      status: updatedOrder.status,
      response: updatedOrder.fulfillment_response,
    });
  } catch (err) {
    const msg = err?.message || 'Retry failed';
    const statusCode = /not found/i.test(msg) ? 404 : /already|cannot be retried/i.test(msg) ? 409 : 500;
    res.status(statusCode).json({ error: msg });
  }
});

app.post('/api/admin/orders/:id/refund', requireRole('super_admin'), async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status === 'Delivered' || order.status === 'Refunded') {
    return res.status(409).json({ error: `Order ${order.order_code} is already ${order.status}.` });
  }
  const result = await refundOrderAutomatically(
    order.id,
    'SUPER ADMIN',
    req.body?.reason || `Refunded by Super Admin (${order.order_code})`,
    'Refunded'
  );
  res.json({ ok: true, ...result });
});

app.post('/api/admin/orders/process-awaiting', requireRole('super_admin'), async (_req, res) => {
  try {
    const summary = await processAwaitingApprovalQueue();
    res.json({ ok: true, ...summary });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Queue processing failed' });
  }
});

app.get('/api/admin/notifications', requireRole('super_admin'), (_req, res) => {
  const notifications = db.prepare('SELECT * FROM admin_notifications ORDER BY id DESC LIMIT 50').all();
  const unreadCount = db.prepare('SELECT COUNT(*) as c FROM admin_notifications WHERE is_read = 0').get().c;
  res.json({ notifications, unreadCount });
});

app.post('/api/admin/notifications/read', requireRole('super_admin'), (req, res) => {
  const { id } = req.body || {};
  if (id) {
    db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE id = ?').run(Number(id));
  } else {
    db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE is_read = 0').run();
  }
  res.json({ ok: true });
});

app.get('/api/admin/afa-orders', requireRole('super_admin'), (_req, res) => {
  const orders = db.prepare(`
    SELECT a.*, u.email as user_email, u.username
    FROM afa_orders a
    JOIN users u ON u.id = a.user_id
    ORDER BY a.id DESC
  `).all();
  res.json({ orders });
});

app.patch('/api/admin/afa-orders/:id', requireRole('super_admin'), (req, res) => {
  const { status } = req.body || {};
  db.prepare('UPDATE afa_orders SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/withdrawals', requireRole('super_admin'), (_req, res) => {
  const withdrawals = db.prepare(`
    SELECT w.*, u.username, u.email, u.first_name, u.last_name
    FROM withdrawals w
    JOIN users u ON u.id = w.agent_id
    ORDER BY w.id DESC
  `).all();
  res.json({ withdrawals });
});

app.post('/api/admin/withdrawals/:id/review', requireRole('super_admin'), (req, res) => {
  const w = db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(req.params.id);
  if (!w) return res.status(404).json({ error: 'Withdrawal not found' });

  const { status, adminNote = '' } = req.body || {};
  if (!['Approved', 'Paid', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  // If Paid & Wallet Credit, credit agent wallet automatically
  if (status === 'Paid' && w.status !== 'Paid' && w.withdrawal_type === 'Wallet Credit') {
    const agent = db.prepare('SELECT * FROM users WHERE id = ?').get(w.agent_id);
    if (agent) {
      const before = Number(agent.wallet_balance);
      const after = Number((before + Number(w.amount)).toFixed(2));
      db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(after, agent.id);
      recordTransaction({
        userId: agent.id,
        type: 'WITHDRAWAL',
        source: 'SUPER ADMIN',
        amount: Number(w.amount),
        balanceBefore: before,
        balanceAfter: after,
        description: 'Agent reward earnings transferred to wallet',
      });
    }
  }

  db.prepare('UPDATE withdrawals SET status = ?, admin_note = ? WHERE id = ?').run(status, adminNote, w.id);
  res.json({ ok: true });
});

app.get('/api/admin/complaints', requireRole('super_admin'), (_req, res) => {
  const complaints = db.prepare(`
    SELECT c.*, u.email as user_email, u.username
    FROM complaints c
    JOIN users u ON u.id = c.user_id
    ORDER BY c.id DESC
  `).all();
  res.json({ complaints });
});

app.patch('/api/admin/complaints/:id', requireRole('super_admin'), (req, res) => {
  const { status, adminReply = '' } = req.body || {};
  db.prepare('UPDATE complaints SET status = ?, admin_reply = ? WHERE id = ?').run(status, adminReply, req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/manual-payments', requireRole('super_admin'), (_req, res) => {
  const intents = db.prepare(`
    SELECT pi.*, u.email as user_email, u.username
    FROM payment_intents pi
    LEFT JOIN users u ON u.id = pi.user_id
    WHERE pi.provider = 'manual_momo'
    ORDER BY pi.id DESC
    LIMIT 100
  `).all();
  res.json({ intents });
});

app.post('/api/admin/manual-payments/:reference/approve', requireRole('super_admin'), async (req, res) => {
  try {
    const result = await settlePaymentIntent(req.params.reference, 'MANUAL MOMO');
    res.json({ ok: true, result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ==========================================
// SUPER ADMIN INTEGRATIONS & SETTINGS HUB
// ==========================================
app.get('/api/admin/integrations', requireRole('super_admin'), (_req, res) => {
  const gateways = db
    .prepare("SELECT * FROM payment_gateways WHERE provider != 'manual_momo' ORDER BY id ASC")
    .all()
    .map((g) => {
      const cfg = JSON.parse(g.config_json || '{}');
      if (g.provider === 'paystack') {
        const creds = getPaystackCredentials(cfg);
        return {
          ...g,
          enabled: Boolean(g.enabled || creds.secretKey),
          mode: creds.secretKey.startsWith('sk_live_') ? 'live' : creds.secretKey ? 'test' : g.mode,
          envConfigured: creds.envConfigured,
          config: {
            ...cfg,
            publicKey: creds.publicKey,
            secretKey: creds.envConfigured ? `${creds.secretKey.slice(0, 10)}••••••••` : creds.secretKey,
            webhookSecret: process.env.PAYSTACK_WEBHOOK_SECRET ? '•••••••• (from Render env)' : cfg.webhookSecret || '',
            currency: creds.currency,
          },
        };
      }
      if (g.provider === 'hubtel') {
        const creds = getHubtelCredentials(cfg);
        return {
          ...g,
          enabled: Boolean(g.enabled || creds.hasLiveCreds),
          mode: creds.hasLiveCreds ? 'live' : g.mode,
          envConfigured: creds.envConfigured,
          config: {
            ...cfg,
            clientId: creds.clientId,
            clientSecret: creds.envConfigured && creds.clientSecret ? `${creds.clientSecret.slice(0, 6)}••••••••` : creds.clientSecret,
            merchantAccountNumber: creds.merchantAccountNumber,
            webhookSecret: process.env.HUBTEL_WEBHOOK_SECRET ? '•••••••• (from Render env)' : creds.webhookSecret || '',
          },
        };
      }
      return {
        ...g,
        enabled: Boolean(g.enabled),
        config: cfg,
      };
    });
  const envSupplierKey = String(process.env.ORDERMART_API_KEY || process.env.SUPPLIER_API_KEY || '').trim();
  const suppliers = db.prepare('SELECT * FROM supplier_apis ORDER BY id ASC').all().map((s, idx) => ({
    ...s,
    enabled: Boolean(s.enabled || (idx === 0 && envSupplierKey)),
    api_key: s.api_key || (idx === 0 && envSupplierKey ? `${envSupplierKey.slice(0, 10)}••••••••` : ''),
    envConfigured: Boolean(idx === 0 && !s.api_key && envSupplierKey),
    network_map: JSON.parse(s.network_map_json || '{}'),
  }));
  const settings = getSettingsMap();
  const logs = db.prepare('SELECT * FROM api_logs ORDER BY id DESC LIMIT 40').all();
  const messageLogs = db.prepare("SELECT * FROM customer_messages WHERE channel != 'in_app' ORDER BY id DESC LIMIT 50").all();
  const msgCfg = getMessagingConfig();
  const safeSettings = {
    ...settings,
    email_provider: msgCfg.email.provider,
    email_from: msgCfg.email.from,
    email_api_key: msgCfg.email.envConfigured ? `${msgCfg.email.apiKey.slice(0, 6)}••••••••` : settings.email_api_key || '',
    sms_provider: msgCfg.sms.provider,
    sms_api_key: msgCfg.sms.envConfigured ? `${msgCfg.sms.apiKey.slice(0, 6)}••••••••` : settings.sms_api_key || '',
    whatsapp_provider: msgCfg.whatsapp.provider,
    whatsapp_api_key: msgCfg.whatsapp.envConfigured ? `${msgCfg.whatsapp.apiKey.slice(0, 6)}••••••••` : settings.whatsapp_api_key || '',
  };

  res.json({
    gateways,
    suppliers,
    settings: safeSettings,
    logs,
    messageLogs,
    messagingStatus: {
      emailProvider: msgCfg.email.provider,
      emailConfigured: Boolean(
        msgCfg.email.provider !== 'disabled' && (msgCfg.email.apiKey || msgCfg.email.webhookUrl)
      ),
      emailEnv: msgCfg.email.envConfigured,
      smsProvider: msgCfg.sms.provider,
      smsConfigured: Boolean(
        msgCfg.sms.provider !== 'disabled' && (msgCfg.sms.apiKey || msgCfg.sms.webhookUrl)
      ),
      smsEnv: msgCfg.sms.envConfigured,
      whatsappProvider: msgCfg.whatsapp.provider,
      whatsappConfigured: Boolean(
        msgCfg.whatsapp.provider !== 'disabled' &&
          (msgCfg.whatsapp.webhookUrl ||
            (msgCfg.whatsapp.apiKey && (msgCfg.whatsapp.phoneNumberId || msgCfg.whatsapp.instanceId)))
      ),
      whatsappEnv: msgCfg.whatsapp.envConfigured,
    },
  });
});

app.get('/api/notifications', requireAuth, (req, res) => {
  const messages = db
    .prepare(
      "SELECT * FROM customer_messages WHERE user_id = ? AND channel = 'in_app' ORDER BY id DESC LIMIT 40"
    )
    .all(req.user.id);
  const unreadCount = db
    .prepare(
      "SELECT COUNT(*) as c FROM customer_messages WHERE user_id = ? AND channel = 'in_app' AND is_read = 0"
    )
    .get(req.user.id).c;
  res.json({ messages, unreadCount });
});

app.post('/api/notifications/read', requireAuth, (req, res) => {
  const { id } = req.body || {};
  if (id) {
    db.prepare('UPDATE customer_messages SET is_read = 1 WHERE id = ? AND user_id = ?').run(Number(id), req.user.id);
  } else {
    db.prepare('UPDATE customer_messages SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  }
  res.json({ ok: true });
});

app.post('/api/admin/messaging/test', requireRole('super_admin'), async (req, res) => {
  try {
    const { email = '', phone = '', eventType = 'welcome' } = req.body || {};
    if (!email && !phone) {
      return res.status(400).json({ error: 'Enter at least a test Email or Phone/WhatsApp number.' });
    }
    const results = await notifyCustomerEvent(
      eventType,
      {
        email: String(email).trim(),
        phone: String(phone).trim(),
        whatsapp: String(phone).trim(),
        firstName: 'Test Customer',
        username: 'testbuyer',
      },
      {
        orderCode: `TEST-MSG-${generateCode('', 6)}`,
        reference: `BB-TEST-${generateCode('', 6)}`,
        amount: 25,
        network: 'MTN',
        packageLabel: '5GB',
        beneficiaryPhone: phone || '0536072060',
        summary: 'MTN 5GB Bundle',
      }
    );
    res.json({ ok: true, results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/integrations/gateway/:provider', requireRole('super_admin'), (req, res) => {
  const { provider } = req.params;
  const existing = db.prepare('SELECT * FROM payment_gateways WHERE provider = ?').get(provider);
  if (!existing) return res.status(404).json({ error: 'Payment gateway not found' });

  const { enabled, mode, config } = req.body || {};
  const existingCfg = JSON.parse(existing.config_json || '{}');
  const nextCfg = { ...(config || {}) };
  // Never overwrite real secret with masked env placeholder
  for (const key of ['secretKey', 'webhookSecret', 'clientSecret']) {
    if (typeof nextCfg[key] === 'string' && nextCfg[key].includes('••••')) {
      nextCfg[key] = existingCfg[key] || '';
    }
  }
  const mergedConfig = { ...existingCfg, ...nextCfg };

  db.prepare('UPDATE payment_gateways SET enabled = ?, mode = ?, config_json = ?, updated_at = ? WHERE provider = ?').run(
    enabled !== undefined ? (enabled ? 1 : 0) : existing.enabled,
    mode || existing.mode,
    JSON.stringify(mergedConfig),
    new Date().toISOString(),
    provider
  );
  res.json({ ok: true });
});

app.post('/api/admin/integrations/gateway/:provider/test', requireRole('super_admin'), async (req, res) => {
  const { provider } = req.params;
  const gw = getGateway(provider);
  if (!gw) return res.status(404).json({ error: 'Gateway not found' });

  try {
    if (provider === 'paystack') {
      const secretKey = gw.config.secretKey;
      if (!secretKey) {
        return res.json({ ok: true, mode: 'sandbox', message: 'No Secret Key entered yet — running cleanly in Paystack Sandbox Mode.' });
      }
      const r = await fetch('https://api.paystack.co/bank?country=ghana', {
        headers: { Authorization: `Bearer ${secretKey}` },
      });
      const data = await r.json();
      logApiActivity('payment', 'paystack', '/bank?country=ghana', r.status, Boolean(data.status), data.message || 'Connection tested');
      return res.json({
        ok: Boolean(data.status),
        message: data.status ? `Paystack Connected! (${data.data?.length || 0} Ghana banks reachable)` : data.message,
      });
    }

    if (provider === 'flutterwave') {
      const secretKey = gw.config.secretKey;
      if (!secretKey) {
        return res.json({ ok: true, mode: 'sandbox', message: 'No Secret Key entered yet — running in Flutterwave Sandbox Mode.' });
      }
      const r = await fetch('https://api.flutterwave.com/v3/banks/GH', {
        headers: { Authorization: `Bearer ${secretKey}` },
      });
      const data = await r.json();
      logApiActivity('payment', 'flutterwave', '/v3/banks/GH', r.status, data.status === 'success', data.message || 'Tested');
      return res.json({ ok: data.status === 'success', message: data.message || 'Flutterwave test completed' });
    }

    if (provider === 'hubtel') {
      const { clientId, clientSecret, merchantAccountNumber } = gw.config || {};
      if (!clientId && !clientSecret && !merchantAccountNumber) {
        return res.json({
          ok: true,
          mode: 'sandbox',
          message: 'No Hubtel credentials entered yet — enter Client ID, Client Secret & Merchant Account Number to test live https://payproxyapi.hubtel.com/items/initiate.',
        });
      }
      if (!clientId || !clientSecret || !merchantAccountNumber) {
        return res.status(400).json({
          ok: false,
          message: 'Hubtel requires Client ID, Client Secret, and Merchant Account Number.',
        });
      }
      const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const statusUrl = `https://api-txnstatus.hubtel.com/transactions/${encodeURIComponent(merchantAccountNumber)}/status?clientReference=BB-PING-CHECK`;
      const r = await fetchWithTimeout(statusUrl, { headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } }, 12000);
      const text = await r.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch {
        data = {};
      }
      const authOk = r.status !== 401 && r.status !== 403 && r.status < 500;
      const msg = authOk
        ? `Hubtel Authenticated! Merchant ${merchantAccountNumber} reachable (HTTP ${r.status}). Checkout endpoint https://payproxyapi.hubtel.com/items/initiate is ready.`
        : `Hubtel auth failed (HTTP ${r.status}): ${data?.message || 'Check your Client ID, Client Secret, and Merchant Account Number.'}`;
      logApiActivity('payment', 'hubtel', '/transactions/status (test)', r.status, authOk, msg);
      return res.status(authOk ? 200 : 400).json({ ok: authOk, status: r.status, message: msg });
    }

    res.json({ ok: true, message: `${gw.display_name} configuration saved and active.` });
  } catch (err) {
    logApiActivity('payment', provider, '/test', 500, false, err.message);
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.post('/api/admin/integrations/supplier', requireRole('super_admin'), (req, res) => {
  const {
    name,
    enabled = false,
    baseUrl = '',
    authType = 'bearer',
    authHeaderName = 'Authorization',
    apiKey = '',
    apiSecret = '',
    endpointPath = '/orders',
    testEndpointPath = '',
    balanceEndpointPath = '',
    httpMethod = 'POST',
    payloadTemplate = '{"network":"{{network_code}}","volume":"{{volume_gb}}","phone":"{{phone}}","reference":"{{reference}}"}',
    networkMap = { 'AT - iShare': 'ishare', TELECEL: 'telecel', MTN: 'mtn', 'AT - BigTime': 'bigtime' },
  } = req.body || {};

  if (!name) return res.status(400).json({ error: 'Supplier API name is required.' });

  const normalized = normalizeSupplierConfig({
    name,
    enabled: enabled ? 1 : 0,
    base_url: String(baseUrl).trim(),
    auth_type: authType,
    auth_header_name: authHeaderName,
    api_key: apiKey,
    api_secret: apiSecret,
    endpoint_path: endpointPath,
    test_endpoint_path: testEndpointPath,
    balance_endpoint_path: balanceEndpointPath,
    http_method: httpMethod,
    payload_template: payloadTemplate,
    network_map_json: JSON.stringify(networkMap),
  });

  const info = db.prepare(
    `INSERT INTO supplier_apis (name, enabled, base_url, auth_type, auth_header_name, api_key, api_secret, endpoint_path, test_endpoint_path, balance_endpoint_path, http_method, payload_template, network_map_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    normalized.name,
    normalized.enabled ? 1 : 0,
    normalized.base_url,
    normalized.auth_type,
    normalized.auth_header_name,
    normalized.api_key,
    normalized.api_secret,
    normalized.endpoint_path,
    normalized.test_endpoint_path,
    normalized.balance_endpoint_path,
    normalized.http_method,
    normalized.payload_template,
    normalized.network_map_json,
    new Date().toISOString()
  );

  res.status(201).json({ id: info.lastInsertRowid });
});

app.put('/api/admin/integrations/supplier/:id', requireRole('super_admin'), (req, res) => {
  const existing = db.prepare('SELECT * FROM supplier_apis WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Supplier API not found' });

  const b = req.body || {};
  const incomingKey =
    b.apiKey !== undefined && typeof b.apiKey === 'string' && !b.apiKey.includes('••••')
      ? String(b.apiKey).replace(/^Bearer\s+/i, '').trim()
      : existing.api_key;
  const normalized = normalizeSupplierConfig({
    name: b.name ?? existing.name,
    enabled: b.enabled !== undefined ? (b.enabled ? 1 : 0) : existing.enabled,
    base_url: b.baseUrl !== undefined ? String(b.baseUrl).trim() : existing.base_url,
    auth_type: b.authType ?? existing.auth_type,
    auth_header_name: b.authHeaderName ?? existing.auth_header_name,
    api_key: incomingKey,
    api_secret: b.apiSecret ?? existing.api_secret,
    endpoint_path: b.endpointPath ?? existing.endpoint_path,
    test_endpoint_path: b.testEndpointPath !== undefined ? String(b.testEndpointPath).trim() : existing.test_endpoint_path,
    balance_endpoint_path: b.balanceEndpointPath !== undefined ? String(b.balanceEndpointPath).trim() : existing.balance_endpoint_path,
    http_method: b.httpMethod ?? existing.http_method,
    payload_template: b.payloadTemplate ?? existing.payload_template,
    network_map_json: b.networkMap ? JSON.stringify(b.networkMap) : existing.network_map_json,
  });

  db.prepare(
    `UPDATE supplier_apis SET
      name = ?, enabled = ?, base_url = ?, auth_type = ?, auth_header_name = ?,
      api_key = ?, api_secret = ?, endpoint_path = ?, test_endpoint_path = ?, balance_endpoint_path = ?, http_method = ?,
      payload_template = ?, network_map_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    normalized.name,
    normalized.enabled ? 1 : 0,
    normalized.base_url,
    normalized.auth_type,
    normalized.auth_header_name,
    normalized.api_key,
    normalized.api_secret,
    normalized.endpoint_path,
    normalized.test_endpoint_path,
    normalized.balance_endpoint_path,
    normalized.http_method,
    normalized.payload_template,
    normalized.network_map_json,
    new Date().toISOString(),
    existing.id
  );
  res.json({ ok: true });
});

app.delete('/api/admin/integrations/supplier/:id', requireRole('super_admin'), (req, res) => {
  db.prepare('DELETE FROM supplier_apis WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/integrations/supplier/:id/test', requireRole('super_admin'), async (req, res) => {
  const saved = db.prepare('SELECT * FROM supplier_apis WHERE id = ?').get(req.params.id);
  if (!saved) return res.status(404).json({ error: 'Supplier API not found' });

  const b = req.body || {};
  const envSupplierKey = String(process.env.ORDERMART_API_KEY || process.env.SUPPLIER_API_KEY || '').trim();
  const s = {
    ...saved,
    base_url: b.baseUrl !== undefined ? String(b.baseUrl).trim() : saved.base_url,
    auth_type: b.authType ?? saved.auth_type,
    auth_header_name: b.authHeaderName ?? saved.auth_header_name,
    api_key:
      b.apiKey !== undefined && typeof b.apiKey === 'string' && !b.apiKey.includes('••••')
        ? String(b.apiKey).replace(/^Bearer\s+/i, '').trim()
        : saved.api_key || envSupplierKey,
    api_secret: b.apiSecret ?? saved.api_secret,
    endpoint_path: b.endpointPath ?? saved.endpoint_path,
    test_endpoint_path: b.testEndpointPath !== undefined ? String(b.testEndpointPath).trim() : saved.test_endpoint_path,
  };

  if (!s.base_url) return res.status(400).json({ ok: false, message: 'Enter a Base URL first.' });
  const secrets = [s.api_key, s.api_secret];

  try {
    const headers = buildSupplierAuthHeaders(s, false);

    const candidates = s.test_endpoint_path
      ? [joinSupplierUrl(s.base_url, s.test_endpoint_path)]
      : [
          joinSupplierUrl(s.base_url, ''),
          joinSupplierUrl(s.base_url, '/packages'),
          joinSupplierUrl(s.base_url, '/bundles'),
          joinSupplierUrl(s.base_url, '/balance'),
          joinSupplierUrl(s.base_url, '/wallet'),
          joinSupplierUrl(s.base_url, '/health'),
        ];

    let bestResult = null;
    for (const url of candidates) {
      const r = await fetchWithTimeout(url, { method: 'GET', headers }, 15000);
      const rawBody = await r.text();
      const bodySnippet = sanitizeLogText(rawBody, secrets).slice(0, 180).replace(/\s+/g, ' ').trim();
      bestResult = { url, status: r.status, ok: r.ok, bodySnippet };
      if (r.ok || r.status === 401 || r.status === 403) {
        break;
      }
      if (s.test_endpoint_path) break;
    }

    let statusText = '';
    if (bestResult.ok) {
      statusText = `Connected! HTTP ${bestResult.status} on ${bestResult.url}`;
    } else if (bestResult.status === 401 || bestResult.status === 403) {
      statusText = `Reachable, but API key/auth rejected (HTTP ${bestResult.status}) on ${bestResult.url}. Check Auth Type & API Key.`;
    } else if (bestResult.status === 404) {
      statusText = `Server reachable, but HTTP 404 at ${bestResult.url}. Enter your provider's GET Test/Balance/Packages path (e.g. /packages or /wallet/balance) in "Test Path (GET)".`;
    } else {
      statusText = `HTTP ${bestResult.status} on ${bestResult.url}${bestResult.bodySnippet ? ` — ${bestResult.bodySnippet}` : ''}`;
    }

    db.prepare('UPDATE supplier_apis SET last_test_status = ?, last_test_at = ? WHERE id = ?').run(
      statusText,
      new Date().toISOString(),
      saved.id
    );
    logApiActivity('supplier', s.name, `GET ${bestResult.url}`, bestResult.status, bestResult.ok, statusText);
    res.json({ ok: bestResult.ok, status: bestResult.status, url: bestResult.url, message: statusText, preview: bestResult.bodySnippet });
  } catch (err) {
    const safeErr = sanitizeLogText(err.message, secrets);
    const msg = `GET test failed (${s.base_url}): ${safeErr}`;
    db.prepare('UPDATE supplier_apis SET last_test_status = ?, last_test_at = ? WHERE id = ?').run(
      msg,
      new Date().toISOString(),
      saved.id
    );
    logApiActivity('supplier', s.name, `GET ${s.base_url}`, 0, false, msg);
    res.json({ ok: false, url: s.base_url, message: msg });
  }
});

app.post('/api/admin/integrations/supplier/:id/test-order', requireRole('super_admin'), async (req, res) => {
  const saved = db.prepare('SELECT * FROM supplier_apis WHERE id = ?').get(req.params.id);
  if (!saved) return res.status(404).json({ error: 'Supplier API not found' });

  const b = req.body || {};
  const envSupplierKey = String(process.env.ORDERMART_API_KEY || process.env.SUPPLIER_API_KEY || '').trim();
  const s = normalizeSupplierConfig({
    ...saved,
    base_url: b.baseUrl !== undefined ? String(b.baseUrl).trim() : saved.base_url,
    auth_type: b.authType ?? saved.auth_type,
    auth_header_name: b.authHeaderName ?? saved.auth_header_name,
    api_key:
      b.apiKey !== undefined && typeof b.apiKey === 'string' && !b.apiKey.includes('••••')
        ? String(b.apiKey).replace(/^Bearer\s+/i, '').trim()
        : saved.api_key || envSupplierKey,
    api_secret: b.apiSecret ?? saved.api_secret,
    endpoint_path: b.endpointPath ?? saved.endpoint_path,
    http_method: b.httpMethod ?? saved.http_method,
    payload_template: b.payloadTemplate ?? saved.payload_template,
    network_map_json: b.networkMap ? JSON.stringify(b.networkMap) : saved.network_map_json,
  });

  if (!s.base_url) return res.status(400).json({ ok: false, message: 'Enter a Base URL first.' });
  const secrets = [s.api_key, s.api_secret];

  const volumeGb = Number(b.volumeGb || 1);
  const cleanPhone = String(b.beneficiaryPhone || '0590000000').replace(/\D/g, '');
  if (!/^(0\d{9}|233\d{9}|\d{9,15})$/.test(cleanPhone)) {
    return res.status(400).json({ ok: false, message: `Invalid test phone number: ${b.beneficiaryPhone}` });
  }

  const sampleOrder = {
    network: b.network || 'MTN',
    volume_gb: volumeGb,
    package_label: `${volumeGb}GB`,
    beneficiary_phone: cleanPhone,
    order_code: `TEST-${generateCode('', 8)}`,
  };

  const isOrderMart = isOrderMartSupplier(s);
  const useSafePrecheck = isOrderMart && b.dryRun !== false;
  const resolvedReq = resolveSupplierOrderRequest(
    useSafePrecheck ? { ...s, endpoint_path: '/orders/precheck', http_method: 'POST' } : s,
    sampleOrder
  );
  const { method, fullUrl, headers, bodyStr, mappedNetwork } = resolvedReq;
  const liveOrderUrl = joinSupplierUrl(s.base_url, s.endpoint_path || '/orders');
  if (!mappedNetwork) {
    return res.status(400).json({ ok: false, url: fullUrl, message: `No network code mapped for ${sampleOrder.network}.` });
  }

  const safeSentBody = method === 'GET' ? null : sanitizeLogText(bodyStr, secrets);
  logApiActivity('supplier', s.name, `${method} ${fullUrl}`, 0, true, `Test order ref=${sampleOrder.order_code} body=${(safeSentBody || '').slice(0, 180)}`);

  try {
    const r = await fetchWithTimeout(
      fullUrl,
      {
        method,
        headers,
        body: method === 'GET' ? undefined : bodyStr,
      },
      15000
    );
    const rawResponse = await r.text();
    const safeResponse = sanitizeLogText(rawResponse, secrets);
    let parsedRes = null;
    try {
      parsedRes = JSON.parse(rawResponse);
    } catch {
      parsedRes = null;
    }

    let statusText = `Order Endpoint (${method} ${fullUrl}) -> HTTP ${r.status} (${r.ok ? 'Accepted' : 'Rejected'})`;
    if (useSafePrecheck && r.ok && parsedRes?.success) {
      const preItem = parsedRes?.data?.results?.[0];
      if (preItem?.ready) {
        statusText = `Connected! OrderMart Precheck HTTP ${r.status} passed (${preItem.bundle} @ GHS ${preItem.price}). Live orders use POST ${liveOrderUrl}`;
      } else if (preItem?.error?.message) {
        statusText = `Connected! OrderMart Precheck HTTP ${r.status} verified payload & route — Vendor note: ${preItem.error.message}. Live orders use POST ${liveOrderUrl}`;
      } else {
        statusText = `Connected! OrderMart Precheck HTTP ${r.status} passed. Live orders use POST ${liveOrderUrl}`;
      }
    }

    db.prepare('UPDATE supplier_apis SET last_test_status = ?, last_test_at = ? WHERE id = ?').run(
      statusText,
      new Date().toISOString(),
      saved.id
    );
    logApiActivity('supplier', s.name, `${method} ${fullUrl}`, r.status, r.ok, safeResponse.slice(0, 220) || statusText);

    res.json({
      ok: r.ok,
      status: r.status,
      method,
      url: fullUrl,
      sentBody: safeSentBody,
      responseBody: safeResponse.slice(0, 1000),
      message: statusText,
    });
  } catch (err) {
    const safeErr = sanitizeLogText(err.message, secrets);
    const msg = `Order endpoint failed (${method} ${fullUrl}): ${safeErr}`;
    db.prepare('UPDATE supplier_apis SET last_test_status = ?, last_test_at = ? WHERE id = ?').run(
      msg,
      new Date().toISOString(),
      saved.id
    );
    logApiActivity('supplier', s.name, `${method} ${fullUrl}`, 0, false, msg);
    res.json({ ok: false, status: 0, method, url: fullUrl, sentBody: safeSentBody, responseBody: '', message: msg });
  }
});

app.put('/api/admin/settings', requireRole('super_admin'), (req, res) => {
  const updates = req.body || {};
  const upsert = db.prepare('INSERT INTO platform_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, rawVal] of Object.entries(updates)) {
    let val = String(rawVal ?? '');
    if (['email_api_key', 'sms_api_key', 'whatsapp_api_key'].includes(k)) {
      // Never overwrite existing DB value with masked placeholder
      if (val.includes('••••')) continue;
      val = val.replace(/^Bearer\s+/i, '').trim();
    } else {
      val = val.trim();
    }
    upsert.run(k, val);
  }
  clearNetworkMonitorCache();
  res.json({ ok: true, settings: getSettingsMap() });
});

// ==========================================
// PROGRAMMATIC AGENT API (/api/v1/...)
// ==========================================
app.get('/api/v1/packages', (req, res) => {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey) return res.status(401).json({ error: 'Missing X-API-Key header' });
  const user = db.prepare("SELECT * FROM users WHERE api_key = ? AND status = 'active'").get(apiKey);
  if (!user || (!user.api_access && user.role !== 'super_admin')) {
    return res.status(403).json({ error: 'Invalid or unauthorized API key' });
  }
  const pkgs = db.prepare('SELECT id, network, volume_gb, label, base_price as price FROM packages WHERE active = 1').all();
  res.json({ packages: pkgs });
});

app.post('/api/v1/orders', async (req, res) => {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey) return res.status(401).json({ error: 'Missing X-API-Key header' });
  const user = db.prepare("SELECT * FROM users WHERE api_key = ? AND status = 'active'").get(apiKey);
  if (!user || (!user.api_access && user.role !== 'super_admin')) {
    return res.status(403).json({ error: 'Invalid or unauthorized API key' });
  }
  const { packageId, beneficiaryPhone } = req.body || {};
  const pkg = db.prepare('SELECT * FROM packages WHERE id = ? AND active = 1').get(packageId);
  if (!pkg) return res.status(404).json({ error: 'Package not found' });

  const price = Number(pkg.base_price);
  if (Number(user.wallet_balance) < price) {
    return res.status(400).json({ error: 'Insufficient wallet balance' });
  }
  const before = Number(user.wallet_balance);
  const after = Number((before - price).toFixed(2));
  db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(after, user.id);

  const order = await createAndDispatchOrder({
    userId: user.id,
    buyerEmail: user.email,
    pkg,
    beneficiaryPhone: String(beneficiaryPhone || ''),
    salePrice: price,
    basePrice: price,
    paymentMethod: 'wallet',
    paymentReference: generateCode('API-', 8),
  });
  recordTransaction({
    userId: user.id,
    type: 'BUNDLE PURCHASE',
    source: 'API',
    amount: -price,
    balanceBefore: before,
    balanceAfter: after,
    orderCode: order.order_code,
    description: `API order: ${pkg.network} ${pkg.label} to ${beneficiaryPhone}`,
  });

  const finalBal = Number(db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get(user.id).wallet_balance);
  res.status(201).json({ order, walletBalance: finalBal });
});

// Serve built frontend in production
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

export { app };

if (process.env.BOSS_BUNDLE_NO_LISTEN !== '1') {
  app.listen(PORT, () => {
    console.log(`BOSS_BUNDLE server running on http://localhost:${PORT}`);
    setInterval(() => {
      processAwaitingApprovalQueue().catch((err) => {
        console.error('Awaiting-approval retry scheduler error:', err?.message || err);
      });
    }, 60 * 1000);
    setInterval(() => {
      getNetworkMonitorStatus(true).catch((err) => {
        console.error('Network monitor refresh error:', err?.message || err);
      });
    }, 5 * 60 * 1000);
  });
}
