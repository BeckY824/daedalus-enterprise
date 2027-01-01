/**
 * 客户详情「历史变更」弹窗取数（customers/[id]/history-actions.ts、history-data.ts），真库、真组织架构：
 *   - 看不到的项目：名字、变更都不进服务端回包（不只是界面藏），只回个数；直接点名要也回「不存在或无权查看」；看不到的客户整个不给
 *   - 客户块：同号再次录入挂在看不到的项目上的不出；状态没变（自动、同一状态、没理由）的不记，同一状态但有理由的（继续持有这类）照记
 *   - 系统批量修正同一天同一批折一行；30 条一页往下翻不重不漏，翻完的条数和入口小方框上的数对得上
 *   - 三态关着不数、不出状态那一类
 *   - 号码（审查后补）：销售教练、字段权限把电话设成「藏」的角色，回包 JSON 里搜不到明文号码；看得到电话的人原样
 *   - 状态「没变不记」在取数时筛、不够一页接着往前取：一页满 30 或到底，空页不出「更早的」；只有全角空格 / Tab 的理由两边都算没写
 *   - 看不到的项目只数同事在推的（结束了的不数）
 * 用拷出来的一份库、显式单连接，不碰共用的测试库（同 ent-customer-follow-feed-scope.test.ts）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-history-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 读客户历史, 读项目历史, 读项目历史们 } from "@/app/(app)/customers/[id]/history-actions";
import { 历史变更摘要, 客户页可看项目, 状态记不记 } from "@/app/(app)/customers/[id]/history-data";
import type { 历史行, 历史游标 } from "@/app/(app)/customers/[id]/history-types";

const 销售A = "hist_a", 销售B = "hist_b", 老板 = "hist_boss", 教练 = "hist_coach", 总管 = "hist_dir";
let 甲: string, A的项目: string, B的项目: string, 丙: string, 丙的项目: string, 丁: string;
const 天 = (d: number, h = 2, m = 0) => new Date(Date.UTC(2026, 10, d, h, m));
const 以 = <T,>(id: string, role: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, role }; return 以谁的身份(id, fn); };
const A做 = <T,>(fn: () => Promise<T>) => 以(销售A, "SALES", fn);
const 老板做 = <T,>(fn: () => Promise<T>) => 以(老板, "ADMIN", fn);
const 事件们 = (行们: 历史行[]) => 行们.flatMap((r) => (r.种 === "事件" ? [r.事件] : r.事件们));
async function 三态(开: boolean) {
  await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开 } });
  invalidateSettingsCache();
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntCustomerStateLog", "EntCustomerClock", "CustomerOwnerLog", "EntLeadVerifyLog", "EntBlockerLog", "EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [销售A, 销售B]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  for (const id of [教练, 总管]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [{ userId: 销售A }, { userId: 销售B }, { userId: 老板, bizRole: "director" }, { userId: 教练, bizRole: "coach" }, { userId: 总管, bizRole: "director" }] });
  甲 = (await raw.customer.create({ data: { name: "QA-甲", phone: "13800002401", salesOwnerId: 销售A, createdAt: 天(1) } })).id;
  await raw.customer.create({ data: { name: "QA-乙", phone: "13800002402", salesOwnerId: 销售B } });
  A的项目 = (await raw.project.create({ data: { name: "QA-A的项目", customerId: 甲, ownerId: 销售A, creatorId: 销售A, createdAt: 天(2) } })).id;
  B的项目 = (await raw.project.create({ data: { name: "QA-B私密项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B, createdAt: 天(2) } })).id;
  await raw.projectNodeLog.createMany({ data: [
    { projectId: A的项目, userId: 销售A, at: 天(3), fromPhase: "线索", fromNode: "潜客培育", toPhase: "商机", toNode: "方案报价", reason: "A推进" },
    { projectId: B的项目, userId: 销售B, at: 天(3), fromPhase: "线索", fromNode: "潜客培育", toPhase: "商机", toNode: "方案报价", reason: "B私密理由" },
  ] });
  // 客户块：换负责人 1 条
  await raw.customerOwnerLog.create({ data: { customerId: 甲, userId: 老板, at: 天(4), fromOwnerId: 销售B, toOwnerId: 销售A, kind: "assign" } });
  // 状态：真变了 1 条、同一状态没理由的自动重算（不记）1 条、同一状态有理由（继续持有）1 条
  await raw.entCustomerStateLog.createMany({ data: [
    { customerId: 甲, fromState: "活跃", toState: "沉睡", via: "自动", at: 天(5) },
    { customerId: 甲, fromState: "沉睡", toState: "沉睡", via: "自动", reason: null, at: 天(5, 3) },
    { customerId: 甲, fromState: "沉睡", toState: "沉睡", via: "手动", reason: "继续持有", userId: 销售A, at: 天(5, 4) },
    // 理由只有全角空格、Tab 换行：JS 和 SQL 都算没写（不记），摘要的数和翻出来的对得上
    { customerId: 甲, fromState: "沉睡", toState: "沉睡", via: "自动", reason: "\u3000", at: 天(5, 5) },
    { customerId: 甲, fromState: "沉睡", toState: "沉睡", via: "自动", reason: " \t\n", at: 天(5, 6) },
  ] });
  // 系统批量修正：同一天同一批 3 条 + 另一天同一批 1 条；人改的 32 条（凑够翻页）
  await raw.auditLog.createMany({ data: [
    ...[0, 1, 2].map((i) => ({ userId: "u", userName: "管理员", action: "update", entity: "Customer", entityId: 甲, at: 天(6, 2, i), summary: `[补写客户资料 NO.${100 + i}] 补第 ${i} 项` })),
    { userId: "u", userName: "管理员", action: "update", entity: "Customer", entityId: 甲, at: 天(7), summary: "[补写客户资料 NO.200] 补另一天" },
    ...Array.from({ length: 32 }, (_, i) => ({ userId: 销售A, userName: 销售A, action: "update", entity: "Customer", entityId: 甲, at: 天(10, 1, i), summary: `修改客户「QA-甲」：备注${i}`, detail: JSON.stringify([{ 字段: "备注", 原值: `旧${i}`, 新值: `新${i}` }]) })),
  ] });
  // 同号再次录入：一条挂客户、一条挂 B 的项目（A 看不到）
  const 同号 = async (projectId: string | null, at: Date, 记: string) => {
    const f = await raw.followUp.create({ data: { type: "OTHER", title: "同号再次录入", content: 记, customerId: 甲, ownerId: 销售A, occurredAt: at, createdAt: at } });
    if (projectId) await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "同号再次录入" } });
  };
  await 同号(null, 天(8), "挂客户的同号");
  await 同号(B的项目, 天(9), "挂B项目的同号");

  // 丙：号码打码用。资料修改改电话、备注里写了号码、联系电话是座机、批量说明里带号码；项目理由、验证说明里带号码；同号录入的内容里带号码。
  // 另有 B 的一个在推项目（看不到、数进「看不到」）和一个结束了的（不数）
  丙 = (await raw.customer.create({ data: { name: "QA-丙", phone: "13800009990", salesOwnerId: 销售A, createdAt: 天(1) } })).id;
  丙的项目 = (await raw.project.create({ data: { name: "QA-丙的项目", customerId: 丙, ownerId: 销售A, creatorId: 销售A, createdAt: 天(2) } })).id;
  await raw.project.create({ data: { name: "QA-丙B在推", customerId: 丙, ownerId: 销售B, creatorId: 销售B } });
  await raw.project.create({ data: { name: "QA-丙B丢单", customerId: 丙, ownerId: 销售B, creatorId: 销售B, phase: "商机", node: "方案报价", result: "丢单" } });
  await raw.auditLog.createMany({ data: [
    { userId: 销售A, userName: 销售A, action: "update", entity: "Customer", entityId: 丙, at: 天(3), summary: "修改客户「QA-丙」：电话", detail: JSON.stringify([{ 字段: "电话", 原值: "13800009991", 新值: "13800009992" }, { 字段: "联系电话", 原值: "（空）", 新值: "13800009997" }]) },
    { userId: 销售A, userName: 销售A, action: "update", entity: "Customer", entityId: 丙, at: 天(4), summary: "修改客户「QA-丙」：备注、联系电话", detail: JSON.stringify([{ 字段: "备注", 原值: "旧", 新值: "打 13800009993 找他" }, { 字段: "联系电话", 原值: "0571-88889999", 新值: "12345" }]) },
    { userId: "u", userName: "管理员", action: "update", entity: "Customer", entityId: 丙, at: 天(5), summary: "[补号码 NO.1] 号码补成 138 0000 9994" },
  ] });
  await raw.projectNodeLog.create({ data: { projectId: 丙的项目, userId: 销售A, at: 天(3), fromPhase: "线索", fromNode: "潜客培育", toPhase: "商机", toNode: "方案报价", reason: "客户说打 13800009995" } });
  await raw.entLeadVerifyLog.create({ data: { projectId: 丙的项目, step: "销售初判", verdict: "有效", note: "回拨 021-66667777", userId: 销售A, at: 天(4) } });
  const 丙同号 = await raw.followUp.create({ data: { type: "OTHER", title: "同号再次录入", content: "同号再次录入：13800009996\n现有来源：网站", customerId: 丙, ownerId: 销售A, occurredAt: 天(6), createdAt: 天(6) } });
  void 丙同号;

  // 丁：状态留痕一页筛不满的样子。最新 40 条是没变不记的自动重算，最早一条真变了；中间夹 31 条人改的资料
  丁 = (await raw.customer.create({ data: { name: "QA-丁", phone: "13800003301", salesOwnerId: 销售A, createdAt: 天(1) } })).id;
  await raw.entCustomerStateLog.createMany({ data: [
    { customerId: 丁, fromState: "活跃", toState: "沉睡", via: "自动", at: 天(2) },
    ...Array.from({ length: 40 }, (_, i) => ({ customerId: 丁, fromState: "沉睡", toState: "沉睡", via: "自动", reason: null, at: 天(20, 1, i) })),
  ] });
  await raw.auditLog.createMany({ data: Array.from({ length: 31 }, (_, i) => ({ userId: 销售A, userName: 销售A, action: "update", entity: "Customer", entityId: 丁, at: 天(10, 1, i), summary: `修改客户「QA-丁」：备注${i}`, detail: JSON.stringify([{ 字段: "备注", 原值: `旧${i}`, 新值: `新${i}` }]) })) });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  await setSetting("business", { projectMode: true });
  await 三态(true);
  忘掉企业版范围();
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; 忘掉企业版范围(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

/** 把客户块翻到底：每页的事件（折起来的拆开）连起来 */
async function 翻完(做: <T>(fn: () => Promise<T>) => Promise<T>, 筛 = "全部", 谁家 = 甲) {
  const 页们: 历史行[][] = [];
  let 游: 历史游标 | null = null;
  for (let i = 0; i < 10; i++) {
    const r = await 做(() => 读客户历史(谁家, 筛, 游));
    if (!r.ok) throw new Error(r.error);
    页们.push(r.行们);
    if (!r.更早) break;
    游 = r.更早;
  }
  return 页们;
}

