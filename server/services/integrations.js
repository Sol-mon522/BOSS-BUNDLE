import crypto from 'node:crypto';
import { db, getSettingsMap, logApiActivity, createAdminNotification } from '../db.js';
import { generateCode } from '../auth.js';

export function getPaystackCredentials(dbCfg = {}) {
  const secretKey = String(process.env.PAYSTACK_SECRET_KEY || dbCfg.secretKey || '').trim();
  const publicKey = String(process.env.PAYSTACK_PUBLIC_KEY || dbCfg.publicKey || '').trim();
  const webhookSecret = String(process.env.PAYSTACK_WEBHOOK_SECRET || secretKey || dbCfg.webhookSecret || '').trim();
  const currency = String(process.env.PAYSTACK_CURRENCY || dbCfg.currency || 'GHS').trim().toUpperCase() || 'GHS';
  return {
    secretKey,
    publicKey,
    webhookSecret,
    currency,
    envConfigured: Boolean(String(process.env.PAYSTACK_SECRET_KEY || '').trim()),
  };
}

export function getHubtelCredentials(dbCfg = {}) {
  const clientId = String(process.env.HUBTEL_CLIENT_ID || dbCfg.clientId || '').trim();
  const clientSecret = String(process.env.HUBTEL_CLIENT_SECRET || dbCfg.clientSecret || '').trim();
  const merchantAccountNumber = String(process.env.HUBTEL_MERCHANT_ACCOUNT || dbCfg.merchantAccountNumber || '').trim();
  const webhookSecret = String(process.env.HUBTEL_WEBHOOK_SECRET || dbCfg.webhookSecret || '').trim();
  return {
    clientId,
    clientSecret,
    merchantAccountNumber,
    webhookSecret,
    hasLiveCreds: Boolean(clientId && clientSecret && merchantAccountNumber),
    envConfigured: Boolean(
      String(process.env.HUBTEL_CLIENT_ID || '').trim() ||
        String(process.env.HUBTEL_CLIENT_SECRET || '').trim() ||
        String(process.env.HUBTEL_MERCHANT_ACCOUNT || '').trim()
    ),
  };
}

export function getGateway(provider) {
  const row = db.prepare('SELECT * FROM payment_gateways WHERE provider = ?').get(provider);
  if (!row) return null;
  const dbCfg = JSON.parse(row.config_json || '{}');
  if (provider === 'paystack') {
    const creds = getPaystackCredentials(dbCfg);
    return {
      ...row,
      enabled: creds.secretKey ? 1 : row.enabled,
      mode: creds.secretKey.startsWith('sk_live_') ? 'live' : creds.secretKey.startsWith('sk_test_') ? 'test' : row.mode,
      config: {
        ...dbCfg,
        publicKey: creds.publicKey,
        secretKey: creds.secretKey,
        webhookSecret: creds.webhookSecret,
        currency: creds.currency,
      },
      envConfigured: creds.envConfigured,
    };
  }
  if (provider === 'hubtel') {
    const creds = getHubtelCredentials(dbCfg);
    return {
      ...row,
      enabled: creds.hasLiveCreds ? 1 : row.enabled,
      mode: creds.hasLiveCreds ? 'live' : row.mode,
      config: {
        ...dbCfg,
        clientId: creds.clientId,
        clientSecret: creds.clientSecret,
        merchantAccountNumber: creds.merchantAccountNumber,
        webhookSecret: creds.webhookSecret,
      },
      envConfigured: creds.envConfigured,
    };
  }
  return {
    ...row,
    config: dbCfg,
  };
}

export function getEnabledGatewaysPublic() {
  const rows = db
    .prepare("SELECT provider, display_name, enabled, mode, config_json FROM payment_gateways WHERE provider != 'manual_momo'")
    .all();
  return rows
    .map((r) => {
      const cfg = JSON.parse(r.config_json || '{}');
      if (r.provider === 'paystack') {
        const creds = getPaystackCredentials(cfg);
        const enabled = Boolean(r.enabled || creds.secretKey);
        if (!enabled) return null;
        return {
          provider: r.provider,
          display_name: r.display_name,
          mode: creds.secretKey.startsWith('sk_live_') ? 'live' : creds.secretKey ? 'test' : r.mode,
          publicKey: creds.publicKey,
          hasLiveKeys: Boolean(creds.secretKey && creds.secretKey.startsWith('sk_')),
          supportsDirectMomo: true,
        };
      }
      if (r.provider === 'hubtel') {
        const creds = getHubtelCredentials(cfg);
        const enabled = Boolean(r.enabled || creds.hasLiveCreds);
        if (!enabled) return null;
        return {
          provider: r.provider,
          display_name: r.display_name,
          mode: creds.hasLiveCreds ? 'live' : r.mode,
          publicKey: '',
          hasLiveKeys: creds.hasLiveCreds,
          supportsDirectMomo: true,
        };
      }
      if (!r.enabled) return null;
      return {
        provider: r.provider,
        display_name: r.display_name,
        mode: r.mode,
        publicKey: cfg.publicKey || '',
        hasLiveKeys: Boolean(cfg.secretKey || cfg.apiKey),
        supportsDirectMomo: false,
      };
    })
    .filter(Boolean);
}

function normalizeGhanaMomoPhone(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('233') && digits.length === 12) {
    return `0${digits.slice(3)}`;
  }
  if (digits.length === 9 && /^[25]/.test(digits)) {
    return `0${digits}`;
  }
  return digits;
}

export function mapGhanaMomoProvider(network = '', phone = '') {
  const n = String(network).toLowerCase();
  if (n.includes('telecel') || n.includes('vodafone') || n === 'vod') return 'vod';
  if (n.includes('at') || n.includes('airtel') || n.includes('tigo') || n.includes('ishare') || n.includes('bigtime') || n === 'atl') return 'atl';
  if (n.includes('mtn')) return 'mtn';

  const local = normalizeGhanaMomoPhone(phone);
  if (/^0(20|50)/.test(local)) return 'vod';
  if (/^0(26|27|56|57)/.test(local)) return 'atl';
  return 'mtn';
}

