/**
 * E-490 A：超时自动转满 3 次留最后一位、只提醒直属上级（销售建的）/ 直属市场管理（市场建的）（P-转-48、E-532）；公司自定放假日 / 补班日（P-转-49）。
 * 放假日让按工作日算的时限顺延、补班日算工作日（超时转、合并申请 5 个工作日、离职交接 15 个工作日共用 cn-workday.是工作日）；
 * 只有系统管理员能改、改动留一条操作日志。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } as Record<string, unknown> }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import {
  超时转扫一遍, 转满提醒人, 我超时未跟进的, 不执行, 超时提醒到期, 盘点超时链, 已自动转次数, 自动转上限, 转满话, 超时通知种类, 超时转生效key, 历史起算key, 转满汇总前缀, 忘掉已提醒转满, 转满提醒留痕动作, 超时时限们, 超时短沟通提示,
} from "@/lib/enterprise/reply-overdue";
import { 是工作日, 规整公司自定日, 设公司自定日, 刷新公司自定日, 公司自定日key, 公司自定日实体, 设交接节假日起, 交接节假日起key } from "@/lib/enterprise/cn-workday";
import { 读组织于 } from "@/lib/enterprise/org";
import { 到期时刻 } from "@/lib/enterprise/merge-request";
import { 工作日数 } from "@/lib/enterprise/tri-state";
import { 读公司自定日, 存公司自定日 } from "@/app/(app)/settings/holiday-actions";
import { 节假日表 } from "@/lib/enterprise/cn-workday";
import { 北京日, 北京日期 } from "./helpers/beijing-date";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);

/**
 * 基准日（不写死年月日）：从北京「今天往前 14 天」起向前找一个周一 M，要求 M～M+4 是工作日（周一到周五）、M+5 周六 M+6 周日不上班、
 * M+7～M+9 又是工作日（按 cn-workday.是工作日 判，不要求周几以外的巧合）；用例里的日期都按 M 的偏移算：
 * 周五 = M+4（原用例的周五那一天），周六 / 周日 / 下周一 = M+5 / 6 / 7，周二 = M+1。
 */
const 日加 = (日: string, n: number) => 北京日(new Date(Date.parse(`${日}T00:00:00Z`) + n * 86400e3));
const 基准周一 = (() => {
  let 日 = 日加(北京日期(-14), 0);
  while (new Date(`${日}T00:00:00Z`).getUTCDay() !== 1) 日 = 日加(日, -1);
  for (let i = 0; i < 300; i++, 日 = 日加(日, -7)) {
    const 上班 = [0, 1, 2, 3, 4, 7, 8, 9].every((n) => 是工作日(日加(日, n)));
    if (上班 && !是工作日(日加(日, 5)) && !是工作日(日加(日, 6))) return 日;
  }
  throw new Error("找不到符合条件的基准周一");
})();
const 距基准 = (n: number) => 日加(基准周一, n);
const 周二 = 距基准(1), 周五 = 距基准(4), 周六 = 距基准(5), 周日 = 距基准(6), 下周一 = 距基准(7);

/** 节假日表里挑出来的：一个周一到周五的法定放假日、一个调休上班的周末（不写死哪一年哪一天） */
const 表内法定假日 = (() => {
  for (const 年 of Object.keys(节假日表).map(Number).sort((a, b) => b - a)) {
    for (const [起] of [...节假日表[年].放假].reverse()) if (![0, 6].includes(new Date(`${起}T00:00:00Z`).getUTCDay())) return 起;
  }
  throw new Error("节假日表里没有周中的法定放假日");
})();
const 表内调休上班日 = (() => {
  for (const 年 of Object.keys(节假日表).map(Number).sort((a, b) => b - a)) if (节假日表[年].上班.length) return 节假日表[年].上班.at(-1)!;
  throw new Error("节假日表里没有调休上班日");
})();
/** 一个法定放假日 H（周五）前后：H-4 周一挂起、H+3 周一结束，中间 H-3～H-1 上班，H 放假 */
const 假日周五 = (() => {
  for (const 年 of Object.keys(节假日表).map(Number).sort((a, b) => b - a)) {
    for (const [起] of 节假日表[年].放假) {
      if (new Date(`${起}T00:00:00Z`).getUTCDay() === 5 && !是工作日(起) && [-3, -2, -1, 3].every((n) => 是工作日(日加(起, n)))) return 起;
    }
  }
  throw new Error("节假日表里没有周五开头的放假安排");
})();

