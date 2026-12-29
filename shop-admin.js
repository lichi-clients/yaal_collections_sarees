// Online shop — admin routes: orders, inventory, customers.
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const C = require('./shop-core');

const STOCK_REASONS = ['Restock / new arrival', 'Sold offline (Instagram / WhatsApp / in person)', 'Returned by customer', 'Damaged / defective', 'Stock count correction'];
const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@\t\r]/, "'$&")}"`;
const sendCsv = (res, name, cols, rows) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` });
  res.send('﻿' + [cols.map((c) => c[1]).join(','), ...rows.map((r) => cols.map(([k]) => csvEsc(typeof k === 'function' ? k(r) : r[k])).join(','))].join('\n'));
};
const waNum = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? '91' + d : d; };
const waLink = (num, text) => `https://wa.me/${waNum(num)}?text=${encodeURIComponent(text)}`;

module.exports = function shopAdmin(admin, { flash }) {
  admin.use((req, res, next) => {
    res.locals.inr = C.inr;
    res.locals.priceOf = C.priceOf;
    res.locals.STATUS_LABEL = C.STATUS_LABEL;
    res.locals.PAY_LABEL = C.PAY_LABEL;
    next();
  });

  // ---------- orders ----------
  const orderFilter = (q) => {
    let sql = 'FROM orders o LEFT JOIN customers c ON c.id=o.customer_id WHERE 1=1'; const a = [];
    if (C.ORDER_STATUSES.includes(q.status)) { sql += ' AND o.status=?'; a.push(q.status); }
    if (q.status === 'open') sql += " AND o.status IN ('placed','confirmed','packed')";
    if (C.PAY_STATUSES.includes(q.pay)) { sql += ' AND o.payment_status=?'; a.push(q.pay); }
    if (q.q) { sql += ' AND (o.order_no LIKE ? OR o.ship_name LIKE ? OR o.ship_phone LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR o.tracking_no LIKE ?)'; a.push(...Array(6).fill(`%${q.q}%`)); }
    return { sql, a };
  };

  admin.get('/orders', (req, res) => {
    const f = { status: String(req.query.status || ''), pay: String(req.query.pay || ''), q: String(req.query.q || '').trim().slice(0, 60) };
    const { sql, a } = orderFilter(f);
    const rows = db.prepare(`SELECT o.*, c.name cname, (SELECT SUM(qty) FROM order_items WHERE order_id=o.id) cnt ${sql} ORDER BY o.id DESC LIMIT 500`).all(...a);
    const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM orders GROUP BY status').all().map((r) => [r.status, r.n]));
    res.render('admin/orders', { rows, f, counts, ORDER_STATUSES: C.ORDER_STATUSES, PAY_STATUSES: C.PAY_STATUSES });
  });

  admin.get('/orders.csv', (req, res) => {
    const rows = db.prepare(`SELECT o.*, (SELECT GROUP_CONCAT(code || ' x' || qty || CASE WHEN size!='' THEN ' (' || size || ')' ELSE '' END, '; ') FROM order_items WHERE order_id=o.id) items
      FROM orders o ORDER BY o.id DESC`).all();
    sendCsv(res, 'yaal-orders.csv', [['order_no', 'Order'], ['created_at', 'Date (UTC)'], ['status', 'Status'], ['payment_method', 'Payment'], ['payment_status', 'Payment status'],
      ['ship_name', 'Name'], ['ship_phone', 'Phone'], [(r) => C.addressText(r), 'Address'], ['items', 'Items'], ['subtotal', 'Subtotal'], ['shipping', 'Shipping'], ['total', 'Total'],
      ['courier', 'Courier'], ['tracking_no', 'Tracking'], ['customer_note', 'Customer note'], ['admin_notes', 'Notes']], rows);
  });

  const orderMessages = (o, s) => {
    const items = o.items.map((i) => `• ${i.name}${i.size ? ' (' + i.size + ')' : ''} × ${i.qty} — ${C.inr(i.price * i.qty)}`).join('\n');
    const m = {
      confirm: `Hi ${o.ship_name}, thank you for shopping with ${s.business_name}! 🛍️\n\nYour order ${o.order_no} is confirmed:\n${items}\nTotal: ${C.inr(o.total)} (${C.PAY_LABEL[o.payment_method]})\n\nDelivering to: ${C.addressText(o)}\n\nWe will share the tracking details once it ships.`,
      shipped: `Hi ${o.ship_name}, good news! Your order ${o.order_no} from ${s.business_name} has been shipped${o.courier ? ' via ' + o.courier : ''}.${o.tracking_no ? '\nTracking number: ' + o.tracking_no : ''}\n\nThank you for shopping with us!`,
      delivered: `Hi ${o.ship_name}, your order ${o.order_no} has been delivered. We hope you love your saree! 💐\nWe would be grateful if you could share a photo or a quick review.`,
    };
    if (o.payment_method === 'upi' && o.payment_status === 'pending' && s.upi_id) {
      m.payment = `Hi ${o.ship_name}, thank you for your order ${o.order_no} with ${s.business_name}.\nPlease pay ${C.inr(o.total)} to our UPI ID: ${s.upi_id}\nand share the payment screenshot here. We will ship your order as soon as the payment is received.`;
    }
    return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, waLink(o.ship_phone, v)]));
  };

  admin.get('/orders/:id', (req, res, next) => {
    const o = C.orderWithItems('id=?', Number(req.params.id) || 0);
    if (!o) return next();
    const cust = o.customer_id ? db.prepare('SELECT c.*, (SELECT COUNT(*) FROM orders WHERE customer_id=c.id) orders FROM customers c WHERE id=?').get(o.customer_id) : null;
    res.render('admin/order', { o, cust, wa: orderMessages(o, res.locals.s), addressText: C.addressText(o), ORDER_STATUSES: C.ORDER_STATUSES, PAY_STATUSES: C.PAY_STATUSES });
  });

  admin.post('/orders/:id', (req, res, next) => {
    const o = db.prepare('SELECT * FROM orders WHERE id=?').get(Number(req.params.id) || 0);
    if (!o) return next();
    const b = req.body;
    const status = C.ORDER_STATUSES.includes(b.status) ? b.status : o.status;
    let pay = C.PAY_STATUSES.includes(b.payment_status) ? b.payment_status : o.payment_status;
    const back = `/admin/orders/${o.id}`;
    if (o.status === 'cancelled' && status !== 'cancelled') {
      flash(req, 'error', 'A cancelled order cannot be reopened (its stock was already returned). Ask the customer to order again, or create the sale manually.');
      return res.redirect(back);
    }
    db.transaction(() => {
      if (status === 'cancelled' && o.status !== 'cancelled') C.cancelOrder(o.id, 'Cancelled by the shop — items returned to stock');
      else if (status !== o.status) {
        db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, o.id);
        db.prepare('INSERT INTO order_events (order_id, status, note) VALUES (?,?,?)').run(o.id, status,
          status === 'shipped' && (b.courier || b.tracking_no) ? [b.courier, b.tracking_no].filter(Boolean).join(' · ') : '');
        if (status === 'delivered' && o.payment_method === 'cod' && pay === 'pending') pay = 'paid';
      }
      if (pay !== o.payment_status) db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, 'payment', ?)").run(o.id, 'Payment ' + pay);
      db.prepare(`UPDATE orders SET payment_status=?, payment_ref=?, courier=?, tracking_no=?, admin_notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .run(pay, String(b.payment_ref || '').slice(0, 120), String(b.courier || '').slice(0, 80), String(b.tracking_no || '').slice(0, 80), String(b.admin_notes || '').slice(0, 5000), o.id);
    })();
    flash(req, 'ok', status === 'cancelled' && o.status !== 'cancelled' ? `Order ${o.order_no} cancelled and its items were returned to stock.` : `Order ${o.order_no} updated.`);
    res.redirect(back);
  });

  admin.get('/orders/:id/print', (req, res, next) => {
    const o = C.orderWithItems('id=?', Number(req.params.id) || 0);
    if (!o) return next();
    res.render('admin/order-print', { o, addressText: C.addressText(o) });
  });

  // ---------- inventory ----------
  admin.get('/inventory', (req, res) => {
    const low = Math.max(0, parseInt(res.locals.s.low_stock_alert, 10) || 0);
    const f = { show: ['low', 'out', 'hidden'].includes(req.query.show) ? req.query.show : '', q: String(req.query.q || '').trim().slice(0, 60), cat: Number(req.query.cat) || 0 };
    let sql = `${C.PRODUCT_SQL} WHERE 1=1`; const a = [];
    if (f.show === 'low') { sql += ' AND p.stock>0 AND p.stock<=?'; a.push(low); }
    if (f.show === 'out') sql += ' AND p.stock<=0';
    if (f.show === 'hidden') sql += ' AND p.active=0';
    if (f.cat) { sql += ' AND p.category_id=?'; a.push(f.cat); }
    if (f.q) { sql += ' AND (p.name LIKE ? OR p.code LIKE ? OR p.fabric LIKE ? OR p.colour LIKE ?)'; a.push(...Array(4).fill(`%${f.q}%`)); }
    const rows = db.prepare(sql + ' ORDER BY p.stock<=0 DESC, p.stock<=? DESC, p.code').all(...a, low);
    const sum = db.prepare(`SELECT COUNT(*) products, COALESCE(SUM(MAX(stock,0)),0) units,
      COALESCE(SUM(MAX(stock,0) * (CASE WHEN sale_price>0 THEN sale_price ELSE regular_price END)),0) value,
      SUM(stock<=0) out, SUM(stock>0 AND stock<=?) low FROM shop_products`).get(low);
    const pending = Object.fromEntries(db.prepare(`SELECT i.product_id, SUM(i.qty) n FROM order_items i JOIN orders o ON o.id=i.order_id
      WHERE o.status IN ('placed','confirmed','packed') GROUP BY i.product_id`).all().map((r) => [r.product_id, r.n]));
    res.render('admin/inventory', {
      rows, sum, low, f, pending, STOCK_REASONS,
      cats: db.prepare('SELECT id, name FROM shop_categories ORDER BY sort, id').all(),
      moves: db.prepare(`SELECT m.*, p.code, p.name FROM stock_moves m JOIN shop_products p ON p.id=m.product_id ORDER BY m.id DESC LIMIT 15`).all(),
    });
  });

  admin.get('/inventory.csv', (req, res) => {
    const rows = db.prepare(`${C.PRODUCT_SQL} ORDER BY p.code`).all();
    sendCsv(res, 'yaal-inventory.csv', [['code', 'Code'], ['name', 'Product'], ['cat', 'Category'], ['fabric', 'Fabric'], ['colour', 'Colour'],
      ['regular_price', 'Regular price'], ['sale_price', 'Sale price'], ['stock', 'Stock'], [(r) => (r.active ? 'Active' : 'Hidden'), 'Status']], rows);
  });

  admin.post('/inventory/:id', (req, res, next) => {
    const p = db.prepare('SELECT * FROM shop_products WHERE id=?').get(Number(req.params.id) || 0);
    if (!p) return next();
    const qty = Math.max(0, parseInt(req.body.qty, 10) || 0);
    const mode = ['add', 'remove', 'set'].includes(req.body.mode) ? req.body.mode : 'add';
    const reason = STOCK_REASONS.includes(req.body.reason) ? req.body.reason : (mode === 'set' ? 'Stock count correction' : mode === 'add' ? 'Restock / new arrival' : 'Sold offline (Instagram / WhatsApp / in person)');
    let change = mode === 'add' ? qty : mode === 'remove' ? -qty : qty - p.stock;
    if (p.stock + change < 0) change = -p.stock;
    const to = req.body.back === 'history' ? `/admin/inventory/${p.id}` : (String(req.body.return || '').startsWith('/admin/inventory') ? req.body.return : '/admin/inventory');
    if (!change) { flash(req, 'error', `No change made to ${p.code} — enter a quantity.`); return res.redirect(to); }
    const after = db.transaction(() => C.moveStock(p.id, change, reason, String(req.body.ref || '').slice(0, 80)))();
    flash(req, 'ok', `${p.code} stock ${change > 0 ? '+' : ''}${change} → now ${after}.`);
    res.redirect(to);
  });

  admin.get('/inventory/:id', (req, res, next) => {
    const p = db.prepare(`${C.PRODUCT_SQL} WHERE p.id=?`).get(Number(req.params.id) || 0);
    if (!p) return next();
    res.render('admin/stock-history', {
      p, STOCK_REASONS, moves: db.prepare('SELECT * FROM stock_moves WHERE product_id=? ORDER BY id DESC LIMIT 300').all(p.id),
      sold: db.prepare("SELECT COALESCE(SUM(i.qty),0) n FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.product_id=? AND o.status!='cancelled'").get(p.id).n,
    });
  });

  // ---------- customers ----------
  admin.get('/customers', (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    let sql = `SELECT c.*, COUNT(o.id) orders, COALESCE(SUM(CASE WHEN o.status!='cancelled' THEN o.total END),0) spent, MAX(o.created_at) last_order
      FROM customers c LEFT JOIN orders o ON o.customer_id=c.id`; const a = [];
    if (q) { sql += ' WHERE c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?'; a.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    res.render('admin/customers', { rows: db.prepare(sql + ' GROUP BY c.id ORDER BY c.id DESC LIMIT 500').all(...a), q });
  });
  admin.get('/customers/:id', (req, res, next) => {
    const c = db.prepare('SELECT * FROM customers WHERE id=?').get(Number(req.params.id) || 0);
    if (!c) return next();
    res.render('admin/customer', {
      c, addresses: db.prepare('SELECT * FROM addresses WHERE customer_id=? ORDER BY is_default DESC, id DESC').all(c.id),
      orders: db.prepare('SELECT o.*, (SELECT SUM(qty) FROM order_items WHERE order_id=o.id) cnt FROM orders o WHERE customer_id=? ORDER BY id DESC').all(c.id),
      cart: db.prepare('SELECT ci.*, p.code, p.name FROM cart_items ci JOIN shop_products p ON p.id=ci.product_id WHERE customer_id=?').all(c.id),
      wa: waLink(c.phone, `Hi ${c.name}, this is ${res.locals.s.business_name}.`), addressText: (x) => C.addressText(x, ''),
    });
  });
  admin.post('/customers/:id/password', (req, res, next) => {
    const c = db.prepare('SELECT * FROM customers WHERE id=?').get(Number(req.params.id) || 0);
    if (!c) return next();
    const pw = String(req.body.password || '');
    if (pw.length < 6) { flash(req, 'error', 'The new password must be at least 6 characters.'); return res.redirect(`/admin/customers/${c.id}`); }
    db.prepare('UPDATE customers SET password_hash=? WHERE id=?').run(bcrypt.hashSync(pw, 10), c.id);
    db.prepare("DELETE FROM sessions WHERE sess LIKE ?").run(`%"customer":{"id":${c.id},%`); // sign them out everywhere
    flash(req, 'ok', `Password reset for ${c.name}. Share the new password with them privately.`);
    res.redirect(`/admin/customers/${c.id}`);
  });
};

module.exports.STOCK_REASONS = STOCK_REASONS;
