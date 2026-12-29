/** 「要处理」归谁、什么时候收掉（T-1318）：一张表。规则：列给谁，谁就办得完；办不了的不留；换人后新负责人若收到同一件要办得了。编造数据、固定时刻 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 北京时刻 } from "./helpers/beijing-date";

const T0 = 北京时刻("2001-02-03 10:00").getTime();
const 刻 = (分: number) => new Date(T0 + 分 * 60_000);
type 人 = { id: string; role: string };
let 管: 人, 甲: 人, 乙: 人, 市: 人, 财: 人, 运: 人, 号 = 0;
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
const 附件 = (x: 单, 改: object) => prisma.attachment.create({ data: { projectId: x.p, name: "件.png", mime: "image/png", size: 1, sha256: "x", userId: 甲.id, tag: "", createdAt: 刻(3), ...改 } });

type 事名 = "本人办完" | "别人办完" | "对方撤回" | "转给别人" | "原人停用" | "退回公海" | "进回收站" | "回收站恢复";
/** 格：[原收件人, 换人后新负责人若收到同一件]；没写第二项 = 这一格换人不相干 */
type 格 = ["要办" | "已办" | "只看", ("要办" | "已办" | "只看")?];
type 件 = { 键: string; 收: 人; 新: 人; x: 单; 办?: (谁: 人) => Promise<unknown>; 撤?: () => Promise<unknown>; 换?: () => Promise<unknown>; 再?: () => Promise<string> };
type 行 = { 名: string; 造: () => Promise<件>; 格: Partial<Record<事名, 格>> };