/** 回包去掉客户负责人专有的「同事项目行 / 共」（E-1016）后的文本：看不到的项目名只准出在那一块 */
const 除同事行 = (r: object): string => { const { 同事项目行: _行, 同事项目共: _共, ...余 } = r as Record<string, unknown>; return JSON.stringify(余); };

describe("历史变更：看不到的项目不出名字也不出变更（服务端回包里就没有）", () => {
  it("销售 A：项目块只有自己的项目，B 的项目只回个数；回包里搜不到 B 项目的名字和理由", async () => {
    const 可看 = await A做(() => 客户页可看项目({ ...登录.user, id: 销售A }, 甲));
    expect(可看.map((p) => p.id)).toEqual([A的项目]);
    const r = await A做(() => 读项目历史们(甲, A的项目));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.项目们.map((p) => p.id)).toEqual([A的项目]);
    expect(r.看不到).toBe(1);
    expect(r.展开?.id).toBe(A的项目);
    expect(事件们(r.展开!.行们).map((e) => e.因.join("|") + e.文).join()).toContain("A推进");
    // E-1016：A 是这位客户的负责人，B 的项目名和负责人只在「同事项目行」里（一行行，别处不出）；项目块、展开里仍没有
    const 包 = 除同事行(r);
    expect(r.同事项目行?.map((x) => x.名)).toEqual(["QA-B私密项目"]);
    expect(包).not.toContain("QA-B私密项目");
    expect(包).not.toContain("B私密理由");
    expect(包).not.toContain(B的项目);
    // 点名要 B 的项目（展开、单取）：不给
    const 点名展开 = await A做(() => 读项目历史们(甲, B的项目));
    expect(点名展开.ok && 点名展开.展开).toBeNull();
    const 单取 = await A做(() => 读项目历史(甲, B的项目));
    expect(单取).toEqual({ ok: false, error: "这个项目不存在或当前账号无权查看，请刷新确认" });
    expect(JSON.stringify(单取)).not.toContain("B私密");
  });

  it("线索验证说明：培育计划不再叠一个「说明：」，普通说明照旧带", async () => {
    const { userId } = await raw.projectNodeLog.findFirstOrThrow({ where: { projectId: A的项目 }, select: { userId: true } });
    const 痕们 = await Promise.all(["培育计划：下月问预算", "客户确认有预算"].map((note) => raw.entLeadVerifyLog.create({ data: { projectId: A的项目, step: "销售初判", verdict: "还需培育", note, userId } })));
    try {
      const 包 = JSON.stringify(await A做(() => 读项目历史(甲, A的项目)));
      expect(包).toContain('"培育计划：下月问预算"');
      expect(包).toContain('"说明：客户确认有预算"');
    } finally {
      await raw.entLeadVerifyLog.deleteMany({ where: { id: { in: 痕们.map((x) => x.id) } } });
    }
  });

  it("老板看全部：两个项目都在、看不到 0；B 不能看甲这位客户，三个动作都回「不存在或无权查看」", async () => {
    const r = await 老板做(() => 读项目历史们(甲, null));
    expect(r.ok && r.项目们.map((p) => p.名).sort()).toEqual(["QA-A的项目", "QA-B私密项目"]);
    expect(r.ok && r.看不到).toBe(0);
    const B = <T,>(fn: () => Promise<T>) => 以(销售B, "SALES", fn);
    const 不在 = { ok: false, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
    expect(await B(() => 读客户历史(甲, "全部", null))).toEqual(不在);
    expect(await B(() => 读项目历史们(甲, null))).toEqual(不在);
    expect(await B(() => 读项目历史(甲, B的项目))).toEqual(不在);
  });

  it("客户块：挂在看不到项目上的同号再次录入不出，挂客户的出；老板两条都看得到", async () => {
    const A的 = 事件们((await 翻完(A做, "同号录入")).flat());
    expect(A的.length).toBe(1);
    const 老板的 = 事件们((await 翻完(老板做, "同号录入")).flat());
    expect(老板的.length).toBe(2);
  });

  it("坏的筛选、坏的游标都拒", async () => {
    expect((await A做(() => 读客户历史(甲, "随便", null))).ok).toBe(false);
    expect((await A做(() => 读客户历史(甲, "全部", { at: "不是时间", id: "x" }))).ok).toBe(false);
  });
});

