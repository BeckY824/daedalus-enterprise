/** 通知里的空名字（名称选填）。时钟注入，不依赖真实今天 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 超时通知种类 } from "@/lib/enterprise/reply-overdue";
import { 扫未读抄送, 抄送通知种类, 抄送生效key } from "@/lib/enterprise/unread-cc";
import { 通知里的项目名, 下一步有话, 通知里的客户名 } from "@/lib/enterprise/notice-mask";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 到期提醒扫一遍 } from "@/lib/enterprise/due-notice";
import { 条线撤回转让 } from "@/app/(app)/customers/actions";

const 分 = 60_000;
// 基准 = 远期某个周一的北京零点（毫秒数；默认周一到周五上班、周六日休息），不依赖真实今天
const 周一零点 = 4_076_064_000_000;
const 时分 = (日偏移: number, 时: string) => { const [h, m] = 时.split(":").map(Number); return new Date(周一零点 + 日偏移 * 86_400_000 + (h * 60 + m) * 分); };
const 周一 = (时: string) => 时分(0, 时);
const 周二 = (时: string) => 时分(1, 时);
const 周六 = (时: string) => 时分(5, 时);
const 加 = (t: Date, 分钟: number, 秒 = 0) => new Date(t.getTime() + 分钟 * 分 + 秒 * 1000);

type 人 = { id: string; name: string };
let 上线: Date;
let 序 = 0;
const 环境 = { ...process.env };

async function 造人(name: string, 上级?: string | null): Promise<人> {
  序++;
  const u = await prisma.user.create({ data: { email: `u${序}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸", ...(上级 ? { managerId: 上级 } : {}) } });
  return { id: u.id, name };
}
async function 造项目(owner: 人, 名 = `线索${++序}`) {
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id } })).id;
  return (await prisma.project.create({ data: { name: 名, customerId: cid, ownerId: owner.id, creatorId: owner.id, phase: "线索", node: "潜客培育", bizLine: "内贸" } })).id;
}
/** 发给负责人的超时提醒（键同 reply-overdue.ts 发的） */
async function 提醒(owner: string, pid: string, 发于: Date, 已读?: Date) {
  return prisma.entNotice.create({ data: { userId: owner, kind: 超时通知种类, title: "超时未跟进：x", body: "", dedupeKey: `reply-overdue:${pid}:${owner}:${发于.toISOString()}`, createdAt: 发于, readAt: 已读 ?? null } });
}
async function 收回(原: string, pid: string, 于: Date) {
  return prisma.entNotice.create({ data: { userId: 原, kind: 超时通知种类, title: "超时未跟进已自动收回并分配给其他成员：x", body: "", dedupeKey: `reply-overdue-out:${pid}:${原}:${于.toISOString()}`, createdAt: 于 } });
}
const 抄送行 = (userId?: string) => prisma.entNotice.findMany({ where: { kind: 抄送通知种类, ...(userId ? { userId } : {}) } });
const 扫 = async (t: Date) => { const r = await 扫未读抄送(t); await 等通知推完(); return r; };

let 上级: 人, 销售: 人, 老板: 人;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  设公司自定日([]);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("老板");
  上级 = await 造人("上级", 老板.id);
  销售 = await 造人("销售", 上级.id);
  上线 = 周一("09:00");
  await setSetting(抄送生效key, 上线.toISOString());
  await setSetting("enterprise.rule.org_scope", true); // 按组织看客户：不开就人人不收窄
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  process.env = { ...环境 };
  忘掉企业版范围();
  invalidateSettingsCache();
});
afterAll(async () => { await prisma.$disconnect(); });

describe("通知里不留空名字", () => {
  it("项目名空写客户叫法，有名字原样", () => {
    expect(通知里的项目名("", { name: "", customerNo: 7 })).toContain("客户 ");
    expect(通知里的项目名("", { name: "", shortName: "甲方", customerNo: 7 })).toBe("甲方");
    expect(通知里的项目名("甲项目 ", null)).toBe("甲项目 ");
  });
  it("下一步只剩标点虚字不拼，一个实字照写", () => {
    for (const t of [null, "", "。", "了", "啊！"]) expect(下一步有话(t)).toBe("");
    expect(下一步有话("催")).toBe("催");
  });
  it("超时收回：看得到的上级知道是哪位客户、能点进去", async () => {
    const pid = await 造项目(销售, "");
    await 收回(销售.id, pid, 加(上线, 30));
    await 扫(加(上线, 31));
    const [行] = await 抄送行(上级.id);
    expect(行.title).toMatch(/超时收回：客户\d/);
    expect(行.body).toContain("客户：客户");
    expect(行.link).toBe(`/projects/${pid}`);
  });
  it("超时收回：看不到的不写客户、不带链接", async () => {
    const 外人 = await 造人("外人");
    const pid = await 造项目(外人, "乙线索");
    await prisma.entMember.update({ where: { userId: 外人.id }, data: { line: "外贸" } });
    await prisma.project.update({ where: { id: pid }, data: { bizLine: "外贸" } });
    await 收回(销售.id, pid, 加(上线, 30));
    await 扫(加(上线, 31));
    const [行] = await 抄送行(上级.id);
    expect(行.title).toBe("超时收回：乙线索");
    expect(行.body).not.toContain("客户：");
    expect(行.link).toBeNull();
  });
  it("到期提醒链路：下一步只剩标点不拼，项目名空写客户叫法；有话原样", async () => {
    const 空 = await 造项目(销售, "");
    const 有 = await 造项目(销售, "甲项目");
    await prisma.project.update({ where: { id: 空 }, data: { nextStepAt: 周一("14:00"), nextStepText: "。" } });
    await prisma.project.update({ where: { id: 有 }, data: { nextStepAt: 周一("14:00"), nextStepText: "寄样" } });
    await 到期提醒扫一遍(周一("15:00"));
    await 等通知推完();
    const 行 = (pid: string) => prisma.entNotice.findFirstOrThrow({ where: { userId: 销售.id, link: `/projects/${pid}?focus=next` } });
    expect((await 行(空)).title).toMatch(/项目下一步今天到期：客户\d/);
    expect((await 行(空)).body).toMatch(/^到期日 /);
    expect((await 行(有)).title).toBe("项目下一步今天到期：甲项目");
    expect((await 行(有)).body).toMatch(/^寄样 · 到期日 /);
  });
  it("转让撤回链路：客户没填名称时标题写编号", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(周一("12:00"));
    const 总 = await 造人("总管");
    await prisma.user.update({ where: { id: 总.id }, data: { role: "ADMIN" } });
    await prisma.entMember.update({ where: { userId: 总.id }, data: { bizRole: "director" } });
    const 接手 = await 造人("接手", 上级.id);
    const c = await prisma.customer.create({ data: { name: "", customerNo: 77, phone: "", salesOwnerId: 接手.id } });
    await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 销售.id, fromOwnerId: 销售.id, toOwnerId: 接手.id, kind: "assign", at: 周一("11:00") } });
    mocks.user = { ...mocks.user, id: 总.id, name: 总.name, role: "ADMIN" };
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    await 等通知推完();
    const 行 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 接手.id, title: { startsWith: "转让被条线总管理撤回" } } });
    expect(行.title).toBe(`转让被条线总管理撤回：${通知里的客户名(c)}`);
    expect(通知里的客户名(c)).toContain("77");
  });
});
