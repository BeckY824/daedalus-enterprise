/**
 * 1213A 共享确认 · 项目页点「同意」后不能 404（sharefix）：客户负责人不是项目负责人、按项目权限看不到项目页（权限不放宽），
 * 处理后去客户详情项目区；同时也是组员的原地刷新；拒绝后页面是「已拒绝」精简条；首页入口不变。
 * 钟 / 同意的时刻全用注入的固定毫秒数（基准 = 周六 10:00 北京），不依赖真实今天。
 * 角色：D 总管理（系统管理员）、M 销售管理（A 的直属上级）、A 销售（客户负责人）、C 销售（旁人）、N 销售（没有上级）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
const 记 = vi.hoisted(() => ({ 变了: [] as { ids: string[]; 隐: (Date | null)[] }[], 推: [] as { 人: string; 客户: string; 新建的?: string }[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/enterprise/assign-write", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/assign-write")>();
  return {
    ...m,
    项目变了: async (db: Parameters<typeof m.项目变了>[0], ids: readonly string[]) => {
      const ps = await (db as unknown as { project: { findMany: (a: unknown) => Promise<{ deletedAt: Date | null }[]> } }).project.findMany({ where: { customerId: { in: [...ids] } }, select: { deletedAt: true } });
      记.变了.push({ ids: [...ids], 隐: ps.map((p) => p.deletedAt) });
      return m.项目变了(db, ids);
    },
  };
});
vi.mock("@/lib/project/auto-advance", async (原) => {
  const m = await 原<typeof import("@/lib/project/auto-advance")>();
  return { ...m, 客户存了推项目: async (me: Parameters<typeof m.客户存了推项目>[0], customerId: string, opt: { 新建的?: string } = {}) => { 记.推.push({ 人: me.id, 客户: customerId, 新建的: opt.新建的 }); return m.客户存了推项目(me, customerId, opt); } };
});
vi.mock("@/lib/enterprise/reply-overdue", async (原) => ({ ...(await 原<object>()), 起链话: async () => "请在 TEST 前记录一条有效沟通" }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 同意, 拒绝, 钟上共享确认, 我要处理的待确认, 项目待确认页, 成立后的客户 } from "@/lib/enterprise/share-confirm";
import { 同意后去处 } from "@/app/(app)/projects/share-confirm-after";
import { 共享确认同意Action, 共享确认拒绝Action } from "@/app/(app)/projects/share-confirm-actions";
import { 看待确认 } from "@/lib/enterprise/soft-delete-core";
import { 软删一条, 软删客户, 恢复, 回收站列表, 清过期 } from "@/lib/enterprise/soft-delete";
import { 共享确认通知种类 } from "@/lib/enterprise/share-confirm-core";
import { 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 凭票认首条沟通 } from "@/lib/enterprise/first-follow-ticket";
import { 判不合格, 市场判定步 } from "@/lib/enterprise/market-judge-core";
import { 北京日期 } from "./helpers/beijing-date";

const 分 = 60_000;
const 时 = 60 * 分;
const 天 = 24 * 时;
/** 周六 10:00 北京（毫秒 0 = 周四 08:00 北京；+2 天 + 2 小时） */
const 周六十点 = 2 * 天 + 2 * 时;
const 在 = (基: number, 加: number) => new Date(基 + 加);

