import test from "node:test";
import assert from "node:assert/strict";
import { createRecordStore, type SqlExecutor } from "../lib/record-store.ts";

type Row = {
  id: string;
  kind: string;
  owner: string;
  data: string;
  created: string;
};

function fixture() {
  const rows = new Map<string, Row>();
  const key = (id: string, kind: string) => `${kind}\0${id}`;

  const executor: SqlExecutor = {
    async execute(sql: string, params: (string | number | boolean | null)[] = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toUpperCase();

      if (normalized.startsWith("SELECT")) {
        const hasOwner = normalized.includes("AND OWNER = ?");
        const kind = String(params[0]);
        const owner = hasOwner ? String(params[1]) : undefined;
        const matched = [...rows.values()]
          .filter(
            (r) =>
              r.kind === kind && (owner === undefined || r.owner === owner),
          )
          .sort((a, b) =>
            a.created === b.created
              ? a.id.localeCompare(b.id)
              : a.created.localeCompare(b.created),
          )
          .map(({ id, data, created }) => ({ id, data, created }));
        return [matched, []];
      }

      if (normalized.startsWith("INSERT INTO RECORDS")) {
        const [id, kind, owner, data, created] = params.map(String);
        const k = key(id, kind);
        const existing = rows.get(k);
        if (existing) {
          existing.data = data;
        } else {
          rows.set(k, { id, kind, owner, data, created });
        }
        return [{ affectedRows: 1 }, []];
      }

      if (normalized.startsWith("UPDATE RECORDS")) {
        const [status, id] = params.map(String);
        const existing = rows.get(key(id, "order"));
        if (!existing) {
          return [{ affectedRows: 0 }, []];
        }
        const parsed = JSON.parse(existing.data);
        parsed.status = status;
        existing.data = JSON.stringify(parsed);
        return [{ affectedRows: 1 }, []];
      }

      throw new Error(`Unexpected SQL in test fixture: ${sql}`);
    },
  };

  return createRecordStore(executor);
}

test("records retain IDs and creation time, and are isolated by owner and kind", async () => {
  const store = fixture();
  await store.save("state-alice", "state", "alice", {
    cart: [{ id: "sofa", qty: 1 }],
  });
  await store.save("state-bob", "state", "bob", { cart: [] });
  await store.save("product-1", "product", "alice", { name: "Chair" });
  const before = (await store.list("state", "alice"))[0];
  await store.save("state-alice", "state", "other", {
    cart: [],
    ignored: undefined,
  });
  const after = (await store.list("state", "alice"))[0];
  assert.equal(after.id, before.id);
  assert.equal(after.created, before.created);
  assert.deepEqual(after.cart, []);
  assert.equal("ignored" in after, false);
  assert.equal((await store.list("state", "bob")).length, 1);
  assert.equal((await store.list("state", "other")).length, 0);
  assert.equal((await store.list("product")).length, 1);
});

test("order status updates preserve customer ownership and other order fields", async () => {
  const store = fixture();
  await store.save("order-1", "order", "alice", {
    status: "Pending",
    total: 150,
    items: [{ id: "chair" }],
  });
  await store.save("product-1", "product", "admin", { stock: 5 });
  assert.equal(await store.updateOrderStatus("order-1", "Delivered"), true);
  assert.equal(await store.updateOrderStatus("product-1", "Delivered"), false);
  assert.equal(await store.updateOrderStatus("missing", "Delivered"), false);
  const order = (await store.list("order", "alice"))[0];
  assert.equal(order.status, "Delivered");
  assert.equal(order.total, 150);
  assert.deepEqual(order.items, [{ id: "chair" }]);
});
