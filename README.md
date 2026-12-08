# Liya’s Electronics & Furniture — MySQL / MariaDB Edition

This is the Liya’s storefront running on Next.js (Node.js) and **MySQL / MariaDB**. All UI, fonts, layouts, animations, catalogue, admin product editing, cart, wishlist, orders, reviews, and uploaded product images are preserved with zero design changes.

## Local Setup

1. Install Node.js 22.13 or newer and MySQL 8+ (or MariaDB 10.6+).
2. Run `npm ci`.
3. Copy `.env.example` to `.env.local` and set `DATABASE_URL`, `ADMIN_EMAIL`, and `APP_URL`.
4. Run `npm run db:check` to test the MySQL connection and create all tables (`records`, `users`, `sessions`, `product_images`).
5. Optional — if migrating existing data from MongoDB, set `MONGODB_URI` (and `MONGODB_DB`) in `.env.local` and run `npm run db:migrate`.
6. Run `npm run dev` and open `http://localhost:5173`.

## Database Schema

Defined in `scripts/schema.sql` and created automatically on startup or via `npm run db:check`:

- `records` — products, orders, customer cart/wishlist state, enquiries, categories, brands, offers, reviews, and homepage popup
- `users` — customer & admin accounts (preserves scrypt password hashes and original MongoDB user IDs on migration)
- `sessions` — hashed cookie sessions (`liyas_session`)
- `product_images` — uploaded product & popup images stored as `LONGBLOB` (preserves original image IDs so `/api/shop/image/<id>` URLs remain intact)

## Commands

- `npm run dev` — local development server on port 5173
- `npm run db:check` — verify MySQL connection and initialize tables
- `npm run db:migrate` — one-time migration of users, sessions, records, and GridFS images from MongoDB to MySQL
- `npm test` — unit tests for record storage, owner isolation, and order status updates
- `npm run build` — production Next.js compilation
- `npm start` — production Next.js server (respects `PORT`)
- `bash scripts/deploy-vps.sh` — build and reload on a Hostinger VPS with PM2