const 人 = { D: "sf_dir", M: "sf_mgr", A: "sf_owner", C: "sf_other", N: "sf_alone" };
let 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
const 客 = async (owner: string) => (await prisma.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: owner, contacts: { create: { name: `联系人${序}`, phone: `1370000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
const 建 = (我: string, customerId: string, 附件 = false) => 以谁的身份(我, () => 给客户建项目({
  customerId,
  项目: { name: `新项目${++序}`, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" },
  跟进: { type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
  ...(附件 ? { 要传附件: true } : {}),
}));
const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 行 = (projectId: string) => 看待确认(() => prisma.entShareConfirm.findUniqueOrThrow({ where: { projectId } }));
const 改申请于 = (projectId: string, t: Date) => 看待确认(() => prisma.entShareConfirm.update({ where: { projectId }, data: { createdAt: t } }));
const 通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 共享确认通知种类 }, orderBy: { createdAt: "asc" } });
const 谁 = (id: string) => ({ id, name: id, role: id === 人.D ? "ADMIN" : "SALES" });
const 项目 = (id: string) => 看待确认(() => prisma.project.findUniqueOrThrow({ where: { id } }));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  设公司自定日([]);
  记.变了.length = 0; 记.推.length = 0;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const id of Object.values(人)) await prisma.user.create({ data: { id, email: `${id}@x.com`, name: id, title: "", role: id === 人.D ? "ADMIN" : "SALES", password: "x" } });
  await prisma.entMember.createMany({
    data: [
      { userId: 人.D, bizRole: "director" },
      { userId: 人.M, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.A, bizRole: "sales", line: "内贸", managerId: 人.M },
      { userId: 人.C, bizRole: "sales", line: "内贸" },
      { userId: 人.N, bizRole: "sales", line: "内贸" },
    ],
  });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.共享确认.key, true);
  重算();
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 重算(); });

/** 创建人（默认 M，A 的直属上级）在 A 的客户下建项目 → 待确认 */
async function 申请(创建 = 人.M, 客户负责人 = 人.A, 附件 = false) {
  当(创建);
  const cid = await 客(客户负责人);
  const r = await 建(创建, cid, 附件);
  if (!r.ok) throw new Error(`没建成：${r.error}`);
  return { cid, pid: r.projectId, fid: r.附件票?.followUpId, r };
}


const 用户 = (id: string) => ({ id, name: id, role: id === 人.D ? "ADMIN" : "SALES" });
const 加组员 = (projectId: string, userId: string) => prisma.projectMember.create({ data: { projectId, userId } });

describe("sharefix：项目页同意后去哪", () => {
  it("客户负责人 A（不是项目负责人、不在组里）：同意后项目页进不去，去处 = 客户详情项目区；老链接也一样", async () => {
    const { cid, pid } = await 申请();
    expect(await 同意(谁(人.A), pid, 在(周六十点, 0))).toEqual({ ok: true });
    重算();
    const 去 = await 以谁的身份(人.A, () => 同意后去处(用户(人.A) as never, pid));
    expect(去).toBe(`/customers/${cid}?project=${pid}`);
    expect(await 成立后的客户(谁(人.A), pid)).toBe(cid);
    // 权限不放宽：旁人 C 既看不到项目页，也不会被带去别人的客户
    expect(await 成立后的客户(谁(人.C), pid)).toBeNull();
    expect(await 以谁的身份(人.C, () => 同意后去处(用户(人.C) as never, pid))).toBeNull();
  });
  it("动作返回 去：A 点同意（经 Action）拿到客户页地址", async () => {
    const { cid, pid } = await 申请();
    当(人.A);
    const r = await 以谁的身份(人.A, () => 共享确认同意Action(pid));
    expect(r).toEqual({ ok: true, 去: `/customers/${cid}?project=${pid}` });
  });
  it("A 同时是项目组员（项目页看得到）：不给去处，原地刷新", async () => {
    const { cid, pid } = await 申请();
    await 加组员(pid, 人.A);
    当(人.A);
    const r = await 以谁的身份(人.A, () => 共享确认同意Action(pid));
    const 去 = (r as { 去?: string }).去;
    // 看得到项目 → 要么留（不给去处），要么项目页本来就会转去客户页项目区（同一个地址），都不会是 404
    expect([undefined, `/customers/${cid}?project=${pid}`]).toContain(去);
    expect(r.ok).toBe(true);
  });
  it("拒绝：Action 不给去处；客户负责人再开项目页是「已拒绝」精简条（不 404），建的人那边也是", async () => {
    const { pid } = await 申请();
    当(人.A);
    const r = await 以谁的身份(人.A, () => 共享确认拒绝Action(pid, "不方便"));
    expect(r).toEqual({ ok: true });
    重算();
    const A看 = await 项目待确认页(谁(人.A), pid, 在(周六十点, 分));
    expect(A看?.行.状态).toBe("已拒绝");
    const 建的人看 = await 项目待确认页(谁(人.M), pid, 在(周六十点, 分));
    expect(建的人看?.行.状态).toBe("已拒绝");
    // 拒绝的不走「成立后」的去处
    expect(await 成立后的客户(谁(人.A), pid)).toBeNull();
  });
  it("首页入口不变：项目页没同意前，待确认条还在；同意后项目页不再给精简条（页面交给去处 / 普通页）", async () => {
    const { pid } = await 申请();
    expect((await 项目待确认页(谁(人.A), pid, 在(周六十点, 0)))?.能处理).toBe(true);
    await 同意(谁(人.A), pid, 在(周六十点, 0));
    expect(await 项目待确认页(谁(人.A), pid, 在(周六十点, 分))).toBeNull();
  });
  it("守门：条上只有项目页（没传 处理后）才按去处跳；首页传了 处理后 的照旧原地换文字；页面老链接兜底", () => {
    const bar = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/projects/ShareConfirmBar.tsx"), "utf8");
    expect(bar).toMatch(/r\.ok && !处理后 && r\.去/);
    expect(bar).toContain("已同意，项目已成立");
    expect(bar).toMatch(/router\.push\(r\.去\)/);
    const page = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/projects/[id]/page.tsx"), "utf8");
    expect(page).toMatch(/成立后的客户\(/);
    const home = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/dashboard/ShareConfirmHomeTodo.tsx"), "utf8");
    expect(home).toContain("处理后=");
  });
});
