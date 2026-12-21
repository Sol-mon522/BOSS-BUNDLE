import crypto from 'node:crypto';
import { db, getSettingsMap, logApiActivity } from '../db.js';
import { generateCode } from '../auth.js';

export function getGateway(provider) {
  const row = db.prepare('SELECT * FROM payment_gateways WHERE provider = ?').get(provider);
  if (!row) return null;
  return {
    ...row,
    config: JSON.parse(row.config_json || '{}'),
  };
}

export function getEnabledGatewaysPublic() {
  const rows = db.prepare('SELECT provider, display_name, enabled, mode, config_json FROM payment_gateways WHERE enabled = 1').all();
  return rows.map((r) => {
    const cfg = JSON.parse(r.config_json || '{}');
    return {
      provider: r.provider,
      display_name: r.display_name,
      mode: r.mode,
      publicKey: cfg.publicKey || '',
      hasLiveKeys: Boolean(cfg.secretKey || cfg.apiKey || cfg.clientId),
      manualDetails: r.provider === 'manual_momo' ? {
        network: cfg.network || 'MTN MoMo',
        number: cfg.number || '',
        accountName: cfg.accountName || '',
        instructions: cfg.instructions || '',
      } : null,
    };
  });
}

/**
 * Initialize a payment with Paystack, Flutterwave, Custom Gateway, or Sandbox fallback.
 */
export async function initializePayment({ provider, email, amount, reference, callbackUrl, metadata = {} }) {
  const gw = getGateway(provider);
  if (!gw || !gw.enabled) {
    throw new Error(`Payment gateway "${provider}" is not enabled.`);
  }

  const cfg = gw.config;

  // PAYSTACK REAL API (when live/test secret key is configured and mode !== 'sandbox' or secretKey starts with sk_)
  if (provider === 'paystack') {
    if (cfg.secretKey && cfg.secretKey.startsWith('sk_')) {
      try {
        const res = await fetch('https://api.paystack.co/transaction/initialize', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email,
            amount: Math.round(Number(amount) * 100), // pesewas
            currency: cfg.currency || 'GHS',
            reference,
            callback_url: callbackUrl,
            metadata,
          }),
        });
        const data = await res.json();
        logApiActivity('payment', 'paystack', '/transaction/initialize', res.status, Boolean(data.status), data.message || 'Initialized');
        if (!res.ok || !data.status) {
          throw new Error(data.message || 'Paystack initialization failed');
        }
        return {
          mode: 'paystack_live',
          authorizationUrl: data.data.authorization_url,
          accessCode: data.data.access_code,
          reference: data.data.reference,
          publicKey: cfg.publicKey || '',
        };
      } catch (err) {
        logApiActivity('payment', 'paystack', '/transaction/initialize', 500, false, err.message);
        throw err;
      }
    }

    // Sandbox simulated Paystack checkout when no sk_ key is entered yet
    logApiActivity('payment', 'paystack', '/sandbox/initialize', 200, true, `Sandbox checkout ready for ${reference} (GHS ${amount})`);
    return {
      mode: 'sandbox',
      reference,
      publicKey: cfg.publicKey || 'pk_test_boss_bundle_sandbox',
      sandboxPrompt: true,
    };
  }

  if (provider === 'flutterwave') {
    if (cfg.secretKey && cfg.secretKey.startsWith('FLWSECK')) {
      const res = await fetch('https://api.flutterwave.com/v3/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tx_ref: reference,
          amount: Number(amount),
          currency: cfg.currency || 'GHS',
          redirect_url: callbackUrl,
          customer: { email },
          meta: metadata,
        }),
      });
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
      const res = await fetch(cfg.initUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ email, amount, reference, callbackUrl, metadata }),
      });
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

  if (provider === 'manual_momo') {
    return {
      mode: 'manual_momo',
      reference,
      manualDetails: cfg,
    };
  }

  return { mode: 'sandbox', reference, sandboxPrompt: true };
}

/**
 * Verify payment with Paystack / Flutterwave / Sandbox.
 */
