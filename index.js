const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const db = require('./db');

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'maanglo-dev-secret-change-in-prod';
const CLIENT_ORIGIN = (process.env.CLIENT_ORIGIN || '*').replace(/\/$/, '');

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN === '*' ? true : CLIENT_ORIGIN, credentials: true }));
app.use(express.json({ limit: '10mb' }));

const uploadsDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname || '.jpg').toLowerCase() || '.jpg';
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) return cb(null, true);
    cb(new Error('Only image files are allowed'));
  }
});

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    city: u.city,
    verified: Boolean(u.verified),
    leadCredits: u.lead_credits,
    ratingAvg: Number(u.rating_avg || 5.0),
    ratingCount: u.rating_count || 0
  };
}

function signToken(user) {
  return jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId);
    if (!user) return res.status(401).json({ error: 'User not found' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function authOptional(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      req.user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) || null;
    } catch {
      req.user = null;
    }
  }
  next();
}

function createNotification(userId, title, body, wantId = null) {
  db.prepare('INSERT INTO notifications (user_id, title, body, want_id) VALUES (?, ?, ?, ?)')
    .run(userId, title, body, wantId);
}

function hydrateWant(w, viewerId = null) {
  const buyer = db.prepare('SELECT id, name, city, verified, rating_avg FROM users WHERE id = ?').get(w.buyer_id);
  const images = db.prepare('SELECT image_url FROM want_images WHERE want_id = ? ORDER BY id ASC').all(w.id).map(r => r.image_url);
  const saved = viewerId
    ? Boolean(db.prepare('SELECT 1 FROM saved_wants WHERE user_id = ? AND want_id = ?').get(viewerId, w.id))
    : false;

  const offersRaw = db.prepare(`
    SELECT o.*, u.name AS seller_name, u.role AS seller_role, u.verified AS seller_verified,
           u.rating_avg AS seller_rating, u.rating_count AS seller_rating_count
    FROM offers o
    JOIN users u ON u.id = o.seller_id
    WHERE o.want_id = ?
    ORDER BY o.price ASC
  `).all(w.id);

  const offers = offersRaw.map(o => {
    const offerImages = db.prepare('SELECT image_url FROM offer_images WHERE offer_id = ? ORDER BY id ASC').all(o.id).map(r => r.image_url);
    const messages = db.prepare(`
      SELECT m.*, u.name AS sender_name
      FROM messages m
      JOIN users u ON u.id = m.sender_id
      WHERE m.offer_id = ?
      ORDER BY m.id ASC
    `).all(o.id);
    return {
      id: o.id,
      wantId: o.want_id,
      sellerId: o.seller_id,
      sellerName: o.seller_name,
      sellerType: o.seller_role === 'shop' ? 'Local Shop' : 'Individual',
      verified: Boolean(o.seller_verified),
      rating: Number(o.seller_rating || 5.0),
      ratingCount: o.seller_rating_count || 0,
      price: o.price,
      condition: o.condition_label,
      hasBill: Boolean(o.has_bill),
      delivery: o.delivery_option,
      distance: o.distance_label,
      pitch: o.pitch,
      images: offerImages,
      messages: messages.map(m => ({
        id: m.id,
        senderId: m.sender_id,
        senderName: m.sender_name,
        body: m.body,
        counterPrice: m.counter_price,
        counterStatus: m.counter_status,
        createdAt: m.created_at
      })),
      createdAt: o.created_at
    };
  });

  const reviews = db.prepare(`
    SELECT r.*, u.name AS reviewer_name
    FROM reviews r JOIN users u ON u.id = r.reviewer_id
    WHERE r.want_id = ?
  `).all(w.id);

  return {
    id: w.id,
    buyerId: w.buyer_id,
    buyerName: buyer ? buyer.name : 'Unknown',
    title: w.title,
    category: w.category,
    condition: w.condition_pref,
    budget: w.max_budget,
    city: w.city,
    radius: w.radius,
    urgency: w.urgency,
    sellerPref: w.seller_pref,
    notes: w.notes,
    status: w.status,
    acceptedOfferId: w.accepted_offer_id,
    images,
    saved,
    offers,
    reviews,
    createdAt: w.created_at
  };
}

// --- AUTH & DEMO ACCOUNTS ---
app.get('/api/auth/demo-accounts', (_req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY id ASC').all();
  res.json({ accounts: users.map(sanitizeUser) });
});