describe("历史变更：状态、批量折叠、翻页", () => {
  it("状态没变不记：自动 + 同一状态 + 没理由的那条不出；同一状态但手动有理由的（继续持有）照出", async () => {
    expect(状态记不记({ fromState: "沉睡", toState: "沉睡", via: "自动", reason: null })).toBe(false);
    expect(状态记不记({ fromState: "沉睡", toState: "沉睡", via: "自动", reason: "  " })).toBe(false);
    expect(状态记不记({ fromState: "沉睡", toState: "沉睡", via: "手动", reason: "继续持有" })).toBe(true);
    expect(状态记不记({ fromState: "沉睡", toState: "沉睡", via: "自动", reason: "暂缓回收" })).toBe(true);
    expect(状态记不记({ fromState: null, toState: "活跃", via: "自动", reason: null })).toBe(true);
    expect(状态记不记({ fromState: "活跃", toState: "沉睡", via: "自动", reason: null })).toBe(true);
    const 状态 = 事件们((await 翻完(A做, "状态")).flat());
    expect(状态.length).toBe(2);
    expect(状态.every((e) => e.标 === "状态")).toBe(true);
  });

  it("系统批量修正：同一天同一批 3 条折成一行，另一天的同一批另起一行；人改的 32 条一条一行", async () => {
    const 行们 = (await 翻完(A做, "资料修改")).flat();
    const 批 = 行们.filter((r): r is Extract<历史行, { 种: "批量" }> => r.种 === "批量");
    expect(批.map((b) => b.事件们.length).sort()).toEqual([1, 3]);
    expect(批.find((b) => b.事件们.length === 3)!.说明).toContain("补第");
    expect(行们.filter((r) => r.种 === "事件").length).toBe(32);
  });

  it("翻页：第一页 30 条原始记录、往下翻不重不漏；翻完的条数 = 入口小方框上的客户条数", async () => {
    const 页们 = await 翻完(A做);
    expect(页们.length).toBeGreaterThan(1);
    expect(事件们(页们[0]).length).toBe(30);
    const 全 = 事件们(页们.flat());
    expect(new Set(全.map((e) => e.id)).size).toBe(全.length);
    // 1 换负责人 + 2 状态 + 4 批量 + 32 人改 + 1 同号（B 项目上那条不算）= 40
    expect(全.length).toBe(40);
    // 时间倒序
    const at = 全.map((e) => +new Date(e.at));
    expect([...at].sort((a, b) => b - a)).toEqual(at);
    const 摘要 = await A做(() => 历史变更摘要(甲, [A的项目]));
    expect(摘要.客户).toBe(40);
    expect(摘要.项目).toBe(1);
    expect(摘要.状态).toBe(true);
    // 第一页带建档一格
    const 首 = await A做(() => 读客户历史(甲, "全部", null));
    expect(首.ok && 首.建档?.时间).toBeTruthy();
  });

  it("三态关着：摘要不数状态、状态那一类空", async () => {
    await 三态(false);
    try {
      const 摘要 = await A做(() => 历史变更摘要(甲, [A的项目]));
      expect(摘要).toMatchObject({ 客户: 38, 状态: false });
      expect(事件们((await 翻完(A做, "状态")).flat())).toEqual([]);
    } finally { await 三态(true); }
  });
});

