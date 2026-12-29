// Online shop — public routes: catalogue, cart, customer accounts, checkout, my orders.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const C = require('./shop-core');

const PER_PAGE = 24;
const PRICE_RANGES = [
  { key: 'u2500', label: 'Under ₹2,500', min: 0, max: 2499 },
  { key: '2500-3999', label: '₹2,500 – ₹3,999', min: 2500, max: 3999 },
  { key: '4000-5499', label: '₹4,000 – ₹5,499', min: 4000, max: 5499 },
  { key: 'o5500', label: '₹5,500 & above', min: 5500, max: 1e9 },
];
const SORTS = { featured: 'Featured', new: 'Newest', 'price-asc': 'Price: low to high', 'price-desc': 'Price: high to low', discount: 'Biggest discount' };

// where a redirect after login may go (same-site paths only)
const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)[\w\-/?=&.%]*$/.test(n) && !n.startsWith('/admin') ? n : '/account');
const clean = (v, n) => String(v ?? '').trim().slice(0, n);

module.exports = function shop(app) {
  // ---------- locals + CSRF for every public page ----------
  app.use((req, res, next) => {
    if (req.path.startsWith('/admin')) return next();
    res.locals.customer = req.session.customer || null;
    res.locals.cartCount = C.cartCount(req);
    res.locals.inr = C.inr;
    res.locals.priceOf = C.priceOf;
    res.locals.offPct = C.offPct;
    // token is created only when a page actually renders a shop form
    res.locals.pcsrf = () => (req.session.pcsrf ||= crypto.randomBytes(24).toString('hex'));
    res.locals.STATUS_LABEL = C.STATUS_LABEL;
    res.locals.PAY_LABEL = C.PAY_LABEL;
    next();
  });

  const checkCsrf = (req, res, next) => {
    if (!req.session.pcsrf || req.body._csrf !== req.session.pcsrf) {
      return res.status(403).render('site/404', { title: 'Session expired', expired: true });
    }
    next();
  };
  const requireCustomer = (req, res, next) => {
    if (req.session.customer && db.prepare('SELECT 1 FROM customers WHERE id=?').get(req.session.customer.id)) return next();
    delete req.session.customer;
    res.redirect('/account/login?next=' + encodeURIComponent(req.originalUrl));
  };
  const note = (req, type, msg) => { req.session.note = { type, msg }; };
  const takeNote = (req) => { const n = req.session.note; delete req.session.note; return n || null; };

  // ---------- catalogue ----------
  app.get('/shop', (req, res) => {
    const q = clean(req.query.q, 80);
    const cats = db.prepare(`SELECT c.*, COUNT(p.id) cnt FROM shop_categories c
      JOIN shop_products p ON p.category_id=c.id AND p.active=1 WHERE c.active=1 GROUP BY c.id ORDER BY c.sort, c.id`).all();
    const fabrics = db.prepare("SELECT fabric, COUNT(*) cnt FROM shop_products WHERE active=1 AND fabric!='' GROUP BY fabric ORDER BY fabric").all();
    const current = cats.find((c) => c.slug === req.query.c) || null;
    const fabric = fabrics.find((f) => f.fabric === req.query.fabric)?.fabric || '';
    const price = PRICE_RANGES.find((r) => r.key === req.query.price) || null;
    const sort = SORTS[req.query.sort] ? req.query.sort : 'featured';
    const only = ['new', 'sale', 'instock'].includes(req.query.only) ? req.query.only : '';

    let where = 'p.active=1 AND (c.id IS NULL OR c.active=1)'; const a = [];
    if (current) { where += ' AND p.category_id=?'; a.push(current.id); }
    if (fabric) { where += ' AND p.fabric=?'; a.push(fabric); }
    if (price) { where += ' AND (CASE WHEN p.sale_price>0 THEN p.sale_price ELSE p.regular_price END) BETWEEN ? AND ?'; a.push(price.min, price.max); }
    if (only === 'new') where += ' AND p.is_new=1';
    if (only === 'sale') where += ' AND p.sale_price>0 AND p.sale_price<p.regular_price';
    if (only === 'instock') where += ' AND p.stock>0';
    if (q) {
      where += ' AND (p.name LIKE ? OR p.code LIKE ? OR p.fabric LIKE ? OR p.colour LIKE ? OR c.name LIKE ? OR p.description LIKE ?)';
      a.push(...Array(6).fill(`%${q}%`));
    }
    const eff = '(CASE WHEN p.sale_price>0 THEN p.sale_price ELSE p.regular_price END)';
    const order = {
      featured: '(p.stock>0) DESC, p.is_featured DESC, p.sort, p.id', new: 'p.is_new DESC, p.created_at DESC, p.id DESC',
      'price-asc': `${eff}, p.id`, 'price-desc': `${eff} DESC, p.id`, discount: `(1.0*${eff}/MAX(p.regular_price,1)), p.id`,
    }[sort];
    const total = db.prepare(`SELECT COUNT(*) n FROM shop_products p LEFT JOIN shop_categories c ON c.id=p.category_id WHERE ${where}`).get(...a).n;
    const pages = Math.max(1, Math.ceil(total / PER_PAGE));
    const page = Math.min(pages, Math.max(1, parseInt(req.query.page, 10) || 1));
    const products = db.prepare(`${C.PRODUCT_SQL} WHERE ${where} ORDER BY ${order} LIMIT ${PER_PAGE} OFFSET ${(page - 1) * PER_PAGE}`).all(...a);
    const params = { c: current?.slug, fabric, price: price?.key, sort: sort === 'featured' ? '' : sort, only, q };
    const url = (over = {}) => {
      const u = new URLSearchParams();
      for (const [k, v] of Object.entries({ ...params, ...over })) if (v) u.set(k, v);
      const s = u.toString(); return '/shop' + (s ? '?' + s : '');
    };
    res.render('shop/list', {
      title: current ? current.name : (q ? `Search: ${q}` : 'Shop the Collection'), metaDesc: 'Shop silk, cotton, organza, designer and festive sarees online from Yaal Collections, Tamil Nadu: silk, silk cotton and cotton sarees and kurti sets delivered across India.',
      cats, fabrics, current, fabric, price, sort, only, q, products, total, page, pages, url, PRICE_RANGES, SORTS,
      activeFilters: !!(current || fabric || price || only || q),
    });
  });

  app.get('/shop/:slug', (req, res, next) => {
    const p = db.prepare(`${C.PRODUCT_SQL} WHERE p.slug=? AND p.active=1`).get(req.params.slug);
    if (!p) return next();
    const related = db.prepare(`${C.PRODUCT_SQL} WHERE p.active=1 AND p.id!=? AND p.stock>0
      ORDER BY (p.category_id IS ?) DESC, (p.fabric=?) DESC, ABS((CASE WHEN p.sale_price>0 THEN p.sale_price ELSE p.regular_price END) - ?), p.sort LIMIT 4`)
      .all(p.id, p.category_id, p.fabric, C.priceOf(p));
    const sizes = C.sizesOf(p);
    const low = Math.max(0, parseInt(res.locals.s.low_stock_alert, 10) || 0);
    res.render('shop/product', {
      title: p.name, metaDesc: p.description, ogImage: p.image, p, sizes, images: C.imagesOf(p), related, low,
      added: req.query.added === '1', note: takeNote(req), inCart: C.cartRaw(req).some((x) => x.id === p.id),
    });
  });

  // ---------- cart ----------
  app.get('/cart', (req, res) => {
    const cart = C.cartLines(req);
    const shipping = C.shippingFor(cart.subtotal, res.locals.s);
    res.render('shop/cart', { title: 'Your Bag', cart, shipping, note: takeNote(req) });
  });

  app.post('/cart/add', checkCsrf, (req, res) => {
    const p = db.prepare('SELECT * FROM shop_products WHERE id=? AND active=1').get(Number(req.body.product_id) || 0);
    if (!p) { note(req, 'err', 'That product is no longer available.'); return res.redirect('/cart'); }
    const back = `/shop/${p.slug}`;
    const sizes = C.sizesOf(p);
    const size = sizes.length ? clean(req.body.size, 10) : '';
    if (sizes.length && !sizes.includes(size)) { note(req, 'err', 'Please choose your size.'); return res.redirect(back + '#buy'); }
    if (p.stock <= 0) { note(req, 'err', 'Sorry, this piece is sold out.'); return res.redirect(back); }
    const want = Math.max(1, parseInt(req.body.qty, 10) || 1);
    const have = C.cartQty(req, p.id, size);
    const qty = Math.min(p.stock, C.MAX_QTY, req.body.buy ? Math.max(have, want) : have + want);
    C.cartSet(req, p.id, size, qty);
    if (req.body.buy) return res.redirect('/checkout');
    if (have + want > qty) note(req, 'err', `Only ${Math.min(p.stock, C.MAX_QTY)} can be ordered — your bag has the maximum.`);
    res.redirect(back + '?added=1#buy');
  });

  app.post('/cart/update', checkCsrf, (req, res) => {
    const id = Number(req.body.product_id) || 0;
    const size = clean(req.body.size, 10);
    const p = db.prepare('SELECT stock FROM shop_products WHERE id=?').get(id);
    let qty = req.body.remove ? 0 : Math.max(0, parseInt(req.body.qty, 10) || 0);
    if (p && qty > p.stock) { qty = Math.max(0, p.stock); note(req, 'err', qty ? `Only ${p.stock} left in stock — quantity updated.` : 'That item is sold out and was removed.'); }
    C.cartSet(req, id, size, qty);
    res.redirect('/cart');
  });

  // ---------- customer accounts ----------
  const loginFails = new Map();
  const signups = new Map();
  const startSession = (req, customer, cb) => {
    const guestCart = C.cartRaw(req);
    req.session.regenerate((err) => {
      if (err) return cb(err);
      req.session.customer = { id: customer.id, name: customer.name };
      req.session.cookie.maxAge = 1000 * 60 * 60 * 24 * 30; // stay signed in for 30 days
      C.mergeGuestCart(customer.id, guestCart);
      db.prepare('UPDATE customers SET last_login=CURRENT_TIMESTAMP WHERE id=?').run(customer.id);
      cb();
    });
  };

  app.get('/account/login', (req, res) => {
    if (req.session.customer) return res.redirect(safeNext(req.query.next));
    res.render('shop/login', { title: 'Sign in', error: null, form: {}, next: safeNext(req.query.next) });
  });
  app.post('/account/login', checkCsrf, (req, res, next) => {
    const nxt = safeNext(req.body.next);
    const id = clean(req.body.login, 120);
    const key = req.ip;
    const fails = (loginFails.get(key) || []).filter((t) => Date.now() - t < 15 * 60 * 1000);
    const fail = (error, code = 401) => res.status(code).render('shop/login', { title: 'Sign in', error, form: { login: id }, next: nxt });
    if (fails.length >= 10) return fail('Too many attempts. Please wait 15 minutes and try again.', 429);
    const ph = C.phone10(id);
    const c = ph ? db.prepare('SELECT * FROM customers WHERE phone=?').get(ph)
      : (id.includes('@') ? db.prepare("SELECT * FROM customers WHERE lower(email)=lower(?) AND email!=''").get(id) : null);
    if (!c || !bcrypt.compareSync(String(req.body.password || ''), c.password_hash)) {
      fails.push(Date.now()); loginFails.set(key, fails);
      return fail('Incorrect mobile number / email or password.');
    }
    startSession(req, c, (err) => (err ? next(err) : res.redirect(nxt)));
  });

  app.get('/account/register', (req, res) => {
    if (req.session.customer) return res.redirect('/account');
    res.render('shop/register', { title: 'Create account', error: null, form: {}, next: safeNext(req.query.next) });
  });
  app.post('/account/register', checkCsrf, (req, res, next) => {
    const nxt = safeNext(req.body.next);
    const form = { name: clean(req.body.name, 80), phone: clean(req.body.phone, 20), email: clean(req.body.email, 120).toLowerCase() };
    const pw = String(req.body.password || '');
    const recent = (signups.get(req.ip) || []).filter((t) => Date.now() - t < 60 * 60 * 1000);
    let error = null;
    const ph = C.phone10(form.phone);
    if (req.body.website) return res.redirect('/'); // honeypot
    if (form.name.length < 2) error = 'Please enter your name.';
    else if (!ph) error = 'Please enter a valid 10-digit mobile number.';
    else if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) error = 'Please enter a valid email address, or leave it empty.';
    else if (pw.length < 6) error = 'Password must be at least 6 characters.';
    else if (pw !== req.body.confirm) error = 'Passwords do not match.';
    else if (db.prepare('SELECT 1 FROM customers WHERE phone=?').get(ph)) error = 'An account with this mobile number already exists. Please sign in.';
    else if (form.email && db.prepare('SELECT 1 FROM customers WHERE lower(email)=?').get(form.email)) error = 'An account with this email already exists. Please sign in.';
    else if (recent.length >= 5) error = 'Too many sign-ups from this connection. Please try again later.';
    if (error) return res.status(400).render('shop/register', { title: 'Create account', error, form, next: nxt });
    recent.push(Date.now()); signups.set(req.ip, recent);
    const r = db.prepare('INSERT INTO customers (name, phone, email, password_hash) VALUES (?,?,?,?)').run(form.name, ph, form.email, bcrypt.hashSync(pw, 10));
    startSession(req, { id: r.lastInsertRowid, name: form.name }, (err) => (err ? next(err) : res.redirect(nxt)));
  });

  app.post('/account/logout', checkCsrf, (req, res) => {
    delete req.session.customer; delete req.session.cart;
    req.session.regenerate(() => res.redirect('/shop'));
  });

  app.get('/account', requireCustomer, (req, res) => {
    const cid = req.session.customer.id;
    res.render('shop/account', {
      title: 'My Account', tab: 'home', note: takeNote(req),
      me: db.prepare('SELECT * FROM customers WHERE id=?').get(cid),
      orders: db.prepare('SELECT o.*, (SELECT SUM(qty) FROM order_items WHERE order_id=o.id) cnt, (SELECT image FROM order_items WHERE order_id=o.id ORDER BY id LIMIT 1) img FROM orders o WHERE customer_id=? ORDER BY id DESC LIMIT 3').all(cid),
      addr: db.prepare('SELECT * FROM addresses WHERE customer_id=? ORDER BY is_default DESC, id DESC LIMIT 1').get(cid),
      counts: db.prepare("SELECT COUNT(*) n, SUM(status NOT IN ('delivered','cancelled')) open FROM orders WHERE customer_id=?").get(cid),
    });
  });

  // --- my orders ---
  app.get('/account/orders', requireCustomer, (req, res) => {
    const orders = db.prepare('SELECT * FROM orders WHERE customer_id=? ORDER BY id DESC').all(req.session.customer.id);
    const items = db.prepare('SELECT * FROM order_items WHERE order_id=? ORDER BY id');
    orders.forEach((o) => { o.items = items.all(o.id); });
    res.render('shop/orders', { title: 'My Orders', tab: 'orders', orders, note: takeNote(req) });
  });
  app.get('/account/orders/:no', requireCustomer, (req, res, next) => {
    const o = C.orderWithItems('order_no=? AND customer_id=?', req.params.no, req.session.customer.id);
    if (!o) return next();
    res.render('shop/order', {
      title: 'Order ' + o.order_no, tab: 'orders', o, placed: req.query.placed === '1', note: takeNote(req),
      steps: C.ORDER_STEPS, addressText: C.addressText(o), upi: o.payment_method === 'upi' && o.payment_status === 'pending' && o.status !== 'cancelled' ? C.upiLink(res.locals.s, o) : '',
    });
  });
  app.post('/account/orders/:no/cancel', requireCustomer, checkCsrf, (req, res, next) => {
    const o = db.prepare('SELECT * FROM orders WHERE order_no=? AND customer_id=?').get(req.params.no, req.session.customer.id);
    if (!o) return next();
    if (o.status !== 'placed') note(req, 'err', 'This order is already being processed. Please contact us on WhatsApp to cancel it.');
    else { C.cancelOrder(o.id, 'Cancelled by customer'); note(req, 'ok', `Order ${o.order_no} has been cancelled.`); }
    res.redirect(`/account/orders/${o.order_no}`);
  });

  // --- saved addresses ---
  const readAddress = (b) => {
    const a = {
      name: clean(b.name, 80), phone: C.phone10(b.phone), line1: clean(b.line1, 160), line2: clean(b.line2, 160), landmark: clean(b.landmark, 100).replace(/^near\s+/i, ''),
      city: clean(b.city, 60), state: C.STATES.includes(b.state) ? b.state : '', pincode: clean(b.pincode, 6),
    };
    let error = null;
    if (!a.name) error = 'Please enter the full name for delivery.';
    else if (!a.phone) error = 'Please enter a valid 10-digit mobile number for delivery.';
    else if (a.line1.length < 5) error = 'Please enter the house number and street.';
    else if (!a.city) error = 'Please enter the city / town.';
    else if (!a.state) error = 'Please choose the state.';
    else if (!/^[1-9]\d{5}$/.test(a.pincode)) error = 'Please enter a valid 6-digit PIN code.';
    return { a, error };
  };
  const saveAddress = (cid, a, id, makeDefault) => db.transaction(() => {
    const first = !db.prepare('SELECT 1 FROM addresses WHERE customer_id=?').get(cid);
    if (makeDefault || first) db.prepare('UPDATE addresses SET is_default=0 WHERE customer_id=?').run(cid);
    const def = makeDefault || first ? 1 : (id ? db.prepare('SELECT is_default FROM addresses WHERE id=?').get(id).is_default : 0);
    if (id) {
      db.prepare(`UPDATE addresses SET name=@name, phone=@phone, line1=@line1, line2=@line2, landmark=@landmark, city=@city, state=@state, pincode=@pincode,
        is_default=@def WHERE id=@id AND customer_id=@cid`).run({ ...a, def, id, cid });
      return id;
    }
    return db.prepare(`INSERT INTO addresses (customer_id, name, phone, line1, line2, landmark, city, state, pincode, is_default)
      VALUES (@cid, @name, @phone, @line1, @line2, @landmark, @city, @state, @pincode, @def)`).run({ ...a, def, cid }).lastInsertRowid;
  })();

  app.get('/account/addresses', requireCustomer, (req, res) => res.render('shop/addresses', {
    title: 'My Addresses', tab: 'addresses', note: takeNote(req),
    addresses: db.prepare('SELECT * FROM addresses WHERE customer_id=? ORDER BY is_default DESC, id DESC').all(req.session.customer.id),
  }));
  app.get('/account/addresses/new', requireCustomer, (req, res) => {
    const me = db.prepare('SELECT name, phone FROM customers WHERE id=?').get(req.session.customer.id);
    res.render('shop/address-form', { title: 'Add address', tab: 'addresses', a: { name: me.name, phone: me.phone }, error: null, STATES: C.STATES, next: safeNext(req.query.next) });
  });
  app.get('/account/addresses/:id', requireCustomer, (req, res, next) => {
    const a = db.prepare('SELECT * FROM addresses WHERE id=? AND customer_id=?').get(req.params.id, req.session.customer.id);
    if (!a) return next();
    res.render('shop/address-form', { title: 'Edit address', tab: 'addresses', a, error: null, STATES: C.STATES, next: '/account/addresses' });
  });
  app.post('/account/addresses{/:id}', requireCustomer, checkCsrf, (req, res, next) => {
    const cid = req.session.customer.id;
    const id = req.params.id ? Number(req.params.id) : null;
    if (id && !db.prepare('SELECT 1 FROM addresses WHERE id=? AND customer_id=?').get(id, cid)) return next();
    const { a, error } = readAddress(req.body);
    const nxt = req.body.next === '/checkout' ? '/checkout' : '/account/addresses';
    if (error) return res.status(400).render('shop/address-form', { title: id ? 'Edit address' : 'Add address', tab: 'addresses', a: { ...a, id, phone: a.phone || clean(req.body.phone, 20) }, error, STATES: C.STATES, next: nxt });
    if (!id && db.prepare('SELECT COUNT(*) n FROM addresses WHERE customer_id=?').get(cid).n >= 20) { note(req, 'err', 'You can save up to 20 addresses. Please delete an old one first.'); return res.redirect('/account/addresses'); }
    const newId = saveAddress(cid, a, id, !!req.body.is_default);
    note(req, 'ok', 'Address saved.');
    res.redirect(nxt === '/checkout' ? `/checkout?address=${newId}` : nxt);
  });
  app.post('/account/addresses/:id/default', requireCustomer, checkCsrf, (req, res) => {
    const cid = req.session.customer.id;
    if (db.prepare('SELECT 1 FROM addresses WHERE id=? AND customer_id=?').get(req.params.id, cid)) {
      db.transaction(() => {
        db.prepare('UPDATE addresses SET is_default=0 WHERE customer_id=?').run(cid);
        db.prepare('UPDATE addresses SET is_default=1 WHERE id=? AND customer_id=?').run(req.params.id, cid);
      })();
      note(req, 'ok', 'Default address updated.');
    }
    res.redirect('/account/addresses');
  });
  app.post('/account/addresses/:id/delete', requireCustomer, checkCsrf, (req, res) => {
    const cid = req.session.customer.id;
    const a = db.prepare('SELECT * FROM addresses WHERE id=? AND customer_id=?').get(req.params.id, cid);
    if (a) {
      db.prepare('DELETE FROM addresses WHERE id=?').run(a.id);
      if (a.is_default) db.prepare('UPDATE addresses SET is_default=1 WHERE id=(SELECT id FROM addresses WHERE customer_id=? ORDER BY id DESC LIMIT 1)').run(cid);
      note(req, 'ok', 'Address deleted.');
    }
    res.redirect('/account/addresses');
  });

  // --- profile + password ---
  app.get('/account/profile', requireCustomer, (req, res) => res.render('shop/profile', {
    title: 'My Profile', tab: 'profile', note: takeNote(req), me: db.prepare('SELECT * FROM customers WHERE id=?').get(req.session.customer.id), error: null,
  }));
  app.post('/account/profile', requireCustomer, checkCsrf, (req, res) => {
    const cid = req.session.customer.id;
    const me = db.prepare('SELECT * FROM customers WHERE id=?').get(cid);
    const name = clean(req.body.name, 80); const email = clean(req.body.email, 120).toLowerCase();
    let error = null;
    if (name.length < 2) error = 'Please enter your name.';
    else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = 'Please enter a valid email address, or leave it empty.';
    else if (email && db.prepare('SELECT 1 FROM customers WHERE lower(email)=? AND id!=?').get(email, cid)) error = 'Another account already uses this email.';
    if (error) return res.status(400).render('shop/profile', { title: 'My Profile', tab: 'profile', note: null, me: { ...me, name, email }, error });
    db.prepare('UPDATE customers SET name=?, email=? WHERE id=?').run(name, email, cid);
    req.session.customer.name = name;
    note(req, 'ok', 'Profile updated.');
    res.redirect('/account/profile');
  });
  app.post('/account/password', requireCustomer, checkCsrf, (req, res) => {
    const me = db.prepare('SELECT * FROM customers WHERE id=?').get(req.session.customer.id);
    const nw = String(req.body.next_password || '');
    let error = null;
    if (!bcrypt.compareSync(String(req.body.current || ''), me.password_hash)) error = 'Your current password is incorrect.';
    else if (nw.length < 6) error = 'New password must be at least 6 characters.';
    else if (nw !== req.body.confirm) error = 'New passwords do not match.';
    if (error) return res.status(400).render('shop/profile', { title: 'My Profile', tab: 'profile', note: null, me, error, pwError: true });
    db.prepare('UPDATE customers SET password_hash=? WHERE id=?').run(bcrypt.hashSync(nw, 10), me.id);
    note(req, 'ok', 'Password changed.');
    res.redirect('/account/profile');
  });

  // ---------- checkout ----------
  const payOptions = (s) => [
    ...(s.upi_id ? [{ key: 'upi', label: 'UPI (Google Pay, PhonePe, Paytm)', help: 'Pay to our UPI ID after placing the order — we ship once payment is confirmed.' }] : []),
    ...(s.cod_enabled === '1' ? [{ key: 'cod', label: 'Cash on delivery', help: 'Pay in cash when your order arrives.' }] : []),
  ];

  const renderCheckout = (req, res, extra = {}) => {
    const cid = req.session.customer.id;
    const cart = C.cartLines(req);
    const addresses = db.prepare('SELECT * FROM addresses WHERE customer_id=? ORDER BY is_default DESC, id DESC').all(cid);
    const me = db.prepare('SELECT name, phone FROM customers WHERE id=?').get(cid);
    const pays = payOptions(res.locals.s);
    const wanted = Number(req.query.address) || 0;
    res.status(extra.error ? 400 : 200).render('shop/checkout', {
      title: 'Checkout', cart, addresses, pays, STATES: C.STATES, shipping: C.shippingFor(cart.subtotal, res.locals.s),
      form: { address_id: addresses.some((a) => a.id === wanted) ? wanted : addresses[0]?.id || 'new', payment: pays[0]?.key, ...extra.form },
      newAddr: extra.newAddr || { name: me.name, phone: me.phone }, error: extra.error || null,
    });
  };

  app.get('/checkout', requireCustomer, (req, res) => {
    const cart = C.cartLines(req);
    if (!cart.lines.length) return res.redirect('/cart');
    if (!cart.ok) { note(req, 'err', 'Please fix the items marked below before checking out.'); return res.redirect('/cart'); }
    renderCheckout(req, res);
  });

  const orderLimiter = new Map();
  app.post('/checkout', requireCustomer, checkCsrf, (req, res) => {
    const cid = req.session.customer.id;
    const cart = C.cartLines(req);
    if (!cart.lines.length) return res.redirect('/cart');
    if (!cart.ok) { note(req, 'err', 'Some items in your bag changed. Please review them.'); return res.redirect('/cart'); }
    const s = res.locals.s;
    const payment = payOptions(s).find((p) => p.key === req.body.payment)?.key;
    const form = { address_id: req.body.address_id, payment: req.body.payment, note: clean(req.body.note, 500) };
    if (!payment) return renderCheckout(req, res, { form, error: 'Please choose a payment method.' });

    let addr; let newAddr;
    if (req.body.address_id === 'new' || !req.body.address_id) {
      const r = readAddress(req.body);
      newAddr = { ...r.a, phone: r.a.phone || clean(req.body.phone, 20) };
      if (r.error) return renderCheckout(req, res, { form: { ...form, address_id: 'new' }, newAddr, error: r.error });
      addr = r.a;
      if (req.body.save_address) saveAddress(cid, addr, null, false);
    } else {
      addr = db.prepare('SELECT * FROM addresses WHERE id=? AND customer_id=?').get(Number(req.body.address_id), cid);
      if (!addr) return renderCheckout(req, res, { form, error: 'Please choose a delivery address.' });
    }
    const recent = (orderLimiter.get(cid) || []).filter((t) => Date.now() - t < 60 * 60 * 1000);
    if (recent.length >= 10) return renderCheckout(req, res, { form, newAddr, error: 'Too many orders in a short time. Please contact us on WhatsApp.' });

    const pick = ({ name, phone, line1, line2, landmark, city, state, pincode }) => ({ name, phone, line1, line2: line2 || '', landmark: landmark || '', city, state, pincode });
    try {
      const no = C.placeOrder(cid, cart, pick(addr), payment, form.note, C.shippingFor(cart.subtotal, s));
      recent.push(Date.now()); orderLimiter.set(cid, recent);
      res.redirect(`/account/orders/${no}?placed=1`);
    } catch (e) {
      if (!(e instanceof C.StockError)) throw e;
      note(req, 'err', e.message);
      res.redirect('/cart');
    }
  });
};
