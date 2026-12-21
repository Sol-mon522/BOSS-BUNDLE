import { db, getSettingsMap } from './db.js';
import { generateCode } from './auth.js';
import { dispatchOrderToSupplier } from './services/integrations.js';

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
 * Idempotently refund a failed order to the buyer's wallet (only once per order).
 */
export function refundOrderWalletIfNeeded(orderId, sourceLabel = 'AUTO REFUND', reason = '') {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order || !order.user_id || order.refunded) return false;
  if (order.payment_method !== 'wallet') return false;

  const lock = db.prepare('UPDATE orders SET refunded = 1 WHERE id = ? AND refunded = 0').run(order.id);
  if (lock.changes === 0) return false;

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(order.user_id);
  if (!user) return false;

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
    description: reason || `Refund for failed order ${order.order_code}`,
  });
  return true;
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
      status, fulfillment_source, fulfillment_response, supplier_dispatched_at, refunded, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 'pending', '', '', 0, ?, ?)`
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

  db.prepare(
    'UPDATE orders SET status = ?, fulfillment_source = ?, fulfillment_response = ?, updated_at = ? WHERE id = ?'
  ).run(
    dispatchResult.status,
    dispatchResult.source,
    dispatchResult.response,
    new Date().toISOString(),
    created.id
  );

  if (dispatchResult.status === 'Failed' && dispatchResult.shouldRefund) {
    refundOrderWalletIfNeeded(created.id, 'AUTO REFUND', `Auto-refund (${orderCode}): ${dispatchResult.response}`);
  }

  return db.prepare('SELECT * FROM orders WHERE id = ?').get(created.id);
}

/**
 * Settle a verified payment intent (idempotent).
 */
export async function settlePaymentIntent(reference, sourceLabel = 'PAYSTACK', options = {}) {
  const intent = db.prepare('SELECT * FROM payment_intents WHERE reference = ?').get(reference);
  if (!intent) throw new Error('Payment intent not found');

  if (intent.status === 'completed') {
    return { alreadyCompleted: true, intent };
  }

  // Atomically claim processing lock so concurrent webhook + redirect verify cannot double-settle
  const lock = db
    .prepare("UPDATE payment_intents SET status = 'processing' WHERE id = ? AND status = 'pending'")
    .run(intent.id);
  if (lock.changes === 0) {
    return { alreadyCompleted: true, intent };
  }

  const { fromVerifiedWebhook = false } = options;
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
    db.prepare("UPDATE payment_intents SET status = 'completed' WHERE id = ?").run(intent.id);
    return { alreadyCompleted: false, purpose: 'wallet_topup', walletBalance: after };
  }

  if (intent.purpose === 'bundle_checkout') {
    const items = meta.items || [];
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
    db.prepare("UPDATE payment_intents SET status = 'completed' WHERE id = ?").run(intent.id);
    return { alreadyCompleted: false, purpose: 'bundle_checkout', orders: createdOrders };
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
    db.prepare("UPDATE payment_intents SET status = 'completed' WHERE id = ?").run(intent.id);
    return { alreadyCompleted: false, purpose: 'afa_order', orderCode };
  }

  db.prepare("UPDATE payment_intents SET status = 'completed' WHERE id = ?").run(intent.id);
  return { alreadyCompleted: false };
}
