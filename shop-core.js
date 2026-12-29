// Online shop — shared helpers: pricing, cart, orders and stock movements.
const { db } = require('./db');

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const priceOf = (p) => (p.sale_price > 0 ? p.sale_price : p.regular_price);
const offPct = (p) => (p.sale_price > 0 && p.regular_price > p.sale_price ? Math.round((1 - p.sale_price / p.regular_price) * 100) : 0);
const sizesOf = (p) => String(p.sizes || '').split(/[/,]/).map((x) => x.trim()).filter(Boolean);
const imagesOf = (p) => [p.image, p.image2, p.image3, p.image4, p.image5].filter(Boolean);
const MAX_QTY = 10;

// Indian mobile number → 10 digits, or '' if invalid
const phone10 = (v) => {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : '';
};

const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh',
  'Lakshadweep', 'Puducherry'];

const ORDER_STEPS = ['placed', 'confirmed', 'packed', 'shipped', 'delivered'];
const ORDER_STATUSES = [...ORDER_STEPS, 'cancelled'];
const STATUS_LABEL = { placed: 'Order placed', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };
const PAY_STATUSES = ['pending', 'paid', 'refunded'];
const PAY_LABEL = { cod: 'Cash on delivery', upi: 'UPI' };

const PRODUCT_SQL = `SELECT p.*, c.name cat, c.slug cat_slug FROM shop_products p LEFT JOIN shop_categories c ON c.id=p.category_id`;

function shippingFor(subtotal, s) {
  const fee = Math.max(0, parseInt(s.shipping_fee, 10) || 0);
  const freeAbove = Math.max(0, parseInt(s.free_shipping_above, 10) || 0);
  if (!subtotal || (freeAbove && subtotal >= freeAbove)) return 0;
  return fee;
}

// ---------- cart: session for guests, database for signed-in customers ----------
function cartRaw(req) {
  if (req.session.customer) {
    return db.prepare('SELECT product_id id, size, qty FROM cart_items WHERE customer_id=? ORDER BY added_at, rowid').all(req.session.customer.id);
  }
  return Array.isArray(req.session.cart) ? req.session.cart : [];
}

function cartSet(req, id, size, qty) {
  qty = Math.min(MAX_QTY, Math.max(0, qty | 0));
  if (req.session.customer) {
    const cid = req.session.customer.id;
    if (!qty) db.prepare('DELETE FROM cart_items WHERE customer_id=? AND product_id=? AND size=?').run(cid, id, size);
    else db.prepare(`INSERT INTO cart_items (customer_id, product_id, size, qty) VALUES (?,?,?,?)
      ON CONFLICT(customer_id, product_id, size) DO UPDATE SET qty=excluded.qty`).run(cid, id, size, qty);
    return;
  }
  const c = cartRaw(req).slice();
  const i = c.findIndex((x) => x.id === id && x.size === size);
  if (!qty) { if (i >= 0) c.splice(i, 1); } else if (i >= 0) c[i] = { ...c[i], qty }; else c.push({ id, size, qty });
  req.session.cart = c;
}

function cartQty(req, id, size) {
  const l = cartRaw(req).find((x) => x.id === id && x.size === size);
  return l ? l.qty : 0;
}

function cartCount(req) {
  if (req.session.customer) return db.prepare('SELECT COALESCE(SUM(qty),0) n FROM cart_items WHERE customer_id=?').get(req.session.customer.id).n;
  return cartRaw(req).reduce((a, x) => a + x.qty, 0);
}

// guest cart → customer's saved cart after login / sign-up
function mergeGuestCart(customerId, guest) {
  const up = db.prepare(`INSERT INTO cart_items (customer_id, product_id, size, qty) VALUES (?,?,?,?)
    ON CONFLICT(customer_id, product_id, size) DO UPDATE SET qty=MIN(${MAX_QTY}, MAX(qty, excluded.qty))`);
  db.transaction(() => {
    for (const x of guest || []) if (db.prepare('SELECT 1 FROM shop_products WHERE id=?').get(x.id)) up.run(customerId, x.id, x.size || '', x.qty);
  })();
}

// cart lines with product data and availability problems
function cartLines(req) {
  const get = db.prepare(`${PRODUCT_SQL} WHERE p.id=?`);
  const lines = [];
  for (const x of cartRaw(req)) {
    const p = get.get(x.id);
    if (!p) continue;
    const price = priceOf(p);
    let problem = '';
    if (!p.active) problem = 'This item is no longer available.';
    else if (p.stock <= 0) problem = 'Sold out.';
    else if (x.qty > p.stock) problem = `Only ${p.stock} left in stock — please reduce the quantity.`;
    else if (sizesOf(p).length && !sizesOf(p).includes(x.size)) problem = 'Please choose a size.';
    lines.push({ p, size: x.size, qty: x.qty, price, mrp: p.regular_price, total: price * x.qty, problem, maxQty: Math.max(1, Math.min(MAX_QTY, p.stock)) });
  }
  const subtotal = lines.reduce((a, l) => a + l.total, 0);
  const mrpTotal = lines.reduce((a, l) => a + Math.max(l.mrp, l.price) * l.qty, 0);
  return { lines, subtotal, savings: mrpTotal - subtotal, count: lines.reduce((a, l) => a + l.qty, 0), ok: lines.length > 0 && lines.every((l) => !l.problem) };
}

