/**
 * 1213A-H10 审后修（审查 必改 1–6 + 建议）：每条一个会红的用例。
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
import { 同意, 拒绝, 钟上共享确认, 我要处理的待确认, 项目待确认页 } from "@/lib/enterprise/share-confirm";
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

describe("必改 1：同意过的项目，删了能进回收站、能恢复、满 30 天会清", () => {
  it("同意后删项目 → 回收站看得到 → 恢复回来", async () => {
    const { cid, pid } = await 申请();
    expect(await 同意(谁(人.A), pid, 在(周六十点, 0))).toEqual({ ok: true });
    await prisma.$transaction((tx) => 软删一条(tx, "Project", pid, 在(周六十点, 分)));
    expect(await prisma.project.count({ where: { customerId: cid } })).toBe(0);
    const 列 = await 回收站列表(谁(人.D), 在(周六十点, 2 * 分));
    expect(列.some((x) => x.表 === "Project" && x.id === pid)).toBe(true);
    expect(await 恢复(谁(人.D), "Project", pid)).toMatchObject({ ok: true });
    expect(await prisma.project.count({ where: { customerId: cid } })).toBe(1);
  });
  it("同意后删客户再恢复客户 → 项目和首条沟通都回来", async () => {
    const { cid, pid } = await 申请();
    await 同意(谁(人.A), pid, 在(周六十点, 0));
    await prisma.$transaction((tx) => 软删客户(tx, [cid], 在(周六十点, 分)));
    expect(await prisma.project.count({ where: { customerId: cid } })).toBe(0);
    expect(await 恢复(谁(人.D), "Customer", cid)).toMatchObject({ ok: true });
    expect(await prisma.project.count({ where: { customerId: cid } })).toBe(1);
    expect(await prisma.followUp.count({ where: { customerId: cid } })).toBe(1);
  });
  it("同意后删了的项目满 30 天被清理掉（不会一直留在库里）", async () => {
    const { pid } = await 申请();
    await 同意(谁(人.A), pid, 在(周六十点, 0));
    await prisma.$transaction((tx) => 软删一条(tx, "Project", pid, 在(周六十点, 分)));
    await 清过期(在(周六十点, 31 * 天));
    expect(await 看待确认(() => prisma.project.count({ where: { id: pid } }))).toBe(0);
  });
  it("已拒绝 / 已作废满 30 天一并真删（项目、首条沟通、待确认行）；没满不删", async () => {
    const a = await 申请();
    const b = await 申请();
    await 拒绝(谁(人.A), a.pid, "不方便", 在(周六十点, 0));
    await 改申请于(b.pid, 在(周六十点, 0));
    await 钟上共享确认(在(周六十点, 24 * 时));
    expect((await 行(b.pid)).state).toBe("已作废");
    await 清过期(在(周六十点, 24 * 时 + 29 * 天));
    expect(await 看待确认(() => prisma.project.count({ where: { id: { in: [a.pid, b.pid] } } }))).toBe(2);
    await 清过期(在(周六十点, 24 * 时 + 31 * 天));
    expect(await 看待确认(() => prisma.project.count({ where: { id: { in: [a.pid, b.pid] } } }))).toBe(0);
    expect(await 看待确认(() => prisma.entShareConfirm.count())).toBe(0);
    expect(await 看待确认(() => prisma.followUp.count({ where: { customerId: { in: [a.cid, b.cid] } } }))).toBe(0);
  });
  it("已拒绝的项目被恢复成活的（回滚到旧程序时回收站点得到）：满 30 天也不删", async () => {
    const { pid, cid } = await 申请();
    await 拒绝(谁(人.A), pid, "不方便", 在(周六十点, 0));
    await 看待确认(() => prisma.project.update({ where: { id: pid }, data: { deletedAt: null } }));
    await 看待确认(() => prisma.followUp.updateMany({ where: { customerId: cid }, data: { deletedAt: null } }));
    await 清过期(在(周六十点, 31 * 天));
    expect(await 看待确认(() => prisma.project.count({ where: { id: pid } }))).toBe(1);
    expect(await 看待确认(() => prisma.followUp.count({ where: { customerId: cid } }))).toBe(1);
  });
});

describe("必改 2：客户已删 / 进公海，同意不成立；钟上遇到直接作废并通知建的人写明原因", () => {
  it("客户已删除 → 点同意：不成立，作废，没有活项目", async () => {
    const { cid, pid } = await 申请();
    await prisma.$transaction((tx) => 软删客户(tx, [cid], 在(周六十点, 0)));
    const r = await 同意(谁(人.D), pid, 在(周六十点, 分));
    expect(r).toMatchObject({ ok: false });
    expect((await 行(pid)).state).toBe("已作废");
    expect((await 项目(pid)).deletedAt).not.toBeNull();
    expect((await 通知们(人.M)).some((n) => n.title.includes("已作废") && n.title.includes("客户已被删除"))).toBe(true);
  });
  it("客户已进公海 → 点同意：不成立", async () => {
    const { cid, pid } = await 申请();
    await prisma.customerPool.create({ data: { customerId: cid, reason: "手动" } });
    expect(await 同意(谁(人.D), pid, 在(周六十点, 分))).toMatchObject({ ok: false });
    expect((await 行(pid)).state).toBe("已作废");
    expect((await 行(pid)).reason).toContain("公海");
  });
  it("钟上遇到客户已删 / 进公海：直接作废并通知建的人（写明原因），不等 24 小时", async () => {
    const a = await 申请();
    const b = await 申请();
    await prisma.$transaction((tx) => 软删客户(tx, [a.cid], 在(周六十点, 0)));
    await prisma.customerPool.create({ data: { customerId: b.cid, reason: "手动" } });
    expect(await 钟上共享确认(在(周六十点, 5 * 分))).toMatchObject({ 作废: 2 });
    expect((await 行(a.pid)).state).toBe("已作废");
    expect((await 行(b.pid)).state).toBe("已作废");
    const 题 = (await 通知们(人.M)).map((n) => n.title).join("|");
    expect(题).toContain("客户已被删除");
    expect(题).toContain("公海");
  });
});

describe("必改 3：建的人停用了，同意不成立", () => {
  it("建的人等确认期间停用 → 同意不成立、作废，项目不会挂在停用的人名下", async () => {
    const { pid } = await 申请();
    await prisma.user.update({ where: { id: 人.M }, data: { active: false } });
    重算();
    const r = await 同意(谁(人.A), pid, 在(周六十点, 分));
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("建的人已停用");
    expect((await 行(pid)).state).toBe("已作废");
    expect((await 项目(pid)).deletedAt).not.toBeNull();
  });
});

describe("必改 4：同意后各钟从同意时刻起算", () => {
  it("项目、首条沟通的 createdAt 和建档节点留痕都记成同意时刻；沟通 occurredAt 不动；申请时刻留在待确认行", async () => {
    const { pid } = await 申请();
    const 申请时 = (await 行(pid)).createdAt;
    const 沟通前 = await 看待确认(() => prisma.followUp.findFirstOrThrow({ where: { projectNode: { projectId: pid } } }));
    const 同意时 = 在(周六十点, 5 * 时);
    expect(await 同意(谁(人.A), pid, 同意时)).toEqual({ ok: true });
    expect((await 项目(pid)).createdAt.getTime()).toBe(同意时.getTime());
    const 沟通后 = await prisma.followUp.findUniqueOrThrow({ where: { id: 沟通前.id } });
    expect(沟通后.createdAt.getTime()).toBe(同意时.getTime());
    expect(沟通后.occurredAt.getTime()).toBe(沟通前.occurredAt.getTime());
    const 留痕 = await prisma.projectNodeLog.findMany({ where: { projectId: pid } });
    expect(留痕.every((x) => x.at.getTime() === 同意时.getTime())).toBe(true);
    expect((await 行(pid)).createdAt.getTime()).toBe(申请时.getTime());
  });
});

describe("必改 5：同意后补的效果", () => {
  it("补调「项目变了」（B4）：在清掉 deletedAt 之后调，那一刻项目已经算得到", async () => {
    const { cid, pid } = await 申请();
    记.变了.length = 0;
    await 同意(谁(人.A), pid, 在(周六十点, 0));
    const 末 = 记.变了[记.变了.length - 1];
    expect(末?.ids).toContain(cid);
    expect(末.隐.includes(null)).toBe(true);
  });
  it("守门：share-confirm.ts 里 项目变了 在清 deletedAt 之后、同一事务（tx）里", () => {
    const 码 = fs.readFileSync(path.join(__dirname, "../src/lib/enterprise/share-confirm.ts"), "utf8");
    const 清 = 码.indexOf("data: { deletedAt: null, createdAt");
    const 调 = 码.indexOf("项目变了(tx,");
    expect(清).toBeGreaterThan(0);
    expect(调).toBeGreaterThan(清);
  });
  it("补节点必填自动推进：以建的人身份调 客户存了推项目（带新建的项目）", async () => {
    const { cid, pid } = await 申请();
    记.推.length = 0;
    await 同意(谁(人.A), pid, 在(周六十点, 0));
    expect(记.推).toContainEqual({ 人: 人.M, 客户: cid, 新建的: pid });
  });
  it("市场判定「不合格 + 终止」：同意后补终止进程", async () => {
    const { pid } = await 申请();
    await prisma.entLeadVerifyLog.create({ data: { projectId: pid, step: 市场判定步, verdict: 判不合格, reason: "终止", userId: 人.M, at: 在(周六十点, 0) } });
    await 看待确认(() => prisma.entShareConfirm.update({ where: { projectId: pid }, data: { termNote: "对方没有需求" } as never }));
    expect(await 同意(谁(人.A), pid, 在(周六十点, 分))).toEqual({ ok: true });
    expect((await 项目(pid)).result).not.toBeNull();
  });
  it("「请在 X 前记录有效沟通」放进已成立通知的正文", async () => {
    const { pid } = await 申请();
    await 同意(谁(人.A), pid, 在(周六十点, 0));
    const 条 = (await 通知们(人.M)).find((n) => n.title.includes("正式成立"));
    expect(条?.body ?? "").toContain("请在 TEST 前记录一条有效沟通");
  });
  it("首条沟通的截图 / 附件：待确认也发票，凭票认得这条藏着的沟通；换人不认", async () => {
    const { r, fid } = await 申请(人.M, 人.A, true);
    expect(r.ok && r.待确认).toBe(true);
    expect(r.ok && r.附件票).toBeTruthy();
    const 票 = r.ok ? r.附件票!.票 : "";
    expect(await 凭票认首条沟通(票, 人.M, fid!)).not.toBeNull();
    expect(await 凭票认首条沟通(票, 人.C, fid!)).toBeNull();
  });
  it("待确认期间不清历史隐藏标记；同意那一刻才清", async () => {
    当(人.M);
    const cid = await 客(人.A);
    const 旧 = await prisma.project.create({ data: { customerId: cid, ownerId: 人.A, creatorId: 人.A, name: "历史", phase: "线索", node: "潜客培育", historyHideAt: new Date(0) } });
    const r = await 建(人.M, cid);
    if (!r.ok) throw new Error(r.error);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 旧.id } })).historyHideAt).not.toBeNull();
    await 同意(谁(人.A), r.projectId, 在(周六十点, 0));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 旧.id } })).historyHideAt).toBeNull();
  });
});

describe("必改 6：该看到的人看得到", () => {
  it("被抄送的直属上级（客户负责人 A 的上级 M）能打开项目页精简页，没有按钮；旁人 C 仍打不开", async () => {
    const { pid } = await 申请(人.D); // 总管理在 A 的客户下建
    const 看 = await 项目待确认页(谁(人.M), pid, 在(周六十点, 0));
    expect(看).toMatchObject({ 能处理: false, 行: { 状态: "待确认" } });
    expect(await 项目待确认页(谁(人.C), pid, 在(周六十点, 0))).toBeNull();
  });
  it("建项目的向导：返回待确认就直接去项目页（不再去看不到它的客户页）", () => {
    const 码 = fs.readFileSync(path.join(__dirname, "../src/app/(app)/projects/new/ProjectWizard.tsx"), "utf8");
    const i = 码.indexOf("if (r.待确认)");
    expect(i).toBeGreaterThan(0);
    expect(码.slice(i, i + 160)).toContain("/projects/");
  });
});

describe("建议", () => {
  it("系统管理员不能批自己建的；客户中途转到他名下的除外", async () => {
    const { cid, pid } = await 申请(人.D);
    expect(await 同意(谁(人.D), pid, 在(周六十点, 0))).toMatchObject({ ok: false });
    expect(await 拒绝(谁(人.D), pid, "我自己撤", 在(周六十点, 0))).toMatchObject({ ok: false });
    expect((await 行(pid)).state).toBe("待确认");
    await prisma.customer.update({ where: { id: cid }, data: { salesOwnerId: 人.D } });
    expect(await 同意(谁(人.D), pid, 在(周六十点, 分))).toEqual({ ok: true });
  });
  it("客户负责人停用、接手的上级正好是建的人：待办转到系统管理员，不落在建的人头上；系统管理员点得了", async () => {
    const { pid } = await 申请();
    await prisma.user.update({ where: { id: 人.A }, data: { active: false } });
    重算();
    const 到 = 在(周六十点, 0);
    expect(await 我要处理的待确认(谁(人.M), 到)).toEqual([]);
    expect((await 我要处理的待确认(谁(人.D), 到)).map((x) => x.projectId)).toEqual([pid]);
    expect((await 项目待确认页(谁(人.M), pid, 到))?.能处理).toBe(false);
    expect(await 同意(谁(人.D), pid, 到)).toEqual({ ok: true });
  });
  it("确认条写明用的是哪位联系人", async () => {
    const { cid } = await 申请();
    const c = await prisma.contact.findFirstOrThrow({ where: { customerId: cid } });
    const 们 = await 我要处理的待确认(谁(人.A), 在(周六十点, 0));
    expect((们[0] as { 联系人名?: string | null }).联系人名).toBe(c.name);
  });
  it("首页待办先按客户负责人筛再取：别人名下积压 200 条以上，我的新申请也不漏", async () => {
    const cX = await 客(人.C);
    for (let i = 0; i < 201; i++) {
      const p = await 看待确认(() => prisma.project.create({ data: { customerId: cX, ownerId: 人.C, creatorId: 人.C, name: `积压${i}`, phase: "线索", node: "潜客培育", deletedAt: new Date(1000 + i) } }));
      await 看待确认(() => prisma.entShareConfirm.create({ data: { projectId: p.id, customerId: cX, creatorId: 人.M, state: "待确认", createdAt: new Date(1000 + i) } }));
    }
    const { pid } = await 申请();
    const 们 = await 我要处理的待确认(谁(人.A), 在(周六十点, 0));
    expect(们.map((x) => x.projectId)).toContain(pid);
  });
  it("同意事务里顺手判满 24 小时：按作废处理，不成立", async () => {
    const { pid } = await 申请();
    await 改申请于(pid, 在(周六十点, 0));
    const r = await 同意(谁(人.A), pid, 在(周六十点, 24 * 时 + 分));
    expect(r).toMatchObject({ ok: false });
    expect((await 行(pid)).state).toBe("已作废");
    expect((await 项目(pid)).deletedAt).not.toBeNull();
  });
  it("followUpId 有索引（schema 与迁移都有）", () => {
    const s = fs.readFileSync(path.join(__dirname, "../prisma/schema.prisma"), "utf8");
    const 块 = s.slice(s.indexOf("model EntShareConfirm {"));
    expect(块.slice(0, 块.indexOf("\n}\n"))).toContain("@@index([followUpId])");
    expect(fs.readFileSync(path.join(__dirname, "../migrations/20261213230000-ent-share-confirm.sql"), "utf8")).toContain("EntShareConfirm_followUpId_idx");
  });
});
