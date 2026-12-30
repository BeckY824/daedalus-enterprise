/**
 * T-0750：打了提成标记的订单不催填底价（E-566 第 1 条、E-568 第 1 条；M-提成-04 / 05）。
 *   已线下结清、待判定还没选 → 头部不标「没填底价」，换负责人、改回进程、存量补发都不记提醒；
 *   撤销标记、待判定选了系统算 → 头部标回来，之前因标记没发过的当场补发一条（每项目仍最多一条，E-562 第 6 条）。
 *   界面上标成已线下结清（含待判定选线下）→ 之前没读的那条补底价提醒同一笔里标为已读。
 * 没标记的照旧。只管提醒：底价照样能填。测试数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 读组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 补底价键, 读底价提示, 节点变了的提成 } from "@/packs/finance/lib/commission-db";
import { 补发补底价提醒 } from "@/packs/finance/lib/commission-baseprice-resend";
import { 标提成已线下结清, 判待判定提成 } from "@/packs/finance/lib/commission-offline";
import { 转项目 } from "@/lib/carry-over-db";

type 人 = { id: string; name: string; role: string };
type 标记 = { commissionOfflineSettledAt?: Date; commissionOfflinePendingAt?: Date };
// 只要「有值」，和真实今天无关
const 标记时刻 = new Date(1_000_000);
const 结清标: 标记 = { commissionOfflineSettledAt: 标记时刻 };
const 待判标: 标记 = { commissionOfflinePendingAt: 标记时刻 };
let 管: 人, 甲: 人, 乙: 人, 客户 = "";
let 序 = 0;

const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name: `编造${key}`, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name: u.name, role };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; return 以谁的身份(u.id, fn); };
const 订单 = async (补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: `编造订单${++序}`, customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 1000, ...补 } })).id;
const 提醒们 = (id: string) => raw.entNotice.findMany({ where: { dedupeKey: 补底价键(id) } });
const 头部 = async (id: string) => 读底价提示(甲, await raw.project.findUniqueOrThrow({ where: { id } }), await 读组织(), prisma);
const 换人 = (id: string) => raw.$transaction((tx) => 转项目(tx, { id }, 乙.id, 甲.id));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("管", "ADMIN", "director");
  甲 = await 造人("甲", "SALES", "sales");
  乙 = await 造人("乙", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  客户 = (await raw.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 甲.id } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("没标记的照旧催", () => {
  it("头部有标记；换负责人发一条", async () => {
    const id = await 订单();
    expect(await 头部(id)).toEqual({ 能填: true });
    await 换人(id);
    expect(await 提醒们(id)).toMatchObject([{ userId: 乙.id }]);
  });
});

describe.each([["已线下结清", 结清标, "交付结清"], ["待判定还没选（在推）", 待判标, null], ["待判定还没选（已交付结清）", 待判标, "交付结清"]] as const)("%s：不催", (_名, 标, result) => {
  it("头部不标", async () => {
    expect(await 头部(await 订单({ ...标, result }))).toBeNull();
  });

  it("换负责人不发", async () => {
    const id = await 订单({ ...标, result });
    await 换人(id);
    expect(await 提醒们(id)).toEqual([]);
  });

  it("进订单、异常改回进程不发", async () => {
    const id = await 订单({ ...标, result });
    await raw.$transaction((tx) => 节点变了的提成(tx, id, { phase: "商机", node: "首款支付" }, { phase: "订单", node: "生产备货" }, 甲));
    await raw.$transaction((tx) => 节点变了的提成(tx, id, { phase: "订单", node: "生产备货", result: "异常状态" }, { phase: "订单", node: "生产备货", result }, 甲));
    expect(await 提醒们(id)).toEqual([]);
  });

  it("存量补发：演练不计数、正式不发，没标的那个照发", async () => {
    const id = await 订单({ ...标, result });
    const 没标 = await 订单();
    const 起 = new Date(0);
    expect(await raw.$transaction((tx) => 补发补底价提醒(tx, false, 起))).toMatchObject({ 符合: 1 });
    expect(await raw.$transaction((tx) => 补发补底价提醒(tx, true, 起))).toMatchObject({ 符合: 1, 新记: 1 });
    expect(await 提醒们(id)).toEqual([]);
    expect(await 提醒们(没标)).toHaveLength(1);
  });
});

describe("恢复", () => {
  it("待判定选了系统算：头部标回来、当场补发一条；再换人不重发", async () => {
    const id = await 订单({ ...待判标, result: "交付结清" });
    expect(await 以(管, () => 判待判定提成(管, id, "系统算"))).toMatchObject({ ok: true, 变了: true, 固定了: false });
    expect(await 头部(id)).toEqual({ 能填: true });
    const 们 = await 提醒们(id);
    expect(们).toMatchObject([{ userId: 甲.id }]);
    expect(们[0].title).toContain("只差底价");
    await 换人(id);
    expect(await 提醒们(id)).toHaveLength(1);
  });

  it("待判定选了线下：照样不催", async () => {
    const id = await 订单({ ...待判标, result: "交付结清" });
    expect(await 以(管, () => 判待判定提成(管, id, "线下"))).toMatchObject({ ok: true, 变了: true });
    expect(await 头部(id)).toBeNull();
    expect(await 提醒们(id)).toEqual([]);
  });

  it("撤销已线下结清：头部标回来、当场补发一条；再标再撤不发第二条", async () => {
    const id = await 订单(结清标);
    expect(await 以(管, () => 标提成已线下结清(管, id, false))).toMatchObject({ ok: true, 变了: true });
    expect(await 头部(id)).toEqual({ 能填: true });
    expect(await 提醒们(id)).toMatchObject([{ userId: 甲.id }]);
    await 以(管, () => 标提成已线下结清(管, id, true));
    expect(await 头部(id)).toBeNull();
    await 以(管, () => 标提成已线下结清(管, id, false));
    expect(await 提醒们(id)).toHaveLength(1);
  });

  it("底价已经填了的：撤销、选系统算都不催", async () => {
    const 撤 = await 订单(结清标);
    const 判 = await 订单({ ...待判标, result: "交付结清" });
    for (const id of [撤, 判]) await raw.entCommission.create({ data: { projectId: id, basePrice: 500 } });
    await 以(管, () => 标提成已线下结清(管, 撤, false));
    await 以(管, () => 判待判定提成(管, 判, "系统算"));
    for (const id of [撤, 判]) {
      expect(await 头部(id)).toBeNull();
      expect(await 提醒们(id)).toEqual([]);
    }
  });
});

describe("标成已线下结清：没读的提醒一起标为已读", () => {
  const 未读 = async (id: string) => (await 提醒们(id)).filter((x) => !x.readAt).length;

  it("直接标、待判定选线下都清掉这个项目的；别的项目不动；撤了头部标回来，提醒不再发第二条", async () => {
    const 标 = await 订单(), 判 = await 订单({ result: "交付结清" }), 旁 = await 订单();
    for (const id of [标, 判, 旁]) await 换人(id);
    await raw.project.update({ where: { id: 判 }, data: 待判标 });
    expect(await Promise.all([标, 判, 旁].map(未读))).toEqual([1, 1, 1]);
    expect(await 以(管, () => 标提成已线下结清(管, 标, true))).toMatchObject({ ok: true, 变了: true });
    expect(await 以(管, () => 判待判定提成(管, 判, "线下"))).toMatchObject({ ok: true, 变了: true });
    expect(await Promise.all([标, 判, 旁].map(未读))).toEqual([0, 0, 1]);
    await 以(管, () => 标提成已线下结清(管, 标, false));
    expect(await 头部(标)).toEqual({ 能填: false }); // 已换给乙，甲只看得到标
    expect(await 提醒们(标)).toHaveLength(1);
  });

  it("没标成（已固定）的不动提醒", async () => {
    const id = await 订单();
    await 换人(id);
    await raw.entCommission.create({ data: { projectId: id, fixedAt: 标记时刻 } });
    expect(await 以(管, () => 标提成已线下结清(管, id, true))).toMatchObject({ ok: false });
    expect(await 未读(id)).toBe(1);
  });
});

describe("并发、回滚、收件人", () => {
  it("两人同时撤：只有一个算撤成，提醒一条、操作日志一条", async () => {
    const 管2 = await 造人("管二", "ADMIN", "director");
    忘掉企业版范围();
    const id = await 订单(结清标);
    const rs = await Promise.all([管, 管2].map((u) => 以(u, () => 标提成已线下结清(u, id, false))));
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(rs.filter((r) => r.ok && r.变了)).toHaveLength(1);
    expect(await 提醒们(id)).toHaveLength(1);
    expect(await raw.auditLog.count({ where: { entityId: id } })).toBe(1);
  });

  it("事务最后一步失败：撤的提醒不留、标记还在；标的已读也退回去", async () => {
    const 撤 = await 订单(结清标), 标 = await 订单();
    await 换人(标);
    await raw.$executeRawUnsafe(`CREATE TRIGGER t0750_fail BEFORE INSERT ON AuditLog WHEN NEW.action LIKE 'commission-offline%' BEGIN SELECT RAISE(ABORT, '故意失败'); END`);
    try {
      await expect(以(管, () => 标提成已线下结清(管, 撤, false))).rejects.toThrow();
      await expect(以(管, () => 标提成已线下结清(管, 标, true))).rejects.toThrow();
    } finally {
      await raw.$executeRawUnsafe("DROP TRIGGER IF EXISTS t0750_fail");
    }
    expect(await 提醒们(撤)).toEqual([]);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 撤 } })).commissionOfflineSettledAt).toEqual(标记时刻);
    expect(await 提醒们(标)).toMatchObject([{ readAt: null }]);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 标 } })).commissionOfflineSettledAt).toBeNull();
  });

  it("财务管理开着：选系统算发给财务名单和负责人本人每人一条；标撤两轮也不重发", async () => {
    const 财们 = [await 造人("财一", "ADMIN", "admin"), await 造人("财二", "ADMIN", "admin")].map((u) => u.id);
    const 原 = [...开票列表财务];
    for (const id of 财们) 开票列表财务.add(id);
    try {
      await raw.setting.create({ data: { key: 可标已开票键, value: JSON.stringify(财们) } });
      await 写能力开关("finance-mgmt", true);
      invalidateSettingsCache();
      忘掉企业版范围();
      const id = await 订单({ ...待判标, result: "交付结清" });
      const 收 = async () => (await 提醒们(id)).map((x) => x.userId).sort();
      expect(await 以(管, () => 判待判定提成(管, id, "系统算"))).toMatchObject({ ok: true, 变了: true });
      expect(await 收()).toEqual([...财们, 甲.id].sort());
      for (const 标 of [true, false, true, false]) expect(await 以(管, () => 标提成已线下结清(管, id, 标))).toMatchObject({ ok: true, 变了: true });
      expect(await 收()).toEqual([...财们, 甲.id].sort());
    } finally {
      开票列表财务.clear();
      for (const id of 原) 开票列表财务.add(id);
      await 写能力开关("finance-mgmt", undefined);
      清能力缓存();
    }
  });

  // T-1486（Even 改口径）：线下还是系统算由财务选（原用例按同线销售管理选）
  it("财务（业务角色是只读管理员）选系统算：头部标回来、负责人收一条；销售管理选不了", async () => {
    const 财 = await 造人("财", "ADMIN", "admin"), 销管 = await 造人("销管", "SALES", "sales_mgr");
    const 原 = [...开票列表财务];
    开票列表财务.add(财.id);
    try {
      await raw.setting.create({ data: { key: 可标已开票键, value: JSON.stringify([财.id]) } });
      invalidateSettingsCache();
      忘掉企业版范围();
      const id = await 订单({ ...待判标, result: "交付结清" });
      expect(await 以(销管, () => 判待判定提成(销管, id, "系统算"))).toMatchObject({ ok: false });
      expect(await 提醒们(id)).toEqual([]);
      expect(await 以(财, () => 判待判定提成(财, id, "系统算"))).toMatchObject({ ok: true, 变了: true });
      expect(await 头部(id)).toEqual({ 能填: true });
      expect(await 提醒们(id)).toMatchObject([{ userId: 甲.id }]);
    } finally {
      开票列表财务.clear();
      for (const x of 原) 开票列表财务.add(x);
    }
  });
});
