/**
 * 停用负责人的超时提醒改发上级（T-1452）：情况表每格一例。时钟是注入的固定时刻。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 照限定 } from "@/lib/team-scope";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 超时转扫一遍, 超时通知种类, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 系统, 超时自动转理由 } from "@/lib/project/timeout";
import { 分配线索 } from "@/app/(app)/leads/assign-actions";
import { 记项目沟通Action } from "@/app/(app)/projects/actions";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 补内贸线 } from "./helpers/seed-line";

const 起点 = 1_700_013_600_000; // 北京时间周三 10:00
const 分 = 60_000;
const 墙钟 = (t: number) => new Date(t + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
const 停用标题 = "超时未跟进（负责人已停用）";

type 人 = { id: string; name: string };
let 老板: 人, 管: 人, 主: 人, 甲: 人, 乙: 人, 旁: 人;
let 序 = 0;

async function 造人(name: string, bizRole: string, line?: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `u${name}`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name };
}
const 当 = <T,>(n: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...mocks.user, id: n.id, name: n.name, email: `u${n.name}`, role: n === 管 ? "ADMIN" : "SALES" };
  return fn();
};
const 归 = (下: 人, 上: 人) => prisma.entMember.update({ where: { userId: 下.id }, data: { managerId: 上.id } });
const 停 = async (人: 人) => expect(await 当(管, () => deactivateUser(人.id, ""))).toMatchObject({ ok: true });

async function 对钟() {
  const 现 = new Date(), 晚于 = { gt: 现 };
  await prisma.project.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
  await prisma.entLeadAssign.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
  await prisma.projectNodeLog.updateMany({ where: { at: 晚于 }, data: { at: 现 } });
  await prisma.customerOwnerLog.updateMany({ where: { at: 晚于 }, data: { at: 现 } });
  await prisma.entNotice.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
}

async function 新线索(给: 人) {
  序++;
  const c = await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: 老板.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: `线索${序}号`, customerId: c.id, ownerId: 老板.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸" } });
  const r = await 当(老板, () => 分配线索({ projectId: p.id, toUserId: 给.id }));
  if (!r.ok) throw new Error(JSON.stringify(r));
  await 对钟();
  return { id: p.id, name: p.name, customerId: c.id };
}

async function 过(m: number) {
  vi.setSystemTime(Date.now() + m * 分);
  await 超时转扫一遍(new Date());
  await 等通知推完();
  await 对钟();
}
const 超时通知 = async () => {
  const 名 = new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 行 = await prisma.entNotice.findMany({ where: { kind: 超时通知种类, dedupeKey: { startsWith: "reply-overdue" } }, orderBy: { createdAt: "asc" } });
  return 行.map((n) => ({ ...n, dedupeKey: n.dedupeKey ?? "", user: { name: 名.get(n.userId)! } })).filter((n) => !n.dedupeKey.startsWith("reply-overdue-out:"));
};
const 停用的 = async () => (await 超时通知()).filter((n) => n.title.startsWith(停用标题));
const 收件 = (们: { user: { name: string } }[]) => 们.map((n) => n.user.name).sort();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.setSystemTime(起点);
  序 = 0;
  老板 = await 造人("老板", "director");
  甲 = await 造人("甲", "sales", "内贸");
  乙 = await 造人("乙", "sales", "内贸");
  旁 = await 造人("旁", "sales", "内贸");
  主 = await 造人("主", "sales_mgr", "内贸");
  管 = await 造人("管", "director");
  await prisma.user.update({ where: { id: 管.id }, data: { role: "ADMIN" } });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止", [管.id]: "禁止", [主.id]: "禁止" });
  await setSetting(超时转生效key, new Date(起点 - 323 * 86400_000).toISOString());
  invalidateSettingsCache();
  await 补内贸线();
});
afterEach(async () => { await 等通知推完(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("停用负责人的超时提醒（T-1452）", () => {
  it("停用的人不收；直属上级收一条，写明负责人已停用和谁的线索", async () => {
    await 归(甲, 主);
    const l = await 新线索(甲);
    await 停(甲);
    await 过(31);
    const 们 = await 超时通知();
    expect(收件(们)).toEqual(["主"]);
    expect(们[0].title).toBe(`${停用标题}：${l.name}`);
    expect(们[0].body).toContain("负责人已停用");
    expect(们[0].body).toContain(`甲的「${l.name}」`);
  });

  it("没有上级：系统管理员收", async () => {
    await 新线索(甲);
    await 停(甲);
    await 过(31);
    expect(收件(await 超时通知())).toEqual(["管", "老板"].sort()); // 两位总管理都是系统管理员
  });

  it("条线总管理打得开、但交不了离职交接：不发给他，发系统管理员，链到离职交接", async () => {
    const 条 = await 造人("条", "director", "内贸");
    await setSetting(自动分配不参与key, { [老板.id]: "禁止", [管.id]: "禁止", [主.id]: "禁止", [条.id]: "禁止" }); invalidateSettingsCache(); 忘掉企业版范围();
    const l = await 新线索(甲);
    await prisma.project.update({ where: { id: l.id }, data: { creatorId: 乙.id } }); // 本线在职同事建的：条线总管理因此打得开
    await prisma.customer.update({ where: { id: l.customerId }, data: { bizLine: "内贸" } });
    await 停(甲); 忘掉企业版范围(); await 过(31);
    const 们 = await 停用的();
    expect(们.length).toBeGreaterThan(0);
    expect(收件(们)).not.toContain("条");
    expect(收件(们)).toContain("管");
    for (const n of 们) { expect(n.body).toContain("请到离职交接处理"); expect(n.link).toContain(甲.id); }
  });
  it("上级自己也停用：不发给停用的人", async () => {
    await 归(甲, 主);
    await 新线索(甲);
    await 停(甲);
    await 停(主);
    await 过(31);
    expect(收件(await 超时通知())).toEqual(["管", "老板"].sort());
  });

  it("停用后又启用：下一次发回本人", async () => {
    await 归(甲, 主);
    await 新线索(甲);
    await 停(甲);
    await 过(31);
    await prisma.user.update({ where: { id: 甲.id }, data: { active: true } });
    const l2 = await 新线索(甲);
    await 过(31);
    const 这条 = (await 超时通知()).filter((n) => n.dedupeKey.includes(l2.id));
    expect(收件(这条)).toEqual(["甲"]);
    expect(这条[0].title).not.toContain("停用");
  });

  it("同一轮扫两遍：只一条", async () => {
    await 归(甲, 主);
    await 新线索(甲);
    await 停(甲);
    await 过(31);
    await 过(0);
    expect(await 超时通知()).toHaveLength(1);
  });

  it("两位停用的人、同一位上级：合一条", async () => {
    await 归(甲, 主);
    await 归(乙, 主);
    const a = await 新线索(甲), b = await 新线索(乙);
    await 停(甲);
    await 停(乙);
    await 过(31);
    const 们 = await 超时通知();
    expect(收件(们)).toEqual(["主"]);
    expect(们[0].title).toBe(`${停用标题}：2 条线索`);
    expect(们[0].body).toContain(`甲的「${a.name}」`);
    expect(们[0].body).toContain(`乙的「${b.name}」`);
  });

  it("已记有效沟通的不发", async () => {
    await 归(甲, 主);
    const l = await 新线索(甲);
    vi.setSystemTime(Date.now() + 5 * 分);
    expect(await 当(甲, () => 记项目沟通Action(l.id, { type: "PHONE", initiator: "我方发起", content: "今天和客户电话沟通了产品参数和报价方案，客户说下周内部评估后回复我们", occurredAt: 墙钟(Date.now()), 阶段: "线索", 明确回复: true, 下一步: "跟进报价", 下一步时间: 墙钟(Date.now() + 1440 * 分) } as never))).toMatchObject({ ok: true });
    await 对钟();
    await 停(甲);
    await 过(26);
    expect(await 超时通知()).toEqual([]);
  });

  it("已转走的：不按停用人发，接手人照常收自己的", async () => {
    await 归(甲, 主);
    const l = await 新线索(甲);
    await prisma.project.update({ where: { id: l.id }, data: { ownerId: 乙.id } });
    await 停(甲);
    await 过(31);
    expect(await 停用的()).toEqual([]);
  });

  it("转满的：每一遍上级同一条线索最多收一条", async () => {
    await 归(甲, 主);
    await 归(老板, 主);
    const l = await 新线索(甲);
    for (let i = 0; i < 3; i++) await prisma.projectNodeLog.create({ data: { projectId: l.id, userId: 系统.id, kind: "transfer", toPhase: "线索", fromNode: "潜客培育", toNode: "潜客培育", reason: 超时自动转理由, at: new Date() } });
    await 停(甲);
    let 前 = 0;
    for (const m of [31, 30, 30, 30]) {
      await 过(m);
      const n = (await prisma.entNotice.findMany({ where: { userId: 主.id, kind: 超时通知种类 } })).length;
      expect(n - 前).toBeLessThanOrEqual(1);
      前 = n;
    }
    expect(前).toBeGreaterThan(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: l.id } })).ownerId).toBe(甲.id);
  });

  it("收件人打不开的客户不出现在他那条里", async () => {
    // 上级是普通销售：另一条的客户挂在旁人名下，看他打不打得开
    await prisma.entMember.update({ where: { userId: 主.id }, data: { bizRole: "sales" } });
    await 归(甲, 主);
    await 归(乙, 主);
    const a = await 新线索(甲), b = await 新线索(乙);
    await prisma.customer.update({ where: { id: b.customerId }, data: { salesOwnerId: 旁.id } });
    await 停(甲);
    await 停(乙);
    忘掉企业版范围();
    await 过(31);
    const 们 = await 停用的();
    expect(们.length).toBeGreaterThan(0);
    for (const n of 们) for (const l of [a, b]) {
      if (!n.body.includes(l.name)) continue;
      const 开 = await 照限定(() => 以谁的身份(n.userId, () => prisma.customer.findMany({ where: { id: l.customerId }, select: { id: true } })));
      expect(开, `${n.user.name} ${l.name}`).toHaveLength(1);
    }
    for (const l of [a, b]) expect(们.some((n) => n.body.includes(l.name))).toBe(true);
    console.info("[T-1452] 可见分发", 们.map((n) => `${n.user.name}:${[a, b].filter((l) => n.body.includes(l.name)).map((l) => l.name).join("+")}`));
  });

  it("在职负责人：标题和去重键不变", async () => {
    await 归(甲, 主);
    const l = await 新线索(甲);
    await 过(31);
    const 们 = await 超时通知();
    expect(收件(们)).toEqual(["甲"]);
    expect(们[0].title).not.toContain("停用");
    const 链 = await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: l.id } });
    expect(们[0].dedupeKey).toBe(`reply-overdue:${l.id}:${甲.id}:${链.since.toISOString()}`);
  });

  it("没记上：记号撤掉，下一遍补上，只一条", async () => {
    await 归(甲, 主);
    const l = await 新线索(甲);
    await 停(甲);
    const 原 = prisma.entNotice.upsert.bind(prisma.entNotice);
    const 坏 = vi.spyOn(prisma.entNotice, "upsert").mockImplementation(((a: Parameters<typeof 原>[0]) => (a.create.title.startsWith(停用标题) ? Promise.reject(new Error("busy")) : 原(a))) as unknown as typeof prisma.entNotice.upsert);
    await 过(31);
    expect(await 停用的()).toEqual([]);
    expect((await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: l.id } })).overdueAt).toBeNull();
    坏.mockRestore();
    await 过(1);
    await 过(0);
    expect(收件(await 停用的())).toEqual(["主"]);
  });

  it("到点照现有规矩自动转给下一位", async () => {
    await 归(甲, 主);
    const l = await 新线索(甲);
    await 停(甲);
    for (const m of [31, 30, 30, 30]) await 过(m);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: l.id } });
    console.info("[T-1452] 停用者名下到点后负责人", [甲, 乙, 旁].find((x) => x.id === p.ownerId)?.name);
    expect(p.ownerId).not.toBe(甲.id);
  });
});
