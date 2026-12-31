/**
 * 重复咨询待办夜里停表（T-1795；E-1001、E-1003）：落在免打扰里的那一步推到结束时刻，之后每步 +30 分钟；
 * 免打扰开着才停，周末节假日不停。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => null, currentUser: async () => null, getCurrentUser: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 免打扰开关key, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 活跃支重复咨询, 选重复咨询待办, 扫重复咨询待办, 提醒间隔分钟, 超时分钟 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 新待办的钟, 挪出夜里, 提醒后下次, 步分钟, 总步数 } from "@/lib/enterprise/repeat-todo-clock";
import { 重复待办随项目换人 } from "@/lib/enterprise/repeat-todo-owner";

const 分 = 60_000;
const 基 = 1_700_000_000_000; // 注入的固定时钟：北京周三 06:13:20
const 零点 = 基 - (6 * 3600 + 13 * 60 + 20) * 1000;
/** 从那个周三的北京 0 点数起：第几天、几点几分几秒 */
const 刻 = (天: number, 时: number, 分钟 = 0, 秒 = 0) => new Date(零点 + 天 * 86_400_000 + 时 * 3600_000 + 分钟 * 分 + 秒 * 1000);

async function 人(id: string, name: string, bizRole: string, managerId?: string) {
  await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId: managerId ?? null } });
  return { id, name };
}
async function 现场() {
  const 总 = await 人("dir1", "总管", "director");
  const 销管 = await 人("mgr1", "销管", "sales_mgr", 总.id);
  const 负责人 = await 人("owner1", "负责人", "sales", 销管.id);
  const 乙 = await 人("sales2", "乙", "sales", 销管.id);
  const 客户 = await prisma.customer.create({ data: { name: "编的客户", phone: "13800138000", salesOwnerId: 负责人.id } });
  const 项目 = await prisma.project.create({ data: { name: "编的项目", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "线索", node: "线索验证" } });
  const 进来 = (现在: Date) => { 忘掉企业版范围(); return 以谁的身份(乙.id, () => 活跃支重复咨询({ customerId: 客户.id, projectId: 项目.id, ownerId: 负责人.id, 我: 乙, 现在 } as never)); };
  /** 老版本写进库的：到点只按钟面加，不避夜里 */
  const 旧待办 = async (进: Date) => {
    await 进来(进);
    await prisma.entRepeatTodo.updateMany({ data: { nextRemindAt: new Date(进.getTime() + 30 * 分), dueAt: new Date(进.getTime() + 90 * 分) } });
  };
  return { 总, 销管, 负责人, 乙, 客户, 项目, 进来, 旧待办 };
}
const 扫 = async (t: Date) => { const r = await 扫重复咨询待办(t); await 等通知推完(); return r; };
const 没动 = { 提醒: 0, 超时: 0 }, 催一次 = { 提醒: 1, 超时: 0 }, 满了 = { 提醒: 0, 超时: 1 };
const 免打扰 = async (开: boolean) => { await setSetting(免打扰开关key as never, 开 as never); invalidateSettingsCache(); await 刷新公司自定日(true); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  await 免打扰(true);
});
afterEach(async () => { await 免打扰(true); vi.unstubAllEnvs(); });

describe("钟怎么算", () => {
  it("两处写的分钟数一致", () => { expect([步分钟, 步分钟 * 总步数]).toEqual([提醒间隔分钟, 超时分钟]); });
  it("白天 30、90；21:50 和 23:00 进来都是早上 08:30 起；周六夜里进来周日就走", () => {
    expect(新待办的钟(刻(0, 10))).toEqual({ nextRemindAt: 刻(0, 10, 30), dueAt: 刻(0, 11, 30) });
    expect(新待办的钟(刻(0, 21, 50))).toEqual({ nextRemindAt: 刻(1, 8, 30), dueAt: 刻(1, 9, 30) });
    expect(新待办的钟(刻(0, 23))).toEqual({ nextRemindAt: 刻(1, 8, 30), dueAt: 刻(1, 9, 30) });
    expect(新待办的钟(刻(3, 23))).toEqual({ nextRemindAt: 刻(4, 8, 30), dueAt: 刻(4, 9, 30) });
  });
  it("库里旧的夜里时刻挪到早上，从下次提醒起把剩下的步走完；白天的原样", () => {
    expect(挪出夜里({ nextRemindAt: 刻(0, 22, 20), dueAt: 刻(0, 23, 20) })).toEqual({ nextRemindAt: 刻(1, 8, 30), dueAt: 刻(1, 9, 30) });
    expect(挪出夜里({ nextRemindAt: 刻(0, 21, 50), dueAt: 刻(0, 22, 50) })).toEqual({ nextRemindAt: 刻(0, 21, 50), dueAt: 刻(1, 9) });
    const 白 = { nextRemindAt: 刻(0, 10, 30), dueAt: 刻(0, 11, 30) };
    expect(挪出夜里(白)).toEqual(白);
  });
  it("漏到早上的那次发完，下一次从现在起算，不连着发", () => {
    expect(提醒后下次(刻(0, 21, 59, 30), 刻(1, 8, 30))).toEqual(刻(1, 9));
  });
});