type 人 = { id: string; name: string };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人, 丁: 人, 市管: 人, 市场成员: 人, 别的市管: 人;
async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
let 序 = 0;
async function 建线索(owner: 人, 创建人: 人, replyEndAt: Date) {
  序++;
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}` } } } })).id;
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: owner.id, creatorId: 创建人.id, phase: "线索", node: "潜客培育", bizLine: "内贸", replyEndAt, createdAt: new Date() } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: owner.id, fromUserId: 创建人.id, byUserId: 创建人.id, month: 周五.slice(0, 7), counted: false, createdAt: p.createdAt } });
  return p.id;
}
const 满通知 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 超时通知种类, dedupeKey: { startsWith: 转满汇总前缀 } } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  设公司自定日([]);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  甲 = await 造人("jia", "甲");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  丁 = await 造人("ding", "丁");
  市管 = await 造人("mm", "市管");
  别的市管 = await 造人("mm2", "别的市管");
  市场成员 = await 造人("mkt", "市场成员");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 甲.id, bizRole: "sales", line: "内贸" },
      { userId: 乙.id, bizRole: "sales", line: "内贸" },
      { userId: 丙.id, bizRole: "sales", line: "内贸" },
      { userId: 丁.id, bizRole: "sales", line: "内贸" },
      { userId: 市管.id, bizRole: "marketing_mgr" },
      { userId: 别的市管.id, bizRole: "marketing_mgr" },
      { userId: 市场成员.id, bizRole: "channel_ops", managerId: 市管.id },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止" });
  await setSetting(超时转生效key, 京(`${距基准(-300)} 00:00`).toISOString());
  invalidateSettingsCache();
  登录.user = { id: 老板.id, name: 老板.name, email: "boss", role: "SALES", title: "", avatar: null };
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); 设公司自定日([]); 设交接节假日起(null); });
afterAll(async () => { await prisma.$disconnect(); });

/** 按基准周五那几遍的时刻走满三次自动转（16:00 提醒、16:30 转，17:30 提醒、18:00 转，19:00 提醒、19:30 转） */
async function 走三次() {
  for (const t of ["16:00", "16:30", "17:30", "18:00", "19:00", "19:30"]) await 超时转扫一遍(京(`${周五} ${t}`));
}

describe("P-转-48 转满 3 次留在最后一位", () => {
  it("满 3 次不再转：留在最后一位手里，再提醒本人一次写明不会再转；只提醒建线索的人的直属市场管理一条，别的市场管理、总管理都不收", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    expect(await 已自动转次数(id)).toBe(自动转上限);
    const 最后 = (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
    expect(最后).not.toBe(甲.id); // 转了 3 次，已经不在最初那位手里
    expect(await 满通知(市管.id)).toHaveLength(0); // 还没到第 4 次该转的点
    expect(await 超时转扫一遍(京(`${周五} 20:30`))).toMatchObject({ 提醒: 1, 转出: 0 });
    const 提 = (await prisma.entNotice.findMany({ where: { userId: 最后, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } })).at(-1)!;
    expect(提.body).toContain(转满话);
    expect(提.body).not.toContain("会自动收回");
    expect(提.body.split("不会再自动转走").length - 1).toBe(1); // 转满话里已有，不再追加括号句
    expect(提.body).not.toContain("次超时提醒");
    // 到第 4 次该转的点：不转
    expect(await 超时转扫一遍(京(`${周五} 21:00`))).toMatchObject({ 转出: 0, 没转成: 0 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId).toBe(最后);
    expect(await 已自动转次数(id)).toBe(3);
    const 满 = await 满通知(市管.id);
    expect(满).toHaveLength(1);
    expect(满[0].title).toContain("已满 3 次");
    expect(满[0].body).toContain("留在最后一位手里");
    for (const 别人 of [别的市管, 老板, 市场成员, 乙, 丙, 丁]) expect(await 满通知(别人.id)).toHaveLength(0);
    // 再扫几遍：不重复发、也不转
    await 超时转扫一遍(京(`${周五} 21:01`));
    await 超时转扫一遍(京(`${周五} 21:30`));
    expect(await 满通知(市管.id)).toHaveLength(1);
    expect(await 已自动转次数(id)).toBe(3);
    // 盘点：下一步不是转；首页「离超时」不再有转走倒计时
    const 行 = (await 盘点超时链(京(`${周五} 21:31`))).find((r) => r.id === id);
    expect(行?.下一步 ?? null).toBeNull();
  });

  it("重启（清内存）且站内转满通知被清理后再扫：不重发，靠操作日志留痕认「发过」", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 满通知(市管.id)).toHaveLength(1);
    const 痕 = await prisma.auditLog.findMany({ where: { action: 转满提醒留痕动作, entity: "Project", entityId: id } });
    expect(痕).toHaveLength(1);
    expect(JSON.parse(痕[0].detail!)).toEqual({ to: 市管.id });
    // 模拟重启 + 通知表被清理
    忘掉已提醒转满();
    await prisma.entNotice.deleteMany({ where: { userId: 市管.id, dedupeKey: { startsWith: 转满汇总前缀 } } });
    await 超时转扫一遍(京(`${周五} 21:01`));
    await 超时转扫一遍(京(`${周五} 21:30`));
    expect(await 满通知(市管.id)).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { action: 转满提醒留痕动作, entityId: id } })).toBe(1);
  });

  it("转满提醒 notify 没发出去（返回 0 且通知不存在）：不留痕、不进已提醒，下一遍再试能发", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const 真 = prisma.entNotice.upsert.bind(prisma.entNotice) as any;
    const spy = vi.spyOn(prisma.entNotice, "upsert").mockImplementation(((a: { create: { dedupeKey?: string | null } }) => (a.create.dedupeKey?.startsWith(转满汇总前缀) ? Promise.reject(new Error("SQLITE_BUSY")) : 真(a))) as never);
    await 超时转扫一遍(京(`${周五} 21:00`));
    spy.mockRestore();
    expect(await 满通知(市管.id)).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { action: 转满提醒留痕动作, entityId: id } })).toBe(0);
    await 超时转扫一遍(京(`${周五} 21:30`));
    expect(await 满通知(市管.id)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: 转满提醒留痕动作, entityId: id } })).toBe(1);
  });

  it("转满提醒 notify 返回 0 但通知其实已写进去：照常留痕", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const 真 = prisma.entNotice.upsert.bind(prisma.entNotice) as any;
    const spy = vi.spyOn(prisma.entNotice, "upsert").mockImplementation((async (a: { create: { dedupeKey?: string | null } }) => {
      const r = await 真(a);
      if (a.create.dedupeKey?.startsWith(转满汇总前缀)) throw new Error("写成了但报错");
      return r;
    }) as never);
    await 超时转扫一遍(京(`${周五} 21:00`));
    spy.mockRestore();
    expect(await 满通知(市管.id)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: 转满提醒留痕动作, entityId: id } })).toBe(1);
  });

  it("历史起算类型的线索（没有分配记录、老线索进链）同样只自动转 3 次：转满后留最后一位、只提醒建线索人的直属市场管理", async () => {
    const cid = (await prisma.customer.create({ data: { name: "老客户", phone: "", salesOwnerId: 甲.id, contacts: { create: { name: "老联系人", phone: "13900009999" } } } })).id;
    const p = await prisma.project.create({ data: { name: "老线索", customerId: cid, ownerId: 甲.id, creatorId: 市场成员.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京(`${距基准(-60)} 00:00`) } });
    await setSetting(历史起算key, 京(`${周二} 00:00`).toISOString());
    invalidateSettingsCache();
    // E-994 5B：历史起算 00:00 落免打扰 → 周二 08:30 起算（旧口径 08:00），09:00 提醒、09:30 再提醒、10:00 转；接手人从被收回那一刻起算：
    // 10:30 / 11:00 / 11:30 转；12:00 / 12:30 / 13:00 转（共 3 次）
    for (const t of ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00"]) await 超时转扫一遍(京(`${周二} ${t}`));
    expect(await 已自动转次数(p.id)).toBe(自动转上限);
    const 最后 = (await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).ownerId;
    expect(最后).not.toBe(甲.id);
    // 第 4 次（E-994 5B，整体后移 30 分钟）：13:30 提醒（写明不再转）、14:00 再提醒、14:30 该收回的点不转，只提醒直属市场管理一条
    expect(await 超时转扫一遍(京(`${周二} 13:30`))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(京(`${周二} 14:00`))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(京(`${周二} 14:30`))).toMatchObject({ 转出: 0, 没转成: 0 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).ownerId).toBe(最后);
    expect(await 已自动转次数(p.id)).toBe(3);
    expect(await 满通知(市管.id)).toHaveLength(1);
    for (const 别人 of [别的市管, 老板, 市场成员]) expect(await 满通知(别人.id)).toHaveLength(0);
    await 超时转扫一遍(京(`${周二} 15:00`));
    expect(await 已自动转次数(p.id)).toBe(3);
    expect(await 满通知(市管.id)).toHaveLength(1);
  });

  it("销售自建的第一位转走也计入 3 次：自建和接手人都是 30/60/90，转 3 次满，第 4 次不转、只提醒建线索人的直属上级一条，首页没有转走倒计时", async () => {
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 老板.id } });
    忘掉企业版范围();
    const cid = (await prisma.customer.create({ data: { name: "自建客户", phone: "", salesOwnerId: 甲.id, contacts: { create: { name: "自建联系人", phone: "13900008888" } } } })).id;
    const p = await prisma.project.create({ data: { name: "自建线索", customerId: cid, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京(`${周五} 10:00`) } });
    // 自建第一位：10:00 起算，10:30 提醒、11:00 再提醒、11:30 转（第 1 次）；接手人 12:00 / 12:30 / 13:00 转；13:30 / 14:00 / 14:30 转（第 3 次）
    for (const t of ["10:29", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30", "14:00", "14:30"]) await 超时转扫一遍(京(`${周五} ${t}`));
    expect(await 已自动转次数(p.id)).toBe(自动转上限);
    const 最后 = (await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).ownerId;
    // 第 4 次：15:00 提醒（写明不再转）、15:30 再提醒、16:00 该收回的点不转
    expect(await 超时转扫一遍(京(`${周五} 15:00`))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(京(`${周五} 15:30`))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(京(`${周五} 16:00`))).toMatchObject({ 转出: 0, 没转成: 0 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).ownerId).toBe(最后);
    expect(await 已自动转次数(p.id)).toBe(3);
    expect(await 满通知(老板.id)).toHaveLength(1);
    const 首页 = (await 我超时未跟进的(最后)).find((x) => x.id === p.id);
    expect(首页).toBeTruthy();
    expect(首页!.转走于).toBeNull();
  });

  it("转满已提醒后清理通知记录：不再发第二次（链不再每分钟重查）", async () => {
    await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 满通知(市管.id)).toHaveLength(1);
    await prisma.entNotice.deleteMany({ where: { dedupeKey: { startsWith: 转满汇总前缀 } } });
    await 超时转扫一遍(京(`${周五} 21:01`));
    await 超时转扫一遍(京(`${周五} 21:30`));
    expect(await 满通知(市管.id)).toHaveLength(0);
  });

  it("3 次按这条项目一共算：链记录整行没了（重新分出去）也不重数", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    await prisma.entReplyOverdue.deleteMany({ where: { projectId: id } });
    expect(await 已自动转次数(id)).toBe(3);
  });

  it("转满后首页时限仍是「超时」不是「转走」，超时短沟通提示仍有提示（lead-giveup 首页不退回「还剩 N 天可放弃」）", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`)); // 转满后提醒本人一次
    expect(await 已自动转次数(id)).toBe(3);
    const 最后 = (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
    const 时限 = (await 超时时限们([{ id, 接手于: 京(`${周五} 20:31`) }], 京(`${周五} 20:31`))).get(id);
    expect(时限).toBeTruthy();
    expect(时限!.种).toBe("超时");
    expect(时限!.种).not.toBe("转走");
    const p = await prisma.project.findUniqueOrThrow({ where: { id } });
    const f = await prisma.followUp.create({ data: { type: "WECHAT", content: "加微信", occurredAt: 京(`${周五} 20:31`), createdAt: 京(`${周五} 20:31`), title: "", status: "已完成", customerId: p.customerId, ownerId: 最后 } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: id, node: p.node } });
    expect(await 超时短沟通提示(f.id, 京(`${周五} 20:32`))).toBe("太短");
  });

  it("手动转、主动放弃的转移记录不计入 3 次（只数系统自动转）", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    const 行 = { projectId: id, fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育", fromOwnerId: 甲.id, toOwnerId: 乙.id };
    await prisma.projectNodeLog.createMany({
      data: [
        { ...行, userId: 老板.id, kind: "transfer", reason: "手动转给乙" },
        { ...行, userId: 甲.id, kind: "transfer", reason: "主动放弃" },
        { ...行, userId: 甲.id, kind: "pool-release", reason: "主动放弃" },
      ],
    });
    expect(await 已自动转次数(id)).toBe(0);
  });

  it("转满后手动换人：新负责人仍不自动转，直属上级不再收第二条汇总", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 满通知(市管.id)).toHaveLength(1);
    const 旧 = (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
    const 新 = [甲, 乙, 丙, 丁].find((x) => x.id !== 旧)!;
    await prisma.project.update({ where: { id }, data: { ownerId: 新.id } });
    await prisma.projectNodeLog.create({ data: { projectId: id, userId: 老板.id, kind: "transfer", fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育", fromOwnerId: 旧, toOwnerId: 新.id, reason: "手动换人" } });
    expect(await 已自动转次数(id)).toBe(3);
    for (const t of [`${周六} 09:30`, `${周六} 10:30`, `${周六} 11:30`, `${周六} 14:00`, `${周六} 16:00`]) {
      expect(await 超时转扫一遍(京(t))).toMatchObject({ 转出: 0 });
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId).toBe(新.id);
    expect(await 满通知(市管.id)).toHaveLength(1);
  });

  it("没满 3 次照转（第 3 次还能转出去）", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    for (const t of ["16:00", "16:30", "17:30", "18:00"]) await 超时转扫一遍(京(`${周五} ${t}`));
    expect(await 已自动转次数(id)).toBe(2);
    await 超时转扫一遍(京(`${周五} 19:00`));
    expect(await 超时转扫一遍(京(`${周五} 19:30`))).toMatchObject({ 转出: 1 });
    expect(await 已自动转次数(id)).toBe(3);
  });

  it("建线索的人没有直属市场管理：不提醒任何人（不往上抄送总管理），线索照样不再转", async () => {
    const id = await 建线索(甲, 老板, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    expect(await 超时转扫一遍(京(`${周五} 21:00`))).toMatchObject({ 转出: 0 });
    expect(await 已自动转次数(id)).toBe(3);
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: 转满汇总前缀 } } })).toBe(0);
  });

  it("E-532 销售建的线索转满：提醒建线索人的直属上级一条（不要求是市场管理），他的上级、市场管理都不收", async () => {
    const 销管 = await 造人("sm", "销管");
    const 销管上级 = await 造人("smu", "销管上级");
    await prisma.entMember.createMany({ data: [{ userId: 销管上级.id, bizRole: "director" }, { userId: 销管.id, bizRole: "sales_mgr", managerId: 销管上级.id }] });
    await prisma.entMember.update({ where: { userId: 丁.id }, data: { managerId: 销管.id } });
    忘掉企业版范围();
    const id = await 建线索(甲, 丁, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 已自动转次数(id)).toBe(3);
    const 满 = await 满通知(销管.id);
    expect(满).toHaveLength(1);
    expect(满[0].body).toContain("留在最后一位手里");
    for (const 别人 of [销管上级, 市管, 别的市管, 老板, 丁]) expect(await 满通知(别人.id)).toHaveLength(0);
    await 超时转扫一遍(京(`${周五} 21:30`));
    expect(await 满通知(销管.id)).toHaveLength(1);
  });

  it("转满后第 4 次「转」落在不执行时段（提醒发在北京 21:45，转点 22:15）：转为「再提醒」也记转满，直属上级收 1 条汇总、不转出、再扫不重发", async () => {
    const id = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    expect(await 已自动转次数(id)).toBe(自动转上限);
    const 最后 = (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
    expect(await 超时转扫一遍(京(`${周五} 21:45`))).toMatchObject({ 提醒: 1, 转出: 0 });
    for (const t of [`${周五} 22:00`, `${周五} 23:30`, `${周六} 09:30`, `${周日} 09:30`, `${下周一} 09:30`]) {
      expect(await 超时转扫一遍(京(t))).toMatchObject({ 转出: 0 });
    }
    expect(await 满通知(市管.id)).toHaveLength(1);
    expect(await 已自动转次数(id)).toBe(3);
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId).toBe(最后);
    await 超时转扫一遍(京(`${下周一} 10:30`));
    expect(await 满通知(市管.id)).toHaveLength(1);
  });

  it("E-532 销售建的线索转满、他没有直属上级：只记日志，谁都不提醒", async () => {
    const id = await 建线索(甲, 丁, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 已自动转次数(id)).toBe(3);
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: 转满汇总前缀 } } })).toBe(0);
  });

  it("E-532 离职的销售建的线索转满：按销售处理，提醒他离职前的直属上级（销售管理）一条", async () => {
    const 销管 = await 造人("sm2", "销管2");
    await prisma.entMember.create({ data: { userId: 销管.id, bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: 丁.id }, data: { managerId: 销管.id } });
    忘掉企业版范围();
    // E-994 5B：转 3 次在 3.5 小时内连着转，冷却里的原负责人不再挑（E-926），停用一位后 4 位销售只剩 2 位可接 → 补第 5 位销售，保持「转满 3 次」
    const 戊 = await 造人("wu", "戊");
    await prisma.entMember.create({ data: { userId: 戊.id, bizRole: "sales", line: "内贸" } });
    const id = await 建线索(甲, 丁, 京(`${周五} 15:00`));
    await prisma.user.update({ where: { id: 丁.id }, data: { active: false } });
    忘掉企业版范围();
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 已自动转次数(id)).toBe(3);
    expect(await 满通知(销管.id)).toHaveLength(1);
    for (const 别人 of [市管, 别的市管, 老板]) expect(await 满通知(别人.id)).toHaveLength(0);
  });

  it("E-532 多位离职销售转满提醒：角色在建组织时一并读好，之后查提醒人不再碰库（T-0177）", async () => {
    const 销管 = await 造人("sm3", "销管3");
    await prisma.entMember.create({ data: { userId: 销管.id, bizRole: "sales_mgr" } });
    await prisma.entMember.updateMany({ where: { userId: { in: [乙.id, 丙.id, 丁.id] } }, data: { managerId: 销管.id } });
    await prisma.user.updateMany({ where: { id: { in: [乙.id, 丙.id, 丁.id] } }, data: { active: false } });
    忘掉企业版范围();
    const org = await 读组织于(prisma);
    const 查 = [vi.spyOn(prisma.entMember, "findMany"), vi.spyOn(prisma.entMember, "findUnique"), vi.spyOn(prisma.entMember, "findFirst")];
    for (const u of [乙, 丙, 丁]) expect(转满提醒人(org, u.id)).toEqual([销管.id]);
    for (const q of 查) expect(q).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("E-532 既是销售又是市场的人建的线索转满：按销售处理，提醒直属上级（不是市场管理也收）", async () => {
    await prisma.entMember.update({ where: { userId: 丁.id }, data: { bizRole: "sales,channel_ops", managerId: 乙.id } });
    忘掉企业版范围();
    const id = await 建线索(甲, 丁, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 已自动转次数(id)).toBe(3);
    expect(await 满通知(乙.id)).toHaveLength(1);
    expect(await 满通知(市管.id)).toHaveLength(0);
  });

  it("E-532 销售的直属上级是普通销售（没有管理角色）：照样收 1 条", async () => {
    await prisma.entMember.update({ where: { userId: 丁.id }, data: { managerId: 乙.id } });
    忘掉企业版范围();
    const id = await 建线索(甲, 丁, 京(`${周五} 15:00`));
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 已自动转次数(id)).toBe(3);
    expect(await 满通知(乙.id)).toHaveLength(1);
  });

  it("E-532 销售的直属上级已停用：只记日志不报错，谁都不提醒", async () => {
    await prisma.entMember.update({ where: { userId: 丁.id }, data: { managerId: 乙.id } });
    忘掉企业版范围();
    // E-994 5B：转 3 次在 3.5 小时内连着转，冷却里的原负责人不再挑（E-926），停用一位后 4 位销售只剩 2 位可接 → 补第 5 位销售，保持「转满 3 次」
    const 戊 = await 造人("wu", "戊");
    await prisma.entMember.create({ data: { userId: 戊.id, bizRole: "sales", line: "内贸" } });
    const id = await 建线索(甲, 丁, 京(`${周五} 15:00`));
    await prisma.user.update({ where: { id: 乙.id }, data: { active: false } });
    忘掉企业版范围();
    await 走三次();
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    expect(await 已自动转次数(id)).toBe(3);
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: 转满汇总前缀 } } })).toBe(0);
  });

  it("同一位市场管理同一轮两条线索都满了：合成一条汇总（E-496），不逐条发", async () => {
    const a = await 建线索(甲, 市场成员, 京(`${周五} 15:00`));
    const b = await 建线索(乙, 市场成员, 京(`${周五} 15:00`));
    await 走三次();
    expect(await 已自动转次数(a)).toBe(3);
    expect(await 已自动转次数(b)).toBe(3);
    await 超时转扫一遍(京(`${周五} 20:30`));
    await 超时转扫一遍(京(`${周五} 21:00`));
    const 满 = await 满通知(市管.id);
    expect(满).toHaveLength(1);
    expect(满[0].title).toContain("2 条线索");
  });
});

