/**
 * 项目列表「3 天内回公海」（f=due-soon，后筛那条路）也认进程 / 金额 / 级别表头排序（1215A-05b）：
 *   - 点表头后顺序真的变：后筛里的顺序 = 不带 f 时同一排序的全量顺序里取出这几个项目（期望从另一条路算，不抄实现）
 *   - 翻页不重不漏（每页 10，拼起来 = 整体顺序）；升降序互为反转
 *   - 金额闸：市场管理 / 渠道运营（按行遮金额）带 sort=amount-* 进来 = 和不排序一样；销售认
 * 时刻只用相对现在的偏移，不写日历日期
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 存组织规则 } from "@/lib/project-core/org-rules-store";
import { 默认组织规则 } from "@/lib/project-core/org-rules";

type 人 = { id: string; name: string; role: string };
const 人们: Record<string, 人> = {};
const 现在 = 1.7e12; // 固定时钟（只定 Date，不动定时器）：回收日按它算，不依赖真实今天
const 位置们: [string, string][] = [
  ["线索", "线索验证"], ["商机", "方案敲定"], ["线索", "潜客培育"], ["商机", "痛点挖掘"], ["商机", "明确需求"], ["商机", "签订合同"],
];
const 币们 = ["CNY", "USD", "EUR"];
const 级别们: (string | null)[] = ["S", "A", null, "B", "C", "D"];
const 个数 = 30;

const 读 = (谁: 人, sp: Record<string, string>) => 以谁的身份(谁.id, () => 读项目列表(谁, sp, 公海超时收回));
const 全序 = async (谁: 人, sp: Record<string, string>) => (await 读(谁, { ...sp, page: "1", pageSize: "100" })).行.map((r) => r.id);
const 翻 = async (谁: 人, sp: Record<string, string>) => {
  const 一 = await 读(谁, { ...sp, page: "1", pageSize: "10" });
  const ids = 一.行.map((r) => r.id);
  for (let p = 2; p <= Math.ceil(一.总数 / 10); p++) ids.push(...(await 读(谁, { ...sp, page: String(p), pageSize: "10" })).行.map((r) => r.id));
  return { ids, 总数: 一.总数 };
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (名: string, role: string, bizRole: string, managerId?: string) => {
    const id = (await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, ...(managerId ? { managerId } : {}) } });
    人们[名] = { id, name: 名, role };
  };
  await 建人("系统管理员", "ADMIN", "admin");
  await 建人("销管", "SALES", "sales_mgr");
  await 建人("销售", "SALES", "sales", 人们.销管.id);
  await 建人("市场管理", "SALES", "marketing_mgr");
  await 建人("渠道运营", "SALES", "channel_ops", 人们.市场管理.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await 存组织规则({ ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: {} } });
  invalidateSettingsCache();
  忘掉企业版范围();
  const 客户id = (await prisma.customer.create({ data: { name: "排序客户", phone: "", salesOwnerId: 人们.销售.id } })).id;
  for (let i = 0; i < 个数; i++) {
    const [phase, node] = 位置们[i % 位置们.length];
    await prisma.project.create({ data: {
      name: `项目${i}`, customerId: 客户id, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase, node, result: null,
      amount: ((i * 37) % 11) * 1000, currency: 币们[i % 3], level: 级别们[i % 6],
      createdAt: new Date(现在 - 5 * 86400_000), updatedAt: new Date(现在 - 5 * 86400_000 + i * 1000),
    } });
  }
}, 120_000);
afterAll(async () => { await 存组织规则(默认组织规则); vi.useRealTimers(); });

describe("f=due-soon 点表头排序", () => {
  for (const 排 of ["node-asc", "node-desc", "level-asc", "level-desc", "amount-asc", "amount-desc"]) {
    it(`销售 ${排}：顺序 = 全量同排序里取这几个；翻页不重不漏`, async () => {
      const 销售 = 人们.销售;
      const 候选 = new Set(await 全序(销售, { f: "due-soon" }));
      expect(候选.size, "造数要让这一筛有足够多的项目跨页").toBeGreaterThan(10);
      const 期望 = (await 全序(销售, { sort: 排 })).filter((id) => 候选.has(id));
      const { ids, 总数 } = await 翻(销售, { f: "due-soon", sort: 排 });
      expect(总数).toBe(候选.size);
      expect(new Set(ids).size, "不重").toBe(ids.length);
      expect(ids).toEqual(期望);
    });
  }
  it("升序和降序互为反转（进程、级别没有并列时才严格；这里同值按 id，整体反转成立）", async () => {
    const 升 = (await 翻(人们.销售, { f: "due-soon", sort: "node-asc" })).ids;
    const 降 = (await 翻(人们.销售, { f: "due-soon", sort: "node-desc" })).ids;
    expect(降).toEqual([...升].reverse());
  });
  it("系统管理员、销管同样认进程排序", async () => {
    for (const 谁 of ["系统管理员", "销管"]) {
      const 候选 = new Set(await 全序(人们[谁], { f: "due-soon" }));
      const 期望 = (await 全序(人们[谁], { sort: "node-desc" })).filter((id) => 候选.has(id));
      expect((await 翻(人们[谁], { f: "due-soon", sort: "node-desc" })).ids, 谁).toEqual(期望);
    }
  });
  it("金额闸：市场管理 / 渠道运营带 sort=amount-* 进来 = 不排序；销售认", async () => {
    for (const 谁 of ["市场管理", "渠道运营"]) {
      for (const 排 of ["amount-asc", "amount-desc"]) {
        expect((await 翻(人们[谁], { f: "due-soon", sort: 排 })).ids, `${谁} ${排}`).toEqual((await 翻(人们[谁], { f: "due-soon" })).ids);
      }
    }
    const 默认 = (await 翻(人们.销售, { f: "due-soon" })).ids;
    expect((await 翻(人们.销售, { f: "due-soon", sort: "amount-desc" })).ids).not.toEqual(默认);
  });
});