describe("历史变更：号码按看的人打码（审查后补）", () => {
  const 明文们 = ["13800009991", "13800009992", "13800009993", "88889999", "0000 9994", "13800009995", "66667777", "13800009996", "13800009997"];
  /** 客户块翻到底 + 项目块（展开 丙的项目）的整个回包 */
  async function 回包(做: <T>(fn: () => Promise<T>) => Promise<T>) {
    const 客户 = await 翻完(做, "全部", 丙);
    const 项目 = await 做(() => 读项目历史们(丙, 丙的项目));
    const 单取 = await 做(() => 读项目历史(丙, 丙的项目));
    return JSON.stringify({ 客户, 项目, 单取 });
  }
  const 教练做 = <T,>(fn: () => Promise<T>) => 以(教练, "SALES", fn);
  const 总管做 = <T,>(fn: () => Promise<T>) => 以(总管, "SALES", fn);

  it("看得到电话的人（字段权限关着的销售）原样看到：用例本身摆进去的号码都在回包里", async () => {
    const 包 = await 回包(A做);
    for (const n of 明文们) expect(包, n).toContain(n);
  });

  it("销售教练（规则开不开都藏电话）：客户块、项目块的回包里搜不到明文号码，打码的样子在", async () => {
    const 包 = await 回包(教练做);
    expect(包).toContain("QA-丙的项目");
    for (const n of 明文们) expect(包, n).not.toContain(n);
    expect(包).toContain("138****9991");
    expect(包).toContain("电话：138****9991 → 138****9992");
    // 留痕里存的「（空）」字面量照样写「（空）」，不打成「****」（3703 实操发现）
    expect(包).toContain("联系电话：（空） → 138****9997");
  });

  it("字段权限开着、电话对总管理设成「藏」：回包里搜不到明文号码；关掉规则就原样", async () => {
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { director: "藏" } });
    invalidateSettingsCache();
    try {
      const 包 = await 回包(总管做);
      expect(包).toContain("QA-丙的项目");
      expect(包).toContain("负责人判定：有效"); // 验证痕存的是「销售初判」，给人看换叫法（T-0886）
      expect(包).not.toContain("销售初判");
      for (const n of 明文们) expect(包, n).not.toContain(n);
      // 老板也是总管理：同一格
      const 老板包 = await 回包(老板做);
      for (const n of 明文们) expect(老板包, n).not.toContain(n);
    } finally {
      await setSetting(规则.字段权限.key, false);
      invalidateSettingsCache();
    }
    const 关了 = await 回包(总管做);
    expect(关了).toContain("13800009991");
  });
});

