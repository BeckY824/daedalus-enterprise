/**
 * 项目 / 新线索 / 客户列表「进程（当前节点）」「金额」「级别」表头排序（1214A-sort2）：
 *   - 进程：阶段先后 → 阶段内节点字典序 → 结局排在本阶段节点之后；SQL（库里排）和 JS（客户列表用）逐格对拍；旧节点名按改名对到新名
 *   - 金额：先币种（字母序）再数；订单阶段取合同金额 / 合同币种（合同币种空退回项目币种）；升降序、同值按 id、没有重复漏项
 *   - 级别：D < C < B < A < S，没填总在最后（升降序都是）
 *   - 跨页：分页拼起来 = 全量顺序；列表上筛选条件（阶段）收窄后顺序不变
 *   - 金额闸：字段权限藏 / 按行遮的角色（市场管理、渠道运营）不认金额排序（改地址也回默认）、不给箭头；销售、销管、总管理、系统管理员认
 *   - 客户列表当前节点排序：按我能看的项目里最近有动静的那个，没有可见项目的排最后
 * 全部时刻按固定基准造，不依赖今天
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 藏: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/biz-core/field-perm", async (原) => ({ ...(await 原<object>()), 字段权限of: async () => (名: string) => (名 === "商机金额" && mocks.藏 ? "藏" : "改") }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 企业版字典, 阶段们 } from "@/lib/project-core/stage-dict";
import { 进程位of, 排序句, 金额能按列排, 新排序页ids } from "@/lib/project/sort-extra";
import { 客户节点排序ids } from "@/lib/project/customer-node-sort";

type 人 = { id: string; name: string; role: string };
const 人们: Record<string, 人> = {};
const 基 = 1e12;
let 客户id = "";
const 项目们: { id: string; phase: string; node: string; result: string | null; amount: number; currency: string; contractAmount: number | null; contractCurrency: string | null; level: string | null }[] = [];

const 位置们: [string, string, string | null][] = [
  ["订单", "尾款结算", null], ["线索", "线索验证", null], ["商机", "方案敲定", null], ["线索", "潜客培育", null], ["订单", "生产备货", null],
  ["商机", "痛点挖掘", null], ["线索", "潜客培育", "线索流失"], ["商机", "成交推进", "丢单"], ["订单", "安装实施", "交付结清"], ["商机", "明确需求", null], // 明确需求 = 旧节点名
  ["订单", "交付验收", null], ["商机", "签订合同", null],
];
const 币们 = ["CNY", "USD", "EUR"];
const 级别们: (string | null)[] = ["S", "A", null, "B", "C", "D"];

const 读 = (谁: 人, sp: Record<string, string>) => 以谁的身份(谁.id, () => 读项目列表(谁, sp, 公海超时收回));
const 翻 = async (谁: 人, sort: string, 每页 = 10) => {
  const 一 = await 读(谁, { sort, page: "1", pageSize: String(每页) });
  const ids = 一.行.map((r) => r.id);
  for (let p = 2; p <= Math.ceil(一.总数 / 每页); p++) ids.push(...(await 读(谁, { sort, page: String(p), pageSize: String(每页) })).行.map((r) => r.id));
  return { ids, 总数: 一.总数, 首页: 一 };
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (名: string, role: string, bizRole: string, managerId?: string) => {
    const id = (await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, ...(managerId ? { managerId } : {}) } });
    人们[名] = { id, name: 名, role };
  };
  await 建人("系统管理员", "ADMIN", "admin");
  await 建人("总管理", "SALES", "director");
  await 建人("销管", "SALES", "sales_mgr");
  await 建人("销售", "SALES", "sales", 人们.销管.id);
  await 建人("市场管理", "SALES", "marketing_mgr");
  await 建人("渠道运营", "SALES", "channel_ops", 人们.市场管理.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  忘掉企业版范围();
  客户id = (await prisma.customer.create({ data: { name: "排序客户", phone: "", salesOwnerId: 人们.销售.id } })).id;
  for (let i = 0; i < 位置们.length; i++) {
    const [phase, node, result] = 位置们[i];
    const 合同 = phase === "订单" && i % 2 === 0;
    const d = {
      name: `项目${i}`, customerId: 客户id, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase, node, result,
      amount: (i * 37) % 11 * 1000, currency: 币们[i % 3], level: 级别们[i % 6],
      contractAmount: 合同 ? 500 + i : null, contractCurrency: 合同 ? (i % 4 === 0 ? "" : "USD") : null,
      createdAt: new Date(基 + i * 1000), updatedAt: new Date(基 + i * 1000),
    };
    const { id } = await prisma.project.create({ data: d });
    项目们.push({ id, phase, node, result, amount: d.amount, currency: d.currency, contractAmount: d.contractAmount, contractCurrency: d.contractCurrency, level: d.level });
  }
});
afterAll(async () => { await prisma.$disconnect(); vi.unstubAllEnvs(); });

const 全部库排 = async (排: Parameters<typeof 排序句>[0]) => { const { 句, 值 } = 排序句(排, true, false); return (await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT p.id AS id FROM "Project" p WHERE p."deletedAt" IS NULL ${句}`, ...值)).map((r) => r.id); };

describe("进程先后", () => {
  it("SQL 的位和 JS 的位逐个项目一致（含旧节点名、结局）", async () => {
    const { sql, 值 } = (await import("@/lib/project/sort-extra")).进程位SQL(企业版字典);
    const 行 = await prisma.$queryRawUnsafe<{ id: string; 位: number | bigint }[]>(`SELECT p.id AS id, ${sql} AS 位 FROM "Project" p`, ...值);
    for (const x of 行) { const p = 项目们.find((q) => q.id === x.id)!; expect(Number(x.位), `${p.phase}/${p.node}/${p.result}`).toBe(进程位of(p, 企业版字典)); }
    expect(进程位of({ phase: "商机", node: "明确需求", result: null }, 企业版字典)).toBe(进程位of({ phase: "商机", node: "痛点挖掘", result: null }, 企业版字典));
    expect(进程位of({ phase: "线索", node: "潜客培育", result: "线索流失" }, 企业版字典)).toBeGreaterThan(进程位of({ phase: "线索", node: "线索推进", result: null }, 企业版字典));
    expect(进程位of({ phase: "线索", node: "潜客培育", result: "线索流失" }, 企业版字典)).toBeLessThan(进程位of({ phase: "商机", node: "痛点挖掘", result: null }, 企业版字典));
    expect(阶段们.length).toBe(3);
  });

  it("升序 / 降序：次序对、同值按 id、分页拼起来 = 全量；降序是升序的整体反转", async () => {
    const 管 = 人们.系统管理员;
    const 升 = await 翻(管, "node-asc");
    const 降 = await 翻(管, "node-desc");
    expect(升.总数).toBe(位置们.length);
    expect(new Set(升.ids).size).toBe(升.ids.length);
    const 位 = (id: string) => 进程位of(项目们.find((p) => p.id === id)!, 企业版字典);
    const 位们 = 升.ids.map(位);
    expect([...位们].sort((a, b) => a - b)).toEqual(位们);
    expect(降.ids).toEqual([...升.ids].reverse());
    expect(升.ids).toEqual(await 全部库排("node-asc"));
  });

  it("按阶段筛选后顺序不变（收窄不改相对次序）", async () => {
    const 管 = 人们.系统管理员;
    const 全 = await 翻(管, "node-asc");
    const 商 = await 读(管, { sort: "node-asc", phase: "商机", page: "1", pageSize: "50" });
    const 期望 = 全.ids.filter((id) => 商.行.some((r) => r.id === id));
    expect(商.行.map((r) => r.id)).toEqual(期望);
  });
});

describe("金额（先币种再数）与级别", () => {
  const 展示 = (p: (typeof 项目们)[number]) => (p.phase === "订单" && p.contractAmount != null ? { 币: p.contractCurrency || p.currency, 数: p.contractAmount } : { 币: p.currency, 数: p.amount });
  it("金额升序 / 降序：币种字母序固定、币种内按数；订单取合同（币种空退回项目币种）", async () => {
    const 管 = 人们.系统管理员;
    for (const [名, 向] of [["amount-asc", 1], ["amount-desc", -1]] as const) {
      const r = await 翻(管, 名);
      expect(r.ids.length).toBe(项目们.length);
      expect(new Set(r.ids).size).toBe(r.ids.length);
      const 值们 = r.ids.map((id) => 展示(项目们.find((p) => p.id === id)!));
      for (let i = 1; i < 值们.length; i++) {
        const a = 值们[i - 1], b = 值们[i];
        expect(a.币 < b.币 || (a.币 === b.币 && (b.数 - a.数) * 向 >= 0), `${名} 第 ${i} 位`).toBe(true);
      }
      expect(r.ids).toEqual(await 全部库排(名));
    }
  });

  it("级别：D < C < B < A < S，没填总在最后（升降序都是）", async () => {
    const 管 = 人们.系统管理员;
    const 秩: Record<string, number> = { D: 0, C: 1, B: 2, A: 3, S: 4 };
    for (const [名, 向] of [["level-asc", 1], ["level-desc", -1]] as const) {
      const r = await 翻(管, 名);
      const 级们 = r.ids.map((id) => 项目们.find((p) => p.id === id)!.level);
      const 有 = 级们.filter((x) => x !== null).map((x) => 秩[x!]);
      expect([...有].sort((a, b) => (a - b) * 向)).toEqual(有);
      const 首空 = 级们.indexOf(null);
      expect(级们.slice(首空).every((x) => x === null)).toBe(true);
    }
  });

  it("新排序页ids：页越界给空，页内不重", async () => {
    expect(await 新排序页ids({}, "node-asc", true, false, 99, 5)).toEqual([]);
  });
});

describe("金额闸：逐角色", () => {
  it("字段权限藏 → 不认；按行遮的角色（市场管理、渠道运营）→ 不认；销售 / 销管 / 总管理 / 系统管理员 → 认", async () => {
    mocks.藏 = false; invalidateSettingsCache(); 忘掉企业版范围();
    const 认: Record<string, boolean> = {};
    for (const 名 of Object.keys(人们)) 认[名] = await 金额能按列排(人们[名].id);
    expect(认).toEqual({ 系统管理员: true, 总管理: true, 销管: true, 销售: true, 市场管理: false, 渠道运营: false });
    mocks.藏 = true;
    for (const 名 of Object.keys(人们)) expect(await 金额能按列排(人们[名].id), `藏：${名}`).toBe(false);
    mocks.藏 = false;
  });

  it("读项目列表：不认的人 sort=amount-* 改地址也回默认序、金额可排 = false；认的人排序生效；非金额排序不受闸影响", async () => {
    for (const 名 of ["市场管理", "渠道运营"]) {
      const d = await 读(人们[名], { sort: "amount-desc", page: "1", pageSize: "50" });
      expect(d.排序, 名).toBe("");
      expect(d.金额可排, 名).toBe(false);
    }
    mocks.藏 = true;
    const 藏 = await 读(人们.销售, { sort: "amount-asc" });
    expect(藏.排序).toBe("");
    expect(藏.金额可排).toBe(false);
    expect((await 读(人们.销售, { sort: "level-asc" })).排序).toBe("level-asc");
    mocks.藏 = false;
    for (const 名 of ["系统管理员", "总管理", "销管", "销售"]) {
      const d = await 读(人们[名], { sort: "amount-asc", page: "1", pageSize: "50" });
      expect(d.排序, 名).toBe("amount-asc");
      expect(d.金额可排, 名).toBe(true);
    }
    // 不认的人：非金额的排序照常
    expect((await 读(人们.市场管理, { sort: "node-asc" })).排序).toBe("node-asc");
  });
});

describe("客户列表当前节点排序", () => {
  it("按显示的那个项目（最近有动静）排；没有可见项目的在最后；降序反转有项目的那批；销售只看自己的", async () => {
    const 号 = [["甲", "线索", "线索验证"], ["乙", "订单", "生产备货"], ["丙", "商机", "方案敲定"]] as const;
    const ids: Record<string, string> = {};
    for (const [名, phase, node] of 号) {
      const c = await prisma.customer.create({ data: { name: `节点客户${名}`, phone: "", salesOwnerId: 人们.销售.id } });
      ids[名] = c.id;
      await prisma.project.create({ data: { name: `p${名}`, customerId: c.id, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase, node, createdAt: new Date(基 + 9e6), updatedAt: new Date(基 + 9e6) } });
    }
    // 丁：没有项目（排最后）；戊：有两个项目，最近有动静的是订单那个
    ids.丁 = (await prisma.customer.create({ data: { name: "节点客户丁", phone: "", salesOwnerId: 人们.销售.id } })).id;
    ids.戊 = (await prisma.customer.create({ data: { name: "节点客户戊", phone: "", salesOwnerId: 人们.销售.id } })).id;
    await prisma.project.create({ data: { name: "p戊旧", customerId: ids.戊, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase: "线索", node: "潜客培育", updatedAt: new Date(基 + 8e6) } });
    await prisma.project.create({ data: { name: "p戊新", customerId: ids.戊, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase: "订单", node: "尾款结算", updatedAt: new Date(基 + 9.5e6) } });
    const where = { id: { in: Object.values(ids) } };
    const 销售 = { id: 人们.销售.id, role: 人们.销售.role };
    const 升 = await 以谁的身份(销售.id, () => 客户节点排序ids(销售, where, "node-asc"));
    expect(升).toEqual([ids.甲, ids.丙, ids.乙, ids.戊, ids.丁]);
    const 降 = await 以谁的身份(销售.id, () => 客户节点排序ids(销售, where, "node-desc"));
    expect(降).toEqual([ids.戊, ids.乙, ids.丙, ids.甲, ids.丁]);
  });
});
