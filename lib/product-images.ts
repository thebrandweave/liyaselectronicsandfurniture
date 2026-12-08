import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { ensureSqlSchema, getMysqlPool } from "./mysql";

export type ProductImageRecord = {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  data: Buffer;
};

type ProductImageRow = RowDataPacket & {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  data: Buffer;
};

const VALID_IMAGE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

export function isValidProductImageId(id: string): boolean {
  return VALID_IMAGE_ID_PATTERN.test(id);
}

export async function saveProductImage(input: {
  id?: string;
  filename: string;
  contentType: string;
  data: Buffer;
  uploadedBy?: string | null;
}) {
  await ensureSqlSchema();
  const pool = getMysqlPool();
  const id = input.id || randomUUID();

  await pool.execute(
    `INSERT INTO product_images (id, filename, content_type, size, data, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.filename,
      input.contentType,
      input.data.length,
      input.data,
      input.uploadedBy ?? null,
      new Date(),
    ],
  );

  return { id };
}

export async function getProductImage(
  id: string,
): Promise<ProductImageRecord | null> {
  if (!isValidProductImageId(id)) return null;

  await ensureSqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.execute<ProductImageRow[]>(
    "SELECT id, filename, content_type, size, data FROM product_images WHERE id = ? LIMIT 1",
    [id],
  );

  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    filename: row.filename,
    contentType: row.content_type || "application/octet-stream",
    size: Number(row.size),
    data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
  };
}