export async function verifyExternalPayment(provider, reference) {
  const gw = getGateway(provider);
  if (!gw) throw new Error('Unknown payment provider');
  const cfg = gw.config;

  if (provider === 'paystack' && cfg.secretKey && cfg.secretKey.startsWith('sk_')) {
    const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${cfg.secretKey}` },
    });
    const data = await res.json();
    logApiActivity('payment', 'paystack', `/transaction/verify/${reference}`, res.status, Boolean(data.status && data.data?.status === 'success'), data.message || 'Verified');
    if (!data.status || data.data?.status !== 'success') {
      throw new Error(data.data?.gateway_response || data.message || 'Payment not verified on Paystack');
    }
    return {
      verified: true,
      amount: Number(data.data.amount) / 100,
      reference: data.data.reference,
      channel: data.data.channel || 'paystack',
    };
  }

  if (provider === 'flutterwave' && cfg.secretKey && cfg.secretKey.startsWith('FLWSECK')) {
    const res = await fetch(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${cfg.secretKey}` },
    });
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

export function verifyPaystackWebhookSignature(rawBody, signature, secretKey) {
  if (!secretKey || !signature) return false;
  const hash = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex');
  return hash === signature;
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

export function joinSupplierUrl(baseUrl, pathPart = '') {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const cleanPath = String(pathPart || '').trim();
  if (!cleanPath || cleanPath === '/') return cleanBase;
  return `${cleanBase}${cleanPath.startsWith('/') ? '' : '/'}${cleanPath}`;
}

export function resolveSupplierOrderRequest(supplier, order) {
  const networkMap = JSON.parse(supplier.network_map_json || '{}');
  const mappedNetwork = networkMap[order.network] || order.network;

  const applyVars = (tpl) =>
    String(tpl || '')
      .replaceAll('{{network}}', order.network)
      .replaceAll('{{network_code}}', mappedNetwork)
      .replaceAll('{{volume_gb}}', String(order.volume_gb))
      .replaceAll('{{volume_mb}}', String(Number(order.volume_gb) * 1000))
      .replaceAll('{{package_label}}', order.package_label)
      .replaceAll('{{phone}}', order.beneficiary_phone)
      .replaceAll('{{reference}}', order.order_code);

  const method = (supplier.http_method || 'POST').toUpperCase();
  const bodyStr = applyVars(supplier.payload_template || '{}');
  const resolvedEndpoint = applyVars(supplier.endpoint_path || '/orders');
  const headers = buildSupplierAuthHeaders(supplier, method !== 'GET');
  const fullUrl = joinSupplierUrl(supplier.base_url, resolvedEndpoint);

  return { method, fullUrl, headers, bodyStr };
}

/**
 * Dispatch an order to the active Data Bundle Supplier API (or sandbox/manual queue).
 */
export async function dispatchOrderToSupplier(order) {
  const settings = getSettingsMap();
  const mode = settings.fulfillment_mode || 'sandbox';

  if (mode === 'manual') {
    return {
      status: 'Pending',
      source: 'manual_queue',
      response: 'Queued for Super Admin manual fulfillment',
    };
  }

  const supplier = db.prepare('SELECT * FROM supplier_apis WHERE enabled = 1 ORDER BY id ASC LIMIT 1').get();

  if (mode === 'api' && supplier && supplier.base_url) {
    try {
      const { method, fullUrl, headers, bodyStr } = resolveSupplierOrderRequest(supplier, order);
      const res = await fetch(fullUrl, {
        method,
        headers,
        body: method === 'GET' ? undefined : bodyStr,
      });
      const text = await res.text();
      logApiActivity('supplier', supplier.name, fullUrl, res.status, res.ok, text.slice(0, 220));

      return {
        status: res.ok ? 'Processing' : 'Pending',
        source: supplier.name,
        response: text.slice(0, 400),
      };
    } catch (err) {
      logApiActivity('supplier', supplier.name, supplier.base_url, 500, false, err.message);
      return {
        status: 'Pending',
        source: `${supplier.name} (fallback queue)`,
        response: err.message,
      };
    }
  }

  // Sandbox instant delivery mode
  logApiActivity('supplier', 'sandbox', '/sandbox/fulfill', 200, true, `Delivered ${order.network} ${order.package_label} to ${order.beneficiary_phone}`);
  return {
    status: 'Delivered',
    source: 'sandbox_auto',
    response: `Delivered ${order.package_label} (${order.network}) to ${order.beneficiary_phone} [Ref: ${generateCode('TX-', 6)}]`,
  };
}
