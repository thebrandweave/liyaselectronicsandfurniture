import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GridFSBucket, MongoClient } from "mongodb";
import mysql from "mysql2/promise";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getMysqlConfig() {
  const databaseUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;
  const sslEnabled =
    process.env.MYSQL_SSL === "true" || process.env.DB_SSL === "true";

  const base = {
    connectTimeout: 15000,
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
    throw new Error(
      "Missing MySQL configuration. Set DATABASE_URL or MYSQL_HOST/MYSQL_USER/MYSQL_PASSWORD/MYSQL_DATABASE.",
    );
  }

  return { ...base, host, port, user, password, database };
}

async function readGridFsBuffer(bucket, fileId) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const stream = bucket.openDownloadStream(fileId);
    stream.on("data", (chunk) => chunks.push(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

function toDate(value, fallback = new Date()) {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

const mongoUri = process.env.MONGODB_URI;
if (!mongoUri) {
  console.error("Set MONGODB_URI before running db:migrate.");
  process.exit(1);
}

const configuredDb = process.env.MONGODB_DB;
const recordsDbName =
  process.env.MONGODB_RECORDS_DB || configuredDb || "liyas_store";
const authDbName =
  process.env.MONGODB_AUTH_DB || configuredDb || "Cluster0";
const imagesDbName =
  process.env.MONGODB_IMAGES_DB || configuredDb || "Cluster0";

const mongoClient = new MongoClient(mongoUri, {
  serverSelectionTimeoutMS: 15000,
});

let sql;
try {
  await mongoClient.connect();
  sql = await mysql.createConnection(getMysqlConfig());
  await sql.ping();

  // 1. Ensure SQL tables exist
  const schemaSql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await sql.query(schemaSql);

  // 2. Migrate users (preserving exact MongoDB ObjectId string as id)
  const usersDb = mongoClient.db(authDbName);
  const mongoUsers = await usersDb.collection("users").find({}).toArray();
  const migratedUserIds = new Set();

  for (const user of mongoUsers) {
    const id = String(user._id);
    const name = String(user.name || "").trim() || "Customer";
    const email = String(user.email || "").trim().toLowerCase();
    const passwordHash = String(user.passwordHash || "");
    const createdAt = toDate(user.createdAt);

    if (!email || !passwordHash) continue;

    await sql.execute(
      `INSERT INTO users (id, name, email, password_hash, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         password_hash = VALUES(password_hash)`,
      [id, name, email, passwordHash, createdAt],
    );
    migratedUserIds.add(id);
  }
  console.log(`Migrated ${migratedUserIds.size} user(s) from MongoDB (${authDbName}.users).`);

  // 3. Migrate active sessions
  const now = new Date();
  const mongoSessions = await usersDb
    .collection("sessions")
    .find({ expiresAt: { $gt: now } })
    .toArray();
  let migratedSessions = 0;

  for (const session of mongoSessions) {
    const id = String(session._id);
    const userId = String(session.userId);
    const tokenHash = String(session.tokenHash || "");
    const createdAt = toDate(session.createdAt);
    const expiresAt = toDate(session.expiresAt);

    if (!tokenHash || !migratedUserIds.has(userId)) continue;

    await sql.execute(
      `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         expires_at = VALUES(expires_at)`,
      [id, userId, tokenHash, createdAt, expiresAt],
    );
    migratedSessions++;
  }
  console.log(`Migrated ${migratedSessions} active session(s) from MongoDB (${authDbName}.sessions).`);

  // 4. Migrate records (check recordsDbName; if different from authDbName and empty, also check authDbName)
  const recordDbNames =
    recordsDbName === authDbName
      ? [recordsDbName]
      : [recordsDbName, authDbName];
  let migratedRecords = 0;

  for (const dbName of recordDbNames) {
    const docs = await mongoClient
      .db(dbName)
      .collection("records")
      .find({})
      .toArray();

    for (const doc of docs) {
      const id = String(doc._id);
      const kind = String(doc.kind || "");
      const owner = String(doc.owner || "");
      const created =
        typeof doc.created === "string" && doc.created
          ? doc.created
          : new Date().toISOString();
      const serialized = JSON.stringify(doc.data ?? {});

      if (!id || !kind) continue;

      await sql.execute(
        `INSERT INTO records (id, kind, owner, data, created)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           owner = VALUES(owner),
           data = VALUES(data),
           created = VALUES(created)`,
        [id, kind, owner, serialized, created],
      );
      migratedRecords++;
    }
    if (docs.length > 0) {
      console.log(`Migrated ${docs.length} record(s) from MongoDB (${dbName}.records).`);
    }
  }
  if (migratedRecords === 0) {
    console.log(`Migrated 0 records (none found in ${recordDbNames.join(", ")}).`);
  }

  // 5. Migrate GridFS product images (preserving exact ObjectId string so /api/shop/image/<id> URLs remain intact)
  const imageDbNames =
    imagesDbName === recordsDbName
      ? [imagesDbName]
      : [imagesDbName, recordsDbName];
  let migratedImages = 0;

  for (const dbName of imageDbNames) {
    const db = mongoClient.db(dbName);
    const bucket = new GridFSBucket(db, { bucketName: "productImages" });
    const files = await bucket.find({}).toArray();

    for (const file of files) {
      const id = String(file._id);
      const filename = String(file.filename || `${id}.bin`).slice(0, 255);
      const contentType = String(
        file.metadata?.contentType || "application/octet-stream",
      ).slice(0, 100);
      const uploadedBy = file.metadata?.uploadedBy
        ? String(file.metadata.uploadedBy).slice(0, 64)
        : null;
      const createdAt = toDate(file.uploadDate || file.metadata?.uploadedAt);
      const buffer = await readGridFsBuffer(bucket, file._id);

      await sql.execute(
        `INSERT INTO product_images (id, filename, content_type, size, data, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           filename = VALUES(filename),
           content_type = VALUES(content_type),
           size = VALUES(size),
           data = VALUES(data)`,
        [id, filename, contentType, buffer.length, buffer, uploadedBy, createdAt],
      );
      migratedImages++;
    }
    if (files.length > 0) {
      console.log(`Migrated ${files.length} product image(s) from MongoDB (${dbName}.productImages).`);
    }
  }
  if (migratedImages === 0) {
    console.log(`Migrated 0 product images (none found in ${imageDbNames.join(", ")}).`);
  }

  console.log("MongoDB -> MySQL migration completed successfully.");
} catch (error) {
  console.error(
    "Migration failed:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
} finally {
  await mongoClient.close().catch(() => {});
  if (sql) {
    await sql.end().catch(() => {});
  }
}