app.post('/api/auth/register', (req, res) => {
  const { name, email, password, role = 'buyer', city = 'Raipur' } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }
  if (!['buyer', 'individual', 'shop'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase().trim());
  if (existing) return res.status(409).json({ error: 'Email already registered' });

  const hash = bcrypt.hashSync(password, 10);
  const initialCredits = role === 'shop' ? 10 : (role === 'individual' ? 5 : 0);
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, city, verified, lead_credits)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `).run(name.trim(), email.toLowerCase().trim(), hash, role, city, initialCredits);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ token: signToken(user), user: sanitizeUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get((email || '').toLowerCase().trim());
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({ token: signToken(user), user: sanitizeUser(user) });
});

app.post('/api/auth/demo-switch', (req, res) => {
  const { userId } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Demo user not found' });
  res.json({ token: signToken(user), user: sanitizeUser(user) });
});

app.get('/api/auth/me', authRequired, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

app.post('/api/credits/topup', authRequired, (req, res) => {
  const amount = Math.min(50, Math.max(1, Number(req.body?.credits || 10)));
  db.prepare('UPDATE users SET lead_credits = lead_credits + ? WHERE id = ?').run(amount, req.user.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  createNotification(req.user.id, 'Lead credits added', `${amount} seller lead credits were added to your wallet.`);
  res.json({ user: sanitizeUser(updated) });
});

// --- WANTS ---
app.get('/api/wants', authOptional, (req, res) => {
  const { search = '', city = 'All', category = 'All', condition = 'All', onlyOpen = 'false', onlySaved = 'false' } = req.query;
  const clauses = [];
  const params = [];

  if (city !== 'All') { clauses.push('w.city = ?'); params.push(city); }
  if (category !== 'All') { clauses.push('w.category = ?'); params.push(category); }
  if (condition !== 'All') { clauses.push('w.condition_pref = ?'); params.push(condition); }
  if (onlyOpen === 'true') { clauses.push("w.status = 'Open'"); }
  if (search.trim()) {
    clauses.push('(LOWER(w.title) LIKE ? OR LOWER(w.notes) LIKE ? OR LOWER(w.category) LIKE ?)');
    const q = `%${search.trim().toLowerCase()}%`;
    params.push(q, q, q);
  }
  if (onlySaved === 'true' && req.user) {
    clauses.push('EXISTS (SELECT 1 FROM saved_wants sw WHERE sw.want_id = w.id AND sw.user_id = ?)');
    params.push(req.user.id);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT w.* FROM wants w ${where} ORDER BY w.id DESC`).all(...params);
  res.json({ wants: rows.map(w => hydrateWant(w, req.user ? req.user.id : null)) });
});

