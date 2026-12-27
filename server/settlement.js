import { db, getSettingsMap, createAdminNotification } from './db.js';
import { generateCode } from './auth.js';
import { dispatchOrderToSupplier, refundPaystackTransaction } from './services/integrations.js';
import { notifyCustomerEvent } from './services/notifications.js';

export function recordTransaction({
  userId,
  type,
  source,
  amount,
  balanceBefore,
  balanceAfter,
  status = 'COMPLETED',
  orderCode = '',
  reference = '',
  description = '',
}) {
  const txId = generateCode('', 10).toLowerCase();
  db.prepare(
    `INSERT INTO transactions (transaction_id, user_id, type, source, amount, balance_before, balance_after, status, order_code, reference, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    txId,
    userId,
    type,
    source,
    Number(amount.toFixed(2)),
    Number(balanceBefore.toFixed(2)),
    Number(balanceAfter.toFixed(2)),
    status,
    orderCode,
    reference,
    description,
    new Date().toISOString()
  );
  return txId;
}

/**
 * Idempotently refund an order to the customer's wallet or via Paystack (only once per order).
 */
export async function refundOrderAutomatically(
  orderId,
  sourceLabel = 'AUTO REFUND',
  reason = '',
  finalStatus = 'Refunded'
) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order || order.refunded) return { ok: false, reason: 'Already refunded or missing' };

  const lock = db.prepare('UPDATE orders SET refunded = 1 WHERE id = ? AND refunded = 0').run(order.id);
  if (lock.changes === 0) return { ok: false, reason: 'Refund already claimed' };

  let refundMethod = 'wallet';
  let refundRef = `RF-${generateCode('', 8)}`;
  let creditedToWallet = false;

  if (order.payment_method === 'paystack' && order.payment_reference) {
    const ps = await refundPaystackTransaction(
      order.payment_reference,
      order.sale_price,
      reason || `Refund for undelivered order ${order.order_code}`
    );
    if (ps.ok) {
      refundMethod = ps.mode === 'sandbox' ? 'paystack_sandbox' : 'paystack';
      refundRef = ps.refundReference || order.payment_reference;
    } else {
      createAdminNotification(
        'refund_error',
        'Paystack Auto-Refund Failed',
        `Could not auto-refund ${order.order_code} via Paystack (${ps.error}). ${order.user_id ? 'Credited customer wallet fallback instead.' : 'Please issue Paystack refund manually.'}`,
        order.order_code
      );
      if (order.user_id) {
        // Fallback to wallet if Paystack refund API rejects so customer still receives refund
        refundMethod = 'wallet_fallback';
        creditedToWallet = true;
      } else {
        // Revert lock if neither Paystack nor wallet could complete
        db.prepare('UPDATE orders SET refunded = 0 WHERE id = ?').run(order.id);
        return { ok: false, reason: ps.error || 'Paystack refund failed' };
      }
    }
  } else if (order.user_id) {
    creditedToWallet = true;
  }

  if (creditedToWallet && order.user_id) {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(order.user_id);
    if (user) {
      const before = Number(user.wallet_balance);
      const after = Number((before + Number(order.sale_price)).toFixed(2));
      db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(after, user.id);
      recordTransaction({
        userId: user.id,
        type: 'REFUND',
        source: sourceLabel,
        amount: Number(order.sale_price),
        balanceBefore: before,
        balanceAfter: after,
        orderCode: order.order_code,
        reference: refundRef,
        description: reason || `Refund for order ${order.order_code}`,
      });
    }
  } else if (order.user_id) {
    const user = db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get(order.user_id);
    const bal = user ? Number(user.wallet_balance) : 0;
    recordTransaction({
      userId: order.user_id,
      type: 'REFUND',
      source: 'PAYSTACK REFUND',
      amount: Number(order.sale_price),
      balanceBefore: bal,
      balanceAfter: bal,
      orderCode: order.order_code,
      reference: refundRef,
      description: reason || `Paystack refund for order ${order.order_code}`,
    });
  }

  const methodLabel = refundMethod === 'paystack' ? 'Paystack' : refundMethod;
  const notice =
    finalStatus === 'Refunded'
      ? `Your order (${order.order_code}) was not approved within 24 hours and has been automatically refunded via ${methodLabel}.`
      : `Order (${order.order_code}) could not be delivered and has been refunded via ${methodLabel}.`;

  db.prepare(
    `UPDATE orders SET
      status = ?, supplier_cost = 0, platform_profit = 0, agent_profit = 0,
      next_retry_at = '', refund_method = ?, refund_reference = ?,
      customer_notice = ?, updated_at = ?
     WHERE id = ?`
  ).run(finalStatus, refundMethod, refundRef, notice, new Date().toISOString(), order.id);

  await notifyCustomerEvent(
    'order_refunded',
    {
      userId: order.user_id || null,
      email: order.buyer_email || '',
      phone: order.beneficiary_phone || '',
      whatsapp: order.beneficiary_phone || '',
    },
    {
      orderCode: order.order_code,
      amount: order.sale_price,
      refundMethod: methodLabel,
      refundReference: refundRef,
    }
  ).catch(() => {});

  return { ok: true, refundMethod, refundReference: refundRef };
}

export function refundOrderWalletIfNeeded(orderId, sourceLabel = 'AUTO REFUND', reason = '') {
  return refundOrderAutomatically(orderId, sourceLabel, reason, 'Failed');
}

/**
 * Create a bundle order and dispatch it to Supplier API / Sandbox / Manual queue.
 */
export async function createAndDispatchOrder({
  userId = null,
  buyerEmail = '',
  storeId = null,
  agentId = null,
  pkg,
  beneficiaryPhone,
  salePrice,
  basePrice,
  paymentMethod,
  paymentReference = '',
  fromVerifiedWebhook = false,
}) {
  const now = new Date().toISOString();
  const orderCode = `OI-${generateCode('', 12)}`;
  const supplierCost = Number(pkg.supplier_cost || 0);
  const agentProfit = storeId && agentId ? Math.max(0, Number((salePrice - basePrice).toFixed(2))) : 0;
  const platformProfit = Math.max(0, Number((salePrice - agentProfit - supplierCost).toFixed(2)));

  db.prepare(
    `INSERT INTO orders (
      order_code, user_id, buyer_email, store_id, agent_id, package_id,
      network, package_label, volume_gb, beneficiary_phone,
      supplier_cost, base_price, sale_price, agent_profit, platform_profit, payment_method, payment_reference,
      status, fulfillment_source, fulfillment_response, customer_notice, supplier_dispatched_at, retry_count, last_retry_at, next_retry_at, refunded, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 'pending', '', '', '', 0, '', '', 0, ?, ?)`
  ).run(
    orderCode,
    userId,
    buyerEmail,
    storeId,
    agentId,
    pkg.id,
    pkg.network,
    pkg.label,
    pkg.volume_gb,
    beneficiaryPhone,
    Number(supplierCost.toFixed(2)),
    Number(basePrice.toFixed(2)),
    Number(salePrice.toFixed(2)),
    agentProfit,
    platformProfit,
    paymentMethod,
    paymentReference,
    now,
    now
  );

  const created = db.prepare('SELECT * FROM orders WHERE order_code = ?').get(orderCode);
  const dispatchResult = await dispatchOrderToSupplier(created, { fromVerifiedWebhook });

  const isSkipped = dispatchResult.status === 'Awaiting approval' || dispatchResult.supplierCharged === false;
  const effectiveSupplierCost = isSkipped ? 0 : Number(supplierCost.toFixed(2));
  const effectivePlatformProfit = isSkipped ? 0 : platformProfit;
  const nextRetry =
    dispatchResult.status === 'Awaiting approval'
      ? new Date(Date.now() + 10 * 60 * 1000).toISOString()
      : '';

  db.prepare(
    `UPDATE orders SET
      status = ?, supplier_cost = ?, platform_profit = ?,
      fulfillment_source = ?, fulfillment_response = ?, customer_notice = ?,
      next_retry_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    dispatchResult.status,
    effectiveSupplierCost,
    effectivePlatformProfit,
    dispatchResult.source,
    dispatchResult.response,
    dispatchResult.customerNotice || '',
    nextRetry,
    new Date().toISOString(),
    created.id
  );

  if (dispatchResult.status === 'Failed' && dispatchResult.shouldRefund) {
    await refundOrderAutomatically(
      created.id,
      'AUTO REFUND',
      `Auto-refund (${orderCode}): ${dispatchResult.response}`,
      'Failed'
    );
  } else if (dispatchResult.status === 'Delivered') {
    await notifyCustomerEvent(
      'order_delivered',
      {
        userId,
        email: buyerEmail,
        phone: beneficiaryPhone,
        whatsapp: beneficiaryPhone,
      },
      {
        orderCode,
        network: pkg.network,
        packageLabel: pkg.label,
        beneficiaryPhone,
        amount: salePrice,
      }
    ).catch(() => {});
  } else if (dispatchResult.status === 'Awaiting approval') {
    await notifyCustomerEvent(
      'order_awaiting_approval',
      {
        userId,
        email: buyerEmail,
        phone: beneficiaryPhone,
        whatsapp: beneficiaryPhone,
      },
      {
        orderCode,
        network: pkg.network,
        packageLabel: pkg.label,
        beneficiaryPhone,
      }
    ).catch(() => {});
  }

  return db.prepare('SELECT * FROM orders WHERE id = ?').get(created.id);
}

