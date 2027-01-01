/** 「要处理」归谁、什么时候收掉（T-1318 四）：待判定提成、到账待确认、发货三步。规则：列给谁，谁就办得完；办不了的不留；换人后新负责人若收到同一件要办得了。编造数据、固定时刻 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 入组申请状态 } from "@/lib/project-core/db";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 客户移交两样 } from "@/lib/enterprise/handover-waiting";
import { 北京时刻 } from "./helpers/beijing-date";

const T0 = 北京时刻("2001-02-03 10:00").getTime();
const 刻 = (分: number) => new Date(T0 + 分 * 60_000);
type 人 = { id: string; role: string };
let 管: 人, 甲: 人, 乙: 人, 市: 人, 财: 人, 运: 人, 产: 人, 号 = 0;
const 建 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, role };
};
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 发 = (u: 人, dedupeKey: string, 分 = 2) => prisma.entNotice.create({ data: { userId: u.id, kind: "编造", title: "编造", dedupeKey, createdAt: 刻(分) } });
const 态 = async (u: 人, n: { id: string }) => { 忘掉企业版范围(); return (await 消息现况们(u, [n], 刻(60)))[n.id].态; };

type 单 = { c: string; p: string };
const 单子 = async (改: object = {}): Promise<单> => {
  const n = ++号;
  const c = await prisma.customer.create({ data: { name: `编造公司${n}`, phone: `1390000${String(n).padStart(4, "0")}`, salesOwnerId: 甲.id } });
  const p = await prisma.project.create({ data: { name: `编造项目${n}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", ...改 } });
  return { c: c.id, p: p.id };
};
const 改项目 = (x: 单, data: object) => prisma.project.update({ where: { id: x.p }, data });
type 事名 = "本人办完" | "别人办完" | "对方撤回" | "转给别人" | "原人停用" | "退回公海" | "进回收站" | "回收站恢复";
/** 格：[原收件人, 换人后新负责人若收到同一件]；没写第二项 = 这一格换人不相干 */
type 格 = ["要办" | "已办" | "只看", ("要办" | "已办" | "只看")?];
type 件 = { 键: string; 收: 人; 新: 人; x: 单; 办?: (谁: 人) => Promise<unknown>; 撤?: () => Promise<unknown>; 换?: () => Promise<unknown>; 再?: () => Promise<string> };
type 行 = { 名: string; 造: () => Promise<件>; 格: Partial<Record<事名, 格>> };

const 发货单 = (x: 单, status: string) => prisma.entShipment.create({ data: { projectId: x.p, seq: 1, status } });
const 写单 = (id: string, data: object) => prisma.entShipment.update({ where: { id }, data });

