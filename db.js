const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, 'maanglo.db');
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('buyer', 'individual', 'shop')),
      city TEXT NOT NULL DEFAULT 'Raipur',
      verified INTEGER NOT NULL DEFAULT 0,
      lead_credits INTEGER NOT NULL DEFAULT 0,
      rating_avg REAL NOT NULL DEFAULT 5.0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS wants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      condition_pref TEXT NOT NULL CHECK(condition_pref IN ('Second-hand', 'New', 'Either')),
      max_budget INTEGER NOT NULL,
      city TEXT NOT NULL,
      radius TEXT NOT NULL DEFAULT '15 km',
      urgency TEXT NOT NULL DEFAULT 'Within 3 Days',
      seller_pref TEXT NOT NULL DEFAULT 'Both',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'Fulfilled')),
      accepted_offer_id INTEGER DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS want_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      want_id INTEGER NOT NULL REFERENCES wants(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      want_id INTEGER NOT NULL REFERENCES wants(id) ON DELETE CASCADE,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      price INTEGER NOT NULL,
      condition_label TEXT NOT NULL,
      has_bill INTEGER NOT NULL DEFAULT 1,
      delivery_option TEXT NOT NULL,
      distance_label TEXT NOT NULL DEFAULT '3.5 km away',
      pitch TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS offer_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      counter_price INTEGER DEFAULT NULL,
      counter_status TEXT DEFAULT NULL CHECK(counter_status IN ('pending', 'accepted', 'declined')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS saved_wants (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      want_id INTEGER NOT NULL REFERENCES wants(id) ON DELETE CASCADE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, want_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      want_id INTEGER DEFAULT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      want_id INTEGER NOT NULL REFERENCES wants(id) ON DELETE CASCADE,
      reviewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reviewee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(want_id, reviewer_id)
    );
  `);
}

function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (count > 0) return;

  const passHash = bcrypt.hashSync('demo1234', 10);
  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, city, verified, lead_credits, rating_avg, rating_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const buyerId = insertUser.run('Aarav Sharma', 'aarav@demo.com', passHash, 'buyer', 'Raipur', 1, 0, 4.9, 6).lastInsertRowid;
  const indId = insertUser.run('Rohan Verma', 'rohan@demo.com', passHash, 'individual', 'Raipur', 1, 5, 4.8, 9).lastInsertRowid;
  const shopId = insertUser.run('CityFone Hub (Pandri)', 'shop@demo.com', passHash, 'shop', 'Raipur', 1, 12, 4.7, 34).lastInsertRowid;
  const nehaId = insertUser.run('Neha Kulkarni', 'neha@demo.com', passHash, 'buyer', 'Pune', 1, 0, 5.0, 3).lastInsertRowid;

  const insertWant = db.prepare(`
    INSERT INTO wants (buyer_id, title, category, condition_pref, max_budget, city, radius, urgency, seller_pref, notes, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertWantImg = db.prepare('INSERT INTO want_images (want_id, image_url) VALUES (?, ?)');

  const w1 = insertWant.run(
    buyerId,
    'iPhone 14 (128GB) — Good Battery Health',
    'Mobiles & Tech',
    'Second-hand',
    36000,
    'Raipur',
    '15 km',
    'Within 3 Days',
    'Both',
    'Looking for 85%+ battery health, Indian unit with original box/bill. Prefer Midnight or Blue.',
    'Open'
  ).lastInsertRowid;
  insertWantImg.run(w1, '/uploads/sample-phone.jpg');

  const w2 = insertWant.run(
    nehaId,
    'Ergonomic Office Chair or Study Table Set',
    'Furniture',
    'Either',
    8500,
    'Raipur',
    '15 km',
    'Flexible',
    'Both',
    'Setting up a WFH desk. Open to a gently used mesh chair + 4ft table or a good brand-new combo deal.',
    'Open'
  ).lastInsertRowid;
  insertWantImg.run(w2, '/uploads/sample-desk.jpg');

  const w3 = insertWant.run(
    nehaId,
    'Honda Activa 6G (2022 or newer)',
    'Bikes & Scooters',
    'Second-hand',
    62000,
    'Pune',
    '30 km',
    'Need Today',
    'Individuals Only',
    'First-owner only, under 18,000 km driven, valid insurance and clear RC transfer.',
    'Open'
  ).lastInsertRowid;
  insertWantImg.run(w3, '/uploads/sample-scooter.jpg');

  const w4 = insertWant.run(
    buyerId,
    '1.5 Ton 5-Star Inverter Split AC (Brand New)',
    'Home Appliances',
    'New',
    38000,
    'Bengaluru',
    '15 km',
    'Within 3 Days',
    'Verified Shops Only',
    'Looking for Daikin, LG, or Voltas 2025/2026 model with standard installation quote included.',
    'Open'
  ).lastInsertRowid;
  insertWantImg.run(w4, '/uploads/sample-ac.jpg');

  const w5 = insertWant.run(
    nehaId,
    'GATE Computer Science Preparation Books Set',
    'Books & Study',
    'Second-hand',
    1800,
    'Indore',
    '15 km',
    'Flexible',
    'Individuals Only',
    'Made Easy or ACE Academy handwritten notes + previous year question bank.',
    'Open'
  ).lastInsertRowid;
  insertWantImg.run(w5, '/uploads/sample-books.jpg');

  const insertOffer = db.prepare(`
    INSERT INTO offers (want_id, seller_id, price, condition_label, has_bill, delivery_option, distance_label, pitch)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertOfferImg = db.prepare('INSERT INTO offer_images (offer_id, image_url) VALUES (?, ?)');
  const insertMsg = db.prepare(`
    INSERT INTO messages (offer_id, sender_id, body, counter_price, counter_status)
    VALUES (?, ?, ?, ?, ?)
  `);

  const o1 = insertOffer.run(
    w1, indId, 34500, 'Like New (Mint)', 1, 'Local Pickup', '3.2 km away',
    '14 months old Midnight 128GB, 88% battery health, tempered glass since day 1. Have original Apple bill and box.'
  ).lastInsertRowid;
  insertOfferImg.run(o1, '/uploads/sample-phone.jpg');
  insertMsg.run(o1, indId, 'Hi! Saw your request for iPhone 14. Mine is in mint condition with 88% battery.', null, null);

  const o2 = insertOffer.run(
    w1, shopId, 35800, 'Like New (Mint)', 1, 'Same-Day Delivery', '4.8 km away',
    'We have a Blue 128GB piece (90% battery) with 3-month store warranty + GST invoice. Free tempered glass & cover.'
  ).lastInsertRowid;
  insertMsg.run(o2, shopId, 'Hello! We have 2 clean units in stock at our Pandri store with 3-month warranty.', null, null);

  const o3 = insertOffer.run(
    w2, shopId, 8200, 'Brand New (Sealed)', 1, 'Same-Day Delivery', '6.1 km away',
    'Brand new high-back mesh chair + 4ft engineered wood desk combo for Rs 8,200 including delivery & assembly.'
  ).lastInsertRowid;
  insertOfferImg.run(o3, '/uploads/sample-desk.jpg');

  const insertNotif = db.prepare(`
    INSERT INTO notifications (user_id, title, body, want_id)
    VALUES (?, ?, ?, ?)
  `);
  insertNotif.run(buyerId, 'New offer on iPhone 14 (128GB)', 'Rohan Verma offered Rs 34,500 (Rs 1,500 under your budget).', w1);
  insertNotif.run(buyerId, 'Shop quote received', 'CityFone Hub (Pandri) offered Rs 35,800 with 3-month store warranty.', w1);
}

initSchema();
seedIfEmpty();

module.exports = db;