describe("历史变更：联系人号码改动逐个号码打码；放回留痕进项目历史（12-02 三件）", () => {
  let 戊: string, 戊项目: string;
  beforeAll(async () => {
    戊 = (await raw.customer.create({ data: { name: "QA-戊", phone: "13800007770", salesOwnerId: 销售A, createdAt: 天(1) } })).id;
    戊项目 = (await raw.project.create({ data: { name: "QA-戊的项目", customerId: 戊, ownerId: 销售A, creatorId: 销售A, createdAt: 天(2) } })).id;
    await raw.auditLog.createMany({ data: [
      { userId: 销售A, userName: 销售A, action: "update", entity: "Customer", entityId: 戊, at: 天(3), summary: "修改联系人「王」的联系号码", detail: JSON.stringify([{ 字段: "联系人「王」联系号码", 原值: "手机 13800007771；座机 021-66660001", 新值: "手机 13800007772；邮箱 a@b.com" }]) },
      { userId: 销售A, userName: 销售A, action: "update", entity: "Project", entityId: 戊项目, at: 天(4), summary: "改联系人后 2 分钟内放回：放回公海「QA-戊的项目」", detail: JSON.stringify([{ 字段: "放回公海", 原值: "负责人 A", 新值: "公海" }, { 字段: "标记", 原值: "（空）", 新值: "改联系人后 2 分钟内放回" }]) },
      // 同一个项目上别的 update（不是放回留痕）不放进项目历史
      { userId: 销售A, userName: 销售A, action: "update", entity: "Project", entityId: 戊项目, at: 天(5), summary: "改了项目名", detail: JSON.stringify({ 项目名: "x" }) },
    ] });
  });
  it("藏电话的角色：一格里几个号逐个打码，带类型名、邮箱原样，不整串打", async () => {
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { director: "藏" } });
    invalidateSettingsCache();
    try {
      const 包 = JSON.stringify(await 翻完((fn) => 以(总管, "SALES", fn), "全部", 戊));
      for (const n of ["13800007771", "13800007772", "66660001"]) expect(包, n).not.toContain(n);
      expect(包).toContain("手机 138****7771");
      expect(包).toContain("邮箱 a@b.com");
    } finally {
      await setSetting(规则.字段权限.key, false);
      invalidateSettingsCache();
    }
  });
  it("项目历史带放回留痕一种，别的 Project update 不放进来；条数对得上", async () => {
    const r = await A做(() => 读项目历史们(戊, 戊项目));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const 文们 = 事件们(r.展开!.行们).map((e) => e.文);
    expect(文们.some((x) => x.includes("放回公海「QA-戊的项目」"))).toBe(true);
    expect(文们.some((x) => x.includes("改了项目名"))).toBe(false);
    expect(r.项目们.find((p) => p.id === 戊项目)?.条数).toBe(1);
  });
});