const 表: 行[] = [
  {
    名: "提成待判定",
    造: async () => {
      const x = await 单子({ node: "交付结清", result: "交付结清", commissionOfflinePendingAt: 刻(0) });
      return { 键: `commission-pending:${x.p}:${刻(0).getTime()}`, 收: 财, 新: 乙, x, 办: () => 改项目(x, { commissionOfflinePendingAt: null }), 撤: () => 改项目(x, { node: "生产备货", result: null }), 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => { await 改项目(x, { commissionOfflinePendingAt: 刻(5) }); return `commission-pending:${x.p}:${刻(5).getTime()}`; } };
    },
    // 只有财务、系统管理员能判，换负责人不相干
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["要办", "已办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "到账待确认",
    造: async () => {
      const x = await 单子();
      const 记 = (分: number) => prisma.entProjectPayment.create({ data: { projectId: x.p, paidAt: 刻(0), currency: "CNY", amount: 100, userId: 甲.id, createdAt: 刻(分) } });
      const r = await 记(0);
      const 删 = () => prisma.entProjectPayment.delete({ where: { id: r.id } });
      return { 键: `pay-confirm:${r.id}`, 收: 财, 新: 乙, x, 办: (谁) => prisma.entProjectPayment.update({ where: { id: r.id }, data: { confirmedAt: 刻(10), confirmedById: 谁.id } }), 撤: 删, 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => { await 删(); return `pay-confirm:${(await 记(5)).id}`; } };
    },
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["要办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "请发货：等财务放行",
    造: async () => {
      const x = await 单子();
      const s = await 发货单(x, "待放行");
      return { 键: `ship-ask:${s.id}:${刻(1).getTime()}`, 收: 财, 新: 乙, x, 办: () => 写单(s.id, { status: "已放行" }), 撤: () => 写单(s.id, { status: "已备好" }), 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => `ship-ask:${s.id}:${刻(5).getTime()}` };
    },
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["要办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "请发货：请备货",
    造: async () => {
      const x = await 单子();
      const s = await 发货单(x, "待备货");
      return { 键: `ship-ready-ask:${s.id}`, 收: 产, 新: 乙, x, 办: () => 写单(s.id, { status: "已备好" }), 撤: () => 写单(s.id, { status: "已取消" }), 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => `ship-reready:${s.id}:${刻(5).getTime()}` };
    },
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["要办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
];

const 做: Record<事名, (j: 件) => Promise<unknown>> = {
  本人办完: (j) => j.办!(j.收),
  别人办完: (j) => j.办!(管),
  对方撤回: (j) => j.撤!(),
  转给别人: (j) => j.换!(),
  原人停用: (j) => prisma.user.update({ where: { id: 甲.id }, data: { active: false } }),
  退回公海: (j) => 改项目(j.x, { pooledAt: 刻(10) }),
  进回收站: (j) => 改项目(j.x, { deletedAt: 刻(10) }),
  回收站恢复: async (j) => { await 改项目(j.x, { deletedAt: 刻(10) }); await prisma.$executeRawUnsafe(`UPDATE "Project" SET "deletedAt" = NULL WHERE "id" = ?`, j.x.p); },
};

beforeEach(async () => {
  await resetDb(); 号 = 0; 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 建("管", "ADMIN", "director");
  甲 = await 建("甲", "SALES", "sales", 管.id);
  乙 = await 建("乙", "SALES", "sales", 管.id);
  市 = await 建("市", "SALES", "marketing_mgr", 管.id);
  财 = await 建("财", "SALES", "admin", 管.id);
  运 = await 建("运", "SALES", "sales", 管.id);
  产 = await 建("产", "SALES", "sales", 管.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.market_review", true);
  for (const k of ["finance-mgmt", "finance-board", "invoice-by-amount", "finance-proof"] as const) await 写能力开关(k, true);
  await setSetting(可标已开票键, [财.id]); 开票列表财务.add(财.id);
  await setSetting(指定人键, { 财务: [财.id], 生产: [产.id], 发运: [运.id] });
  刷(); await 载入能力开关();
});
afterEach(() => { 开票列表财务.delete(财.id); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe.each(表.map((r) => [r.名, r] as const))("%s", (_名, 行) => {
  it("没人动：收件人要办", async () => {
    const j = await 行.造();
    expect(await 态(j.收, await 发(j.收, j.键))).toBe("要办");
  });
  it.each(Object.entries(行.格) as [事名, 格][])("%s", async (事, [原, 新]) => {
    const j = await 行.造(), n = await 发(j.收, j.键);
    await 做[事](j);
    expect(await 态(j.收, n)).toBe(原);
    if (新) expect(await 态(j.新, await 发(j.新, j.键))).toBe(新);
  });
  it("同一件再来一次：旧的已办，新的要办", async () => {
    const j = await 行.造();
    if (!j.再) return;
    const 旧 = await 发(j.收, j.键), 键 = await j.再(), 新 = await 发(j.收, 键, 6);
    expect([await 态(j.收, 旧), await 态(j.收, 新)]).toEqual(["已办", "要办"]);
  });
});


describe("撤回放行、改地址", () => {
  const 放行了 = async () => {
    const x = await 单子();
    const s = await 发货单(x, "待放行");
    const 问 = await 发(财, `ship-ask:${s.id}:${刻(1).getTime()}`, 1);
    await 写单(s.id, { status: "已放行", method: "叫车", verdict: "同意", verdictAt: 刻(2) });
    const 车 = await 发(运, `ship-verdict:${s.id}:${刻(2).getTime()}:岗`);
    return { s, 问, 车 };
  };
  it("撤回放行：请叫车收掉；再送财务，只有新那条要办", async () => {
    const { s, 问, 车 } = await 放行了();
    await 写单(s.id, { status: "已备好", verdict: null, verdictAt: null });
    expect([await 态(财, 问), await 态(运, 车)]).toEqual(["已办", "已办"]);
    await 写单(s.id, { status: "待放行" });
    const 新 = await 发(财, `ship-ask:${s.id}:${刻(5).getTime()}`, 5);
    expect([await 态(财, 问), await 态(财, 新), await 态(运, 车)]).toEqual(["已办", "要办", "已办"]);
  });
  it("放行后改地址：请叫车还要办，改地址那条只看", async () => {
    const { s, 问, 车 } = await 放行了();
    await 写单(s.id, { address: "编造地址" });
    const 改 = await 发(运, `ship-address:${s.id}:${刻(5).getTime()}`, 5);
    expect([await 态(财, 问), await 态(运, 车), await 态(运, 改)]).toEqual(["已办", "要办", "只看"]);
  });
  it("放行前改地址：等放行那条还要办", async () => {
    const x = await 单子();
    const s = await 发货单(x, "待放行");
    const 问 = await 发(财, `ship-ask:${s.id}:${刻(1).getTime()}`, 1);
    await 写单(s.id, { address: "编造地址" });
    expect(await 态(财, 问)).toBe("要办");
  });
});

describe("项目进回收站：结算、退款、合同变更、开票申请、申请入组也收掉，恢复再出来", () => {
  it("五类都一样", async () => {
    const x = await 单子({ node: "交付结清", result: "交付结清", settleStatus: "待确认", settleAmount: 100, settleCurrency: "CNY" });
    const pay = await prisma.entProjectPayment.create({ data: { projectId: x.p, paidAt: 刻(0), currency: "CNY", amount: 100, userId: 甲.id, confirmedAt: 刻(0) } });
    const 退 = await prisma.entRefund.create({ data: { projectId: x.p, paymentId: pay.id, kind: "多收退款", amount: 10, currency: "CNY", byUserId: 甲.id, status: "待确认" } });
    const 变 = await prisma.entContractChange.create({ data: { projectId: x.p, kind: "补充协议", newAmount: 10, newCurrency: "CNY", reason: "编造", byUserId: 甲.id, status: "待审" } });
    const 票 = await prisma.entInvoiceRequest.create({ data: { projectId: x.p, byUserId: 甲.id, title: "编造抬头", invoiceKind: "普票", status: "待开", amount: 10, currency: "CNY" } });
    await prisma.projectMember.create({ data: { projectId: x.p, userId: 乙.id, inviteStatus: 入组申请状态, createdAt: 刻(59) } });
    const 们 = [await 发(财, `settle-todo:${x.p}:1`), await 发(财, `refund-new:${退.id}`), await 发(财, `contract-change:${变.id}:待审:1`), await 发(财, `invoice-ask:${票.id}`), await 发(甲, `apply:${x.p}:${乙.id}:1`)];
    const 看 = async () => Promise.all(们.map((n, i) => 态(i === 4 ? 甲 : 财, n)));
    const 前 = await 看();
    expect(前).toEqual(Array(5).fill("要办"));
    await 改项目(x, { deletedAt: 刻(10) });
    expect((await 看()).filter((v) => v === "要办")).toEqual([]);
    await prisma.$executeRawUnsafe(`UPDATE "Project" SET "deletedAt" = NULL WHERE "id" = ?`, x.p);
    expect(await 看()).toEqual(前);
  });

  it("T-1646：拒了再申请入组、退回再结清，只有最新那条要办，旧的不冒回来", async () => {
    const x = await 单子({ node: "交付结清", result: "交付结清" });
    const 组员 = await prisma.projectMember.create({ data: { projectId: x.p, userId: 乙.id, inviteStatus: 入组申请状态, createdAt: 刻(50) } });
    const 申 = [await 发(甲, `apply:${x.p}:${乙.id}:1`, 2), await 发(甲, `apply:${x.p}:${乙.id}:2`, 50)];
    const 结 = [await 发(财, `settle-todo:${x.p}:1`, 2), await 发(财, `settle-todo:${x.p}:2`, 50)];
    const 看 = async (u: 人, 们: { id: string }[]) => { 忘掉企业版范围(); const r = await 消息现况们(u, 们, 刻(60)); return 们.map((n) => r[n.id].态); };
    expect(await 看(甲, 申)).toEqual(["已办", "要办"]);
    expect(await 看(财, 结)).toEqual(["已办", "要办"]);
    await prisma.projectMember.update({ where: { id: 组员.id }, data: { inviteStatus: "JOINED" } });
    expect(await 看(甲, 申)).toEqual(["已办", "已办"]);
  });

  it("T-1588：移交等确认那一行，发起人和系统管理员都拿得到，别人拿不到", async () => {
    const x = await 单子();
    const h = await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 甲.id, toUserId: 乙.id, byUserId: 甲.id, status: "待确认", customerIds: JSON.stringify([x.c]) } });
    const 拿 = async (u: 人, 系统管理员 = false) => (await 客户移交两样(x.c, u.id, null, 系统管理员)).移交中?.id ?? null;
    expect([await 拿(甲), await 拿(管, true), await 拿(市)]).toEqual([h.id, h.id, null]);
  });
});