/**
 * Retry a single order (used by Admin "Retry order" button and 10-minute scheduler).
 */
export async function retryOrderDispatch(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) throw new Error('Order not found');
  if (['Delivered', 'Processing', 'Refunded'].includes(order.status) || order.refunded) {
    throw new Error(`Order ${order.order_code} is already ${order.status} and cannot be retried.`);
  }

  const pkg = db.prepare('SELECT * FROM packages WHERE id = ?').get(order.package_id);
  const pkgSupplierCost = Number(pkg?.supplier_cost || order.base_price * 0.92 || 0);
  const nextAttempt = Number(order.retry_count || 0) + 1;
  const now = new Date().toISOString();

  const dispatchResult = await dispatchOrderToSupplier(
    { ...order, supplier_cost: pkgSupplierCost },
    { allowRetry: true, attemptNumber: nextAttempt }
  );

  if (dispatchResult.blocked) {
    throw new Error(dispatchResult.response);
  }

  if (dispatchResult.status === 'Delivered') {
    const platProfit = Math.max(
      0,
      Number((Number(order.sale_price) - Number(order.agent_profit || 0) - pkgSupplierCost).toFixed(2))
    );
    db.prepare(
      `UPDATE orders SET
        status = 'Delivered', supplier_cost = ?, platform_profit = ?,
        fulfillment_source = ?, fulfillment_response = ?,
        customer_notice = ?, retry_count = ?, last_retry_at = ?, next_retry_at = '', updated_at = ?
       WHERE id = ?`
    ).run(
      Number(pkgSupplierCost.toFixed(2)),
      platProfit,
      dispatchResult.source,
      dispatchResult.response,
      'Your number was approved and your data bundle has been delivered!',
      nextAttempt,
      now,
      now,
      order.id
    );
    createAdminNotification(
      'order_delivered',
      'Retry Succeeded — Order Delivered',
      `Order ${order.order_code} (${order.network} ${order.package_label} to ${order.beneficiary_phone}) was approved and delivered on retry #${nextAttempt}.`,
      order.order_code
    );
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
  } else if (dispatchResult.status === 'Awaiting approval') {
    const nextRetry = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    db.prepare(
      `UPDATE orders SET
        status = 'Awaiting approval', supplier_cost = 0, platform_profit = 0,
        fulfillment_source = ?, fulfillment_response = ?,
        customer_notice = ?, retry_count = ?, last_retry_at = ?, next_retry_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      dispatchResult.source,
      dispatchResult.response,
      dispatchResult.customerNotice || "Your number needs MTN approval, we'll deliver once approved",
      nextAttempt,
      now,
      nextRetry,
      now,
      order.id
    );
  } else if (dispatchResult.status === 'Failed' && dispatchResult.shouldRefund) {
    db.prepare(
      `UPDATE orders SET
        status = 'Failed', supplier_cost = 0, platform_profit = 0,
        fulfillment_source = ?, fulfillment_response = ?,
        retry_count = ?, last_retry_at = ?, next_retry_at = '', updated_at = ?
       WHERE id = ?`
    ).run(dispatchResult.source, dispatchResult.response, nextAttempt, now, now, order.id);

    await refundOrderAutomatically(
      order.id,
      'AUTO REFUND',
      `Auto-refund (${order.order_code}): ${dispatchResult.response}`,
      'Failed'
    );
  } else {
    db.prepare(
      `UPDATE orders SET
        status = ?, fulfillment_source = ?, fulfillment_response = ?,
        customer_notice = ?, retry_count = ?, last_retry_at = ?, next_retry_at = '', updated_at = ?
       WHERE id = ?`
    ).run(
      dispatchResult.status,
      dispatchResult.source,
      dispatchResult.response,
      dispatchResult.customerNotice || '',
      nextAttempt,
      now,
      now,
      order.id
    );
  }

  return db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
}

/**
 * Background scheduler: every 10 minutes retry "Awaiting approval" orders up to 24 hours;
 * after 24 hours, automatically refund and mark "Refunded".
 */
export async function processAwaitingApprovalQueue(maxAgeMs = 24 * 60 * 60 * 1000) {
  const rows = db
    .prepare("SELECT * FROM orders WHERE status = 'Awaiting approval' AND refunded = 0")
    .all();

  const nowMs = Date.now();
  const summary = { checked: rows.length, retried: 0, delivered: 0, refunded: 0 };

  for (const order of rows) {
    const createdMs = Date.parse(order.created_at);
    const ageMs = Number.isFinite(createdMs) ? nowMs - createdMs : 0;

    if (ageMs >= maxAgeMs) {
      const rf = await refundOrderAutomatically(
        order.id,
        'AUTO REFUND 24H',
        `Order ${order.order_code} was not approved within 24 hours; refunded automatically.`,
        'Refunded'
      );
      if (rf.ok) {
        summary.refunded += 1;
        createAdminNotification(
          'order_refunded_24h',
          '24h Timeout — Order Auto-Refunded',
          `Order ${order.order_code} (${order.beneficiary_phone}) was not approved within 24 hours and has been automatically refunded (${rf.refundMethod}).`,
          order.order_code
        );
      }
      continue;
    }

    const nextRetryMs = order.next_retry_at ? Date.parse(order.next_retry_at) : 0;
    if (!nextRetryMs || nowMs >= nextRetryMs) {
      try {
        const updated = await retryOrderDispatch(order.id);
        summary.retried += 1;
        if (updated.status === 'Delivered') summary.delivered += 1;
      } catch {
        // Keep in queue for next cycle
      }
    }
  }

  return summary;
}

/**
 * Settle a verified payment intent (idempotent).
 */
export async function settlePaymentIntent(reference, sourceLabel = 'PAYSTACK', options = {}) {
  const intent = db.prepare('SELECT * FROM payment_intents WHERE reference = ?').get(reference);
  if (!intent) throw new Error('Payment intent not found');

  if (intent.status === 'completed') {
    const existingOrders = db.prepare('SELECT * FROM orders WHERE payment_reference = ? ORDER BY id ASC').all(reference);
    return { alreadyCompleted: true, intent, orders: existingOrders };
  }

  const { fromVerifiedWebhook = false, serverVerified = false } = options;

  // Strictly refuse settling Paystack payments unless BOTH webhook signature and server verify passed
  if (intent.provider === 'paystack' && (!fromVerifiedWebhook || !serverVerified || !intent.webhook_verified || !intent.server_verified)) {
    throw new Error('Paystack payment requires both a verified Paystack webhook signature and server-side verification.');
  }

  // Atomically claim processing lock so concurrent retries cannot double-credit or double-deliver
  const lock = db
    .prepare("UPDATE payment_intents SET status = 'processing' WHERE id = ? AND status = 'pending'")
    .run(intent.id);
  if (lock.changes === 0) {
    const existingOrders = db.prepare('SELECT * FROM orders WHERE payment_reference = ? ORDER BY id ASC').all(reference);
    return { alreadyCompleted: true, intent, orders: existingOrders };
  }

  const meta = JSON.parse(intent.metadata_json || '{}');

  if (intent.purpose === 'wallet_topup') {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(intent.user_id);
    if (!user) throw new Error('User not found');
    const before = Number(user.wallet_balance);
    const after = Number((before + Number(intent.amount)).toFixed(2));
    db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(after, user.id);
    recordTransaction({
      userId: user.id,
      type: 'WALLET TOPUP',
      source: sourceLabel.toUpperCase(),
      amount: Number(intent.amount),
      balanceBefore: before,
      balanceAfter: after,
      status: 'COMPLETED',
      reference,
      description: `Wallet funded via ${sourceLabel}`,
    });
    await notifyCustomerEvent(
      'payment_confirmed',
      { userId: user.id, email: user.email, phone: user.phone, whatsapp: user.whatsapp || user.phone, firstName: user.first_name },
      { reference, amount: intent.amount, summary: 'Wallet Top-up' }
    ).catch(() => {});
    const out = { alreadyCompleted: false, purpose: 'wallet_topup', walletBalance: after };
    db.prepare("UPDATE payment_intents SET status = 'completed', result_json = ? WHERE id = ?").run(JSON.stringify(out), intent.id);
    return out;
  }

  if (intent.purpose === 'bundle_checkout') {
    const alreadyDispatchedOrders = db.prepare('SELECT * FROM orders WHERE payment_reference = ? ORDER BY id ASC').all(reference);
    if (alreadyDispatchedOrders.length > 0) {
      db.prepare("UPDATE payment_intents SET status = 'completed' WHERE id = ?").run(intent.id);
      return { alreadyCompleted: true, purpose: 'bundle_checkout', orders: alreadyDispatchedOrders };
    }

    const items = meta.items || [];
    const primaryPhone = meta.momoPhone || items[0]?.beneficiaryPhone || '';
    await notifyCustomerEvent(
      'payment_confirmed',
      {
        userId: intent.user_id || null,
        email: meta.buyerEmail || '',
        phone: primaryPhone,
        whatsapp: primaryPhone,
      },
      {
        reference,
        amount: intent.amount,
        summary: meta.description || `${items.length} data bundle order(s)`,
      }
    ).catch(() => {});

    const createdOrders = [];
    for (const item of items) {
      const pkg = db.prepare('SELECT * FROM packages WHERE id = ?').get(item.packageId);
      if (!pkg) continue;
      const order = await createAndDispatchOrder({
        userId: intent.user_id || null,
        buyerEmail: meta.buyerEmail || '',
        storeId: meta.storeId || null,
        agentId: meta.agentId || null,
        pkg,
        beneficiaryPhone: item.beneficiaryPhone,
        salePrice: Number(item.salePrice),
        basePrice: Number(pkg.base_price),
        paymentMethod: intent.provider,
        paymentReference: reference,
        fromVerifiedWebhook,
      });
      createdOrders.push(order);

      if (intent.user_id) {
        const user = db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get(intent.user_id);
        const bal = user ? Number(user.wallet_balance) : 0;
        recordTransaction({
          userId: intent.user_id,
          type: meta.storeId ? 'STORE PURCHASE' : 'BUNDLE PURCHASE',
          source: sourceLabel.toUpperCase(),
          amount: -Number(item.salePrice),
          balanceBefore: bal,
          balanceAfter: bal,
          status: 'COMPLETED',
          orderCode: order.order_code,
          reference,
          description: `${pkg.network} ${pkg.label} to ${item.beneficiaryPhone}`,
        });
      }
    }
    const out = { alreadyCompleted: false, purpose: 'bundle_checkout', orders: createdOrders };
    db.prepare("UPDATE payment_intents SET status = 'completed', result_json = ? WHERE id = ?").run(JSON.stringify(out), intent.id);
    return out;
  }

  if (intent.purpose === 'afa_order') {
    const settings = getSettingsMap();
    const fee = Number(settings.afa_price || 15);
    const orderCode = `AFA-${generateCode('', 8)}`;
    const txCode = generateCode('TX-', 8);
    db.prepare(
      `INSERT INTO afa_orders (order_code, transaction_code, user_id, full_name, phone, id_number, dob, location, amount, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`
    ).run(
      orderCode,
      txCode,
      intent.user_id,
      meta.fullName,
      meta.phone,
      meta.idNumber,
      meta.dob,
      meta.location,
      fee,
      new Date().toISOString()
    );
    const user = db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get(intent.user_id);
    const bal = user ? Number(user.wallet_balance) : 0;
    recordTransaction({
      userId: intent.user_id,
      type: 'AFA REGISTRATION',
      source: sourceLabel.toUpperCase(),
      amount: -fee,
      balanceBefore: bal,
      balanceAfter: bal,
      status: 'COMPLETED',
      orderCode,
      reference,
      description: `MTN AFA Registration for ${meta.fullName}`,
    });
    const out = { alreadyCompleted: false, purpose: 'afa_order', orderCode };
    db.prepare("UPDATE payment_intents SET status = 'completed', result_json = ? WHERE id = ?").run(JSON.stringify(out), intent.id);
    return out;
  }

  db.prepare("UPDATE payment_intents SET status = 'completed' WHERE id = ?").run(intent.id);
  return { alreadyCompleted: false };
}
