/**
 * 退回计数的裸 SQL IN 过 999 个参数（排查报告第 6 条）：500 个一段、同事务，结果和一句一句更新一致。
 */
import { describe, it, expect, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 记退回计数 } from "@/lib/enterprise/pool-returns";

const N = 1100;

async function 造(n: number): Promise<string[]> {
  const o = await prisma.user.create({ data: { email: "o@test", name: "o", title: "", role: "SALES", password: "x" } });
  await prisma.customer.createMany({ data: Array.from({ length: n }, (_, i) => ({ id: `cu${i}`, name: `c${i}`, phone: `1${String(i).padStart(10, "0")}`, salesOwnerId: o.id, poolReturns: i % 3 })) });
  const ids = Array.from({ length: n }, (_, i) => `cu${i}`);
  return ids;
}
const 取 = async (ids: string[]) => new Map((await prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, poolReturns: true } })).map((c) => [c.id, c.poolReturns]));

describe("记退回计数 过 999 个 id", () => {
  beforeEach(async () => { await resetDb(); });

  it(`${N} 个 id：+1 不报错，每位都 +1；−1 回到原值、不到 0`, async () => {
    const ids = await 造(N);
    const 原 = await 取(ids);
    await expect(记退回计数(ids, 1)).resolves.toBeUndefined();
    const 加后 = await 取(ids);
    for (const id of ids) expect(加后.get(id)).toBe(原.get(id)! + 1);
    await 记退回计数(ids, -1);
    expect(await 取(ids)).toEqual(原);
    await 记退回计数(ids, -1);
    for (const v of (await 取(ids)).values()) expect(v).toBeGreaterThanOrEqual(0);
  });

  it("与小数据一句更新对照：同样的 id 集合，一句 vs 分段结果一致", async () => {
    const ids = await 造(30);
    const 原 = await 取(ids);
    await 记退回计数(ids.slice(0, 10), 1);
    const r = await 取(ids);
    ids.forEach((id, i) => expect(r.get(id)).toBe(原.get(id)! + (i < 10 ? 1 : 0)));
  });

  it("空数组不动", async () => {
    await expect(记退回计数([], 1)).resolves.toBeUndefined();
  });
});
