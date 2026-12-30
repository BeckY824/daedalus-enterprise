/**
 * 项目历史里「改了费用」一句（1218A T-0508 ②）：各角色看到的样子、有没有露不该看的金额。
 * 角色：负责人（销售）、销售管理、总管理、财务（只读管理员 + 开票财务名单）、只读管理员、渠道运营（只因是建档人才看得到，创建人只读）、无关销售。
 * 核三件：A 项目历史里费用那几行（看得到该字段的人有、看不到的没有，金额也不露）；
 *        B 客户名下「历史变更」小方框的数（入口数）和项目节上的条数，都要等于展开后实际列出的行数（原来不数费用行，对不上）；
 *        C 财务管理关着：一条费用也不列、不数。
 * 数据都是编的；写入用固定时钟，不依赖今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 加费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 存项目费用值, 我看得到的费用字段ids, 我看得到的费用字段集 } from "@/packs/finance/lib/fee-values";
import { 历史变更摘要, 历史项目们, 项目历史页, 客户页可看项目 } from "@/app/(app)/customers/[id]/history-data";

const 固定 = new Date(1_700_000_000_000);
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string, extra: { managerId?: string; deptId?: string } = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, ...extra } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => 以谁的身份(u.id, fn);
const 原财务 = [...开票列表财务];
let 总管: 人, 负责人: 人, 销管: 人, 财务: 人, 只读: 人, 渠道: 人, 无关: 人;
let 客户: string, 项目: string, 渠道项目: string, 公开字段: string, 私有字段: string;

const 加 = async (名: string, fill: string[], view?: string[] | null) => { const r = await 以(总管, () => 加费用字段(总管, { name: 名, fillRoles: fill, viewRoles: view }, 固定)); if (!r.ok) throw new Error(r.error); return r.id; };
const 存 = async (谁: 人, 字段: string, 值: number, 项 = 项目) => { const r = await 以(谁, () => 存项目费用值({ ...谁, name: 谁.name }, 项, 字段, 值, undefined, 固定)); if (!r.ok) throw new Error(r.error); };

/** 这个人在项目历史里（和页面同一个调用）看到的费用行文字 */
const 看费用行 = (谁: 人, 项 = 项目, 不给钱 = false) => 以(谁, async () => {
  const 页 = await 项目历史页(项, (x) => x as never, null, undefined, 不给钱, await 我看得到的费用字段ids(谁, 项));
  return 页.行们.flatMap((r) => (r.种 === "事件" ? [r.事件] : [])).filter((e) => e.标 === "费用").map((e) => e.文);
});
/** 页面上三处数（所有可看项目加总）：入口小方框的项目条数、项目节上的条数、展开后实际列出的行数 */
const 三处数 = (谁: 人) => 以(谁, async () => {
  const me = { ...谁 } as never;
  const 可看 = await 客户页可看项目(me, 客户);
  const 钱ids = 可看.filter((p) => p.钱可见).map((p) => p.id);
  const 摘要 = await 历史变更摘要(客户, 可看.map((p) => p.id), 钱ids, [...(await 我看得到的费用字段集(谁))]);
  const 项目们 = await 历史项目们(me, 客户, { 在公海: false } as never);
  let 列出 = 0;
  for (const p of 项目们.项目们) {
    const 页 = await 项目历史页(p.id, (x) => x as never, null, undefined, 项目们.不给钱ids.includes(p.id), await 我看得到的费用字段ids(谁, p.id));
    列出 += 页.行们.length;
  }
  return { 入口: 摘要.项目, 节上: 项目们.项目们.reduce((n, p) => n + p.条数, 0), 列出, 项数: 项目们.项目们.length };
});

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  const 销部 = await prisma.entDept.create({ data: { name: "编造销售部" } });
  const 市部 = await prisma.entDept.create({ data: { name: "编造市场部" } });
  总管 = await 造人("dir", "测试总管", "ADMIN", "director");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr", { deptId: 销部.id });
  负责人 = await 造人("own", "测试负责人", "SALES", "sales", { managerId: 销管.id, deptId: 销部.id });
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  只读 = await 造人("ro", "测试只读管理", "SALES", "admin");
  渠道 = await 造人("ch", "测试建档渠道", "SALES", "channel_ops", { deptId: 市部.id });
  无关 = await 造人("x", "测试无关销售", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 负责人.id } });
  客户 = c.id;
  const 造 = async (name: string, creatorId: string) => (await prisma.project.create({ data: { name, customerId: c.id, ownerId: 负责人.id, creatorId, amount: 1000, phase: "订单", node: "合同签订", currency: "CNY", contractCurrency: "CNY", contractAmount: 1000 } })).id;
  项目 = await 造("编造订单甲", 负责人.id);
  渠道项目 = await 造("编造订单乙", 渠道.id);
  公开字段 = await 加("保险费", ["sales", "director"]);
  私有字段 = await 加("物流费用", ["director"], ["director"]);
  await 存(负责人, 公开字段, 7);
  await 存(总管, 私有字段, 11);
  await 存(总管, 公开字段, 9, 渠道项目);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => { 开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id); await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("A 项目历史里费用那几行：谁看到什么", () => {
  it("负责人、销售管理：只有自己有权看的字段（保险费）；私有的物流费用整条没有，金额也不露", async () => {
    for (const 谁 of [负责人, 销管]) {
      const 行 = await 看费用行(谁);
      expect(行.join("|"), 谁.name).toContain("保险费");
      expect(行.join("|"), 谁.name).not.toContain("物流费用");
      expect(行.join("|"), 谁.name).not.toContain("11");
    }
  });
  it("总管理：两条都有", async () => {
    const 行 = (await 看费用行(总管)).join("|");
    expect(行).toContain("保险费");
    expect(行).toContain("物流费用");
  });
  it("财务、只读管理员：和负责人看到的范围一致（保险费有、物流费用没有）", async () => {
    for (const 谁 of [财务, 只读]) {
      const 行 = (await 看费用行(谁)).join("|");
      expect(行, 谁.name).toContain("保险费");
      expect(行, 谁.name).not.toContain("物流费用");
    }
  });
  it("渠道运营（只因是建档人才看得到的项目，创建人只读）：不给钱，一条费用也没有", async () => {
    expect(await 看费用行(渠道, 渠道项目, true)).toEqual([]);
    expect(await 以(渠道, () => 我看得到的费用字段ids(渠道, 渠道项目))).toEqual([]);
  });
  it("无关销售看不到这个项目：费用字段 id 空、没有一行", async () => {
    expect(await 以(无关, () => 我看得到的费用字段ids(无关, 项目))).toEqual([]);
    expect(await 看费用行(无关)).toEqual([]);
  });
});

describe("B 入口数、项目节条数、展开后的行数三处一致（含费用行）", () => {
  it("每个角色三处数相等；负责人比总管理少一条（私有字段那条）", async () => {
    const 数 = new Map<string, Awaited<ReturnType<typeof 三处数>>>();
    for (const 谁 of [负责人, 销管, 总管, 财务, 只读]) {
      const r = await 三处数(谁);
      数.set(谁.name, r);
      expect(r.项数, `${谁.name} 看得到两个项目`).toBe(2);
      expect(r.节上, `${谁.name} 项目节条数`).toBe(r.列出);
      expect(r.入口, `${谁.name} 入口数`).toBe(r.列出);
    }
    expect(数.get(总管.name)!.列出 - 数.get(负责人.name)!.列出).toBe(1);
  });
});

describe("C 财务管理关着：一条费用也不列、不数", () => {
  it("关着：项目历史没有费用行，三处数仍相等", async () => {
    await 写能力开关("finance-mgmt", false);
    invalidateSettingsCache();
    expect(await 看费用行(总管)).toEqual([]);
    const r = await 三处数(总管);
    expect(r.节上).toBe(r.列出);
  });
});