describe("P-转-49 公司自定放假日 / 补班日", () => {
  it("是工作日：公司放假日不算、周末补班日算、压过国务院表（节后调休上班日定成放假、法定放假日定成补班）", () => {
    expect(是工作日(距基准(2))).toBe(true);
    expect(是工作日(表内法定假日)).toBe(false);
    expect(是工作日(表内调休上班日)).toBe(true);
    设公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "" }, { 日: 距基准(5), 类型: "补班", 说明: "" }, { 日: 表内法定假日, 类型: "补班", 说明: "" }, { 日: 表内调休上班日, 类型: "放假", 说明: "" }]);
    expect(是工作日(距基准(2))).toBe(false);
    expect(是工作日(距基准(5))).toBe(true); // 周六补班
    expect(是工作日(表内法定假日)).toBe(true); // 法定放假日公司定补班
    expect(是工作日(表内调休上班日)).toBe(false); // 国务院的调休上班日公司定放假
    expect(是工作日(距基准(6))).toBe(false); // 没动的周日
    设公司自定日([]);
    expect(是工作日(距基准(2))).toBe(true);
  });

  it("规整：坏日期、坏类型丢掉，同一天留最后一条，按日期排", () => {
    expect(规整公司自定日([
      { 日: 距基准(3), 类型: "放假", 说明: "a" }, { 日: `${周五.slice(0, 4)}-02-30`, 类型: "放假" }, { 日: 距基准(1), 类型: "加班" },
      { 日: 距基准(3), 类型: "补班", 说明: " b " }, { 日: 距基准(-3), 类型: "放假" }, null, "x",
    ])).toEqual([{ 日: 距基准(-3), 类型: "放假", 说明: "" }, { 日: 距基准(3), 类型: "补班", 说明: "b" }]);
    expect(规整公司自定日("不是数组")).toEqual([]);
  });

  it("超时转：放假日整天不执行、提醒顺延到下一个工作日 08:30；周六补班日照常计时", () => {
    // E-994 5B：免打扰止点 08:30，顺延落点 08:30（原 09:00 是 E-978 旧口径）
    // 周二 21:30 起算：22:30 该提醒落夜里 → 次日 08:30；次日是公司放假日 → 再下一天 08:30
    expect(超时提醒到期(京(`${距基准(1)} 21:30`))).toEqual(京(`${距基准(2)} 08:30`));
    expect(不执行(京(`${距基准(2)} 10:00`))).toBe(false);
    设公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "" }, { 日: 距基准(5), 类型: "补班", 说明: "" }]);
    expect(不执行(京(`${距基准(2)} 10:00`))).toBe(true);
    expect(超时提醒到期(京(`${距基准(1)} 21:30`))).toEqual(京(`${距基准(3)} 08:30`));
    // 周六补班：10:00 起算 11:00 提醒，不用等到周一
    expect(不执行(京(`${距基准(5)} 11:00`))).toBe(false);
    expect(超时提醒到期(京(`${距基准(5)} 10:00`))).toEqual(京(`${距基准(5)} 11:00`));
  });

  it("超时转扫一遍：公司放假日当天不提醒不转；撤掉放假日后同一遍就做", async () => {
    const id = await 建线索(甲, 老板, 京(`${距基准(2)} 10:00`));
    设公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "" }]);
    expect(await 超时转扫一遍(京(`${距基准(2)} 11:00`))).toMatchObject({ 提醒: 0, 转出: 0 });
    设公司自定日([]);
    await setSetting(公司自定日key, []);
    expect(await 超时转扫一遍(京(`${距基准(2)} 11:00`))).toMatchObject({ 提醒: 1 });
    expect(id).toBeTruthy();
  });

  it("合并申请 5 个工作日、离职交接 15 个工作日同用：放假日顺延、补班日算", () => {
    // 周一 10:00 发起：5 个工作日 → 下周一
    expect(到期时刻(京(`${距基准(0)} 10:00`)).toISOString()).toBe(京(`${距基准(7)} 10:00`).toISOString());
    设公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "" }]);
    expect(到期时刻(京(`${距基准(0)} 10:00`)).toISOString()).toBe(京(`${距基准(8)} 10:00`).toISOString());
    设公司自定日([{ 日: 距基准(5), 类型: "补班", 说明: "" }]);
    expect(到期时刻(京(`${距基准(0)} 10:00`)).toISOString()).toBe(京(`${距基准(5)} 10:00`).toISOString()); // 周六补班算第 5 个工作日
    // 口径起日由 Setting 给（这里显式注入）：周三起挂起：到下周三有周四、周五、下周一二三五个工作日；周五公司放假 → 四个
    设交接节假日起(距基准(2));
    设公司自定日([]);
    expect(工作日数(距基准(2), 距基准(9))).toBe(5);
    设公司自定日([{ 日: 距基准(4), 类型: "放假", 说明: "" }]);
    expect(工作日数(距基准(2), 距基准(9))).toBe(4);
    // 起日读不到 = 一律旧口径（周一到周五），公司放假也不认
    设交接节假日起(null);
    expect(工作日数(距基准(2), 距基准(9))).toBe(5);
    设公司自定日([]);
  });

  it("交接节假日口径起日跟着 刷新公司自定日 从 Setting 读，不写死在代码里", async () => {
    设交接节假日起(null);
    await setSetting(交接节假日起key, 日加(假日周五, -3));
    await 刷新公司自定日(true);
    expect(工作日数(日加(假日周五, -4), 日加(假日周五, 3))).toBe(5);  // 挂起日早于起日：旧口径，法定放假日也数
    await setSetting(交接节假日起key, 日加(假日周五, -4));
    await 刷新公司自定日(true);
    expect(工作日数(日加(假日周五, -4), 日加(假日周五, 3))).toBe(4);  // 起日当天挂起：扣法定放假日（元旦等法定放假日）
  });

  it("新进程先 设公司自定日（保存放假日）、紧接着 刷新公司自定日：10 秒节流不能让交接起日一直读不到", async () => {
    设交接节假日起(null); // 清掉 = 新进程还没读过
    await setSetting(交接节假日起key, 日加(假日周五, -4));
    设公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "" }]);
    await 刷新公司自定日(); // 不强制
    expect(工作日数(日加(假日周五, -4), 日加(假日周五, 3))).toBe(4); // 读到起日：扣法定放假日
    expect(是工作日(距基准(2))).toBe(false); // 补读不冲掉刚设的放假日
  });

  it("补读交接起日读库失败：10 秒内只读一次、只打一次日志，不推后 上次读", async () => {
    const 起 = Date.now(); // 以真实时刻为基准推算，不写死会失效的日期
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(起));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const 读 = vi.spyOn(await import("@/lib/settings"), "getSetting").mockRejectedValue(new Error("SQLITE_BUSY"));
    try {
      invalidateSettingsCache();
      设交接节假日起(null);
      设公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "" }]); // 上次读 = 现在，进入「只补读」
      await 刷新公司自定日();
      const 首次 = 读.mock.calls.length;
      expect(首次).toBeGreaterThan(0);
      await 刷新公司自定日();
      await 刷新公司自定日();
      expect(读.mock.calls.length).toBe(首次); // 10 秒内不再读库
      expect(err).toHaveBeenCalledTimes(1);
      expect(是工作日(距基准(2))).toBe(false); // 刚设的放假日还在
      vi.setSystemTime(new Date(起 + 11_000));
      await 刷新公司自定日(); // 过了 10 秒：再试一次
      expect(读.mock.calls.length).toBeGreaterThan(首次);
    } finally {
      读.mockRestore();
      err.mockRestore();
      vi.useRealTimers();
      await 刷新公司自定日(true); // 复位：「上次读 / 读失败于」不留在假时钟的时刻，后面不强制的刷新照常读库
    }
  });

  it("系统管理员能存；留痕一条（谁、新增了什么、整份前后）；没变化不再留痕；读出来最近改动里有", async () => {
    const r = await 存公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "公司团建" }, { 日: 距基准(5), 类型: "补班", 说明: "" }]);
    expect(r).toEqual({ ok: true, 变了: true });
    expect(是工作日(距基准(2))).toBe(false); // 本进程立刻生效
    expect(规整公司自定日(await getSetting(公司自定日key))).toHaveLength(2);
    const 日志 = await prisma.auditLog.findMany({ where: { entity: 公司自定日实体 } });
    expect(日志).toHaveLength(1);
    expect(日志[0].userId).toBe(老板.id);
    expect(日志[0].summary).toContain(`新增 ${距基准(2)}放假（公司团建）`);
    expect(JSON.parse(日志[0].detail!)).toMatchObject({ 前: [], 后: [{ 日: 距基准(2) }, { 日: 距基准(5) }] });
    expect(await 存公司自定日([{ 日: 距基准(5), 类型: "补班", 说明: "" }, { 日: 距基准(2), 类型: "放假", 说明: "公司团建" }])).toEqual({ ok: true, 变了: false });
    expect(await prisma.auditLog.count({ where: { entity: 公司自定日实体 } })).toBe(1);
    // 改说明、删一条：再留一条
    expect(await 存公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "改了" }])).toEqual({ ok: true, 变了: true });
    expect(await prisma.auditLog.count({ where: { entity: 公司自定日实体 } })).toBe(2);
    const 读 = await 读公司自定日();
    expect(读).toMatchObject({ ok: true, 能改: true });
    if (读.ok) { expect(读.列表).toHaveLength(1); expect(读.最近).toHaveLength(2); }
  });

  it("不是系统管理员改被拒（销售、市场管理、没勾也不行的账号），库里不变、不留痕；他们能读、读到能改 = 否", async () => {
    await 存公司自定日([{ 日: 距基准(2), 类型: "放假", 说明: "" }]);
    for (const 谁 of [乙, 市管]) {
      登录.user = { id: 谁.id, name: 谁.name, email: "x", role: "SALES", title: "", avatar: null };
      expect(await 存公司自定日([])).toMatchObject({ ok: false, error: expect.stringContaining("只有系统管理员") });
      expect(await 读公司自定日()).toMatchObject({ ok: true, 能改: false, 列表: [{ 日: 距基准(2) }] });
    }
    expect(规整公司自定日(await getSetting(公司自定日key))).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entity: 公司自定日实体 } })).toBe(1);
  });

  it("坏输入被拒：日期不对、类型不对、不是数组", async () => {
    expect(await 存公司自定日("x")).toMatchObject({ ok: false });
    expect(await 存公司自定日([{ 日: `${周五.slice(0, 4)}-13-01`, 类型: "放假" }])).toMatchObject({ ok: false });
    expect(await 存公司自定日([{ 日: 距基准(2), 类型: "加班" }])).toMatchObject({ ok: false });
    expect(await prisma.auditLog.count({ where: { entity: 公司自定日实体 } })).toBe(0);
  });

  it("别的进程存的：刷新公司自定日 从库里读回来", async () => {
    await setSetting(公司自定日key, [{ 日: 距基准(3), 类型: "放假", 说明: "" }]);
    expect(是工作日(距基准(3))).toBe(true);
    await 刷新公司自定日(true);
    expect(是工作日(距基准(3))).toBe(false);
  });
});
