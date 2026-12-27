import { db, getSettingsMap, logApiActivity } from '../db.js';
import { fetchWithTimeout, sanitizeLogText } from './integrations.js';

export function formatGhanaInternationalPhone(raw = '') {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('233') && digits.length >= 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `233${digits.slice(1)}`;
  if (digits.length === 9 && /^[25]/.test(digits)) return `233${digits}`;
  return digits;
}

function cleanApiKey(raw = '') {
  return String(raw || '').replace(/^Bearer\s+/i, '').trim();
}

export function getMessagingConfig() {
  const s = getSettingsMap();
  const emailApiKey = cleanApiKey(process.env.RESEND_API_KEY || process.env.BREVO_API_KEY || s.email_api_key || '');
  const emailWebhookUrl = String(process.env.EMAIL_WEBHOOK_URL || s.email_webhook_url || '').trim();
  const emailEnvSet = Boolean(String(process.env.RESEND_API_KEY || process.env.BREVO_API_KEY || process.env.EMAIL_WEBHOOK_URL || '').trim());

  let emailProvider =
    process.env.EMAIL_PROVIDER ||
    (process.env.RESEND_API_KEY ? 'resend' : process.env.BREVO_API_KEY ? 'brevo' : process.env.EMAIL_WEBHOOK_URL ? 'webhook' : s.email_provider || 'disabled');

  if (emailProvider === 'disabled') {
    if (emailApiKey.startsWith('xkeysib-')) emailProvider = 'brevo';
    else if (emailApiKey) emailProvider = 'resend';
    else if (emailWebhookUrl) emailProvider = 'webhook';
  }

  let emailFrom = String(process.env.EMAIL_FROM || s.email_from || '').trim();
  if (!emailFrom || (emailProvider === 'resend' && emailFrom === 'BOSS_BUNDLE <no-reply@bossbundle.com>')) {
    emailFrom = emailProvider === 'resend' ? 'BOSS_BUNDLE <onboarding@resend.dev>' : 'BOSS_BUNDLE <no-reply@bossbundle.com>';
  }

  const smsApiKey = cleanApiKey(process.env.ARKESEL_API_KEY || process.env.MNOTIFY_API_KEY || s.sms_api_key || '');
  const smsSenderId = String(process.env.SMS_SENDER_ID || s.sms_sender_id || 'BOSSBUNDLE').trim().slice(0, 11);
  const smsWebhookUrl = String(process.env.SMS_WEBHOOK_URL || s.sms_webhook_url || '').trim();
  const smsEnvSet = Boolean(String(process.env.ARKESEL_API_KEY || process.env.MNOTIFY_API_KEY || process.env.SMS_WEBHOOK_URL || '').trim());

  let smsProvider =
    process.env.SMS_PROVIDER ||
    (process.env.ARKESEL_API_KEY ? 'arkesel' : process.env.MNOTIFY_API_KEY ? 'mnotify' : process.env.SMS_WEBHOOK_URL ? 'webhook' : s.sms_provider || 'disabled');
  if (smsProvider === 'disabled') {
    if (smsApiKey) smsProvider = 'arkesel';
    else if (smsWebhookUrl) smsProvider = 'webhook';
  }

  const whatsappApiKey = cleanApiKey(process.env.WHATSAPP_TOKEN || s.whatsapp_api_key || '');
  const whatsappPhoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || s.whatsapp_phone_number_id || '').trim();
  const whatsappInstanceId = String(process.env.WHATSAPP_INSTANCE_ID || s.whatsapp_instance_id || '').trim();
  const whatsappWebhookUrl = String(process.env.WHATSAPP_WEBHOOK_URL || s.whatsapp_webhook_url || '').trim();
  const whatsappEnvSet = Boolean(String(process.env.WHATSAPP_TOKEN || process.env.WHATSAPP_WEBHOOK_URL || '').trim());

  let whatsappProvider =
    process.env.WHATSAPP_PROVIDER ||
    (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
      ? 'meta_cloud'
      : process.env.WHATSAPP_WEBHOOK_URL
        ? 'webhook'
        : s.whatsapp_provider || 'disabled');
  if (whatsappProvider === 'disabled') {
    if (whatsappApiKey && whatsappPhoneNumberId) whatsappProvider = 'meta_cloud';
    else if (whatsappApiKey && whatsappInstanceId) whatsappProvider = 'ultramsg';
    else if (whatsappWebhookUrl) whatsappProvider = 'webhook';
  }

  return {
    emailEnabled: s.notify_email_enabled !== 'false',
    smsEnabled: s.notify_sms_enabled !== 'false',
    whatsappEnabled: s.notify_whatsapp_enabled !== 'false',
    email: { provider: emailProvider, apiKey: emailApiKey, from: emailFrom, webhookUrl: emailWebhookUrl, envConfigured: emailEnvSet },
    sms: { provider: smsProvider, apiKey: smsApiKey, senderId: smsSenderId, webhookUrl: smsWebhookUrl, envConfigured: smsEnvSet },
    whatsapp: {
      provider: whatsappProvider,
      apiKey: whatsappApiKey,
      phoneNumberId: whatsappPhoneNumberId,
      instanceId: whatsappInstanceId,
      webhookUrl: whatsappWebhookUrl,
      envConfigured: whatsappEnvSet,
    },
    whatsappUpdatesPhone: s.whatsapp_channel_phone || s.support_phone || '0536072060',
  };
}

