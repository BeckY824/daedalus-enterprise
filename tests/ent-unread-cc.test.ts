/**
 * T-0207：超时提醒 15 分钟没读抄送直属上级；超时收回告知直属上级（Even E-1105）。时序边界表见 PR 正文。
 * 时钟全部注入（基准 = 远期某个周一，不依赖真实今天）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 超时通知种类 } from "@/lib/enterprise/reply-overdue";
import { 扫未读抄送, 抄送通知种类, 抄送生效key, 提醒抄送键, 收回告知键 } from "@/lib/enterprise/unread-cc";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 设公司自定日 } from "@/lib/enterprise/cn-workday";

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
  invalidateSettingsCache();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  process.env = { ...环境 };
  忘掉企业版范围();
  invalidateSettingsCache();
});
afterAll(async () => { await prisma.$disconnect(); });

// P-转-64
describe("15 分钟边界", () => {
  it("刚好 15 分钟：抄送上级一次", async () => {
    const pid = await 造项目(销售);
    const 发 = 加(上线, 30);
    const n = await 提醒(销售.id, pid, 发);
    expect(await 扫(加(发, 15))).toMatchObject({ 抄送: 1 });
    const 行 = await 抄送行(上级.id);
    expect(行).toHaveLength(1);
    expect(行[0].dedupeKey).toBe(提醒抄送键(n.id));
  });
  it("14 分 59 秒：不抄；到 15 分钟那一遍才抄", async () => {
    const pid = await 造项目(销售);
    const 发 = 加(上线, 30);
    await 提醒(销售.id, pid, 发);
    expect(await 扫(加(发, 14, 59))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(0);
    expect(await 扫(加(发, 15))).toMatchObject({ 抄送: 1 });
  });
  it("15 分钟内被读：不抄；读后再扫也不抄", async () => {
    const pid = await 造项目(销售);
    const 发 = 加(上线, 30);
    await 提醒(销售.id, pid, 发, 加(发, 10));
    expect(await 扫(加(发, 20))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(0);
  });
  it("已抄不撤、之后不再抄：先抄送 → 设已读 → 再扫，抄送行数仍为 1", async () => {
    const pid = await 造项目(销售);
    const 发 = 加(上线, 30);
    const n = await 提醒(销售.id, pid, 发);
    expect(await 扫(加(发, 15))).toMatchObject({ 抄送: 1 });
    await prisma.entNotice.update({ where: { id: n.id }, data: { readAt: 加(发, 16) } });
    expect(await 扫(加(发, 20))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(1);
  });
});

describe("同一线索多条提醒只抄最新", () => {
  it("一条线索连发多条提醒（首次 / 再 / 晨）：只抄最新那条，一次", async () => {
    const pid = await 造项目(销售);
    const a = await 提醒(销售.id, pid, 加(上线, 30));
    const b = await 提醒(销售.id, pid, 加(上线, 60));
    const c = await 提醒(销售.id, pid, 加(上线, 90));
    expect(await 扫(加(上线, 120))).toMatchObject({ 抄送: 1, 已失效: 2 });
    const 行 = await 抄送行();
    expect(行).toHaveLength(1);
    expect(行[0].dedupeKey).toBe(提醒抄送键(c.id));
    expect([a.id, b.id]).not.toContain(行[0].dedupeKey.slice("unread-cc:".length));
  });
  it("更新的提醒还没满 15 分钟：旧的也不抄（被覆盖），等新的满了再抄新的", async () => {
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 加(上线, 30));
    const 新 = await 提醒(销售.id, pid, 加(上线, 60));
    expect(await 扫(加(上线, 70))).toMatchObject({ 抄送: 0, 已失效: 1 });
    expect(await 扫(加(上线, 75))).toMatchObject({ 抄送: 1 });
    expect((await 抄送行())[0].dedupeKey).toBe(提醒抄送键(新.id));
  });
  it("免打扰前 21:45 的提醒 + 次日 08:45 晨提醒：09:00 那遍只抄晨那条（规则：只抄最新）", async () => {
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 周一("21:45"));
    const 晨 = await 提醒(销售.id, pid, 周二("08:45"));
    expect(await 扫(周二("09:00"))).toMatchObject({ 抄送: 1, 已失效: 1 });
    const 行 = await 抄送行();
    expect(行).toHaveLength(1);
    expect(行[0].dedupeKey).toBe(提醒抄送键(晨.id));
  });
  it("不同线索各抄各的", async () => {
    const p1 = await 造项目(销售);
    const p2 = await 造项目(销售);
    await 提醒(销售.id, p1, 加(上线, 30));
    await 提醒(销售.id, p2, 加(上线, 31));
    expect(await 扫(加(上线, 60))).toMatchObject({ 抄送: 2 });
  });
});

describe("上级的各种情形", () => {
  it("没有直属上级：没人可抄，不兜底给总管理", async () => {
    const pid = await 造项目(老板);
    const 发 = 加(上线, 30);
    await 提醒(老板.id, pid, 发);
    expect(await 扫(加(发, 20))).toMatchObject({ 抄送: 0, 没人可抄: 1 });
    expect(await 抄送行()).toHaveLength(0);
  });
  it("上级就是本人：没人可抄", async () => {
    const 自 = await 造人("自己");
    await prisma.entMember.update({ where: { userId: 自.id }, data: { managerId: 自.id } });
    const pid = await 造项目(自);
    const 发 = 加(上线, 30);
    await 提醒(自.id, pid, 发);
    expect(await 扫(加(发, 20))).toMatchObject({ 抄送: 0, 没人可抄: 1 });
  });
  it("上级已停用：没人可抄", async () => {
    await prisma.user.update({ where: { id: 上级.id }, data: { active: false } });
    const pid = await 造项目(销售);
    const 发 = 加(上线, 30);
    await 提醒(销售.id, pid, 发);
    expect(await 扫(加(发, 20))).toMatchObject({ 抄送: 0, 没人可抄: 1 });
    expect(await 抄送行()).toHaveLength(0);
  });
});

describe("只抄一次", () => {
  it("同一提醒重复扫描：只抄一次", async () => {
    const pid = await 造项目(销售);
    const 发 = 加(上线, 30);
    await 提醒(销售.id, pid, 发);
    await 扫(加(发, 15));
    expect(await 扫(加(发, 16))).toMatchObject({ 抄送: 0 });
    expect(await 扫(加(发, 40))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(1);
  });
  it("两台进程同时扫：站内只有一行，合起来只算一次", async () => {
    const pid = await 造项目(销售);
    const 发 = 加(上线, 30);
    await 提醒(销售.id, pid, 发);
    const [a, b] = await Promise.all([扫未读抄送(加(发, 15)), 扫未读抄送(加(发, 15))]);
    await 等通知推完();
    expect(a.抄送 + b.抄送).toBe(1);
    expect(await 抄送行()).toHaveLength(1);
  });
});

describe("上线那一刻在途的旧提醒不补发", () => {
  it("生效时刻之前发出的提醒（已超过 15 分钟）不抄；生效后发的照抄", async () => {
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 加(上线, -40));
    const 后 = 加(上线, 5);
    const pid2 = await 造项目(销售);
    await 提醒(销售.id, pid2, 后);
    expect(await 扫(加(后, 15))).toMatchObject({ 抄送: 1 });
    expect(await 抄送行()).toHaveLength(1);
  });
  it("没记过生效时刻（第一次扫）：只记时刻、什么都不抄；之前的提醒以后也不抄", async () => {
    await prisma.setting.deleteMany({ where: { key: 抄送生效key } });
    invalidateSettingsCache();
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 加(上线, -60));
    expect(await 扫(上线)).toMatchObject({ 抄送: 0, 收回告知: 0 });
    expect((await prisma.setting.findUnique({ where: { key: 抄送生效key } }))?.value).toContain(上线.toISOString());
    expect(await 扫(加(上线, 30))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(0);
  });
  it("生效值坏了：改写成现在（不补发），之前的提醒不抄，之后发的照抄", async () => {
    await setSetting(抄送生效key, "坏的");
    invalidateSettingsCache();
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 加(上线, 30));
    const 现 = 加(上线, 60);
    expect(await 扫(现)).toMatchObject({ 抄送: 0 });
    expect((await prisma.setting.findUnique({ where: { key: 抄送生效key } }))?.value).toContain(现.toISOString());
    invalidateSettingsCache();
    const pid2 = await 造项目(销售);
    await 提醒(销售.id, pid2, 加(现, 5));
    expect(await 扫(加(现, 20))).toMatchObject({ 抄送: 1 });
    expect(await 抄送行()).toHaveLength(1);
  });
});

describe("免打扰", () => {
  it("夜里到点：不发；第二天上班免打扰结束后仍没读、还在他手上 → 补抄", async () => {
    const pid = await 造项目(销售);
    const 发 = 周一("21:50");
    await 提醒(销售.id, pid, 发);
    expect(await 扫(周一("22:05"))).toMatchObject({ 抄送: 0 });
    expect(await 扫(周二("03:00"))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(0);
    expect(await 扫(周二("08:30"))).toMatchObject({ 抄送: 1 });
  });
  it("免打扰结束时那条线索已不在他手上（已收回 / 手动转走）：不抄提醒", async () => {
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 周一("21:50"));
    await prisma.project.update({ where: { id: pid }, data: { ownerId: 老板.id } });
    expect(await 扫(周二("08:30"))).toMatchObject({ 抄送: 0, 已失效: 1 });
  });
  it("免打扰结束时链已停（他记了有效沟通）：不抄", async () => {
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 周一("21:50"));
    await prisma.entReplyOverdue.create({ data: { projectId: pid, anchorAt: 周一("20:00"), holderId: 销售.id, since: 周一("20:00"), stoppedAt: 周一("23:00") } });
    expect(await 扫(周二("08:30"))).toMatchObject({ 抄送: 0, 已失效: 1 });
  });
  it("周末整天不发，下一个上班日补", async () => {
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 加(上线, 30)); // 周一发的
    // 没读，周六白天不发
    expect(await 扫(周六("10:00"))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(0);
  });
});

describe("收回", () => {
  it("收回即告知直属上级（不等 15 分钟、不看读没读）；重复扫只告知一次", async () => {
    const pid = await 造项目(销售);
    const 于 = 加(上线, 90);
    const n = await 收回(销售.id, pid, 于);
    expect(await 扫(加(于, 1))).toMatchObject({ 收回告知: 1, 抄送: 0 });
    expect(await 扫(加(于, 2))).toMatchObject({ 收回告知: 0 });
    const 行 = await 抄送行(上级.id);
    expect(行).toHaveLength(1);
    expect(行[0].dedupeKey).toBe(收回告知键(n.id));
    expect(行[0].title).toContain("超时收回");
  });
  it("收回与抄送撞在同一遍：只发收回告知一条，提醒那条作废", async () => {
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 加(上线, 30));
    await 收回(销售.id, pid, 加(上线, 60));
    await prisma.project.update({ where: { id: pid }, data: { ownerId: 老板.id } }); // 收回后线索已换人
    expect(await 扫(加(上线, 61))).toMatchObject({ 收回告知: 1, 抄送: 0, 已失效: 1 });
    expect(await 抄送行()).toHaveLength(1);
  });
  it("收回发生在免打扰里：夜里不发，免打扰结束后告知", async () => {
    const pid = await 造项目(销售);
    await 收回(销售.id, pid, 周一("23:00"));
    expect(await 扫(周一("23:10"))).toMatchObject({ 收回告知: 0 });
    expect(await 扫(周二("08:30"))).toMatchObject({ 收回告知: 1 });
  });
  it("收回的原负责人没有上级：不告知", async () => {
    const pid = await 造项目(老板);
    await 收回(老板.id, pid, 加(上线, 30));
    expect(await 扫(加(上线, 31))).toMatchObject({ 收回告知: 0, 没人可抄: 1 });
  });
});

describe("入口：不触发的类型", () => {
  it("转满提醒 / 分到 / 移交待确认 / 别的种类不抄", async () => {
    const 发 = 加(上线, 30);
    for (const [kind, key] of [[超时通知种类, `reply-overdue-full:p1`], ["分配", `assign:1`], ["交接", `handover:1`], ["指定回复", `reply-notice:1`]] as const) {
      await prisma.entNotice.create({ data: { userId: 销售.id, kind, title: "x", body: "", dedupeKey: key, createdAt: 发 } });
    }
    expect(await 扫(加(发, 30))).toMatchObject({ 抄送: 0, 收回告知: 0 });
    expect(await 抄送行()).toHaveLength(0);
  });
  it("超时自动转规则关着：不扫", async () => {
    const { 规则 } = await import("@/lib/enterprise/rules");
    await setSetting(规则.超时自动转.key, false);
    invalidateSettingsCache();
    const pid = await 造项目(销售);
    await 提醒(销售.id, pid, 加(上线, 30));
    expect(await 扫(加(上线, 60))).toMatchObject({ 抄送: 0 });
  });
});
