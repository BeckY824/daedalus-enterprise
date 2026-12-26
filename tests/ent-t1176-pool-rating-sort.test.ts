/** T-1176 丁：公海页按认领评级排序、A / B / C 筛选（开关、打码当未评、翻页） */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()) }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 公海评级开关key, 看不到评级的公海客户 } from "@/lib/enterprise/pool-rating-db";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 规则 } from "@/lib/enterprise/rules";
import type { 公海筛选 } from "@/lib/enterprise/unified-pool";
import { 读公海页筛, 公海页读参 } from "@/app/(app)/pool/filters";

const 时刻 = (n: number) => new Date(n * 60_000);
let 我: string, 占位: string;
/** 名字 → 客户行 id */
let 行: Record<string, string>, 项目行: string;

// 名, 级, 分, 入池先后
const 料: [string, "A" | "B" | "C" | null, number, number][] = [
  ["甲", "C", 20, 9], ["乙", "A", 80, 1], ["丙", "B", 60, 3], ["丁", null, 0, 8],
  ["戊", "A", 90, 2], ["己", "B", 60, 4], ["庚", "C", 40, 5], ["辛", null, 0, 6],
];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  我 = (await prisma.user.create({ data: { email: "s1", name: "内销", title: "", role: "SALES", password: "x" } })).id;
  占位 = (await prisma.user.create({ data: { email: "s9", name: "占位", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 我, bizRole: "sales", line: "内贸" }] });
  行 = {};
  for (const [名, 级, 分, 先后] of 料) {
    const c = await prisma.customer.create({ data: { name: `客户${名}`, phone: "", bizLine: "内贸", salesOwnerId: 占位 } });
    await prisma.customerPool.create({ data: { customerId: c.id, at: 时刻(先后) } });
    if (级) await prisma.customerPoolRating.create({ data: { customerId: c.id, grade: 级, score: 分, basis: "[]", reason: "", version: "t", at: 时刻(10) } });
    行[名] = `c:${c.id}`;
  }
  const 别处 = await prisma.customer.create({ data: { name: "客户壬", phone: "", bizLine: "内贸", salesOwnerId: 占位 } });
  const p = await prisma.project.create({ data: { name: "放回的项目", customerId: 别处.id, ownerId: "", creatorId: 占位, phase: "线索", node: "线索验证", pooledAt: 时刻(7) } });
  项目行 = `p:${p.id}`;
  await setSetting(公海按线开关key, true);
});

const 开 = () => setSetting(公海评级开关key, true);
const 读 = (sp: 公海筛选, page = 1, size = 30) => 以谁的身份(我, () => 读公海页({ id: 我, name: "内销", role: "SALES" }, sp, page, size));
const 序 = async (sp: 公海筛选) => (await 读(sp)).行.map((r) => r.id);
const 名 = (...们: string[]) => 们.map((x) => (x === "项" ? 项目行 : 行[x]));
const 默认序 = () => 名("甲", "丁", "项", "辛", "庚", "己", "丙", "戊", "乙");

describe("公海页 认领评级排序和筛选", () => {
  it("开关关着：带了 grade 和按评级排序都当没带", async () => {
    expect(await 序({})).toEqual(默认序());
    expect(await 序({ 排序: "rating" })).toEqual(默认序());
    expect(await 序({ 排序: "rating-asc" })).toEqual(默认序());
    const r = await 读({ 评级: "A" });
    expect([r.总数, r.行.map((x) => x.id)]).toEqual([9, 默认序()]);
  });

  it("开着：默认排序不变；按评级排，未评和项目行两个方向都在最后", async () => {
    await 开();
    expect(await 序({})).toEqual(默认序());
    // 同级同分（丙、己）按入池时间新的在前；未评、项目行按各自的入池时间
    expect(await 序({ 排序: "rating" })).toEqual(名("戊", "乙", "己", "丙", "庚", "甲", "丁", "辛", "项"));
    expect(await 序({ 排序: "rating-asc" })).toEqual(名("甲", "庚", "己", "丙", "乙", "戊", "丁", "辛", "项"));
  });

  it("A / B / C 筛选：行和各处计数一致，项目行不出", async () => {
    await 开();
    for (const [级, 要] of [["A", ["戊", "乙"]], ["B", ["己", "丙"]], ["C", ["庚", "甲"]]] as const) {
      const r = await 读({ 评级: 级, 排序: "rating" });
      expect(r.行.map((x) => x.id)).toEqual(名(...要));
      expect([r.总数, r.属性数.全部, r.属性数.线索池, r.属性数.客户池, r.库里有]).toEqual([2, 2, 2, 0, true]);
      expect(Object.values(r.快捷数).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(2);
    }
  });

  it("翻页不重不漏（按评级排、筛着评级）", async () => {
    await 开();
    for (const sp of [{ 排序: "rating" }, { 排序: "rating-asc" }, { 评级: "B" }] as 公海筛选[]) {
      const 整 = await 序(sp);
      const 拼: string[] = [];
      for (let p = 1; p <= Math.ceil(整.length / 2); p++) 拼.push(...(await 读(sp, p, 2)).行.map((r) => r.id));
      expect(拼).toEqual(整);
    }
  });

  it("名字要打码的当未评：不进筛选和计数，次序里看不出级别", async () => {
    await 开();
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const r = await 读({ 评级: "A" });
    expect([r.总数, r.行.length, r.属性数.全部]).toEqual([0, 0, 0]);
    // 公海里明明有人，别说成整个公海是空的
    expect(r.库里有).toBe(true);
    expect(await 序({ 排序: "rating" })).toEqual(名("甲", "丁", "辛", "庚", "己", "丙", "戊", "乙", "项"));
  });

  it("全打码的账号直接当全部未评，不读名单", async () => {
    await 开();
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    expect(await 以谁的身份(我, () => 看不到评级的公海客户(我))).toBe("全部");
  });

  it("地址栏：grade 只认 A / B / C，按评级排序的值认得", () => {
    expect(读公海页筛({ grade: "B", sort: "rating-asc" })).toMatchObject({ grade: "B", sort: "rating-asc" });
    expect(读公海页筛({ grade: "D" }).grade).toBe("");
    expect(公海页读参(读公海页筛({ grade: "C" }), false).筛选.评级).toBe("C");
  });
});
