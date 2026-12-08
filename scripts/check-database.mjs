import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getMysqlConfig() {
  const databaseUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;
  const sslEnabled =
    process.env.MYSQL_SSL === "true" || process.env.DB_SSL === "true";

  const base = {
    connectTimeout: 10000,
    timezone: "Z",
    multipleStatements: true,
    ...(sslEnabled ? { ssl: { rejectUnauthorized: false } } : {}),
  };

  if (databaseUrl) {
    const parsed = new URL(databaseUrl);
    return {
      ...base,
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
    console.error(
      "Set DATABASE_URL (or MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE) in .env.local first.",
    );
    process.exit(1);
  }

  return { ...base, host, port, user, password, database };
}

let connection;
try {
  connection = await mysql.createConnection(getMysqlConfig());
  await connection.ping();

  const schemaSql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await connection.query(schemaSql);

  console.log(
    "MySQL connected. Tables (records, users, sessions, product_images) are ready.",
  );
} catch (error) {
  console.error(
    "MySQL connection/setup failed:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
} finally {
  if (connection) {
    await connection.end().catch(() => {});
  }
}
