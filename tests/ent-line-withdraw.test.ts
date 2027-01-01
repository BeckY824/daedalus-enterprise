/**
 * P-转-59：条线总管理撤回本线同事发起的客户转让（E-881 二）。
 * 本线可撤 / 别线拒 / 非条线总管理拒 / 理由空拒 / 接手方已有效沟通拒（无效沟通、任务提醒不算）/ 成立后次数和钟还原且 7 天护栏照 M-公海-48 / 通知两人 / 日志。
 * 时钟：固定注入（只伪造 Date），时刻 = 基准 + 偏移，期望值跟着输入算。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  /** 判定里第一次读占位词（只在接手方有沟通记录时才读）返回之后做一件事：造「判定后、进事务前」的竞态 */
  判定后: null as null | (() => Promise<void>),
  钉住次数: 0,
  user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/enterprise/tri-state-db", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/tri-state-db")>();
  return { ...m, 读占位词: async (...a: Parameters<typeof m.读占位词>) => { const r = await m.读占位词(...a); const 做 = mocks.判定后; mocks.判定后 = null; if (做) await 做(); return r; } };
});
vi.mock("@/lib/contract-owner", async (原) => {
  const m = await 原<typeof import("@/lib/contract-owner")>();
  return { ...m, 钉住老签约: async (...a: Parameters<typeof m.钉住老签约>) => { mocks.钉住次数++; return m.钉住老签约(...a); } };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { 注入开关读取, 注入授权读取 } from "@/lib/capability";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 条线撤回转让 } from "@/app/(app)/customers/actions";
import { 接手方在跟进话, 自发起话, 详情页撤回入口 } from "@/lib/enterprise/line-withdraw";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并 } from "@/lib/enterprise/customer-merge";
import { 撤回交接, 待确认的交接 } from "@/app/(app)/customers/handover-actions";

type 人 = { id: string; role: string };
const 基 = Date.now(); // 注入时钟的基准：真实此刻取整到秒，所有时刻 = 基 + 偏移，不写死日历日期
const 起 = new Date(Math.floor(基 / 1000) * 1000);
const 加分 = (分: number) => new Date(起.getTime() + 分 * 60_000);
const 加天 = (天: number) => new Date(起.getTime() + 天 * 86_400_000);
let 总内: 人, 总外: 人, 管内: 人, 甲: 人, 乙: 人, 外销: 人, 号 = 0;