app.post('/api/wants', authRequired, upload.array('images', 5), (req, res) => {
  const { title, category, condition, budget, city, radius = '15 km', urgency = 'Within 3 Days', sellerPref = 'Both', notes = '' } = req.body;
  if (!title || !budget) return res.status(400).json({ error: 'Title and max budget are required' });

  const info = db.prepare(`
    INSERT INTO wants (buyer_id, title, category, condition_pref, max_budget, city, radius, urgency, seller_pref, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.user.id, title.trim(), category || 'Mobiles & Tech', condition || 'Second-hand', Number(budget), city || req.user.city, radius, urgency, sellerPref, notes.trim());

  const wantId = info.lastInsertRowid;
  const insertImg = db.prepare('INSERT INTO want_images (want_id, image_url) VALUES (?, ?)');
  (req.files || []).forEach(f => insertImg.run(wantId, `/uploads/${f.filename}`));

  const sellers = db.prepare("SELECT id FROM users WHERE role IN ('individual', 'shop') AND id != ?").all(req.user.id);
  sellers.forEach(s => {
    createNotification(s.id, `New Want in ${city || req.user.city}`, `${req.user.name} wants "${title.trim()}" (Budget: Rs ${Number(budget).toLocaleString('en-IN')}).`, wantId);
  });

  const created = db.prepare('SELECT * FROM wants WHERE id = ?').get(wantId);
  res.status(201).json({ want: hydrateWant(created, req.user.id) });
});

app.post('/api/wants/:id/save', authRequired, (req, res) => {
  const wantId = Number(req.params.id);
  const existing = db.prepare('SELECT 1 FROM saved_wants WHERE user_id = ? AND want_id = ?').get(req.user.id, wantId);
  if (existing) {
    db.prepare('DELETE FROM saved_wants WHERE user_id = ? AND want_id = ?').run(req.user.id, wantId);
    return res.json({ saved: false });
  }
  db.prepare('INSERT INTO saved_wants (user_id, want_id) VALUES (?, ?)').run(req.user.id, wantId);
  res.json({ saved: true });
});

// --- OFFERS ---
app.post('/api/wants/:id/offers', authRequired, upload.array('images', 4), (req, res) => {
  const wantId = Number(req.params.id);
  const want = db.prepare('SELECT * FROM wants WHERE id = ?').get(wantId);
  if (!want) return res.status(404).json({ error: 'Want request not found' });
  if (want.status !== 'Open') return res.status(400).json({ error: 'This request is already fulfilled' });

  if (want.seller_pref === 'Individuals Only' && req.user.role === 'shop') {
    return res.status(403).json({ error: 'Buyer restricted this request to individual sellers only' });
  }
  if (want.seller_pref === 'Verified Shops Only' && req.user.role !== 'shop') {
    return res.status(403).json({ error: 'Buyer restricted this request to verified local shops only' });
  }

  // Lead credit check for shops (1 credit per offer)
  if (req.user.role === 'shop') {
    if (req.user.lead_credits < 1) {
      return res.status(402).json({ error: 'Not enough lead credits. Top up credits to pitch this buyer.' });
    }
    db.prepare('UPDATE users SET lead_credits = lead_credits - 1 WHERE id = ?').run(req.user.id);
  }

  const { price, condition = 'Like New (Mint)', hasBill = 'true', delivery = 'Local Pickup', pitch } = req.body;
  if (!price || !pitch) return res.status(400).json({ error: 'Price and pitch message are required' });

  const info = db.prepare(`
    INSERT INTO offers (want_id, seller_id, price, condition_label, has_bill, delivery_option, pitch)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(wantId, req.user.id, Number(price), condition, hasBill === 'true' || hasBill === true ? 1 : 0, delivery, pitch.trim());

  const offerId = info.lastInsertRowid;
  const insertImg = db.prepare('INSERT INTO offer_images (offer_id, image_url) VALUES (?, ?)');
  (req.files || []).forEach(f => insertImg.run(offerId, `/uploads/${f.filename}`));

  db.prepare('INSERT INTO messages (offer_id, sender_id, body) VALUES (?, ?, ?)').run(offerId, req.user.id, pitch.trim());
  createNotification(want.buyer_id, `New offer on "${want.title}"`, `${req.user.name} offered Rs ${Number(price).toLocaleString('en-IN')}.`, wantId);

  const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.status(201).json({
    want: hydrateWant(db.prepare('SELECT * FROM wants WHERE id = ?').get(wantId), req.user.id),
    user: sanitizeUser(updatedUser)
  });
});

app.post('/api/wants/:id/accept', authRequired, (req, res) => {
  const wantId = Number(req.params.id);
  const { offerId } = req.body || {};
  const want = db.prepare('SELECT * FROM wants WHERE id = ?').get(wantId);
  if (!want) return res.status(404).json({ error: 'Want not found' });
  if (want.buyer_id !== req.user.id) return res.status(403).json({ error: 'Only the buyer can accept an offer' });

  const offer = db.prepare('SELECT * FROM offers WHERE id = ? AND want_id = ?').get(offerId, wantId);
  if (!offer) return res.status(404).json({ error: 'Offer not found' });

  db.prepare("UPDATE wants SET status = 'Fulfilled', accepted_offer_id = ? WHERE id = ?").run(offer.id, wantId);
  createNotification(offer.seller_id, 'Your offer was accepted!', `${req.user.name} accepted your Rs ${offer.price.toLocaleString('en-IN')} offer for "${want.title}".`, wantId);

  res.json({ want: hydrateWant(db.prepare('SELECT * FROM wants WHERE id = ?').get(wantId), req.user.id) });
});

// --- CHAT & COUNTER-OFFERS ---
app.post('/api/offers/:offerId/messages', authRequired, (req, res) => {
  const offerId = Number(req.params.offerId);
  const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(offerId);
  if (!offer) return res.status(404).json({ error: 'Offer not found' });

  const want = db.prepare('SELECT * FROM wants WHERE id = ?').get(offer.want_id);
  const { body, counterPrice = null } = req.body || {};
  if (!body && !counterPrice) return res.status(400).json({ error: 'Message or counter-offer price required' });

  const parsedCounter = counterPrice ? Number(counterPrice) : null;
  const text = (body || '').trim() || `Proposed a counter-offer of Rs ${parsedCounter.toLocaleString('en-IN')}`;
  const status = parsedCounter ? 'pending' : null;

  db.prepare('INSERT INTO messages (offer_id, sender_id, body, counter_price, counter_status) VALUES (?, ?, ?, ?, ?)')
    .run(offerId, req.user.id, text, parsedCounter, status);

  const recipientId = req.user.id === want.buyer_id ? offer.seller_id : want.buyer_id;
  createNotification(
    recipientId,
    parsedCounter ? `Counter-offer: Rs ${parsedCounter.toLocaleString('en-IN')}` : `New message from ${req.user.name}`,
    text,
    want.id
  );

  res.status(201).json({ want: hydrateWant(want, req.user.id) });
});

app.post('/api/messages/:messageId/respond-counter', authRequired, (req, res) => {
  const msgId = Number(req.params.messageId);
  const { decision } = req.body || {};
  if (!['accepted', 'declined'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be accepted or declined' });
  }
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
  if (!msg || !msg.counter_price) return res.status(404).json({ error: 'Counter-offer not found' });

  const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(msg.offer_id);
  const want = db.prepare('SELECT * FROM wants WHERE id = ?').get(offer.want_id);

  db.prepare('UPDATE messages SET counter_status = ? WHERE id = ?').run(decision, msgId);
  if (decision === 'accepted') {
    db.prepare('UPDATE offers SET price = ? WHERE id = ?').run(msg.counter_price, offer.id);
    db.prepare('INSERT INTO messages (offer_id, sender_id, body) VALUES (?, ?, ?)')
      .run(offer.id, req.user.id, `Accepted counter-offer! Updated price to Rs ${msg.counter_price.toLocaleString('en-IN')}.`);
  } else {
    db.prepare('INSERT INTO messages (offer_id, sender_id, body) VALUES (?, ?, ?)')
      .run(offer.id, req.user.id, `Declined the Rs ${msg.counter_price.toLocaleString('en-IN')} counter-offer.`);
  }

  createNotification(msg.sender_id, `Counter-offer ${decision}`, `${req.user.name} ${decision} your Rs ${msg.counter_price.toLocaleString('en-IN')} proposal.`, want.id);
  res.json({ want: hydrateWant(db.prepare('SELECT * FROM wants WHERE id = ?').get(want.id), req.user.id) });
});

// --- NOTIFICATIONS ---
app.get('/api/notifications', authRequired, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30').all(req.user.id);
  res.json({ notifications: rows });
});

app.post('/api/notifications/read-all', authRequired, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

// --- POST-DEAL REVIEWS ---
app.post('/api/wants/:id/reviews', authRequired, (req, res) => {
  const wantId = Number(req.params.id);
  const { rating, comment = '' } = req.body || {};
  const want = db.prepare('SELECT * FROM wants WHERE id = ?').get(wantId);
  if (!want || want.status !== 'Fulfilled' || !want.accepted_offer_id) {
    return res.status(400).json({ error: 'Reviews can only be submitted on fulfilled deals' });
  }
  const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(want.accepted_offer_id);
  const revieweeId = req.user.id === want.buyer_id ? offer.seller_id : want.buyer_id;

  db.prepare('INSERT OR REPLACE INTO reviews (want_id, reviewer_id, reviewee_id, rating, comment) VALUES (?, ?, ?, ?, ?)')
    .run(wantId, req.user.id, revieweeId, Math.min(5, Math.max(1, Number(rating || 5))), comment.trim());

  const agg = db.prepare('SELECT AVG(rating) AS avg_r, COUNT(*) AS cnt FROM reviews WHERE reviewee_id = ?').get(revieweeId);
  db.prepare('UPDATE users SET rating_avg = ?, rating_count = ? WHERE id = ?')
    .run(Number((agg.avg_r || 5).toFixed(1)), agg.cnt, revieweeId);

  createNotification(revieweeId, 'New deal rating received', `${req.user.name} left you a ${rating}-star review.`, wantId);
  res.status(201).json({ want: hydrateWant(want, req.user.id) });
});

app.listen(PORT, () => {
  console.log(`Maanglo API server running at http://localhost:${PORT}`);
});