describe("历史变更：公海客户的微信、邮箱、联系号码里的非号码也打码（E-628 三 r4）", () => {
  let 己: string, 己项目: string;
  beforeAll(async () => {
    己 = (await raw.customer.create({ data: { name: "QA-己", phone: "13800006660", salesOwnerId: 销售A, createdAt: 天(1) } })).id;
    己项目 = (await raw.project.create({ data: { name: "QA-己的项目", customerId: 己, ownerId: 销售A, creatorId: 销售A, createdAt: 天(2) } })).id;
    await raw.auditLog.createMany({ data: [
      { userId: 销售A, userName: 销售A, action: "update", entity: "Customer", entityId: 己, at: 天(3), summary: "修改联系人「李」的联系号码", detail: JSON.stringify([{ 字段: "联系人「李」联系号码", 原值: "手机 13800006661；微信 wxid_old_secret；邮箱 old@secret.com", 新值: "手机 13800006662；微信 wxid_new_secret；邮箱 new@secret.com" }]) },
      { userId: 销售A, userName: 销售A, action: "update", entity: "Customer", entityId: 己, at: 天(4), summary: "修改客户「QA-己」：微信", detail: JSON.stringify([{ 字段: "微信", 原值: "wechat_old_zzz", 新值: "wechat_new_zzz" }]) },
      { userId: 销售A, userName: 销售A, action: "update", entity: "Customer", entityId: 己, at: 天(5), summary: "修改客户「QA-己」：邮箱、等级", detail: JSON.stringify([{ 字段: "邮箱", 原值: "boss@secret.com", 新值: "ceo@secret.com" }, { 字段: "客户等级", 原值: "B", 新值: "A" }]) },
    ] });
    await raw.customerPool.create({ data: { customerId: 己, reason: "手动", at: 天(6) } });
  });
  const 包 = async () => JSON.stringify({ 客户: await 翻完(老板做, "全部", 己), 项目: await 老板做(() => 读项目历史们(己, 己项目)) });
  const 明文们 = ["wxid_old_secret", "wxid_new_secret", "old@secret.com", "new@secret.com", "wechat_old_zzz", "wechat_new_zzz", "boss@secret.com", "ceo@secret.com", "13800006661", "13800006662"];
  it("在公海：联系号码行里的微信、邮箱、资料修改里的微信、邮箱都只留前 2 位；号码按号码打；非敏感字段原样", async () => {
    const r = await 包();
    for (const n of 明文们) expect(r, n).not.toContain(n);
    expect(r).toContain("微信 wx");
    expect(r).toContain("邮箱 ol");
    expect(r).toContain("等级：B → A".replace("等级", "客户等级"));
  });
  it("领回（不在公海了）：全文显示", async () => {
    await raw.customerPool.delete({ where: { customerId: 己 } });
    try {
      const r = await 包();
      for (const n of 明文们.filter((x) => !x.startsWith("138"))) expect(r, n).toContain(n);
    } finally {
      await raw.customerPool.create({ data: { customerId: 己, reason: "手动", at: 天(6) } });
    }
  });
});