// ---------- stock ----------
function moveStock(productId, change, reason, ref = '') {
  db.prepare('UPDATE shop_products SET stock = stock + ? WHERE id=?').run(change, productId);
  const after = db.prepare('SELECT stock FROM shop_products WHERE id=?').get(productId).stock;
  db.prepare('INSERT INTO stock_moves (product_id, change, stock_after, reason, ref) VALUES (?,?,?,?,?)').run(productId, change, after, reason, ref);
  return after;
}

class StockError extends Error {}

// ---------- orders ----------
// Places an order atomically: re-checks and reduces stock, copies the address, clears the cart.
const placeOrder = db.transaction((customerId, cart, addr, payment, note, shipping) => {
  for (const l of cart.lines) {
    const r = db.prepare('UPDATE shop_products SET stock = stock - ? WHERE id=? AND active=1 AND stock >= ?').run(l.qty, l.p.id, l.qty);
    if (!r.changes) throw new StockError(`Sorry, "${l.p.name}" just went out of stock or has fewer pieces left. Please review your bag.`);
  }
  const o = db.prepare(`INSERT INTO orders (customer_id, payment_method, ship_name, ship_phone, ship_line1, ship_line2, ship_landmark,
    ship_city, ship_state, ship_pincode, subtotal, shipping, total, customer_note)
    VALUES (@customer_id, @payment, @name, @phone, @line1, @line2, @landmark, @city, @state, @pincode, @subtotal, @shipping, @total, @note)`)
    .run({ customer_id: customerId, payment, ...addr, subtotal: cart.subtotal, shipping, total: cart.subtotal + shipping, note });
  const id = o.lastInsertRowid;
  const orderNo = 'YC' + (10000 + Number(id));
  db.prepare('UPDATE orders SET order_no=? WHERE id=?').run(orderNo, id);
  const item = db.prepare('INSERT INTO order_items (order_id, product_id, code, name, image, size, price, mrp, qty) VALUES (?,?,?,?,?,?,?,?,?)');
  const mv = db.prepare('INSERT INTO stock_moves (product_id, change, stock_after, reason, ref) VALUES (?,?,(SELECT stock FROM shop_products WHERE id=?),?,?)');
  for (const l of cart.lines) {
    item.run(id, l.p.id, l.p.code, l.p.name, l.p.image, l.size, l.price, l.mrp, l.qty);
    mv.run(l.p.id, -l.qty, l.p.id, 'Online order', orderNo);
  }
  db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, 'placed', ?)").run(id, payment === 'upi' ? 'Waiting for UPI payment' : 'Cash on delivery');
  db.prepare('DELETE FROM cart_items WHERE customer_id=?').run(customerId);
  return orderNo;
});

// Cancels an order and puts its items back in stock (once).
const cancelOrder = db.transaction((orderId, note) => {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!o || o.status === 'cancelled') return false;
  for (const it of db.prepare('SELECT * FROM order_items WHERE order_id=?').all(orderId)) {
    if (it.product_id && db.prepare('SELECT 1 FROM shop_products WHERE id=?').get(it.product_id)) moveStock(it.product_id, it.qty, 'Order cancelled', o.order_no);
  }
  db.prepare("UPDATE orders SET status='cancelled', updated_at=CURRENT_TIMESTAMP WHERE id=?").run(orderId);
  db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, 'cancelled', ?)").run(orderId, note || '');
  return true;
});

const orderWithItems = (where, ...args) => {
  const o = db.prepare(`SELECT * FROM orders WHERE ${where}`).get(...args);
  if (!o) return null;
  o.items = db.prepare('SELECT * FROM order_items WHERE order_id=? ORDER BY id').all(o.id);
  o.events = db.prepare('SELECT * FROM order_events WHERE order_id=? ORDER BY id').all(o.id);
  o.count = o.items.reduce((a, i) => a + i.qty, 0);
  return o;
};

const addressText = (o, prefix = 'ship_') => [o[prefix + 'line1'], o[prefix + 'line2'], o[prefix + 'landmark'] && 'Near ' + o[prefix + 'landmark'],
  `${o[prefix + 'city']}, ${o[prefix + 'state']} - ${o[prefix + 'pincode']}`].filter(Boolean).join(', ');

const upiLink = (s, o) => (s.upi_id ? `upi://pay?pa=${encodeURIComponent(s.upi_id)}&pn=${encodeURIComponent(s.upi_name || s.business_name)}&am=${o.total}.00&cu=INR&tn=${encodeURIComponent('Order ' + o.order_no)}` : '');

module.exports = {
  inr, priceOf, offPct, sizesOf, imagesOf, phone10, MAX_QTY, STATES, ORDER_STEPS, ORDER_STATUSES, STATUS_LABEL, PAY_STATUSES, PAY_LABEL,
  PRODUCT_SQL, shippingFor, cartRaw, cartSet, cartQty, cartCount, cartLines, mergeGuestCart, moveStock, StockError, placeOrder, cancelOrder,
  orderWithItems, addressText, upiLink,
};
