# Maanglo — Full-Stack Reverse Marketplace (React + Node.js + SQLite)

Maanglo is a buyer-first ("reverse OLX") marketplace where buyers post what they want to buy (brand new or second-hand) with reference photos, budget, and location radius, and nearby individuals or local shops pitch structured offers.

## Included Features
1. **User Accounts & Profile Switching**: Register/login with JWT + bcrypt, or switch instantly between seeded Buyer, Individual Seller, and Verified Local Shop profiles.
2. **Multi-Photo Uploads & Lightbox Zoom**: Buyers attach up to 5 reference photos per Want; sellers attach up to 4 item photos per Offer (`multer` disk storage in `server/uploads/`).
3. **In-App Chat & Counter-Offers**: Negotiate directly inside offer threads with structured counter-offer price cards that can be accepted or declined (auto-updating the offer price).
4. **Notifications Center & Post-Deal Ratings**: Real-time activity bell for incoming offers, counter-offers, accepted deals, and 5-star post-deal reviews.
5. **Saved/Bookmarked Wants & Seller Lead Credits**: Bookmark any buyer request, filter by saved items, and manage verified shop lead credits (1 credit per offer + instant top-up).

## Quick Start (2 Terminals)

### 1. Start the Backend API (`http://localhost:4000`)
```bash
cd server
npm install
npm run dev
```
The SQLite database (`server/maanglo.db`) is automatically created and seeded with sample accounts, buyer wants, offers, and photos on first run.

### 2. Start the React Frontend (`http://localhost:5173`)
```bash
cd client
npm install
npm run dev
```

## Demo Accounts (Password: `demo1234`)
- **Buyer**: `aarav@demo.com` (Aarav Sharma)
- **Individual Seller**: `rohan@demo.com` (Rohan Verma)
- **Verified Local Shop**: `shop@demo.com` (CityFone Hub — starts with 12 lead credits)