export function buildNotificationContent(eventType, data = {}, updatesPhone = '0536072060') {
  const siteName = 'BOSS_BUNDLE';
  const name = data.firstName || data.name || 'Valued Customer';
  const amountText = data.amount !== undefined ? `GHS ${Number(data.amount).toFixed(2)}` : '';

  switch (eventType) {
    case 'welcome': {
      const roleLabel = data.role === 'agent' ? 'Agent' : 'Customer';
      const subject = `Welcome to ${siteName}! Your ${roleLabel} Account is Ready`;
      const text = `Welcome ${name} to ${siteName}! Your ${roleLabel} account (@${data.username || 'member'}) is active. Buy MTN, Telecel & AT bundles via Paystack MoMo anytime. WhatsApp Updates: ${updatesPhone}`;
      const html = `<h2>Welcome to ${siteName}, ${name}!</h2><p>Your <b>${roleLabel}</b> account (<code>@${data.username || 'member'}</code>) is now active.</p><p>You can buy fast non-expiry data bundles anytime with instant Paystack Mobile Money checkout and live order tracking.</p><p>WhatsApp Updates Channel: <b>${updatesPhone}</b></p>`;
      return { subject, text, html };
    }
    case 'payment_confirmed': {
      const subject = `Congratulations! Payment Confirmed (${data.reference || data.orderCode || ''})`;
      const text = `Congratulations ${name}! Your payment of ${amountText} (Ref: ${data.reference || 'N/A'}) is confirmed. Your ${data.summary || 'data bundle order'} is now being processed. Track live on ${siteName}!`;
      const html = `<h2>Congratulations, ${name}!</h2><p>Your payment of <b>${amountText}</b> (Ref: <code>${data.reference || 'N/A'}</code>) has been confirmed.</p><p>Your order (${data.summary || 'data bundle'}) is now processing automatically. Track live anytime on ${siteName}.</p>`;
      return { subject, text, html };
    }
    case 'order_delivered': {
      const subject = `Delivered! ${data.network || ''} ${data.packageLabel || ''} Order ${data.orderCode || ''}`;
      const text = `Good news! Your ${siteName} order ${data.orderCode || ''} (${data.network || ''} ${data.packageLabel || ''} to ${data.beneficiaryPhone || ''}) has been DELIVERED. Thank you for choosing ${siteName}!`;
      const html = `<h2>Order Delivered!</h2><p>Your ${siteName} order <b>${data.orderCode || ''}</b> (<b>${data.network || ''} ${data.packageLabel || ''}</b> to <b>${data.beneficiaryPhone || ''}</b>) has been delivered.</p><p>Thank you for choosing ${siteName}!</p>`;
      return { subject, text, html };
    }
    case 'order_awaiting_approval': {
      const subject = `Action Needed: MTN Approval Pending (${data.orderCode || ''})`;
      const text = `${siteName} Update (${data.orderCode || ''}): Your number ${data.beneficiaryPhone || ''} needs MTN approval, we'll deliver once approved. We auto-retry every 10 mins for 24h (auto-refund if unapproved).`;
      const html = `<h2>Awaiting MTN Approval</h2><p>Order <b>${data.orderCode || ''}</b> for <b>${data.beneficiaryPhone || ''}</b>: Your number needs MTN approval, we'll deliver once approved. Our system retries every 10 minutes for up to 24 hours.</p>`;
      return { subject, text, html };
    }
    case 'order_refunded': {
      const subject = `Order Refunded (${data.orderCode || ''})`;
      const text = `${siteName} Refund: Order ${data.orderCode || ''} (${amountText}) could not be delivered and has been refunded via ${data.refundMethod || 'Paystack'}. Ref: ${data.refundReference || 'Done'}.`;
      const html = `<h2>Order Refunded</h2><p>Order <b>${data.orderCode || ''}</b> (${amountText}) could not be delivered and has been automatically refunded via <b>${data.refundMethod || 'Paystack'}</b>.</p><p>Reference: <code>${data.refundReference || 'Done'}</code></p>`;
      return { subject, text, html };
    }
    default: {
      const subject = data.subject || `${siteName} Notification`;
      const text = data.message || `Test notification from ${siteName} (Updates: ${updatesPhone}).`;
      const html = `<p>${text}</p>`;
      return { subject, text, html };
    }
  }
}

