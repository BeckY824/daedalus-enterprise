/**
 * 客户列表「编号」排序 + 金额排序闸（T-0158，12-14）：
 *   - 客户排序：no-asc / no-desc 按 customerNo，没号的总在最后，同值按 id 稳定；老排序键不变
 *   - 跨页：分页取出来的两页拼起来 = 全量顺序（不重不漏）
 *   - 金额能排：字段权限「商机金额」藏着 = 不能排（改地址栏也排不出来）；看 / 改 = 能排
 * 时刻都按固定基准毫秒造，不依赖今天
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 客户排序 } from "@/lib/enterprise/customer-list-query";

const 级别 = vi.hoisted(() => ({ 值: "改" as "改" | "看" | "藏" }));
vi.mock("@/lib/biz-core/field-perm", () => ({ 字段权限of: async () => (名: string) => (名 === "商机金额" ? 级别.值 : "改") }));
import { 金额能排 } from "@/lib/flows/amount-sort-gate";

const 基 = 1e12;
let 号序 = 0;
let 主: string;
const 造 = (name: string, customerNo: number | null) =>
  prisma.customer.create({ data: { name, salesOwnerId: 主, phone: `1380000${String(1000 + 号序++)}`, createdAt: new Date(基 + 号序 * 1000), customerNo: customerNo ?? undefined } }).then((c) => c.id);

beforeEach(async () => {
  await resetDb(); 号序 = 0; 级别.值 = "改";
  主 = (await prisma.user.create({ data: { email: "o@x", name: "o", title: "", role: "SALES", password: "x" } })).id;
});
afterAll(async () => { await prisma.$disconnect(); });

describe("客户排序 no-*", () => {
  it("认成 customerNo 排序（空号在最后）+ id 兜底；别的键不受影响", () => {
    expect(客户排序("no-asc")).toEqual([{ customerNo: { sort: "asc", nulls: "last" } }, { id: "asc" }]);
    expect(客户排序("no-desc")).toEqual([{ customerNo: { sort: "desc", nulls: "last" } }, { id: "desc" }]);
    expect(客户排序("created-asc")).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
    expect(客户排序("nonsense")).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
  });

  it("库里：升序 / 降序编号对、空号在最后；分两页取拼起来等于全量，且不重不漏", async () => {
    const ids: string[] = [];
    for (const n of [5, 1, 4, 2, 3]) ids.push(await 造(`c${n}`, n));
    const 空1 = await 造("空1", null); const 空2 = await 造("空2", null);
    const 取 = (s: string, skip?: number, take?: number) => prisma.customer.findMany({ orderBy: 客户排序(s) as never, skip, take, select: { id: true, customerNo: true } });
    const 升 = await 取("no-asc");
    expect(升.map((r) => r.customerNo)).toEqual([1, 2, 3, 4, 5, null, null]);
    const 降 = await 取("no-desc");
    expect(降.map((r) => r.customerNo)).toEqual([5, 4, 3, 2, 1, null, null]);
    // 两个空号同值：稳定，按 id 排（升序 id 小在前，降序反过来）
    expect(升.slice(5).map((r) => r.id)).toEqual([空1, 空2].sort());
    expect(降.slice(5).map((r) => r.id)).toEqual([空1, 空2].sort().reverse());
    for (const s of ["no-asc", "no-desc"]) {
      const 全 = (await 取(s)).map((r) => r.id);
      const 页 = [...(await 取(s, 0, 3)), ...(await 取(s, 3, 3)), ...(await 取(s, 6, 3))].map((r) => r.id);
      expect(页).toEqual(全);
      expect(new Set(页).size).toBe(7);
    }
    expect(ids.length).toBe(5);
  });
});

describe("金额排序闸", () => {
  it("金额字段「藏」= 不能排；「看」「改」= 能排", async () => {
    级别.值 = "藏"; expect(await 金额能排("u")).toBe(false);
    级别.值 = "看"; expect(await 金额能排("u")).toBe(true);
    级别.值 = "改"; expect(await 金额能排("u")).toBe(true);
  });
});