/**
 * Initialize a payment with Paystack (Ghana MoMo & Card), Hubtel (Ghana MoMo), Flutterwave, Custom Gateway, or Sandbox fallback.
 */
export async function initializePayment({ provider, email, amount, reference, callbackUrl, webhookUrl, metadata = {} }) {
  if (provider === 'manual_momo') {
    throw new Error('Manual MoMo has been retired. Use automatic Ghana Mobile Money via Paystack or Hubtel.');
  }
  const gw = getGateway(provider);
  if (!gw || !gw.enabled) {
    throw new Error(`Payment gateway "${provider}" is not enabled.`);
  }

  const cfg = gw.config;

  // PAYSTACK REAL API (Ghana Mobile Money + Card) using Render env vars first
  if (provider === 'paystack') {
    if (!cfg.secretKey || !cfg.secretKey.startsWith('sk_')) {
      throw new Error('Live Paystack secret key (PAYSTACK_SECRET_KEY) is not configured on the server.');
    }
    try {
      // Direct Mobile Money prompt on customer's phone (MTN, Telecel, AirtelTigo)
      if (metadata.directMomo && metadata.momoPhone) {
        const cleanMomo = normalizeGhanaMomoPhone(metadata.momoPhone);
        if (!/^0\d{9}$/.test(cleanMomo)) {
          throw new Error('Enter a valid 10-digit Ghana Mobile Money number (e.g. 024xxxxxxx, 020xxxxxxx, 027xxxxxxx).');
        }
        const momoProvider = mapGhanaMomoProvider(metadata.momoNetwork, cleanMomo);
        const chargeRes = await fetchWithTimeout(
          'https://api.paystack.co/charge',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${cfg.secretKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              email,
              amount: Math.round(Number(amount) * 100),
              currency: cfg.currency || 'GHS',
              reference,
              callback_url: callbackUrl,
              mobile_money: {
                phone: cleanMomo,
                provider: momoProvider,
              },
              metadata: {
                ...metadata,
                momoPhone: cleanMomo,
                momoProvider,
              },
            }),
          },
          15000
        );
        const chargeData = await chargeRes.json().catch(() => ({}));
        const chargeStatus = String(chargeData.data?.status || '').toLowerCase();
        logApiActivity(
          'payment',
          'paystack',
          '/charge (mobile_money)',
          chargeRes.status,
          Boolean(chargeRes.ok && chargeData.status && chargeStatus !== 'failed'),
          sanitizeLogText(chargeData.data?.gateway_response || chargeData.message || chargeStatus || 'MoMo charge initiated', [cfg.secretKey])
        );
        if (!chargeRes.ok || !chargeData.status || chargeStatus === 'failed') {
          throw new Error(chargeData.data?.gateway_response || chargeData.message || 'Paystack Mobile Money charge failed');
        }
        return {
          mode: 'paystack_momo_prompt',
          reference: chargeData.data?.reference || reference,
          displayText:
            chargeData.data?.display_text ||
            `Payment prompt sent to ${cleanMomo}. Approve on your phone; your order will process automatically once Paystack confirms.`,
          status: chargeStatus || 'pay_offline',
          requiresOtp: chargeStatus === 'send_otp',
          authorizationUrl: chargeStatus === 'open_url' ? chargeData.data?.url || '' : '',
          awaitingWebhook: true,
        };
      }

      const res = await fetchWithTimeout(
        'https://api.paystack.co/transaction/initialize',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email,
            amount: Math.round(Number(amount) * 100), // pesewas
            currency: cfg.currency || 'GHS',
            channels: ['mobile_money'],
            reference,
            callback_url: callbackUrl,
            metadata,
          }),
        },
        15000
      );
      const data = await res.json().catch(() => ({}));
      logApiActivity('payment', 'paystack', '/transaction/initialize', res.status, Boolean(res.ok && data.status), data.message || 'Initialized');
      if (!res.ok || !data.status) {
        throw new Error(data.message || 'Paystack initialization failed');
      }
      return {
        mode: 'paystack_live',
        authorizationUrl: data.data.authorization_url,
        accessCode: data.data.access_code,
        reference: data.data.reference,
        publicKey: cfg.publicKey || '',
        awaitingWebhook: true,
      };
    } catch (err) {
      logApiActivity('payment', 'paystack', '/transaction/initialize', 500, false, sanitizeLogText(err.message, [cfg.secretKey]));
      throw err;
    }
  }

  // HUBTEL ONLINE CHECKOUT (https://payproxyapi.hubtel.com/items/initiate)
  if (provider === 'hubtel') {
    if (cfg.clientId && cfg.clientSecret && cfg.merchantAccountNumber) {
      const auth = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
      const clientReference = String(reference || '').trim().slice(0, 32);
      const hubtelPayload = {
        totalAmount: Number(Number(amount).toFixed(2)),
        description: String(metadata.description || `BOSS_BUNDLE Payment (${clientReference})`).slice(0, 250),
        callbackUrl: webhookUrl || callbackUrl,
        returnUrl: callbackUrl,
        cancellationUrl: metadata.cancellationUrl || callbackUrl,
        merchantAccountNumber: String(cfg.merchantAccountNumber).trim(),
        clientReference,
      };
      if (metadata.payeeName || metadata.fullName) {
        hubtelPayload.payeeName = String(metadata.payeeName || metadata.fullName).trim();
      }
      const payeePhone = normalizeGhanaMomoPhone(metadata.momoPhone || metadata.phone || '');
      if (payeePhone) {
        hubtelPayload.payeeMobileNumber = payeePhone;
      }
      if (email || metadata.buyerEmail) {
        hubtelPayload.payeeEmail = String(email || metadata.buyerEmail).trim();
      }

      const res = await fetchWithTimeout(
        'https://payproxyapi.hubtel.com/items/initiate',
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(hubtelPayload),
        },
        15000
      );
      const data = await res.json().catch(() => ({}));
      const checkoutUrl = data.data?.checkoutUrl || data.data?.checkoutDirectUrl || '';
      const ok = Boolean(res.ok && data.responseCode === '0000' && checkoutUrl);
      logApiActivity(
        'payment',
        'hubtel',
        '/items/initiate',
        res.status,
        ok,
        sanitizeLogText(data.message || data.responseCode || `HTTP ${res.status}`, [cfg.clientId, cfg.clientSecret])
      );
      if (!ok) {
        throw new Error(data.message || data.errors?.[0] || `Hubtel Online Checkout initialization failed (HTTP ${res.status})`);
      }
      return {
        mode: 'hubtel_live',
        authorizationUrl: checkoutUrl,
        checkoutUrl,
        checkoutDirectUrl: data.data?.checkoutDirectUrl || '',
        checkoutId: data.data?.checkoutId || '',
        reference: clientReference,
      };
    }

    if (cfg.clientId || cfg.clientSecret || cfg.merchantAccountNumber) {
      throw new Error('Hubtel configuration is incomplete: Client ID, Client Secret, and Merchant Account Number are all required.');
    }

    logApiActivity('payment', 'hubtel', '/sandbox/initialize', 200, true, `Hubtel sandbox checkout ready for ${reference}`);
    return { mode: 'sandbox', reference, sandboxPrompt: true };
  }

  if (provider === 'flutterwave') {
    if (cfg.secretKey && cfg.secretKey.startsWith('FLWSECK')) {
      const res = await fetchWithTimeout('https://api.flutterwave.com/v3/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tx_ref: reference,
          amount: Number(amount),
          currency: cfg.currency || 'GHS',
          payment_options: 'mobilemoneyghana,card',
          redirect_url: callbackUrl,
          customer: { email },
          meta: metadata,
        }),
      }, 15000);
      const data = await res.json();
      logApiActivity('payment', 'flutterwave', '/v3/payments', res.status, data.status === 'success', data.message || 'Initialized');
      if (data.status !== 'success') {
        throw new Error(data.message || 'Flutterwave initialization failed');
      }
      return {
        mode: 'flutterwave_live',
        authorizationUrl: data.data.link,
        reference,
      };
    }
    logApiActivity('payment', 'flutterwave', '/sandbox/initialize', 200, true, `Sandbox checkout ready for ${reference}`);
    return { mode: 'sandbox', reference, sandboxPrompt: true };
  }

  if (provider === 'custom_payment') {
    if (cfg.initUrl) {
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.apiKey) {
        headers[cfg.authHeader || 'Authorization'] = cfg.authHeader === 'Authorization' ? `Bearer ${cfg.apiKey}` : cfg.apiKey;
      }
      const res = await fetchWithTimeout(cfg.initUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ email, amount, reference, callbackUrl, metadata }),
      }, 15000);
      const data = await res.json().catch(() => ({}));
      logApiActivity('payment', 'custom_payment', cfg.initUrl, res.status, res.ok, data.message || `HTTP ${res.status}`);
      if (!res.ok) throw new Error(data.message || 'Custom payment gateway failed');
      return {
        mode: 'custom_live',
        authorizationUrl: data.authorization_url || data.checkout_url || data.url || '',
        reference,
        raw: data,
      };
    }
    return { mode: 'sandbox', reference, sandboxPrompt: true };
  }

  return { mode: 'sandbox', reference, sandboxPrompt: true };
}

