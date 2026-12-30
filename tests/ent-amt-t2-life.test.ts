/**
 * 金额第二刀补验证二（1214A amtT2）二：有合同、有效发票、已确认回款（含一个凭证附件）的项目，遇到这些事之后金额还在不在、有没有孤儿行、该拦的拦没拦：
 *   换负责人 / 离职交接（发起）/ 软删再恢复 / 彻底删除 / 项目换客户 / 项目合并（有钱的拦）/ 撤回导入（有合同、发票、已确认回款各一个的拦）
 * 每个用例真调对应的服务端函数；数据都是编的，时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/field-perm", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/field-perm")>();
  return { ...m, 字段权限of: async () => (_: string) => "改" };
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { 清孤儿 } from "@/lib/attachments";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 软删一条, 恢复, 彻底删除 } from "@/lib/enterprise/soft-delete";
import { 转项目 } from "@/lib/carry-over-db";
import { 发起交一个项目 } from "@/lib/enterprise/offboard-handover";
import { 项目换客户 } from "@/lib/enterprise/project-move-customer";
import { 执行项目合并 } from "@/lib/enterprise/project-merge";
import { 项目挂件 } from "@/lib/enterprise-import/project-target";
import { 传凭证附件 } from "@/packs/finance/lib/proof-db";
import { 客户页项目列表 } from "@/app/(app)/customers/[id]/project-zone";

const { 读项目详情 } = await import("@/app/(app)/projects/[id]/load");

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const T0 = 1_900_000_000_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let 管: 人, 甲: 人, 乙: 人, 财务: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string, line: string | null = "内贸"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 序 = 0;
/** 带钱的项目：1 份生效合同 1000 + 1 份补充协议 200、2 张有效发票（300 + 200）+ 1 张作废（999）、1 笔已确认回款 500（带 1 个凭证）+ 1 笔没确认 */
async function 造带钱项目(phase = "订单", 客户id?: string) {
  序++;
  const cid = 客户id ?? (await prisma.customer.create({ data: { name: `编造客户${序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 甲.id } })).id;
  const p = await prisma.project.create({ data: { name: `编造订单${序}`, customerId: cid, ownerId: 甲.id, creatorId: 甲.id, bizLine: "内贸", phase, node: phase === "订单" ? "生产备货" : "线索", amount: 100000, currency: "CNY", contractAmount: 1000, contractCurrency: "CNY" } });
  return { id: p.id, customerId: cid };
}
async function 填钱(id: string) {
  await prisma.entProjectContract.createMany({ data: [{ projectId: id, kind: "主合同", amount: 1000, currency: "CNY", status: "生效", createdById: 管.id }, { projectId: id, kind: "补充协议", amount: 200, currency: "CNY", status: "生效", createdById: 管.id }] });
  await prisma.entProjectInvoice.createMany({ data: [
    { projectId: id, amount: 300, currency: "CNY", invoiceDate: new Date(T0), createdById: 财务.id },
    { projectId: id, amount: 200, currency: "CNY", invoiceDate: new Date(T0), createdById: 财务.id },
    { projectId: id, amount: 999, currency: "CNY", invoiceDate: new Date(T0), createdById: 财务.id, voidedAt: new Date(T0), voidedById: 管.id, voidReason: "开错了" },
  ] });
  const 款 = await prisma.entProjectPayment.create({ data: { projectId: id, paidAt: new Date(T0), currency: "CNY", amount: 500, userId: 甲.id } });
  await prisma.entProjectPayment.create({ data: { projectId: id, paidAt: new Date(T0), currency: "CNY", amount: 100, userId: 甲.id } });
  const r = await 以(管, () => 传凭证附件({ ...管 }, { paymentId: 款.id }, { name: "a.png", mime: "image/png", 字节: PNG }));
  if (!r.ok) throw new Error(`造附件失败 ${r.error}`);
  await prisma.entProjectPayment.update({ where: { id: 款.id }, data: { confirmedById: 财务.id, confirmedAt: new Date(T0) } }); // 凭证先传，再确认（确认后凭证就锁住了）
}
/** 这个项目的钱和附件：能数出来的都数；合计按有效的算 */
async function 钱照(id: string) {
  return 看已删(async () => {
    const [合同, 发票, 款, 附] = await Promise.all([
      prisma.entProjectContract.findMany({ where: { projectId: id }, select: { amount: true, status: true } }),
      prisma.entProjectInvoice.findMany({ where: { projectId: id }, select: { amount: true, voidedAt: true } }),
      prisma.entProjectPayment.findMany({ where: { projectId: id }, select: { amount: true, confirmedAt: true } }),
      prisma.attachment.count({ where: { projectId: id, paymentId: { not: null } } }),
    ]);
    return { 合同: 合同.length, 合同合计: 合同.reduce((s, c) => s + c.amount, 0), 有效发票: 发票.filter((i) => !i.voidedAt).length, 发票合计: 发票.filter((i) => !i.voidedAt).reduce((s, i) => s + (i.amount ?? 0), 0), 作废发票: 发票.filter((i) => i.voidedAt).length, 回款: 款.length, 已确认回款: 款.filter((r) => r.confirmedAt).length, 凭证: 附 };
  });
}
const 原样 = { 合同: 2, 合同合计: 1200, 有效发票: 2, 发票合计: 500, 作废发票: 1, 回款: 2, 已确认回款: 1, 凭证: 1 };
const 没了 = { 合同: 0, 合同合计: 0, 有效发票: 0, 发票合计: 0, 作废发票: 0, 回款: 0, 已确认回款: 0, 凭证: 0 };
/** 孤儿行：子表里 projectId 在项目表里找不到（回收站里的项目也算在） */
async function 孤儿数(): Promise<number> {
  return 看已删(async () => {
    const ids = new Set((await prisma.project.findMany({ select: { id: true } })).map((p) => p.id));
    const 子 = [
      ...(await prisma.entProjectContract.findMany({ select: { projectId: true } })),
      ...(await prisma.entProjectInvoice.findMany({ select: { projectId: true } })),
      ...(await prisma.entProjectPayment.findMany({ select: { projectId: true } })),
      ...(await prisma.attachment.findMany({ where: { projectId: { not: null } }, select: { projectId: true } })),
    ];
    return 子.filter((x) => x.projectId && !ids.has(x.projectId)).length;
  });
}
const 详情的钱 = async (u: 人, id: string) => {
  const 详 = await 以(u, () => 读项目详情({ ...u } as never, id));
  if (详.种 !== "有") return null;
  const p = (详.props as { p: { 合同卡?: { 合计: { 币种: string; 数: number }[] }; 凭证卡?: { 发票卡: { 合计: { 币种: string; 数: number }[] }; 回款: { 各笔: Record<string, { 已确认: boolean }> } } } }).p;
  return { 合同: p.合同卡?.合计?.[0]?.数 ?? null, 发票: p.凭证卡?.发票卡.合计[0]?.数 ?? null, 已确认笔数: Object.values(p.凭证卡?.回款.各笔 ?? {}).filter((x) => x.已确认).length };
};

let 项目: { id: string; customerId: string };
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  管 = await 造人("dir", "测试管", "ADMIN", "director", null);
  甲 = await 造人("s1", "测试销售甲", "SALES", "sales");
  乙 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract", "payment-fx"]) await 写能力开关(k, true);
  invalidateSettingsCache();
  项目 = await 造带钱项目();
  await 填钱(项目.id);
  await 以(管, () => 读项目详情({ ...管 } as never, 项目.id)); // 首次打开补卡点字典（写库），先让可写的人打开一次
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("有合同 / 有效发票 / 已确认回款的项目遇到各种事", () => {
  it("起点：数得出来（合同 1200、有效发票 500、1 笔已确认、1 个凭证），详情上三块都对", async () => {
    expect(await 钱照(项目.id)).toEqual(原样);
    expect(await 详情的钱(管, 项目.id)).toEqual({ 合同: 1200, 发票: 500, 已确认笔数: 1 });
  });

  it("换负责人：钱和凭证原样；新负责人能看能传凭证，原负责人不再能传（也不再看到项目钱）", async () => {
    await prisma.$transaction((tx) => 转项目(tx, { id: 项目.id }, 乙.id, 管.id));
    expect(await 钱照(项目.id)).toEqual(原样);
    expect(await 孤儿数()).toBe(0);
    expect(await 详情的钱(管, 项目.id)).toEqual({ 合同: 1200, 发票: 500, 已确认笔数: 1 });
    const 新 = await 以(乙, () => 读项目详情({ ...乙 } as never, 项目.id));
    expect(((新 as unknown as { props: unknown }).props as { p: { 凭证卡?: { 回款: { 能传: boolean } } } }).p.凭证卡?.回款.能传).toBe(true);
    const 旧 = await 以(甲, () => 读项目详情({ ...甲 } as never, 项目.id));
    expect((旧.种 === "有" ? (旧.props as { p: { 凭证卡?: { 回款: { 能传: boolean } } } }).p.凭证卡?.回款.能传 : false) ?? false).toBeFalsy();
  });

  it("离职交接（发起）：钱和凭证原样，没有孤儿行", async () => {
    const r = await 以(管, () => 发起交一个项目({ ...管 }, 甲.id, 项目.id, 乙.id));
    console.log("发起交一个项目 =>", JSON.stringify(r));
    expect(await 钱照(项目.id)).toEqual(原样);
    expect(await 孤儿数()).toBe(0);
  });

  it("进回收站再恢复：进去时钱和凭证原地留着（没孤儿），详情读不到；恢复后原样回来", async () => {
    await 看已删(() => prisma.$transaction((tx) => 软删一条(tx, "Project", 项目.id, new Date(T0))));
    expect(await 钱照(项目.id)).toEqual(原样);
    expect(await 孤儿数()).toBe(0);
    expect((await 以(管, () => 读项目详情({ ...管 } as never, 项目.id))).种).not.toBe("有");
    const r = await 以(管, () => 恢复({ ...管 }, "Project", 项目.id));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await 钱照(项目.id)).toEqual(原样);
    expect(await 详情的钱(管, 项目.id)).toEqual({ 合同: 1200, 发票: 500, 已确认笔数: 1 });
  });

  it("彻底删除：合同 / 发票 / 回款 / 凭证跟着走干净，没有孤儿行（没有已确认回款和有效发票才能删；有已确认回款的拦，见 ent-amt2-proof-group；进了回收站才能彻底删）", async () => {
    await 看已删(() => prisma.$transaction((tx) => 软删一条(tx, "Project", 项目.id, new Date(T0))));
    // 已确认的回款拦彻底删（E-1309 2）：这里测的是删得干净，先把确认清掉
    await prisma.entProjectPayment.updateMany({ where: { projectId: 项目.id }, data: { confirmedAt: null, confirmedById: null } });
    // 开着的发票一样拦（T-1615）：作废了才删得掉
    expect((await 以(管, () => 彻底删除({ ...管 }, "Project", 项目.id))).ok).toBe(false);
    await prisma.entProjectInvoice.updateMany({ where: { projectId: 项目.id, voidedAt: null }, data: { voidedAt: new Date(T0) } });
    const r = await 以(管, () => 彻底删除({ ...管 }, "Project", 项目.id));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    // 凭证附件没有外键：行和文件由附件的「清孤儿」夜间任务清（项目没了、记下来、满一天还不在就删）；清之前读不到（下载鉴权按父记录判，回款没了 = 404）
    expect(await 钱照(项目.id)).toEqual({ ...没了, 凭证: 1 });
    const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "amt-t2-att-"));
    await 清孤儿(prisma, 目录, T0, true);
    expect((await 钱照(项目.id)).凭证).toBe(1);
    await 清孤儿(prisma, 目录, T0 + 86_400_000 + 1, true);
    expect(await 钱照(项目.id)).toEqual(没了);
    expect(await 孤儿数()).toBe(0);
  });

  it("彻底删除只许系统管理员：财务、销售都拒，数据不动", async () => {
    await 看已删(() => prisma.$transaction((tx) => 软删一条(tx, "Project", 项目.id, new Date(T0))));
    for (const u of [财务, 甲]) { const r = await 以(u, () => 彻底删除({ ...u }, "Project", 项目.id)); expect(r.ok).toBe(false); }
    expect(await 钱照(项目.id)).toEqual(原样);
  });

  it("项目换客户：钱和凭证跟着项目走，原样；客户页项目列表上新客户名下读到合同合计", async () => {
    const 新客户 = await prisma.customer.create({ data: { name: "编造客户新", phone: "13911110000", salesOwnerId: 甲.id } });
    const r = await 项目换客户(prisma, 项目.id, 新客户.id, { id: 管.id, name: 管.name, role: 管.role });
    console.log("项目换客户 =>", JSON.stringify(r));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await 钱照(项目.id)).toEqual(原样);
    expect(await 孤儿数()).toBe(0);
    expect((await prisma.project.findUnique({ where: { id: 项目.id }, select: { customerId: true } }))?.customerId).toBe(新客户.id);
    expect(await 详情的钱(管, 项目.id)).toEqual({ 合同: 1200, 发票: 500, 已确认笔数: 1 });
    const 列 = await 以(管, () => 客户页项目列表({ ...管 } as never, 新客户.id));
    const 行 = (列 as unknown as { id: string; contractAmount?: number | null }[]).find((x) => x.id === 项目.id);
    expect(行?.contractAmount).toBe(1200);
  });

  it("项目合并：有合同 / 发票 / 已确认回款的项目不能被并掉，也不能当留下的；拒了之后数据原样", async () => {
    const 带钱线索 = await 造带钱项目("线索", 项目.customerId);
    await 填钱(带钱线索.id);
    const 干净 = await 造带钱项目("线索", 项目.customerId);
    const 人 = { id: 管.id, name: 管.name, role: 管.role };
    const 并掉 = await 执行项目合并(prisma, 干净.id, 带钱线索.id, 人, { 已核未开票: true });
    const 留下 = await 执行项目合并(prisma, 带钱线索.id, 干净.id, 人, { 已核未开票: true });
    console.log("合并 并掉带钱 =>", JSON.stringify(并掉), " 留下带钱 =>", JSON.stringify(留下));
    expect(并掉.ok).toBe(false);
    expect(留下.ok).toBe(false);
    expect(await 钱照(带钱线索.id)).toEqual(原样);
    expect(await 孤儿数()).toBe(0);
  });

  it("撤回导入：项目下有合同 / 有效或作废的发票 / 已确认回款，各自单独就拦（不看开关）", async () => {
    const 只合同 = await 造带钱项目(); const 只发票 = await 造带钱项目(); const 只回款 = await 造带钱项目();
    await prisma.entProjectContract.create({ data: { projectId: 只合同.id, kind: "主合同", amount: 1, currency: "CNY", status: "生效", createdById: 管.id } });
    await prisma.entProjectInvoice.create({ data: { projectId: 只发票.id, amount: 1, currency: "CNY", invoiceDate: new Date(T0), createdById: 财务.id } });
    await prisma.entProjectPayment.create({ data: { projectId: 只回款.id, paidAt: new Date(T0), currency: "CNY", amount: 1, userId: 甲.id, confirmedById: 财务.id, confirmedAt: new Date(T0) } });
    await 写能力开关("multi-contract", false); await 写能力开关("finance-proof", false); invalidateSettingsCache();
    const 话 = async (id: string) => prisma.$transaction((tx) => 项目挂件(tx, id, "批次不存在"));
    expect(await 话(只合同.id)).toBe("项目下录过合同");
    expect(await 话(只发票.id)).toBe("项目下录过发票");
    expect(await 话(只回款.id)).toBe("项目下有财务确认过的回款");
    expect(await 话(项目.id)).not.toBeNull();
    expect(await 钱照(项目.id)).toEqual(原样);
  });
});
