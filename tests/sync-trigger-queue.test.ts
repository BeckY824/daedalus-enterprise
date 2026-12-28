import { describe, expect, it } from "vitest";
import { 装触发器, 卸触发器 } from "@/lib/sync/local";

/** 假库：只记同一时刻有几笔事务在跑。真库上两笔相撞是偶发的，这里查「排没排队」 */
function 假库(第一笔失败 = false) {
  const 记 = { 在跑: 0, 最多: 0, 笔: 0 };
  const db = {
    $queryRawUnsafe: async () => [{ name: "id", pk: 1 }],
    $executeRawUnsafe: (sql: string) => sql,
    $transaction: async () => {
      const 第几 = ++记.笔;
      记.最多 = Math.max(记.最多, ++记.在跑);
      await new Promise((r) => setTimeout(r, 5));
      记.在跑--;
      if (第一笔失败 && 第几 === 1) throw new Error("库忙");
    },
  };
  return { 记, db: db as unknown as Parameters<typeof 装触发器>[0] };
}

describe("装触发器排队（T-1301）", () => {
  it("两次重装和一次卸载同时调用，事务一笔接一笔", async () => {
    const { 记, db } = 假库();
    await Promise.all([装触发器(db), 装触发器(db), 卸触发器(db)]);
    expect(记).toMatchObject({ 笔: 3, 最多: 1 });
  });

  it("前一次失败只报给它自己，后面排着的照常装", async () => {
    const { 记, db } = 假库(true);
    const [一, 二] = await Promise.allSettled([装触发器(db), 装触发器(db)]);
    expect(一.status).toBe("rejected");
    expect(二.status).toBe("fulfilled");
    expect(记.笔).toBe(2);
  });
});