describe("历史变更：状态没变不记在取数时筛，一页满 30 或到底（审查后补）", () => {
  it("只看「状态」：最新 40 条都是没变不记的，第一页照样给出最早那条真变了的，到底了不出「更早的」", async () => {
    const r = await A做(() => 读客户历史(丁, "状态", null));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(事件们(r.行们).length).toBe(1);
    expect(r.更早).toBeNull();
  });

  it("全部：第一页满 30 条；翻到底不重不漏，空页不出「更早的」；条数和入口小方框对得上", async () => {
    const 页们 = await 翻完(A做, "全部", 丁);
    expect(事件们(页们[0]).length).toBe(30);
    for (const 页 of 页们) expect(事件们(页).length).toBeGreaterThan(0);
    const 全 = 事件们(页们.flat());
    expect(new Set(全.map((e) => e.id)).size).toBe(全.length);
    // 31 人改 + 1 真变了的状态
    expect(全.length).toBe(32);
    expect((await A做(() => 历史变更摘要(丁, []))).客户).toBe(32);
  });

  it("只有全角空格 / Tab 换行的理由：JS 判不记（和摘要 SQL 的 TRIM 同一组空白）", () => {
    expect(状态记不记({ fromState: "沉睡", toState: "沉睡", via: "自动", reason: "\u3000" })).toBe(false);
    expect(状态记不记({ fromState: "沉睡", toState: "沉睡", via: "自动", reason: " \t\n\r\u00a0" })).toBe(false);
    // 两组都不认的空白（全角以外的 Unicode 空格）当写了：两边都记
    expect(状态记不记({ fromState: "沉睡", toState: "沉睡", via: "自动", reason: "\u2003" })).toBe(true);
  });
});

