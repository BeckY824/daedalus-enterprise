/**
 * T-1334：重复咨询满 90 分钟没人选，给上级放一条要处理「安排谁回客户」；什么时候自动消掉。数据全是编造的，时刻只跟当前时刻算。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => null, currentUser: async () => null, getCurrentUser: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完, notify } from "@/lib/enterprise/notify";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 活跃支重复咨询, 选重复咨询待办, 扫重复咨询待办, 超时分钟 } from "@/lib/enterprise/repeat-inquiry-v1";

// 注入的固定时钟（某个周三北京 10:00；只假 Date，定时器照走。原来的数是凌晨 2 点，夜里停表后要真在白天）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_796_000_000);

const 分 = 60_000;
async function 人(id: string, bizRole: string, managerId?: string, active = true) {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name: id, title: "", role: "SALES", password: "x", active } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name: u.name };
}
const 跑 = <R,>(f: () => Promise<R>) => { 忘掉企业版范围(); return 以谁的身份("sales2", f); };

/** 建现场、触发一条重复咨询（时钟往前拨，让扫描时刻落在现在之前） */
async function 现场(情形: "直属上级" | "上级停用" | "只有系统管理员" = "直属上级") {
  const 总 = await 人("dir1", "director");
  const 销管 = 情形 === "只有系统管理员" ? null : await 人("mgr1", "sales_mgr", 总.id, 情形 !== "上级停用");
  const 负责人 = await 人("owner1", "sales", 销管?.id);
  const 乙 = await 人("sales2", "sales", 销管?.id);
  const 客户 = await prisma.customer.create({ data: { name: "编的客户", phone: "13800138000", salesOwnerId: 负责人.id } });
  const 项目 = await prisma.project.create({ data: { name: "编的项目", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "线索", node: "线索验证" } });
  const T = new Date(Date.now() - (超时分钟 + 1) * 分);
  await 跑(() => 活跃支重复咨询({ 我: 乙, customerId: 客户.id, projectId: 项目.id, ownerId: 负责人.id, 渠道: "编的渠道", 联系人: "编的人", 原文: "想再了解一下", 现在: T }));
  const 到点 = new Date(T.getTime() + 超时分钟 * 分);
  return { 总, 销管, 负责人, 乙, 客户, 项目, 到点 };
}
type 场 = Awaited<ReturnType<typeof 现场>>;
const 扫 = async (x: 场) => { await 扫重复咨询待办(x.到点); await 等通知推完(); };
const 上级条 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "repeat-todo-timeout:" } } });
async function 态(userId: string) {
  const [n] = await prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: "repeat-todo-timeout:" } } });
  忘掉企业版范围();
  return (await 消息现况们({ id: userId, role: "" }, [{ id: n.id }]))[n.id];
}
let 序 = 0;
const 记沟通 = async (x: 场, ownerId: string, content = "约好下周带样机到现场演示参数", type = "PHONE") => {
  const f = await prisma.followUp.create({ data: { id: `f${++序}`, type, title: "回访", content, status: "已完成", occurredAt: new Date(), customerId: x.客户.id, ownerId } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: x.项目.id, node: "线索验证" } });
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("重复咨询超时：上级一条要处理", () => {
  it("有直属上级：上级收到一条要处理，负责人不变", async () => {
    const x = await 现场();
    await 扫(x);
    expect((await 上级条()).map((n) => n.userId)).toEqual([x.销管!.id]);
    expect(await 态(x.销管!.id)).toEqual({ 态: "要办" });
    expect((await prisma.project.findUnique({ where: { id: x.项目.id } }))?.ownerId).toBe(x.负责人.id);
  });

  it.each(["上级停用", "只有系统管理员"] as const)("%s：给总管理（系统管理员也是总管理），不给组员发", async (情形) => {
    const x = await 现场(情形);
    await 扫(x);
    expect((await 上级条()).map((n) => n.userId)).toEqual([x.总.id]);
    expect(await 态(x.总.id)).toEqual({ 态: "要办" });
  });

  it.each(["上级", "负责人"] as const)("%s记了有效沟通：自动消掉", async (谁) => {
    const x = await 现场();
    await 扫(x);
    await 记沟通(x, 谁 === "上级" ? x.销管!.id : x.负责人.id);
    expect(await 态(x.销管!.id)).toEqual({ 态: "已办", 话: "已沟通" });
  });

  it("无效沟通不消；上级安排的别人记了有效沟通就消掉", async () => {
    const x = await 现场();
    await 扫(x);
    await 记沟通(x, x.销管!.id, "好的", "PHONE");
    await 记沟通(x, x.乙.id, "好的", "PHONE");
    expect(await 态(x.销管!.id)).toEqual({ 态: "要办" });
    await 记沟通(x, x.乙.id);
    expect(await 态(x.销管!.id)).toEqual({ 态: "已办", 话: "已沟通" });
  });

  it.each([
    ["转给别人", (x: 场) => ({ ownerId: x.乙.id }), "已转走"],
    ["进公海", () => ({ pooledAt: new Date() }), "已处理"],
    ["结束", () => ({ result: "丢单" }), "已处理"],
    ["删除", () => ({ deletedAt: new Date() }), "已处理"],
  ] as const)("项目%s：消掉", async (_名, 改, 话) => {
    const x = await 现场();
    await 扫(x);
    await prisma.project.update({ where: { id: x.项目.id }, data: 改(x) });
    expect(await 态(x.销管!.id)).toEqual({ 态: "已办", 话 });
  });

  it("扫两遍不重复发", async () => {
    const x = await 现场();
    await 扫(x);
    await 扫(x);
    expect(await 上级条()).toHaveLength(1);
  });

  it("90 分钟内已选：不发", async () => {
    const x = await 现场();
    const t = await prisma.entRepeatTodo.findFirst();
    忘掉企业版范围();
    expect((await 选重复咨询待办(x.负责人, t!.id, { 自己跟: true })).ok).toBe(true);
    await 扫(x);
    expect(await 上级条()).toHaveLength(0);
  });

  it("上线前发出的旧通知（键不带「:安排」）保持只看", async () => {
    const x = await 现场();
    const t = await prisma.entRepeatTodo.findFirst();
    await notify([x.销管!.id], { kind: "重复咨询", title: "旧通知", body: "旧正文", link: `/projects/${x.项目.id}`, key: `repeat-todo-timeout:${t!.id}` });
    await 等通知推完();
    expect(await 态(x.销管!.id)).toEqual({ 态: "只看" });
  });
});