function recordCustomerMessage({
  userId = null,
  recipientEmail = '',
  recipientPhone = '',
  eventType,
  channel,
  subject = '',
  message,
  status,
  provider = '',
  providerResponse = '',
  orderCode = '',
}) {
  db.prepare(
    `INSERT INTO customer_messages
      (user_id, recipient_email, recipient_phone, event_type, channel, subject, message, status, provider, provider_response, order_code, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    userId,
    recipientEmail || '',
    recipientPhone || '',
    eventType,
    channel,
    subject,
    message,
    status,
    provider,
    String(providerResponse || '').slice(0, 500),
    orderCode || '',
    new Date().toISOString()
  );
}

async function sendEmailChannel(cfg, toEmail, content) {
  if (!toEmail) return { status: 'skipped', provider: cfg.provider, response: 'No recipient email' };
  const secrets = [cfg.apiKey];

  if (cfg.provider === 'resend' && cfg.apiKey) {
    const r = await fetchWithTimeout(
      'https://api.resend.com/emails',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.from, to: [toEmail], subject: content.subject, html: content.html, text: content.text }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'email:resend', '/emails', r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'resend', response: txt };
  }

  if (cfg.provider === 'brevo' && cfg.apiKey) {
    const match = cfg.from.match(/^(.*)<([^>]+)>$/);
    const senderName = match ? match[1].trim() : 'BOSS_BUNDLE';
    const senderEmail = match ? match[2].trim() : cfg.from;
    const r = await fetchWithTimeout(
      'https://api.brevo.com/v3/smtp/email',
      {
        method: 'POST',
        headers: { 'api-key': cfg.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: toEmail }],
          subject: content.subject,
          htmlContent: content.html,
          textContent: content.text,
        }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'email:brevo', '/v3/smtp/email', r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'brevo', response: txt };
  }

  if (cfg.provider === 'webhook' && cfg.webhookUrl) {
    const r = await fetchWithTimeout(
      cfg.webhookUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
        body: JSON.stringify({ channel: 'email', to: toEmail, subject: content.subject, text: content.text, html: content.html }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'email:webhook', cfg.webhookUrl, r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'webhook', response: txt };
  }

  return { status: 'not_configured', provider: cfg.provider || 'disabled', response: 'Configure Resend, Brevo, or Email Webhook in Admin to deliver external emails.' };
}

async function sendSmsChannel(cfg, rawPhone, content) {
  const intlPhone = formatGhanaInternationalPhone(rawPhone);
  if (!intlPhone) return { status: 'skipped', provider: cfg.provider, response: 'No recipient phone number' };
  const secrets = [cfg.apiKey];

  if (cfg.provider === 'arkesel' && cfg.apiKey) {
    const r = await fetchWithTimeout(
      'https://sms.arkesel.com/api/v2/sms/send',
      {
        method: 'POST',
        headers: { 'api-key': cfg.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sender: cfg.senderId || 'BOSSBUNDLE', message: content.text, recipients: [intlPhone] }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'sms:arkesel', '/v2/sms/send', r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'arkesel', response: txt };
  }

  if (cfg.provider === 'mnotify' && cfg.apiKey) {
    const r = await fetchWithTimeout(
      `https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: [intlPhone], sender: cfg.senderId || 'BOSSBUNDLE', message: content.text, is_schedule: false }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'sms:mnotify', '/api/sms/quick', r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'mnotify', response: txt };
  }

  if (cfg.provider === 'webhook' && cfg.webhookUrl) {
    const r = await fetchWithTimeout(
      cfg.webhookUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
        body: JSON.stringify({ channel: 'sms', to: intlPhone, sender: cfg.senderId, message: content.text }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'sms:webhook', cfg.webhookUrl, r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'webhook', response: txt };
  }

  return { status: 'not_configured', provider: cfg.provider || 'disabled', response: 'Configure Arkesel, mNotify, or SMS Webhook in Admin to deliver SMS.' };
}