describe("钟上扫", () => {
  it("21:50 进来：夜里不催不加上级；08:30、09:00 各催一次，09:30 满才加上级，通知写实际时刻", async () => {
    const x = await 现场();
    await x.进来(刻(0, 21, 50));
    await 等通知推完();
    const 首 = await prisma.entNotice.findFirstOrThrow({ where: { userId: x.负责人.id } });
    expect(首.body).toContain("09:30 前不选");
    expect(首.body).not.toContain("90 分钟");
    for (const t of [刻(0, 22, 20), 刻(0, 23, 20), 刻(1, 3), 刻(1, 8, 29)]) expect(await 扫(t)).toEqual(没动);
    expect(await 扫(刻(1, 8, 30))).toEqual(催一次);
    expect(await 扫(刻(1, 8, 31))).toEqual(没动);
    expect(await 扫(刻(1, 9))).toEqual(催一次);
    expect(await 扫(刻(1, 9, 29))).toEqual(没动);
    expect(await 扫(刻(1, 9, 30))).toEqual(满了);
    expect(await prisma.projectMember.count({ where: { projectId: x.项目.id, userId: x.销管.id } })).toBe(1);
    const 后 = await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "repeat-todo-timeout" } } });
    expect(后.length).toBe(2);
    for (const n of 后) { expect(n.body).toContain("09:30 前没选"); expect(n.body).not.toContain("90 分钟"); }
    const t = await prisma.entRepeatTodo.findFirstOrThrow();
    忘掉企业版范围();
    const r = await 以谁的身份(x.负责人.id, () => 选重复咨询待办(x.负责人, t.id, { 自己跟: true }));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/^已过 .*09:30，上级已加为项目组员$/) });
  });
  it("白天进来：30、60 催，90 满，字还是「90 分钟内」", async () => {
    const x = await 现场();
    await x.进来(刻(0, 10));
    expect(await 扫(刻(0, 10, 30))).toEqual(催一次);
    expect(await 扫(刻(0, 11))).toEqual(催一次);
    expect(await 扫(刻(0, 11, 30))).toEqual(满了);
    expect((await prisma.entNotice.findFirstOrThrow({ where: { dedupeKey: { startsWith: "repeat-todo-timeout:" } } })).body).toContain("90 分钟内没选");
  });
  it("改之前就在库里的旧待办：夜里不动，早上 08:30、09:00、09:30 满，不一次连发", async () => {
    const x = await 现场();
    await x.旧待办(刻(0, 21, 50));
    expect(await 扫(刻(0, 23, 30))).toEqual(没动);
    expect(await 扫(刻(1, 8, 30))).toEqual(催一次);
    expect(await 扫(刻(1, 8, 31))).toEqual(没动);
    expect(await 扫(刻(1, 9))).toEqual(催一次);
    expect(await 扫(刻(1, 9, 30))).toEqual(满了);
  });
  it("免打扰关着：周末夜里也照常 30、60、90", async () => {
    await 免打扰(false);
    const x = await 现场();
    await x.进来(刻(3, 23));
    expect(await 扫(刻(3, 23, 30))).toEqual(催一次);
    expect(await 扫(刻(4, 0))).toEqual(催一次);
    expect(await 扫(刻(4, 0, 30))).toEqual(满了);
  });
  it("夜里换负责人：新负责人早上才被催，到点时刻不往后挪", async () => {
    const x = await 现场();
    await x.进来(刻(0, 21, 50));
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(刻(0, 23));
    try { await prisma.$transaction((tx) => 重复待办随项目换人(tx, x.项目.id, x.乙.id)); } finally { vi.useRealTimers(); }
    expect(await prisma.entRepeatTodo.findFirstOrThrow({ select: { ownerId: true, nextRemindAt: true, dueAt: true } })).toEqual({ ownerId: x.乙.id, nextRemindAt: 刻(1, 8, 30), dueAt: 刻(1, 9, 30) });
    expect(await 扫(刻(0, 23, 1))).toEqual(没动);
    expect(await 扫(刻(1, 8, 30))).toEqual(催一次);
  });
});