const 表: 行[] = [
  {
    名: "凭证被退回",
    造: async () => {
      const x = await 单子();
      const 款 = await prisma.entProjectPayment.create({ data: { projectId: x.p, paidAt: 刻(0), currency: "CNY", amount: 100, userId: 甲.id, createdAt: 刻(0) } });
      const 退 = (传: number) => 附件(x, { paymentId: 款.id, createdAt: 刻(传), returnedAt: 刻(传 + 1), returnedById: 管.id, returnReason: "看不清" });
      const 证 = await 退(1);
      return { 键: `proof-return:${证.id}`, 收: 甲, 新: 乙, x, 办: (谁) => 附件(x, { paymentId: 款.id, userId: 谁.id }), 撤: () => prisma.entProjectPayment.delete({ where: { id: 款.id } }), 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => `proof-return:${(await 退(5)).id}` };
    },
    格: { 本人办完: ["已办", "已办"], 别人办完: ["已办", "已办"], 对方撤回: ["已办", "已办"], 转给别人: ["已办", "要办"], 退回公海: ["已办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "客户移交待接受",
    造: async () => {
      const x = await 单子({ ownerId: 乙.id });
      const 交 = () => prisma.entHandover.create({ data: { kind: "交接", fromUserId: 乙.id, toUserId: 甲.id, byUserId: 管.id, status: "待确认", customerIds: JSON.stringify([x.c]) } });
      const h = await 交();
      const 写 = (data: object) => prisma.entHandover.update({ where: { id: h.id }, data });
      return { 键: `handover:${h.id}:发起`, 收: 甲, 新: 市, x, 办: (谁) => 写({ status: "已完成", doneById: 谁.id }), 撤: () => 写({ status: "已撤回" }), 换: () => 写({ toUserId: 市.id }), 再: async () => { await 写({ status: "已撤回" }); return `handover:${(await 交()).id}:发起`; } };
    },
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["已办", "要办"] },
  },
  {
    名: "合同请重传",
    造: async () => {
      const x = await 单子();
      return { 键: `contract-reupload:${x.p}:${刻(1).getTime()}`, 收: 甲, 新: 乙, x, 办: (谁) => 附件(x, { tag: "合同", userId: 谁.id }), 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => `contract-reupload:${x.p}:${刻(5).getTime()}` };
    },
    格: { 本人办完: ["已办", "已办"], 别人办完: ["已办", "已办"], 转给别人: ["已办", "要办"], 退回公海: ["已办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "请叫车",
    造: async () => {
      const x = await 单子();
      const s = await prisma.entShipment.create({ data: { projectId: x.p, seq: 1, status: "已放行", method: "叫车", verdict: "同意", verdictAt: 刻(1) } });
      const 写 = (data: object) => prisma.entShipment.update({ where: { id: s.id }, data });
      return { 键: `ship-verdict:${s.id}:${刻(1).getTime()}:岗`, 收: 运, 新: 乙, x, 办: () => 写({ status: "已发货" }), 撤: () => 写({ status: "待放行" }), 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => { await 写({ verdictAt: 刻(5) }); return `ship-verdict:${s.id}:${刻(5).getTime()}:岗`; } };
    },
    // 新负责人不是发运：只看
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["要办", "只看"], 原人停用: ["要办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "市场复核",
    造: async () => {
      const x = await 单子({ phase: "线索", node: "线索验证" });
      await prisma.entLeadVerify.create({ data: { projectId: x.p, pending: "市场复核" } });
      const 写 = (pending: string | null) => prisma.entLeadVerify.update({ where: { projectId: x.p }, data: { pending } });
      return { 键: `verify:${x.p}:市场复核:1`, 收: 市, 新: 乙, x, 办: () => 写(null), 换: () => 改项目(x, { ownerId: 乙.id }) };
    },
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 转给别人: ["要办"], 原人停用: ["要办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "参考底价待填",
    造: async () => {
      const x = await 单子({ phase: "方案", node: "方案敲定" });
      await prisma.entProjectFinance.create({ data: { projectId: x.p } });
      const 写 = (suggestedPrice: number | null) => prisma.entProjectFinance.update({ where: { projectId: x.p }, data: { suggestedPrice } });
      return { 键: `price-need:${x.p}`, 收: 财, 新: 乙, x, 办: () => 写(100), 撤: () => 改项目(x, { result: "丢单" }), 换: () => 改项目(x, { ownerId: 乙.id }) };
    },
    格: { 本人办完: ["已办"], 别人办完: ["已办"], 对方撤回: ["已办"], 转给别人: ["要办"], 原人停用: ["要办"], 退回公海: ["已办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
  },
  {
    名: "开票被退回",
    造: async () => {
      const x = await 单子({ amount: 500, currency: "CNY" });
      await prisma.entProjectFinance.create({ data: { projectId: x.p, invoiceWish: "要票" } });
      const 开 = (status: string, 分: number) => prisma.entInvoiceRequest.create({ data: { projectId: x.p, title: "编造抬头", invoiceKind: "普票", amount: 500, currency: "CNY", byUserId: 甲.id, status, createdAt: 刻(分), handledAt: status === "已退回" ? 刻(分 + 1) : null } });
      const r = await 开("已退回", 0);
      return { 键: `invoice-ask-return:${r.id}`, 收: 甲, 新: 乙, x, 办: () => 开("待开", 3), 撤: () => prisma.entProjectFinance.update({ where: { projectId: x.p }, data: { invoiceWish: "不要票" } }), 换: () => 改项目(x, { ownerId: 乙.id }), 再: async () => `invoice-ask-return:${(await 开("已退回", 5)).id}` };
    },
    格: { 本人办完: ["已办", "已办"], 别人办完: ["已办", "已办"], 对方撤回: ["已办", "已办"], 转给别人: ["已办", "要办"], 退回公海: ["已办"], 进回收站: ["已办"], 回收站恢复: ["要办"] },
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
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.market_review", true);
  for (const k of ["finance-mgmt", "finance-board", "invoice-by-amount", "finance-proof"] as const) await 写能力开关(k, true);
  await setSetting(指定人键, { 财务: [财.id], 生产: [], 发运: [运.id] });
  刷(); await 载入能力开关();
});
afterEach(() => { vi.unstubAllEnvs(); 刷(); });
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

describe("拒绝转来的客户（异议待系统管理员裁定）", () => {
  it("待裁定：管理员要办；裁定、撤回后收掉", async () => {
    const x = await 单子();
    const o = await prisma.entTransferObjection.create({ data: { customerId: x.c, kind: "转移", targetKey: "编造", targetName: "编造公司", objectorUserId: 甲.id, operatorUserId: 乙.id, toOwnerId: 乙.id, reason: "编造", status: "待裁定", expiresAt: 刻(1000) } });
    const n = await 发(管, `objection:${o.id}`);
    expect(await 态(管, n)).toBe("要办");
    for (const status of ["已裁定", "已撤回"]) {
      await prisma.entTransferObjection.update({ where: { id: o.id }, data: { status } });
      expect(await 态(管, n)).toBe("已办");
    }
  });
});
