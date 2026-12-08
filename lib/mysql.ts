import mysql, { type Pool, type PoolOptions } from "mysql2/promise";

type MysqlCache = {
  pool?: Pool;
  schemaPromise?: Promise<void>;
};

const globalMysql = globalThis as typeof globalThis & {
  __liyasMysql?: MysqlCache;
};

const cache = (globalMysql.__liyasMysql ??= {});

function buildPoolOptions(): PoolOptions {
  const databaseUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;
  const sslEnabled =
    process.env.MYSQL_SSL === "true" || process.env.DB_SSL === "true";

  const baseOptions: PoolOptions = {
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_POOL_SIZE || 10),
    queueLimit: 0,
    connectTimeout: 10000,
    timezone: "Z",
    ...(sslEnabled ? { ssl: { rejectUnauthorized: false } } : {}),
  };

  if (databaseUrl) {
    const parsed = new URL(databaseUrl);
    return {
      ...baseOptions,
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 3306,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\//, ""),
    };
  }

  const host = process.env.MYSQL_HOST || process.env.DB_HOST;
  const user = process.env.MYSQL_USER || process.env.DB_USER;
  const password = process.env.MYSQL_PASSWORD ?? process.env.DB_PASSWORD ?? "";
  const database =
    process.env.MYSQL_DATABASE || process.env.DB_NAME || "liyas_store";
  const port = Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306);

  if (!host || !user) {
    throw new Error(
      "Set DATABASE_URL (or MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE) in .env.local and restart the server.",
    );
  }

  return {
    ...baseOptions,
    host,
    port,
    user,
    password,
    database,
  };
}

export function getMysqlPool(): Pool {
  if (!cache.pool) {
    cache.pool = mysql.createPool(buildPoolOptions());
  }
  return cache.pool;
}

export const SQL_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS records (
    id VARCHAR(191) NOT NULL,
    kind VARCHAR(64) NOT NULL,
    owner VARCHAR(191) NOT NULL,
    data LONGTEXT NOT NULL,
    created VARCHAR(64) NOT NULL,
    PRIMARY KEY (id, kind),
    INDEX idx_records_kind_owner_created (kind, owner, created, id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(254) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_users_email (email)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS sessions (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    token_hash CHAR(64) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    expires_at DATETIME(3) NOT NULL,
    UNIQUE KEY uq_sessions_token_hash (token_hash),
    INDEX idx_sessions_user_id (user_id),
    INDEX idx_sessions_expires_at (expires_at),
    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS product_images (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    filename VARCHAR(255) NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    size INT UNSIGNED NOT NULL,
    data LONGBLOB NOT NULL,
    uploaded_by VARCHAR(64) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_product_images_created_at (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export async function ensureSqlSchema(): Promise<void> {
  if (!cache.schemaPromise) {
    const pool = getMysqlPool();
    cache.schemaPromise = (async () => {
      for (const statement of SQL_SCHEMA_STATEMENTS) {
        await pool.execute(statement);
      }
    })().catch((err) => {
      cache.schemaPromise = undefined;
      throw err;
    });
  }
  await cache.schemaPromise;
}
