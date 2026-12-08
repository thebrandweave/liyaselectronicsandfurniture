export type StoreRecordRow = {
  id: string;
  kind: string;
  owner: string;
  data: string | Record<string, any>;
  created: string;
};

export type SqlExecutor = {
  execute(sql: string, params?: (string | number | boolean | null)[]): Promise<[any, any]>;
};

function parseRecordData(raw: string | Record<string, any>): Record<string, any> {
  if (typeof raw === "string") {
    return JSON.parse(raw);
  }
  return raw ?? {};
}

// Keep the storefront's existing record IDs and owner boundaries.
export function createRecordStore(db: SqlExecutor) {
  return {
    async list(
      kind: string,
      owner?: string,
    ): Promise<Array<Record<string, any> & { id: string; created: string }>> {
      const sql =
        owner === undefined
          ? "SELECT id, data, created FROM records WHERE kind = ? ORDER BY created ASC, id ASC"
          : "SELECT id, data, created FROM records WHERE kind = ? AND owner = ? ORDER BY created ASC, id ASC";
      const params = owner === undefined ? [kind] : [kind, owner];
      const [rows] = await db.execute(sql, params);
      return (rows as Array<Pick<StoreRecordRow, "id" | "data" | "created">>).map(
        ({ id, data, created }) => ({
          ...parseRecordData(data),
          id,
          created,
        }),
      );
    },
    async save(id: string, kind: string, owner: string, data: unknown) {
      // JSON serialization preserves the former API's treatment of undefined fields.
      const serialized = JSON.stringify(data);
      const created = new Date().toISOString();
      const [result] = await db.execute(
        `INSERT INTO records (id, kind, owner, data, created)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data)`,
        [id, kind, owner, serialized, created],
      );
      return result;
    },
    async updateOrderStatus(id: string, status: string) {
      const [result] = await db.execute(
        `UPDATE records
         SET data = JSON_SET(data, '$.status', ?)
         WHERE id = ? AND kind = 'order'`,
        [status, id],
      );
      return Number(result?.affectedRows || 0) > 0;
    },
  };
}