/**
 * Verify payment with Paystack / Hubtel / Flutterwave / Sandbox.
 */
export async function verifyExternalPayment(provider, reference) {
  const gw = getGateway(provider);
  if (!gw) throw new Error('Unknown payment provider');
  const cfg = gw.config;

  if (provider === 'paystack') {
    if (!cfg.secretKey || !cfg.secretKey.startsWith('sk_')) {
      throw new Error('Live Paystack secret key (PAYSTACK_SECRET_KEY) is not configured on the server.');
    }
    const res = await fetchWithTimeout(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${cfg.secretKey}` },
    }, 15000);
    const data = await res.json().catch(() => ({}));
    const ok = Boolean(res.ok && data.status && data.data?.status === 'success');
    logApiActivity(
      'payment',
      'paystack',
      `/transaction/verify/${reference}`,
      res.status,
      ok,
      sanitizeLogText(data.data?.gateway_response || data.message || 'Verified', [cfg.secretKey])
    );
    if (!ok) {
      throw new Error(data.data?.gateway_response || data.message || 'Payment not verified on Paystack');
    }
    return {
      verified: true,
      amount: Number(data.data.amount) / 100,
      currency: String(data.data.currency || 'GHS').toUpperCase(),
      reference: data.data.reference,
      channel: data.data.channel || 'mobile_money',
      gatewayResponse: data.data.gateway_response || '',
    };
  }

  if (provider === 'hubtel' && cfg.clientId && cfg.clientSecret && cfg.merchantAccountNumber) {
    const auth = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
    const url = `https://api-txnstatus.hubtel.com/transactions/${encodeURIComponent(cfg.merchantAccountNumber)}/status?clientReference=${encodeURIComponent(reference)}`;
    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          Authorization: `Basic ${auth}`,
          Accept: 'application/json',
        },
      },
      15000
    );
    const data = await res.json().catch(() => ({}));
    const payloadData = data.data || data.Data || {};
    const statusStr = String(payloadData.status || payloadData.Status || data.status || '').trim().toLowerCase();
    // Hubtel returns responseCode "0000" even when status is "Unpaid"; strictly require Paid/Success!
    const isPaid = ['paid', 'success', 'successful', 'completed'].includes(statusStr);
    const ok = Boolean(res.ok && isPaid);
    logApiActivity(
      'payment',
      'hubtel',
      '/transactions/status',
      res.status,
      ok,
      sanitizeLogText(`Status=${statusStr || 'unknown'} (${data.message || 'Checked'})`, [cfg.clientId, cfg.clientSecret])
    );
    if (!ok) {
      const apiMsg = data.message && !/^success$/i.test(String(data.message).trim()) ? data.message : '';
      throw new Error(apiMsg || `Payment not verified on Hubtel (status: ${statusStr || `HTTP ${res.status}`})`);
    }
    return {
      verified: true,
      amount: Number(payloadData.amount ?? payloadData.Amount ?? 0),
      reference,
      status: statusStr,
      channel: payloadData.paymentMethod || payloadData.PaymentMethod || 'hubtel_momo',
    };
  }

  if (provider === 'flutterwave' && cfg.secretKey && cfg.secretKey.startsWith('FLWSECK')) {
    const res = await fetchWithTimeout(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${cfg.secretKey}` },
    }, 15000);
    const data = await res.json();
    logApiActivity('payment', 'flutterwave', '/transactions/verify_by_reference', res.status, data.status === 'success', data.message || 'Verified');
    if (data.status !== 'success' || data.data?.status !== 'successful') {
      throw new Error(data.message || 'Payment not verified on Flutterwave');
    }
    return {
      verified: true,
      amount: Number(data.data.amount),
      reference,
      channel: 'flutterwave',
    };
  }

  // Sandbox verification
  logApiActivity('payment', provider, '/sandbox/verify', 200, true, `Sandbox payment verified: ${reference}`);
  return {
    verified: true,
    sandbox: true,
    reference,
  };
}

export async function submitPaystackChargeOtp(reference, otp) {
  const { secretKey } = getPaystackCredentials(getGateway('paystack')?.config || {});
  if (!secretKey || !secretKey.startsWith('sk_')) {
    throw new Error('Live Paystack secret key (PAYSTACK_SECRET_KEY) is not configured on the server.');
  }
  const res = await fetchWithTimeout(
    'https://api.paystack.co/charge/submit_otp',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reference, otp: String(otp || '').trim() }),
    },
    15000
  );
  const data = await res.json().catch(() => ({}));
  logApiActivity(
    'payment',
    'paystack',
    '/charge/submit_otp',
    res.status,
    Boolean(res.ok && data.status),
    sanitizeLogText(data.message || 'OTP submitted', [secretKey])
  );
  if (!res.ok || !data.status) {
    throw new Error(data.data?.gateway_response || data.message || 'Paystack OTP submission failed');
  }
  return {
    ok: true,
    status: String(data.data?.status || 'pending'),
    displayText: data.data?.display_text || data.message || 'OTP accepted. Approve any remaining prompt on your phone.',
  };
}

export function verifyPaystackWebhookSignature(rawBody, signature, secretKeyOverride = '') {
  const secretKey = String(secretKeyOverride || getPaystackCredentials(getGateway('paystack')?.config || {}).webhookSecret || '').trim();
  const sig = String(signature || '').trim().toLowerCase();
  if (!secretKey || !sig) return false;
  const computed = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex').toLowerCase();
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildSupplierAuthHeaders(supplier, includeJsonContentType = true) {
  const headers = includeJsonContentType ? { 'Content-Type': 'application/json' } : {};
  if (!supplier?.api_key) return headers;

  if (supplier.auth_type === 'bearer') {
    headers['Authorization'] = `Bearer ${supplier.api_key}`;
  } else if (supplier.auth_type === 'x-api-key') {
    headers['X-API-Key'] = supplier.api_key;
  } else if (supplier.auth_type === 'basic') {
    const token = Buffer.from(`${supplier.api_key}:${supplier.api_secret || ''}`).toString('base64');
    headers['Authorization'] = `Basic ${token}`;
  } else {
    headers[supplier.auth_header_name || 'Authorization'] = supplier.api_key;
  }
  return headers;
}

export function sanitizeLogText(text, secrets = []) {
  let clean = String(text || '');
  for (const s of secrets) {
    if (s && String(s).length >= 3) {
      clean = clean.split(String(s)).join('***REDACTED***');
    }
  }
  clean = clean.replace(/(Bearer\s+|Basic\s+)[A-Za-z0-9._\-+/=]+/gi, '$1***REDACTED***');
  return clean;
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function joinSupplierUrl(baseUrl, pathPart = '') {
  const rawBase = String(baseUrl || '').trim();
  const rawPath = String(pathPart || '').trim();
  if (!rawBase && !rawPath) return '';

  // If pathPart is already a full URL, normalize duplicate slashes in its pathname
  if (/^https?:\/\//i.test(rawPath)) {
    const u = new URL(rawPath);
    u.pathname = u.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
    return u.toString();
  }

  const parsedBase = new URL(rawBase);
  const basePath = parsedBase.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');

  let cleanPath = rawPath.replace(/\/{2,}/g, '/');
  if (!cleanPath || cleanPath === '/') {
    return `${parsedBase.origin}${basePath}`;
  }
  if (!cleanPath.startsWith('/')) {
    cleanPath = `/${cleanPath}`;
  }
  cleanPath = cleanPath.replace(/\/{2,}/g, '/');

  // Strip duplicated prefix when baseUrl path and pathPart overlap (e.g. both have /api/v1)
  if (basePath && basePath !== '/') {
    const baseLower = basePath.toLowerCase();
    const pathLower = cleanPath.toLowerCase();
    if (pathLower === baseLower) {
      cleanPath = '';
    } else if (pathLower.startsWith(`${baseLower}/`)) {
      cleanPath = cleanPath.slice(basePath.length);
    } else {
      // Also strip partial trailing segment overlap (e.g. base ends with /api/v1 and path starts with /v1/...)
      const baseSegments = basePath.split('/').filter(Boolean);
      const pathSegments = cleanPath.split('/').filter(Boolean);
      for (let overlap = Math.min(baseSegments.length, pathSegments.length); overlap >= 1; overlap--) {
        const baseTail = baseSegments.slice(-overlap).join('/').toLowerCase();
        const pathHead = pathSegments.slice(0, overlap).join('/').toLowerCase();
        if (baseTail === pathHead) {
          const rest = pathSegments.slice(overlap).join('/');
          cleanPath = rest ? `/${rest}` : '';
          break;
        }
      }
    }
  }

  const combinedPath = `${basePath}${cleanPath}`.replace(/\/{2,}/g, '/');
  return `${parsedBase.origin}${combinedPath}`;
}

export function extractBalanceNumber(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const candidates = [
    payload.data?.available_to_spend,
    payload.available_to_spend,
    payload.balance,
    payload.wallet_balance,
    payload.walletBalance,
    payload.available_balance,
    payload.credit,
    payload.amount,
    payload.data?.balance,
    payload.data?.wallet_balance,
    payload.data?.walletBalance,
    payload.data?.available_balance,
    payload.data?.credit,
    payload.user?.balance,
    payload.user?.wallet_balance,
    payload.wallet?.balance,
  ];
  for (const val of candidates) {
    if (val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val))) {
      return Number(val);
    }
  }
  return null;
}

export function classifyVendorResponse(httpStatus, ok, responseText) {
  const raw = String(responseText || '');
  const rawLower = raw.toLowerCase();
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }

  // 1. Detect OrderMart / vendor "Not approved yet" / "NEW_NUMBER" / "left out" / 0 orders / GHS 0.00
  const serializedLower = parsed ? JSON.stringify(parsed).toLowerCase() : rawLower;
  const mentionsNotApproved =
    /not approved yet|needs?\s*mtn\s*approval|not approved|not_approved|unapproved|left out|new_number|number_not_validated/i.test(serializedLower);

  const countFields = parsed && typeof parsed === 'object'
    ? [
        parsed.orders_count,
        parsed.order_count,
        parsed.total_orders,
        parsed.ordersCount,
        parsed.accepted_count,
        parsed.accepted,
        parsed.created,
        parsed.processed,
        parsed.data?.orders_count,
        parsed.data?.order_count,
        parsed.data?.total_orders,
        parsed.data?.accepted,
        Array.isArray(parsed.orders) ? parsed.orders.length : undefined,
        Array.isArray(parsed.data?.orders) ? parsed.data.orders.length : undefined,
      ]
    : [];
  const countZero = countFields.some((v) => v === 0 || v === '0');
  const countPositive = countFields.some((v) => typeof v === 'number' ? v > 0 : /^\d+$/.test(String(v ?? '').trim()) && Number(v) > 0);

  const textZeroOrders = /\b0\s*orders?\b/i.test(serializedLower) && /ghs\s*0(\.00)?|skipped|left out|not approved/i.test(serializedLower);
  const amountZero =
    parsed &&
    typeof parsed === 'object' &&
    [parsed.total_amount, parsed.amount_charged, parsed.charged, parsed.total, parsed.data?.total_amount, parsed.data?.amount_charged].some(
      (v) => Number(v) === 0 && v !== undefined && v !== null && v !== ''
    );

  if (mentionsNotApproved || ((countZero || amountZero || textZeroOrders) && /skip|left out|approv|0\s*order/i.test(serializedLower))) {
    return {
      status: 'Awaiting approval',
      awaitingApproval: true,
      shouldRefund: false,
      supplierCharged: false,
      customerNotice: "Your number needs MTN approval, we'll deliver once approved",
      reason: 'Vendor skipped unapproved MTN number (0 orders, GHS 0.00 charged).',
    };
  }

  // 2. Clear rejection from HTTP 4xx or explicit error JSON
  if (httpStatus >= 400 && httpStatus < 500) {
    return {
      status: 'Failed',
      awaitingApproval: false,
      shouldRefund: true,
      supplierCharged: false,
      customerNotice: 'Order was rejected by the network provider and has been refunded.',
      reason: `Vendor rejected order (HTTP ${httpStatus})`,
    };
  }

  if (parsed && typeof parsed === 'object') {
    const statusStr = String(parsed.status ?? parsed.state ?? parsed.data?.status ?? '').trim().toLowerCase();
    const msgStr = String(parsed.message ?? parsed.error ?? parsed.data?.message ?? '').trim().toLowerCase();
    if (
      parsed.success === false ||
      parsed.ok === false ||
      parsed.error === true ||
      (typeof parsed.error === 'string' && parsed.error.trim().length > 0) ||
      ['failed', 'fail', 'rejected', 'error', 'cancelled', 'canceled', 'invalid', 'declined', 'insufficient_balance'].includes(statusStr)
    ) {
      return {
        status: 'Failed',
        awaitingApproval: false,
        shouldRefund: true,
        supplierCharged: false,
        customerNotice: 'Order was rejected by the network provider and has been refunded.',
        reason: parsed.message || parsed.error || `Vendor status: ${statusStr}`,
      };
    }

    // 3. NEVER treat HTTP 200 alone as Delivered — require explicit confirmed order acceptance
    //    AND ensure it isn't a 0-order / 0-GHS / skipped response
    const hasPositiveStatusFlag =
      parsed.success === true ||
      parsed.ok === true ||
      parsed.status === true ||
      ['success', 'successful', 'delivered', 'completed', 'accepted'].includes(statusStr);
    const hasAcceptedOrderConfirmation =
      (hasPositiveStatusFlag || (countPositive && /accepted|created|placed|delivered|success|order/i.test(msgStr))) &&
      !countZero &&
      !amountZero &&
      !textZeroOrders &&
      !mentionsNotApproved;

    // Require either an explicit order/transaction reference/id or explicit non-zero order confirmation when count fields exist
    const hasExplicitRejectionHint = /left out|skipped|not approved|0 orders/i.test(msgStr);
    if (ok && hasAcceptedOrderConfirmation && !hasExplicitRejectionHint) {
      return {
        status: 'Delivered',
        awaitingApproval: false,
        shouldRefund: false,
        supplierCharged: true,
        customerNotice: 'Your data bundle has been delivered!',
        reason: parsed.message || 'Vendor confirmed accepted order',
      };
    }

    // Queued / processing / HTTP 200 without explicit accepted-order confirmation -> Pending
    if (ok && (statusStr || msgStr || Object.keys(parsed).length > 0)) {
      return {
        status: 'Pending',
        awaitingApproval: false,
        shouldRefund: false,
        supplierCharged: false,
        customerNotice: 'Order is pending confirmation from the network provider.',
        reason: 'HTTP 200 received without explicit order acceptance confirmation; kept Pending',
      };
    }
  }

  // 4. HTTP 5xx, empty, or non-JSON/unclear 200 responses -> Pending (never Delivered)
  return {
    status: 'Pending',
    awaitingApproval: false,
    shouldRefund: false,
    supplierCharged: false,
    customerNotice: 'Order is pending confirmation from the network provider.',
    reason: `Unclear vendor response (HTTP ${httpStatus}); kept Pending`,
  };
}

export async function refundPaystackTransaction(reference, amountGhs, merchantNote = 'Refund: order could not be delivered') {
  const creds = getPaystackCredentials(getGateway('paystack')?.config || {});
  const secretKey = creds.secretKey;
  if (!secretKey || !secretKey.startsWith('sk_')) {
    logApiActivity('payment', 'paystack', '/refund', 400, false, `Cannot refund ${reference}: PAYSTACK_SECRET_KEY not configured`);
    return { ok: false, error: 'PAYSTACK_SECRET_KEY is not configured for Paystack refund.' };
  }

  try {
    const res = await fetchWithTimeout(
      'https://api.paystack.co/refund',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          transaction: reference,
          amount: Math.round(Number(amountGhs) * 100),
          currency: creds.currency || 'GHS',
          merchant_note: merchantNote,
        }),
      },
      15000
    );
    const data = await res.json().catch(() => ({}));
    logApiActivity(
      'payment',
      'paystack',
      '/refund',
      res.status,
      Boolean(res.ok && data.status),
      sanitizeLogText(data.message || `HTTP ${res.status}`, [secretKey])
    );
    if (!res.ok || !data.status) {
      return { ok: false, error: data.message || `Paystack refund failed (HTTP ${res.status})` };
    }
    return {
      ok: true,
      mode: secretKey.startsWith('sk_live_') ? 'paystack_live' : 'paystack_test',
      refundReference: String(data.data?.id || data.data?.transaction?.reference || reference),
    };
  } catch (err) {
    logApiActivity('payment', 'paystack', '/refund', 500, false, sanitizeLogText(err.message, [secretKey]));
    return { ok: false, error: err.message };
  }
}

export function isOrderMartSupplier(supplier) {
  const base = String(supplier?.base_url || '').toLowerCase();
  return base.includes('ordermartgh.com');
}

export function normalizeSupplierConfig(supplier) {
  if (!supplier || !isOrderMartSupplier(supplier)) return supplier;
  const out = { ...supplier };

  const rawEndpoint = String(out.endpoint_path || '').trim().toLowerCase();
  if (!rawEndpoint || rawEndpoint === '/bundle/purchase' || rawEndpoint === '/api/v1/bundle/purchase') {
    out.endpoint_path = '/orders';
  }
  if (!String(out.test_endpoint_path || '').trim()) {
    out.test_endpoint_path = '/bundles';
  }
  if (!String(out.balance_endpoint_path || '').trim()) {
    out.balance_endpoint_path = '/balance';
  }

  let parsedMap = {};
  try {
    parsedMap = JSON.parse(out.network_map_json || '{}') || {};
  } catch {
    parsedMap = {};
  }
  if (
    !parsedMap.MTN ||
    parsedMap.MTN === 'mtn' ||
    parsedMap['AT - iShare'] === 'ishare' ||
    parsedMap['AT - BigTime'] === 'bigtime' ||
    parsedMap.TELECEL === 'telecel'
  ) {
    out.network_map_json = JSON.stringify({
      MTN: 'MTN',
      TELECEL: 'TELECEL',
      'AT - iShare': 'AT',
      'AT - BigTime': 'ATBT',
    });
  }

  const tpl = String(out.payload_template || '').trim();
  if (!tpl || (!tpl.includes('"phone_number"') && !tpl.includes('"bundle"'))) {
    out.payload_template = '{"phone_number":"{{phone}}","bundle":"{{bundle_code}}","reference":"{{reference}}"}';
  }
  return out;
}

export function resolveSupplierOrderRequest(supplier, order, attemptReference = null) {
  const normalizedSupplier = normalizeSupplierConfig(supplier);
  const networkMap = JSON.parse(normalizedSupplier.network_map_json || '{}');
  const mappedNetwork = networkMap[order.network] || '';
  const ref = attemptReference || order.order_code;
  const bundlePrefix = mappedNetwork || order.network || '';
  const bundleCode = `${bundlePrefix}-${order.volume_gb}GB`;

  const applyVars = (tpl) =>
    String(tpl || '')
      .replaceAll('{{network}}', order.network)
      .replaceAll('{{network_code}}', mappedNetwork || order.network)
      .replaceAll('{{bundle_code}}', bundleCode)
      .replaceAll('{{volume_gb}}', String(order.volume_gb))
      .replaceAll('{{volume_mb}}', String(Number(order.volume_gb) * 1000))
      .replaceAll('{{package_label}}', order.package_label)
      .replaceAll('{{phone}}', order.beneficiary_phone)
      .replaceAll('{{reference}}', ref);

  const method = (normalizedSupplier.http_method || 'POST').toUpperCase();
  const bodyStr = applyVars(normalizedSupplier.payload_template || '{}');
  const resolvedEndpoint = applyVars(normalizedSupplier.endpoint_path || '/orders');
  const headers = buildSupplierAuthHeaders(normalizedSupplier, method !== 'GET');
  const fullUrl = joinSupplierUrl(normalizedSupplier.base_url, resolvedEndpoint);

  return { method, fullUrl, headers, bodyStr, mappedNetwork, bundleCode, ref, supplier: normalizedSupplier };
}

async function checkSupplierWalletBalance(supplier, requiredCost, secrets) {
  const balancePath =
    String(supplier.balance_endpoint_path || '').trim() ||
    (/balance|wallet/i.test(String(supplier.test_endpoint_path || '')) ? String(supplier.test_endpoint_path).trim() : '');

  if (!balancePath) {
    return { checked: false, sufficient: true };
  }

  const balanceUrl = joinSupplierUrl(supplier.base_url, balancePath);
  const headers = buildSupplierAuthHeaders(supplier, false);

  try {
    logApiActivity('supplier', supplier.name, `GET ${balanceUrl}`, 0, true, 'Checking supplier wallet balance before dispatch');
    const res = await fetchWithTimeout(balanceUrl, { method: 'GET', headers }, 15000);
    const text = await res.text();
    const cleanText = sanitizeLogText(text, secrets);
    logApiActivity('supplier', supplier.name, `GET ${balanceUrl}`, res.status, res.ok, cleanText.slice(0, 220));

    if (!res.ok) {
      return { checked: true, sufficient: true, warning: `Balance check returned HTTP ${res.status}` };
    }
    const parsed = JSON.parse(text);
    const balance = extractBalanceNumber(parsed);
    if (balance === null) {
      return { checked: true, sufficient: true };
    }
    if (balance < requiredCost) {
      return {
        checked: true,
        sufficient: false,
        balance,
        reason: `Skipped supplier: supplier wallet balance (GHS ${balance.toFixed(2)}) is lower than order cost (GHS ${requiredCost.toFixed(2)}).`,
      };
    }
    return { checked: true, sufficient: true, balance };
  } catch (err) {
    logApiActivity('supplier', supplier.name, `GET ${balanceUrl}`, 0, false, sanitizeLogText(err.message, secrets));
    return { checked: true, sufficient: true, warning: err.message };
  }
}

export function getActiveSupplier() {
  const row = db.prepare('SELECT * FROM supplier_apis WHERE enabled = 1 ORDER BY id ASC LIMIT 1').get();
  const envKey = String(process.env.ORDERMART_API_KEY || process.env.SUPPLIER_API_KEY || '').trim();
  const envBase = String(process.env.SUPPLIER_BASE_URL || '').trim();
  if (row) {
    const cleanRowBase = String(row.base_url || '').toLowerCase().includes('example-supplier.com')
      ? ''
      : row.base_url;
    return normalizeSupplierConfig({
      ...row,
      base_url: cleanRowBase || envBase || 'https://ordermartgh.com/api/v1',
      api_key: String(row.api_key || envKey || '').trim(),
      envConfigured: Boolean(!row.api_key && envKey),
    });
  }
  if (envKey) {
    const first = db.prepare('SELECT * FROM supplier_apis ORDER BY id ASC LIMIT 1').get();
    return normalizeSupplierConfig({
      id: first?.id || 1,
      name: first?.name || 'OrderMart GH',
      enabled: 1,
      base_url: envBase || first?.base_url || 'https://ordermartgh.com/api/v1',
      auth_type: first?.auth_type || 'x-api-key',
      auth_header_name: first?.auth_header_name || 'Authorization',
      api_key: envKey,
      api_secret: first?.api_secret || '',
      endpoint_path: first?.endpoint_path || '/orders',
      test_endpoint_path: first?.test_endpoint_path || '/bundles',
      balance_endpoint_path: first?.balance_endpoint_path || '/balance',
      http_method: first?.http_method || 'POST',
      payload_template:
        first?.payload_template ||
        '{"phone_number":"{{phone}}","bundle":"{{bundle_code}}","reference":"{{reference}}"}',
      network_map_json:
        first?.network_map_json ||
        '{"MTN":"MTN","TELECEL":"TELECEL","AT - iShare":"AT","AT - BigTime":"ATBT"}',
      envConfigured: true,
    });
  }
  return null;
}

/**
 * Dispatch an order to the active Data Bundle Supplier API (or sandbox/manual queue).
 */
export async function dispatchOrderToSupplier(order, options = {}) {
  const settings = getSettingsMap();
  const mode = settings.fulfillment_mode || 'auto';
  const { fromVerifiedWebhook = false, allowRetry = false, attemptNumber = 0 } = options;

  if (mode === 'manual' && !fromVerifiedWebhook && !allowRetry) {
    return {
      status: 'Pending',
      source: 'manual_queue',
      response: 'Queued for Super Admin manual fulfillment',
      customerNotice: 'Order queued for processing.',
      shouldRefund: false,
      supplierCharged: false,
    };
  }

  const supplier = getActiveSupplier();
  const shouldUseSupplierApi = Boolean(
    supplier &&
      supplier.base_url &&
      (mode === 'api' || mode === 'auto' || fromVerifiedWebhook || allowRetry)
  );

  if (shouldUseSupplierApi) {
    const secrets = [supplier.api_key, supplier.api_secret];

    // 1. Idempotency check:
    //    Never re-send Delivered, Processing, or Refunded orders, and never re-send already-dispatched
    //    orders unless allowRetry is explicitly used for Awaiting approval / admin Retry order.
    const canRetryOrder = allowRetry && ['Awaiting approval', 'Pending', 'Failed'].includes(order.status) && !order.refunded;
    if (
      ['Delivered', 'Processing', 'Refunded'].includes(order.status) ||
      (!canRetryOrder && (order.supplier_dispatched_at || order.status === 'Failed'))
    ) {
      return {
        blocked: true,
        status: order.status,
        source: order.fulfillment_source || supplier.name,
        response: `Idempotency block: order ${order.order_code} (${order.status}) cannot be re-sent.`,
        customerNotice: order.customer_notice || '',
        shouldRefund: false,
      };
    }

    // 2. Validate phone number & network code before calling vendor
    const cleanPhone = String(order.beneficiary_phone || '').replace(/\D/g, '');
    if (!/^(0\d{9}|233\d{9}|\d{9,15})$/.test(cleanPhone)) {
      const msg = `Invalid beneficiary phone number "${order.beneficiary_phone}" — order rejected before calling vendor.`;
      logApiActivity('supplier', supplier.name, '/validation/phone', 400, false, msg);
      return {
        status: 'Failed',
        source: 'validation',
        response: msg,
        customerNotice: 'Invalid phone number; order has been refunded.',
        shouldRefund: true,
        supplierCharged: false,
      };
    }

    const attemptRef = attemptNumber > 0 ? `${order.order_code}-R${attemptNumber}` : order.order_code;
    const { method, fullUrl, headers, bodyStr, mappedNetwork } = resolveSupplierOrderRequest(
      supplier,
      { ...order, beneficiary_phone: cleanPhone },
      attemptRef
    );

    if (!mappedNetwork) {
      const msg = `Missing network code mapping for "${order.network}" — configure network_map_json first.`;
      logApiActivity('supplier', supplier.name, '/validation/network', 400, false, msg);
      return {
        status: 'Failed',
        source: 'validation',
        response: msg,
        customerNotice: 'Network configuration error; order has been refunded.',
        shouldRefund: true,
        supplierCharged: false,
      };
    }

    // 3. Check supplier wallet balance before sending
    const requiredCost = Number(order.supplier_cost || order.base_price || 0);
    const balCheck = await checkSupplierWalletBalance(supplier, requiredCost, secrets);
    if (!balCheck.sufficient) {
      logApiActivity('supplier', supplier.name, fullUrl, 402, false, balCheck.reason);
      return {
        status: 'Pending',
        source: `${supplier.name} (skipped: low balance)`,
        response: balCheck.reason,
        customerNotice: 'Order is pending processing.',
        shouldRefund: false,
        supplierCharged: false,
      };
    }

    // 4. Atomic idempotency lock before network request
    const lockTime = new Date().toISOString();
    if (!canRetryOrder) {
      const lockRes = db
        .prepare(
          "UPDATE orders SET supplier_dispatched_at = ? WHERE id = ? AND (supplier_dispatched_at IS NULL OR supplier_dispatched_at = '')"
        )
        .run(lockTime, order.id);
      if (lockRes.changes === 0) {
        return {
          blocked: true,
          status: order.status,
          source: order.fulfillment_source || supplier.name,
          response: `Idempotency block: order ${order.order_code} already locked for dispatch.`,
          customerNotice: order.customer_notice || '',
          shouldRefund: false,
        };
      }
    } else {
      db.prepare('UPDATE orders SET supplier_dispatched_at = ? WHERE id = ?').run(lockTime, order.id);
    }

    // 5. Log request (without API key) and send with 15s timeout
    const safeBodyPreview = sanitizeLogText(method === 'GET' ? '' : bodyStr, secrets);
    logApiActivity(
      'supplier',
      supplier.name,
      `${method} ${fullUrl}`,
      0,
      true,
      `Request ref=${attemptRef} payload=${safeBodyPreview.slice(0, 180)}`
    );

    try {
      const res = await fetchWithTimeout(
        fullUrl,
        {
          method,
          headers,
          body: method === 'GET' ? undefined : bodyStr,
        },
        15000
      );
      const rawText = await res.text();
      const safeText = sanitizeLogText(rawText, secrets);
      const outcome = classifyVendorResponse(res.status, res.ok, rawText);

      logApiActivity(
        'supplier',
        supplier.name,
        `${method} ${fullUrl}`,
        res.status,
        outcome.status === 'Delivered',
        `HTTP ${res.status} -> ${outcome.status}: ${safeText.slice(0, 200)}`
      );

      if (outcome.status === 'Awaiting approval') {
        createAdminNotification(
          'awaiting_approval',
          'MTN Number Awaiting Approval',
          `Order ${order.order_code} (${order.network} ${order.package_label} to ${cleanPhone}) was skipped by ${supplier.name}: "${safeText.slice(0, 160)}". Will auto-retry every 10 minutes for up to 24 hours.`,
          order.order_code
        );
      }

      return {
        status: outcome.status,
        source: supplier.name,
        response: safeText.slice(0, 800) || outcome.reason,
        customerNotice: outcome.customerNotice,
        awaitingApproval: outcome.awaitingApproval,
        shouldRefund: outcome.shouldRefund,
        supplierCharged: outcome.supplierCharged,
      };
    } catch (err) {
      const safeErr = sanitizeLogText(err.message, secrets);
      logApiActivity('supplier', supplier.name, `${method} ${fullUrl}`, 0, false, `Timeout/network error -> Pending: ${safeErr}`);
      return {
        status: 'Pending',
        source: supplier.name,
        response: `Pending (${safeErr}). Never auto-resent; verify with vendor before manual action.`,
        customerNotice: 'Order is pending confirmation from the network provider.',
        shouldRefund: false,
        supplierCharged: false,
      };
    }
  }

  // Sandbox instant delivery mode
  logApiActivity('supplier', 'sandbox', '/sandbox/fulfill', 200, true, `Delivered ${order.network} ${order.package_label} to ${order.beneficiary_phone}`);
  return {
    status: 'Delivered',
    source: 'sandbox_auto',
    response: `Delivered ${order.package_label} (${order.network}) to ${order.beneficiary_phone} [Ref: ${generateCode('TX-', 6)}]`,
    customerNotice: 'Your data bundle has been delivered!',
    shouldRefund: false,
    supplierCharged: true,
  };
}