async function 建(email: string, role: string, bizRole: string, line: string | null): Promise<人> {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, role };
}
const 当 = (p: 人) => { mocks.user = { ...mocks.user, id: p.id, role: p.role, name: p.id }; };
/** 客户现归乙，最近一条换负责人是 甲 → 乙（发起人 = 甲，kind assign）；转让时刻 = 起 */
async function 转过(发起: 人 = 甲, 从: 人 = 甲, 到: 人 = 乙) {
  const c = await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1380001${String(号).padStart(4, "0")}`, salesOwnerId: 到.id } });
  await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 发起.id, fromOwnerId: 从.id, toOwnerId: 到.id, kind: "assign", at: 起 } });
  return c;
}
const 归谁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 记沟通 = (customerId: string, ownerId: string, 改: Partial<{ type: string; title: string; content: string; createdAt: Date }> = {}) =>
  prisma.followUp.create({ data: { customerId, ownerId, type: "PHONE", title: "电话", content: "客户确认下周三到店看样品并带技术负责人", createdAt: 加分(10), ...改 } });

beforeEach(async () => {
  await resetDb();
  号 = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(加分(60));
  总内 = await 建("dir-in", "ADMIN", "director", "内贸");
  总外 = await 建("dir-out", "ADMIN", "director", "外贸");
  管内 = await 建("mgr-in", "MANAGER", "sales_mgr", "内贸");
  甲 = await 建("a", "SALES", "sales", "内贸");
  乙 = await 建("b", "SALES", "sales", "内贸");
  外销 = await 建("out", "SALES", "sales", "外贸");
  当(总内);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.rule.org_scope", true);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("条线总管理撤回转让：谁能撤", () => {
  it("本线可撤：负责人还给原负责人，被撤那条换负责人记录删掉", async () => {
    const c = await 转过();
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    expect(await 归谁(c.id)).toBe(甲.id);
    expect(await prisma.customerOwnerLog.count({ where: { customerId: c.id, kind: "assign" } })).toBe(0);
  });
  it("上级代转的：原负责人也收到客户回来了；同事没读的「项目随客户给了」收掉，读过的告诉项目还归 TA（T-1548）", async () => {
    const c = await 转过(管内);
    const 造 = (名: string) => prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 外销.id, creatorId: 外销.id, phase: "线索" } });
    const 读过 = await 造("编造项目一"), 没读 = await 造("编造项目二");
    const 发 = (id: string, readAt: Date | null) => prisma.entNotice.create({ data: { userId: 外销.id, kind: "交接", title: "随客户给了", dedupeKey: `awaiting-carry:${外销.id}:${id}:1`, readAt, createdAt: 加分(1) } });
    await 发(读过.id, 加分(2)); await 发(没读.id, null);
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    expect((await prisma.entNotice.findMany({ where: { userId: 甲.id } })).map((n) => n.link)).toEqual([`/customers/${c.id}`]);
    const 同 = await prisma.entNotice.findMany({ where: { userId: 外销.id } });
    expect(同.some((n) => n.dedupeKey.includes(没读.id))).toBe(false);
    expect(同.filter((n) => n.title === "转让撤销了，项目「编造项目一」仍归你负责")).toHaveLength(1);
  });
  it("同事的项目被接手方又给了第三人：撤回后没读的那条留着；一次 12 个（键截断）没读的照收、读过的照告诉（T-1548）", async () => {
    const c = await 转过(管内);
    const 造 = (ownerId: string, n: number) => prisma.project.create({ data: { name: `编造项目${n}`, customerId: c.id, ownerId, creatorId: 外销.id, phase: "线索" } });
    const 发 = (ids: string[], readAt: Date | null) => prisma.entNotice.create({ data: { userId: 外销.id, kind: "交接", title: "随客户给了", dedupeKey: `awaiting-carry:${外销.id}:${[...ids].sort().join(",").slice(0, 300)}:1`, readAt, createdAt: 加分(1) } });
    const 走了 = await 造(管内.id, 0);
    const 留 = await 发([走了.id], null);
    const 甲批: string[] = [], 乙批: string[] = [];
    for (let i = 1; i <= 12; i++) { 甲批.push((await 造(外销.id, i)).id); 乙批.push((await 造(外销.id, i + 20)).id); }
    const 收掉 = await 发(甲批, null); const 读过 = await 发(乙批, 加分(2));
    expect(读过.dedupeKey.split(":")[2]).toHaveLength(300);
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    const 同 = await prisma.entNotice.findMany({ where: { userId: 外销.id } });
    expect(同.map((n) => n.id)).toContain(留.id);
    expect(同.map((n) => n.id)).not.toContain(收掉.id);
    expect(同.filter((n) => n.dedupeKey === `carry-undone:${读过.id}`)).toHaveLength(1);
  });
  it("发起的就是原负责人：只收一条（T-1548）", async () => {
    const c = await 转过();
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    expect(await prisma.entNotice.count({ where: { userId: 甲.id } })).toBe(1);
  });
  it("撤回即未发生：负责人变更记录里不留 原负责人→接收人，不另记一条；操作日志带理由、发起人、接手方", async () => {
    const c = await 转过();
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    const 记录 = await prisma.customerOwnerLog.findMany({ where: { customerId: c.id } });
    expect(记录.filter((r) => r.fromOwnerId === 甲.id && r.toOwnerId === 乙.id)).toEqual([]);
    expect(记录.filter((r) => r.toOwnerId === 甲.id)).toEqual([]);
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "Customer", entityId: c.id } });
    expect(日志).toHaveLength(1);
    expect(JSON.parse(日志[0].detail ?? "{}")).toMatchObject({ 理由: "转错人了", 发起人: 甲.id, 接手方: 乙.id });
  });
  it("别线条线总管理拒：不动", async () => {
    const c = await 转过();
    当(总外);
    expect(await 条线撤回转让(c.id, "试试")).toMatchObject({ ok: false, error: expect.stringContaining("本线") });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("非条线总管理拒（销售管理、发起人自己走这个入口、销售）", async () => {
    const c = await 转过();
    for (const p of [管内, 甲, 乙]) {
      当(p);
      expect(await 条线撤回转让(c.id, "试试")).toMatchObject({ ok: false, error: expect.stringContaining("只有条线总管理") });
    }
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("发起人是别线的同事：本线总管理也不能撤", async () => {
    const c = await 转过(外销, 外销, 乙);
    expect(await 条线撤回转让(c.id, "试试")).toMatchObject({ ok: false });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("理由空 / 全空白拒", async () => {
    const c = await 转过();
    for (const 理由 of ["", "   ", "\n\t"]) expect(await 条线撤回转让(c.id, 理由)).toEqual({ ok: false, error: "撤回要写理由" });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("负责人之后又变过拒", async () => {
    const c = await 转过();
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 甲.id } });
    expect(await 条线撤回转让(c.id, "x")).toMatchObject({ ok: false, error: expect.stringContaining("又变过") });
    // 最近一条不是转让（如出公海领取）也拒
    const d = await 转过();
    await prisma.customerOwnerLog.create({ data: { customerId: d.id, userId: 乙.id, fromOwnerId: 乙.id, toOwnerId: 乙.id, kind: "claim", at: 加分(5) } });
    expect(await 条线撤回转让(d.id, "x")).toMatchObject({ ok: false });
  });
});

describe("接手方已记有效沟通不许撤", () => {
  it("接手方转让后记了有效沟通：拒，提示可反向再转", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id);
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: false, error: 接手方在跟进话 });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("无效沟通（太短、占位词）不算：能撤", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id, { content: "跟进" });
    await 记沟通(c.id, 乙.id, { content: "1" });
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
  });
  it("任务、提醒不算沟通：能撤", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id, { type: "TASK" });
    await 记沟通(c.id, 乙.id, { type: "REMIND" });
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
  });
  it("转让之前记的、别人记的有效沟通不算：能撤", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id, { createdAt: new Date(起.getTime() - 60_000) });
    await 记沟通(c.id, 甲.id);
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
  });
  it("接手方的有效沟通被删了（软删）：不算，能撤", async () => {
    const c = await 转过();
    const f = await 记沟通(c.id, 乙.id);
    await prisma.followUp.update({ where: { id: f.id }, data: { deletedAt: 加分(20) } });
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
  });
});

describe("留痕、通知、三态还原", () => {
  it("操作日志带理由和操作人身份；通知发起人和接手方（带理由），不通知操作人自己", async () => {
    const c = await 转过();
    expect(await 条线撤回转让(c.id, "客户其实归外贸")).toEqual({ ok: true });
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Customer", entityId: c.id }, orderBy: { at: "desc" } });
    expect(日志.summary).toContain("客户其实归外贸");
    expect(JSON.parse(日志.detail ?? "{}")).toMatchObject({ 条线总管理撤回: true, 操作人身份: "条线总管理", 理由: "客户其实归外贸", 发起人: 甲.id, 接手方: 乙.id });
    await 等通知推完();
    for (const u of [甲, 乙]) {
      const n = await prisma.entNotice.findMany({ where: { userId: u.id } });
      expect(n).toHaveLength(1);
      expect(n[0].body).toContain("客户其实归外贸");
      expect(n[0].title).toContain((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).name);
    }
    expect(await prisma.entNotice.count({ where: { userId: 总内.id } })).toBe(0);
  });
  it("三态开着：撤回记一行撤销转让（钟还原）；同一对 7 天内「转—撤—转」第二次撤回记「计次」，隔过 7 天又照还原", async () => {
    await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } });
    const vias = async (id: string) => (await prisma.entCustomerStateLog.findMany({ where: { customerId: id, via: { startsWith: "撤销转让" } }, orderBy: { at: "asc" } })).map((x) => x.via);
    const 再转 = async (id: string, 天: number) => {
      await prisma.customer.update({ where: { id }, data: { salesOwnerId: 乙.id } });
      await prisma.customerOwnerLog.create({ data: { customerId: id, userId: 甲.id, fromOwnerId: 甲.id, toOwnerId: 乙.id, kind: "assign", at: 加天(天) } });
    };
    const c = await 转过();
    expect(await 条线撤回转让(c.id, "第一次")).toEqual({ ok: true });
    expect(await vias(c.id)).toEqual(["撤销转让"]);
    await 再转(c.id, 1);
    vi.setSystemTime(加天(3));
    expect(await 条线撤回转让(c.id, "第二次")).toEqual({ ok: true });
    expect(await vias(c.id)).toEqual(["撤销转让", "撤销转让·计次"]);
    // 距上一次撤销已过 7 天（按 7×24 小时滚动算）：又照还原
    await 再转(c.id, 11);
    vi.setSystemTime(加天(12));
    expect(await 条线撤回转让(c.id, "第三次")).toEqual({ ok: true });
    expect(await vias(c.id)).toEqual(["撤销转让", "撤销转让·计次", "撤销转让"]);
  });
});

describe("带走项还原（M-公海-48 撤销 = 没发生过）", () => {
  it("撤回后随客户转走的计划、待办、项目回到原负责人；转让之前就在接手方名下的不动", async () => {
    const c = await 转过();
    const 名 = (await prisma.user.findUniqueOrThrow({ where: { id: 甲.id } })).name;
    const 带计划 = await prisma.followPlan.create({ data: { customerId: c.id, ownerId: 乙.id, subject: "带来的计划", plannedAt: 加天(2), carriedFrom: 名, createdAt: 起, updatedAt: 起 } });
    const 带待办 = await prisma.task.create({ data: { customerId: c.id, ownerId: 乙.id, title: "带来的待办", carriedFrom: 名, createdAt: 起, updatedAt: 起 } });
    const 本来的待办 = await prisma.task.create({ data: { customerId: c.id, ownerId: 乙.id, title: "乙自己的", createdAt: new Date(起.getTime() - 86_400_000), updatedAt: new Date(起.getTime() - 86_400_000) } });
    const 早先带来的 = await prisma.task.create({ data: { customerId: c.id, ownerId: 乙.id, title: "更早转来的", carriedFrom: 名, createdAt: new Date(起.getTime() - 10 * 86_400_000), updatedAt: new Date(起.getTime() - 10 * 86_400_000) } });
    const 带项目 = await prisma.project.create({ data: { customerId: c.id, ownerId: 乙.id, creatorId: 甲.id, name: "随转项目" } });
    await prisma.projectNodeLog.create({ data: { projectId: 带项目.id, kind: "transfer", userId: 甲.id, fromOwnerId: 甲.id, toOwnerId: 乙.id, at: 加分(0), toPhase: "x", toNode: "x" } });
    const 本来的项目 = await prisma.project.create({ data: { customerId: c.id, ownerId: 乙.id, creatorId: 乙.id, name: "乙本来的项目" } });
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: 带计划.id } })).ownerId).toBe(甲.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 带待办.id } })).ownerId).toBe(甲.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 带待办.id } })).carriedFrom).toBeNull();
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 带项目.id } })).ownerId).toBe(甲.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 本来的待办.id } })).ownerId).toBe(乙.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 早先带来的.id } })).ownerId).toBe(乙.id);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 本来的项目.id } })).ownerId).toBe(乙.id);
  });
  it("只作废这一次转让的异议：同一个人之前转给同一位的那次，异议不动（T-0767）", async () => {
    const c = await 转过();
    const 这次 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: c.id } });
    const 建异议 = (ownerLogId: string) => prisma.entTransferObjection.create({ data: { ownerLogId, customerId: c.id, kind: "客户", targetKey: "customer", targetName: "客户", objectorUserId: 甲.id, operatorUserId: 甲.id, toOwnerId: 乙.id, expiresAt: 加天(30) } });
    const [早, 今] = [await 建异议("早先那次转让"), await 建异议(这次.id)];
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    const 态 = async (id: string) => (await prisma.entTransferObjection.findUniqueOrThrow({ where: { id } })).status;
    expect([await 态(早.id), await 态(今.id)]).toEqual(["可提", "已撤销"]);
  });
  it("一起转走的项目之后换到了别的客户：项目没跟着还，它的异议不作废；还在这位客户名下的照作废（T-0775）", async () => {
    const [c, 别家] = [await 转过(), await prisma.customer.create({ data: { name: `客户${++号}`, phone: "", salesOwnerId: 乙.id } })];
    const 这次 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: c.id } });
    const 建 = async (项目在: string, 异议在: string) => {
      const p = await prisma.project.create({ data: { name: `项目${++号}`, customerId: 项目在, ownerId: 乙.id, creatorId: 甲.id } });
      return (await prisma.entTransferObjection.create({ data: { ownerLogId: 这次.id, customerId: 异议在, projectId: p.id, kind: "项目", targetKey: p.id, targetName: p.name, objectorUserId: 外销.id, operatorUserId: 甲.id, toOwnerId: 乙.id, expiresAt: 加天(30) } })).id;
    };
    // 异议还留在原客户 = T-0767 上线前换的客户，异议当时没跟着走
    const 们 = { 换走了: await 建(别家.id, 别家.id), 换走了异议没跟: await 建(别家.id, c.id), 没换: await 建(c.id, c.id) };
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    const 态 = async (id: string) => (await prisma.entTransferObjection.findUniqueOrThrow({ where: { id } })).status;
    expect({ 换走了: await 态(们.换走了), 换走了异议没跟: await 态(们.换走了异议没跟), 没换: await 态(们.没换) }).toEqual({ 换走了: "可提", 换走了异议没跟: "可提", 没换: "已撤销" });
  });
  it("转过来的客户又并进了别家，再撤这次转让：异议还记在被并那家，照样作废（T-0775）", async () => {
    const c = await 转过();
    const 这次 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: c.id } });
    const p = await prisma.project.create({ data: { name: `项目${++号}`, customerId: c.id, ownerId: 乙.id, creatorId: 甲.id } });
    const 建 = async (projectId: string | null) => (await prisma.entTransferObjection.create({ data: { ownerLogId: 这次.id, customerId: c.id, projectId, kind: projectId ? "项目" : "客户", targetKey: projectId ?? "customer", targetName: "对象", objectorUserId: 甲.id, operatorUserId: 甲.id, toOwnerId: 乙.id, expiresAt: 加天(30) } })).id;
    const 们 = [await 建(null), await 建(p.id)];
    const 留下 = await prisma.customer.create({ data: { name: `客户${++号}`, phone: "", salesOwnerId: 乙.id } });
    expect(await 执行合并(prisma, 留下.id, c.id, { ...乙, name: "乙" }, { 已核对: true })).toMatchObject({ ok: true });
    expect(await 条线撤回转让(留下.id, "转错人了")).toEqual({ ok: true });
    for (const id of 们) expect((await prisma.entTransferObjection.findUniqueOrThrow({ where: { id } })).status).toBe("已撤销");
  });
  it("接手方之后把带来的待办转给了别人：不还", async () => {
    const c = await 转过();
    const 名 = (await prisma.user.findUniqueOrThrow({ where: { id: 甲.id } })).name;
    const t = await prisma.task.create({ data: { customerId: c.id, ownerId: 管内.id, title: "转给了管理", carriedFrom: 名, createdAt: 起, updatedAt: 起 } });
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).ownerId).toBe(管内.id);
  });
});

describe("待生效的转让交接：条线总管理可撤本线的", () => {
  const 建交接 = async (发起: 人, 从: 人, 到: 人) => {
    const c = await prisma.customer.create({ data: { name: `交接客户${++号}`, phone: `1390001${String(号).padStart(4, "0")}`, salesOwnerId: 从.id } });
    const h = await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 从.id, toUserId: 到.id, byUserId: 发起.id, customerIds: JSON.stringify([c.id]), counts: JSON.stringify({ 客户: 1 }), status: "待确认" } });
    return { c, h };
  };
  it("本线：理由必填，成立后状态已撤回、留痕带理由、发起人和接手方收通知", async () => {
    const { c, h } = await 建交接(甲, 甲, 乙);
    expect(await 撤回交接(h.id, "  ")).toEqual({ ok: false, error: "撤回要写理由" });
    expect(await 撤回交接(h.id, "转错人了")).toMatchObject({ ok: true });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("已撤回");
    expect(await 归谁(c.id)).toBe(甲.id);
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { summary: { contains: "撤回" }, detail: { contains: "条线总管理撤回" } } });
    expect(JSON.parse(日志.detail ?? "{}")).toMatchObject({ 理由: "转错人了", 操作人身份: "条线总管理" });
    await 等通知推完();
    for (const u of [甲, 乙]) expect((await prisma.entNotice.findMany({ where: { userId: u.id } })).some((n) => n.body?.includes("转错人了"))).toBe(true);
  });
  it("别线、非条线总管理拒", async () => {
    const { h } = await 建交接(甲, 甲, 乙);
    当(总外);
    expect(await 撤回交接(h.id, "试试")).toMatchObject({ ok: false });
    当(管内);
    expect(await 撤回交接(h.id, "试试")).toMatchObject({ ok: false });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
  });
});

describe("客户详情页「变更记录」撤回入口（P-转-59 三）：谁看得到、不可撤说原因", () => {
  it("本线条线总管理：可撤；销售管理、销售、发起人、接手方：没有入口（null）", async () => {
    const c = await 转过();
    当(总内);
    expect(await 详情页撤回入口(总内, c.id, "assign")).toEqual({ 可撤: true });
    for (const 他 of [管内, 甲, 乙, 外销]) {
      当(他);
      expect(await 详情页撤回入口(他, c.id, "assign"), 他.id).toBeNull();
    }
  });
  it("别线条线总管理看到的是原因（不是本线同事发起的），不给撤回", async () => {
    const c = await 转过();
    当(总外);
    expect(await 详情页撤回入口(总外, c.id, "assign")).toEqual({ 可撤: false, 原因: "这次转让不是本线同事发起的，不能撤回" });
  });
  it("接手方已在跟进：不可撤，原因是「接手方已在跟进，不能撤回，可反向再转」", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id);
    当(总内);
    expect(await 详情页撤回入口(总内, c.id, "assign")).toEqual({ 可撤: false, 原因: 接手方在跟进话 });
  });
  it("customer-pool 能力关：连条线总管理也不摆入口（与动作 条线撤回转让 同一判断）", async () => {
    const c = await 转过();
    当(总内);
    const 还原 = 注入开关读取((k) => (k === "customer-pool" ? false : undefined));
    const 还原授权 = 注入授权读取(() => ({ 状态: "读不了", 原因: "x" }));
    try {
      expect(await 详情页撤回入口(总内, c.id, "assign")).toBeNull();
    } finally { 还原(); 还原授权(); }
    expect(await 详情页撤回入口(总内, c.id, "assign")).toEqual({ 可撤: true });
  });
  it("最近一次不是转让（别的种类）：不摆入口", async () => {
    const c = await 转过();
    当(总内);
    expect(await 详情页撤回入口(总内, c.id, "claim")).toBeNull();
    expect(await 详情页撤回入口(总内, c.id, undefined)).toBeNull();
  });
});

describe("审后修：进事务再核一遍", () => {
  afterEach(() => { mocks.判定后 = null; });
  it("判定后发起人自撤又重转同一对：记录已不是判定时那条，不撤、新转让记录还在", async () => {
    const c = await 转过();
    const 旧 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: c.id } });
    await 记沟通(c.id, 乙.id, { content: "跟进" }); // 无效沟通：让判定走到读占位词那一步，好在它之后插一刀
    mocks.判定后 = async () => {
      await prisma.customerOwnerLog.delete({ where: { id: 旧.id } });
      await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 甲.id, fromOwnerId: 甲.id, toOwnerId: 乙.id, kind: "assign", at: 加分(30) } });
    };
    expect(await 条线撤回转让(c.id, "x")).toMatchObject({ ok: false, error: expect.stringContaining("又被改过") });
    expect(await 归谁(c.id)).toBe(乙.id);
    expect(await prisma.customerOwnerLog.count({ where: { customerId: c.id, kind: "assign" } })).toBe(1);
  });
  it("判定后接手方刚记了有效沟通：事务里复查拦下，说接手方在跟进", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id, { content: "跟进" });
    mocks.判定后 = async () => { await 记沟通(c.id, 乙.id); };
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: false, error: 接手方在跟进话 });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
});

describe("审后修：条线总管理本人发起的转让不走这个入口", () => {
  it("本人发起：拒并提示请用撤销；详情页不摆入口；同线别的总管理（没有）不受影响", async () => {
    const c = await 转过(总内, 甲, 乙);
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: false, error: 自发起话 });
    expect(await 归谁(c.id)).toBe(乙.id);
    expect(await 详情页撤回入口(总内, c.id, "assign")).toBeNull();
  });
  it("待生效交接：本人发起的不进「本线待生效」补充列表（发起人那条路自己撤）；本线同事发起的出现且不被别线新单挤掉（取数按本线成员过滤）", async () => {
    const 建 = async (发起: 人, 从: 人, 到: 人, 分: number) => {
      const c = await prisma.customer.create({ data: { name: `待生效${++号}`, phone: `1370001${String(号).padStart(4, "0")}`, salesOwnerId: 从.id } });
      return prisma.entHandover.create({ data: { kind: "转让", fromUserId: 从.id, toUserId: 到.id, byUserId: 发起.id, customerIds: JSON.stringify([c.id]), counts: JSON.stringify({ 客户: 1 }), status: "待确认", createdAt: 加分(分) } });
    };
    const 本线 = await 建(甲, 甲, 乙, 1);
    for (let i = 0; i < 55; i++) await 建(外销, 外销, 乙, 2 + i);
    当(总内);
    const r = await 待确认的交接();
    const 行 = [...r.等我确认, ...r.我发起的].find((x) => x.id === 本线.id);
    expect(行?.我能撤回).toBe(true);
    expect(行?.要理由).toBe(true);
  });
  it("勾了两边都做的人发起的：条线总管理列表里不出现，不给点了必拒的撤回（T-1755 审）", async () => {
    await prisma.entMember.update({ where: { userId: 外销.id }, data: { line: null, bothLines: true } });
    const c = await prisma.customer.create({ data: { name: `两边交接${++号}`, phone: `1380001${String(号).padStart(4, "0")}`, salesOwnerId: 外销.id } });
    const 单 = await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 外销.id, toUserId: 乙.id, byUserId: 外销.id, customerIds: JSON.stringify([c.id]), counts: JSON.stringify({ 客户: 1 }), status: "待确认", createdAt: 加分(1) } });
    当(总内);
    const r = await 待确认的交接();
    expect([...r.等我确认, ...r.我发起的].some((x) => x.id === 单.id)).toBe(false);
  });
  it("停用发起人发起的待生效交接：本线条线总管理列表里出现、能撤；别线停用发起人的不出现、撤回拒；本人发起照旧排除", async () => {
    const 建 = async (发起: 人) => {
      const c = await prisma.customer.create({ data: { name: `停用交接${++号}`, phone: `1360001${String(号).padStart(4, "0")}`, salesOwnerId: 发起.id } });
      return prisma.entHandover.create({ data: { kind: "转让", fromUserId: 发起.id, toUserId: 乙.id, byUserId: 发起.id, customerIds: JSON.stringify([c.id]), counts: JSON.stringify({ 客户: 1 }), status: "待确认" } });
    };
    const 本线 = await 建(甲);
    const 别线 = await 建(外销);
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
    await prisma.user.update({ where: { id: 外销.id }, data: { active: false } });
    当(总内);
    const r = await 待确认的交接();
    const 全 = [...r.等我确认, ...r.我发起的];
    expect(全.find((x) => x.id === 本线.id)?.我能撤回).toBe(true);
    expect(全.some((x) => x.id === 别线.id)).toBe(false);
    expect(await 撤回交接(别线.id, "试试")).toMatchObject({ ok: false });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: 别线.id } })).status).toBe("待确认");
    expect(await 撤回交接(本线.id, "停用人发的")).toMatchObject({ ok: true });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: 本线.id } })).status).toBe("已撤回");
  });
});

describe("审后修：停用的人、带走项目窗口边界", () => {
  it("发起人已停用：照样能撤", async () => {
    // 发起人 甲 停用，原负责人 管内 在职
    const d = await 转过(甲, 管内, 乙);
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
    expect(await 条线撤回转让(d.id, "x")).toEqual({ ok: true });
    expect(await 归谁(d.id)).toBe(管内.id);
  });
  it("原负责人已停用：拒，不动", async () => {
    const c = await 转过();
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
    expect(await 条线撤回转让(c.id, "x")).toMatchObject({ ok: false, error: expect.stringContaining("已停用") });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("带走项目窗口：转让痕早于转让时刻 121 秒的不还，早 119 秒的还", async () => {
    const c = await 转过();
    const 建项目 = async (名: string, 偏移秒: number) => {
      const p = await prisma.project.create({ data: { customerId: c.id, ownerId: 乙.id, creatorId: 甲.id, name: 名 } });
      await prisma.projectNodeLog.create({ data: { projectId: p.id, kind: "transfer", userId: 甲.id, fromOwnerId: 甲.id, toOwnerId: 乙.id, at: new Date(起.getTime() + 偏移秒 * 1000), toPhase: "x", toNode: "x" } });
      return p;
    };
    const 远 = await 建项目("早121秒", -121);
    const 近 = await 建项目("早119秒", -119);
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 远.id } })).ownerId).toBe(乙.id);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 近.id } })).ownerId).toBe(甲.id);
  });
});

describe("审后修（六）", () => {
  afterEach(() => { mocks.判定后 = null; });
  it("市场转客户的转让（原负责人是市场、接手方是销售）：拒，说请反向再转；详情页入口显示同一原因；客户不动", async () => {
    const 市 = await 建("mkt", "MANAGER", "marketing_mgr", "内贸");
    const c = await 转过(甲, 市, 乙);
    expect(await 条线撤回转让(c.id, "x")).toMatchObject({ ok: false, error: expect.stringContaining("请反向再转") });
    expect(await 归谁(c.id)).toBe(乙.id);
    expect(await 详情页撤回入口(总内, c.id, "assign", 加分(60))).toEqual({ 可撤: false, 原因: expect.stringContaining("请反向再转") });
  });
  it("原负责人是「无负责人占位」账号：不算同事发起的转让，拒；入口显示原因", async () => {
    const 占 = await prisma.user.create({ data: { email: "no-owner@placeholder.local", name: "占位", title: "", role: "SALES", password: "x" } });
    const c = await 转过(甲, { id: 占.id, role: "SALES" }, 乙);
    expect(await 条线撤回转让(c.id, "x")).toMatchObject({ ok: false, error: expect.stringContaining("不是同事发起的转让") });
    expect(await 归谁(c.id)).toBe(乙.id);
    expect(await 详情页撤回入口(总内, c.id, "assign", 加分(60))).toEqual({ 可撤: false, 原因: expect.stringContaining("不是同事发起的转让") });
  });
  it("进事务前钉住老签约（同 撤销改负责人）", async () => {
    const c = await 转过();
    mocks.钉住次数 = 0;
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
    expect(mocks.钉住次数).toBeGreaterThanOrEqual(1);
  });
  it("判定后原负责人被停用：事务里复查拦下，客户不动", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id, { content: "跟进" });
    mocks.判定后 = async () => { await prisma.user.update({ where: { id: 甲.id }, data: { active: false } }); };
    expect(await 条线撤回转让(c.id, "x")).toMatchObject({ ok: false, error: expect.stringContaining("已停用") });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("窗口内别人另做的项目转让（操作人不是发起人）不还；发起人做的还", async () => {
    const c = await 转过();
    const 建项目 = async (名: string, 操作人: 人) => {
      const p = await prisma.project.create({ data: { customerId: c.id, ownerId: 乙.id, creatorId: 甲.id, name: 名 } });
      await prisma.projectNodeLog.create({ data: { projectId: p.id, kind: "transfer", userId: 操作人.id, fromOwnerId: 甲.id, toOwnerId: 乙.id, at: 起, toPhase: "x", toNode: "x" } });
      return p;
    };
    const 他做 = await 建项目("别人转的", 管内);
    const 她做 = await 建项目("发起人转的", 甲);
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 他做.id } })).ownerId).toBe(乙.id);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 她做.id } })).ownerId).toBe(甲.id);
  });
});