async function sendWhatsappChannel(cfg, rawPhone, content) {
  const intlPhone = formatGhanaInternationalPhone(rawPhone);
  if (!intlPhone) return { status: 'skipped', provider: cfg.provider, response: 'No recipient WhatsApp number' };
  const secrets = [cfg.apiKey];

  if (cfg.provider === 'meta_cloud' && cfg.apiKey && cfg.phoneNumberId) {
    const r = await fetchWithTimeout(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: intlPhone,
          type: 'text',
          text: { body: content.text },
        }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'whatsapp:meta_cloud', '/messages', r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'meta_cloud', response: txt };
  }

  if (cfg.provider === 'ultramsg' && cfg.apiKey && cfg.instanceId) {
    const r = await fetchWithTimeout(
      `https://api.ultramsg.com/${encodeURIComponent(cfg.instanceId)}/messages/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: cfg.apiKey, to: intlPhone, body: content.text }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'whatsapp:ultramsg', '/messages/chat', r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'ultramsg', response: txt };
  }

  if (cfg.provider === 'webhook' && cfg.webhookUrl) {
    const r = await fetchWithTimeout(
      cfg.webhookUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
        body: JSON.stringify({ channel: 'whatsapp', to: intlPhone, message: content.text }),
      },
      12000
    );
    const txt = sanitizeLogText(await r.text(), secrets);
    logApiActivity('messaging', 'whatsapp:webhook', cfg.webhookUrl, r.status, r.ok, txt.slice(0, 200));
    return { status: r.ok ? 'sent' : 'failed', provider: 'webhook', response: txt };
  }

  return { status: 'not_configured', provider: cfg.provider || 'disabled', response: 'Configure Meta WhatsApp Cloud, UltraMsg, or WhatsApp Webhook in Admin.' };
}

/**
 * Send event notifications (Welcome, Payment Confirmed / Congratulations, Order Delivered, Awaiting Approval, Refunded)
 * across In-App Inbox + Email + SMS + WhatsApp (idempotent per orderCode + eventType).
 */
export async function notifyCustomerEvent(eventType, recipient = {}, data = {}) {
  const orderCode = String(data.orderCode || data.reference || '');
  if (orderCode && eventType !== 'custom_test') {
    const already = db
      .prepare("SELECT id FROM customer_messages WHERE event_type = ? AND order_code = ? AND channel = 'in_app' LIMIT 1")
      .get(eventType, orderCode);
    if (already) {
      return { deduplicated: true };
    }
  }

  const user =
    recipient.userId
      ? db.prepare('SELECT id, email, phone, whatsapp, first_name, username, role FROM users WHERE id = ?').get(recipient.userId)
      : null;

  const userId = user?.id || recipient.userId || null;
  const toEmail = String(recipient.email || user?.email || '').trim();
  const toPhone = String(recipient.phone || user?.phone || user?.whatsapp || '').trim();
  const toWhatsapp = String(recipient.whatsapp || user?.whatsapp || recipient.phone || user?.phone || '').trim();

  const cfg = getMessagingConfig();
  const content = buildNotificationContent(
    eventType,
    {
      firstName: user?.first_name || recipient.firstName,
      username: user?.username || recipient.username,
      role: user?.role || recipient.role,
      ...data,
    },
    cfg.whatsappUpdatesPhone
  );

  // Always save an in-app notification so the user sees it immediately in the site notification bell
  recordCustomerMessage({
    userId,
    recipientEmail: toEmail,
    recipientPhone: toPhone,
    eventType,
    channel: 'in_app',
    subject: content.subject,
    message: content.text,
    status: 'delivered',
    provider: 'boss_bundle_inbox',
    providerResponse: 'Delivered to site notification bell',
    orderCode,
  });

  const results = { inApp: 'delivered' };

  if (cfg.emailEnabled && toEmail) {
    try {
      const em = await sendEmailChannel(cfg.email, toEmail, content);
      results.email = em.status;
      results.emailDetail = em.response;
      recordCustomerMessage({
        userId,
        recipientEmail: toEmail,
        eventType,
        channel: 'email',
        subject: content.subject,
        message: content.text,
        status: em.status,
        provider: em.provider,
        providerResponse: em.response,
        orderCode,
      });
    } catch (err) {
      results.email = 'failed';
      recordCustomerMessage({
        userId,
        recipientEmail: toEmail,
        eventType,
        channel: 'email',
        subject: content.subject,
        message: content.text,
        status: 'failed',
        provider: cfg.email.provider,
        providerResponse: err.message,
        orderCode,
      });
    }
  }

  if (cfg.smsEnabled && toPhone) {
    try {
      const sm = await sendSmsChannel(cfg.sms, toPhone, content);
      results.sms = sm.status;
      results.smsDetail = sm.response;
      recordCustomerMessage({
        userId,
        recipientPhone: toPhone,
        eventType,
        channel: 'sms',
        subject: content.subject,
        message: content.text,
        status: sm.status,
        provider: sm.provider,
        providerResponse: sm.response,
        orderCode,
      });
    } catch (err) {
      results.sms = 'failed';
      recordCustomerMessage({
        userId,
        recipientPhone: toPhone,
        eventType,
        channel: 'sms',
        subject: content.subject,
        message: content.text,
        status: 'failed',
        provider: cfg.sms.provider,
        providerResponse: err.message,
        orderCode,
      });
    }
  }

  if (cfg.whatsappEnabled && toWhatsapp) {
    try {
      const wa = await sendWhatsappChannel(cfg.whatsapp, toWhatsapp, content);
      results.whatsapp = wa.status;
      results.whatsappDetail = wa.response;
      recordCustomerMessage({
        userId,
        recipientPhone: toWhatsapp,
        eventType,
        channel: 'whatsapp',
        subject: content.subject,
        message: content.text,
        status: wa.status,
        provider: wa.provider,
        providerResponse: wa.response,
        orderCode,
      });
    } catch (err) {
      results.whatsapp = 'failed';
      recordCustomerMessage({
        userId,
        recipientPhone: toWhatsapp,
        eventType,
        channel: 'whatsapp',
        subject: content.subject,
        message: content.text,
        status: 'failed',
        provider: cfg.whatsapp.provider,
        providerResponse: err.message,
        orderCode,
      });
    }
  }

  return results;
}
