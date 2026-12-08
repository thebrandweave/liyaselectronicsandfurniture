import {
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { ensureSqlSchema, getMysqlPool } from "./mysql";

export type AuthUserRecord = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
};

export type SessionRecord = {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
};

type UserRow = RowDataPacket & {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  created_at: Date | string;
};

type SessionRow = RowDataPacket & {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: Date | string;
  expires_at: Date | string;
};

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function mapUser(row: UserRow): AuthUserRecord {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    createdAt: toDate(row.created_at),
  };
}

function mapSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    createdAt: toDate(row.created_at),
    expiresAt: toDate(row.expires_at),
  };
}

async function db() {
  await ensureSqlSchema();
  return getMysqlPool();
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);

  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string) {
  try {
    const [saltHex, hashHex] = stored.split(":");

    if (!saltHex || !hashHex) return false;

    const salt = Buffer.from(saltHex, "hex");
    const savedHash = Buffer.from(hashHex, "hex");
    const suppliedHash = scryptSync(password, salt, savedHash.length);

    return (
      suppliedHash.length === savedHash.length &&
      timingSafeEqual(suppliedHash, savedHash)
    );
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function findUserByEmail(
  email: string,
): Promise<AuthUserRecord | null> {
  const pool = await db();
  const [rows] = await pool.execute<UserRow[]>(
    "SELECT id, name, email, password_hash, created_at FROM users WHERE email = ? LIMIT 1",
    [normalizeEmail(email)],
  );
  return rows[0] ? mapUser(rows[0]) : null;
}

export async function findUserById(
  id: string,
): Promise<AuthUserRecord | null> {
  const pool = await db();
  const [rows] = await pool.execute<UserRow[]>(
    "SELECT id, name, email, password_hash, created_at FROM users WHERE id = ? LIMIT 1",
    [id],
  );
  return rows[0] ? mapUser(rows[0]) : null;
}

export async function createUser(
  name: string,
  email: string,
  password: string,
): Promise<AuthUserRecord> {
  const pool = await db();
  const record: AuthUserRecord = {
    id: randomUUID(),
    name: name.trim(),
    email: normalizeEmail(email),
    passwordHash: hashPassword(password),
    createdAt: new Date(),
  };

  await pool.execute(
    "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    [
      record.id,
      record.name,
      record.email,
      record.passwordHash,
      record.createdAt,
    ],
  );

  return record;
}

export async function createSession(userId: string) {
  const pool = await db();
  const now = new Date();

  // Opportunistic cleanup of expired sessions (replaces MongoDB TTL index).
  await pool
    .execute("DELETE FROM sessions WHERE expires_at <= ?", [now])
    .catch(() => {});

  const id = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await pool.execute(
    "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    [id, userId, tokenHash, now, expiresAt],
  );

  return {
    token,
    expiresAt,
  };
}

export async function findSession(token: string): Promise<SessionRecord | null> {
  const pool = await db();
  const [rows] = await pool.execute<SessionRow[]>(
    "SELECT id, user_id, token_hash, created_at, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ? LIMIT 1",
    [hashSessionToken(token), new Date()],
  );
  return rows[0] ? mapSession(rows[0]) : null;
}

export async function deleteSession(token: string) {
  const pool = await db();
  await pool.execute("DELETE FROM sessions WHERE token_hash = ?", [
    hashSessionToken(token),
  ]);
}