describe("历史变更：看不到的项目只数同事在推的（P-看-12，同项目区锁数）", () => {
  it("丙：B 一个在推、一个丢单，销售 A 看到「看不到 1」；回包里没有 B 两个项目的名字", async () => {
    const r = await A做(() => 读项目历史们(丙, null));
    expect(r.ok && r.看不到).toBe(1);
    expect(r.ok && r.项目们.map((p) => p.名)).toEqual(["QA-丙的项目"]);
    const 包 = 除同事行(r);
    expect(r.ok && r.同事项目行?.map((x) => x.名).sort()).toEqual(["QA-丙B丢单", "QA-丙B在推"]);
    expect(包).not.toContain("QA-丙B");
  });
});

describe("历史变更：后售培育（E-290，P-界面-63）", () => {
  it("销售 A 的项目停在潜客培育、客户名下有 B 负责的交付结清（A 看不到）：项目节的阶段写「线索 · 后售培育」，B 的不出", async () => {
    const 戊 = (await raw.customer.create({ data: { name: "QA-戊", phone: "13800004401", salesOwnerId: 销售A } })).id;
    await raw.project.create({ data: { name: "QA-戊A培育", customerId: 戊, ownerId: 销售A, creatorId: 销售A } });
    await raw.project.create({ data: { name: "QA-戊B交付", customerId: 戊, ownerId: 销售B, creatorId: 销售B, phase: "订单", node: "尾款结算", result: "交付结清", closedAt: 天(1) } });
    忘掉企业版范围();
    const r = await A做(() => 读项目历史们(戊, null));
    expect(r.ok && r.项目们.map((p) => [p.名, p.阶段])).toEqual([["QA-戊A培育", "线索 · 后售培育"]]);
    expect(r.ok && r.同事项目行?.map((x) => x.名)).toEqual(["QA-戊B交付"]);
    expect(除同事行(r)).not.toContain("QA-戊B");
  });
});
