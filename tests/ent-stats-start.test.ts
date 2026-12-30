/**
 * T-0220 数据核算起始时间（E-1107 第 4 题、E-1111 第 6 题）：系统设置里系统管理员可改的一格，空 = 不启用。
 * 钉的是：空 = 数据页「现在」「一段」和顶部概况的数字与没这一格时一样；设了以后建档在起算日（北京 00:00）之前的项目不计、起算日当天 00:00 起的计入；
 * 设置动作只有系统管理员能改（销售、管理员只读、勾了不管设置的总管理、非企业版被拒），每次改留审计（改前 / 改后），没变不写日志。
 * 全程用固定的远期年份（由数字拼，不写日期字面量）和传入的段，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
  企业版: true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => mocks.企业版 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, getSetting } from "@/lib/settings";
import { 设统计起算日期 } from "@/app/(app)/settings/org-actions";
import { 项目现在, 项目一段 } from "@/packs/board/ui/overview/project-stats";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 起算在今天之后, 起算条件, 起算时刻, 读统计起算日, 统计起算key } from "@/lib/enterprise/stats-start";

let 老板: string, 销售: string, 管员: string, 客户: { id: string };
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 日志们 = () => prisma.auditLog.findMany({ where: { entityId: 统计起算key }, orderBy: { at: "asc" } });
const 年 = 2099;
const 两位 = (n: number) => String(n).padStart(2, "0");
const 日串 = (月: number, 日: number) => `${年}-${两位(月)}-${两位(日)}`;
/** UTC 时刻：月、日、时、分、秒 */
const 时 = (月: number, 日: number, h = 0, m = 0, sec = 0) => new Date(Date.UTC(年, 月 - 1, 日, h, m, sec));
const 起算日 = 日串(3, 10);
const 过去 = `${年 - 70}-01-02`;
/** 起算日北京 00:00 = 前一天 16:00Z；前后各差 1 秒 */
const 前 = 时(3, 9, 15, 59, 59);
const 当天 = 时(3, 9, 16);
const 段 = { from: 时(2, 28, 16), to: 时(3, 31, 15, 59, 59) };

async function 建(o: Record<string, unknown>) {
  return prisma.project.create({ data: { customerId: 客户.id, creatorId: 老板, ownerId: 老板, phase: "线索", node: "线索验证", ...o } as never });
}
async function 设起算(日: string | null) {
  mocks.user = { ...mocks.user, id: 老板, role: "ADMIN" };
  expect(await 设统计起算日期(日)).toEqual({ ok: true });
  invalidateSettingsCache();
}
async function 造数() {
  await 建({ name: "起算前建", createdAt: 前 });
  await 建({ name: "起算当天建", createdAt: 当天 });
  await 建({ name: "起算前建已流失", createdAt: 前, result: "线索流失", closedAt: 时(3, 15, 2) });
  await 建({ name: "起算后建已流失", createdAt: 时(3, 12, 2), result: "线索流失", closedAt: 时(3, 15, 2) });
}
const 在跟数 = async () => (await 复盘概况of(undefined, { id: 老板, role: "ADMIN" } as never, "CNY")).概况.在跟;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.企业版 = true;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 建人 = async (email: string, name: string, role: string) => (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  老板 = await 建人("boss", "老板", "ADMIN");
  销售 = await 建人("s1", "小王", "SALES");
  管员 = await 建人("adm", "管员", "ADMIN");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 管员, bizRole: "admin" }, { userId: 销售, bizRole: "sales", line: "内贸" }] });
  客户 = await prisma.customer.create({ data: { name: "示例客户", phone: "13900000001", salesOwnerId: 老板 } });
  当(老板, "ADMIN");
});
afterAll(async () => void (await prisma.$disconnect()));

// M-金额-11
describe("纯函数", () => {
  it("起算时刻：北京 00:00；坏格式、不存在的日期 = null；起算条件空 = undefined", () => {
    expect(起算时刻(起算日)).toEqual(当天);
    for (const 坏 of [`${年}-13-01`, `${年}-02-30`, "明天", `${年}/03/10`, `${年}-3-10`, null, 5]) expect(起算时刻(坏)).toBeNull();
    expect(起算条件(null)).toBeUndefined();
    expect(起算条件(起算日)).toEqual({ createdAt: { gte: 当天 } });
  });
});

describe("起算日在今天之后（保存提示）", () => {
  it("按注入时钟的北京日判：北京日当天 / 过去不提示，之后提示；夜里 UTC 还是前一天但北京已是次日", () => {
    const 钟 = new Date(`${年}-06-10T02:00:00+08:00`);
    expect(起算在今天之后(`${年}-06-10`, 钟)).toBe(false);
    expect(起算在今天之后(`${年}-06-09`, 钟)).toBe(false);
    expect(起算在今天之后(`${年}-06-11`, 钟)).toBe(true);
    expect(起算在今天之后(`${年}-06-11`, new Date(`${年}-06-10T20:00:00Z`))).toBe(false);
    expect(起算在今天之后(`${年}-06-11`, new Date(`${年}-06-10T15:00:00Z`))).toBe(true);
    expect(起算在今天之后("坏", 钟)).toBe(false);
  });
});

describe("统计：空 = 不变；设了 = 起算前不计", () => {
  it("空（没设）：一段新建 / 流失、现在的结局和在跟都把四个项目全数进去", async () => {
    await 造数();
    expect(await 读统计起算日()).toBeNull();
    const 一 = await 项目一段(段.from, 段.to, "day", "CNY");
    expect(一.合计.线索流失).toBe(2);
    expect(一.合计.新建).toBe(4);
    const 现 = await 项目现在("CNY");
    expect(现.结局.find((r) => r.result === "线索流失")?.count).toBe(2);
    expect(await 在跟数()).toBe(2);
  });

  it("设了：起算前建的不计（含起算后才结局的），起算当天 00:00 建的计入；改回空又都回来", async () => {
    await 造数();
    await 设起算(起算日);
    const 一 = await 项目一段(段.from, 段.to, "day", "CNY");
    expect(一.合计.新建).toBe(2);
    expect(一.合计.线索流失).toBe(1);
    const 现 = await 项目现在("CNY");
    expect(现.结局.find((r) => r.result === "线索流失")?.count).toBe(1);
    expect(await 在跟数()).toBe(1);
    await 设起算(null);
    expect((await 项目一段(段.from, 段.to, "day", "CNY")).合计.新建).toBe(4);
    expect(await 在跟数()).toBe(2);
  });

  it("起算日往后挪一天：当天建的也不计", async () => {
    await 造数();
    await 设起算(日串(3, 11));
    expect((await 项目一段(段.from, 段.to, "day", "CNY")).合计.新建).toBe(1);
  });
});

describe("设统计起算日期", () => {
  it("系统管理员能存、能存过去的日期；留审计（改前 / 改后）；同值再存、空再清都不写日志", async () => {
    expect(await 设统计起算日期(起算日)).toEqual({ ok: true });
    expect(await 设统计起算日期(起算日)).toEqual({ ok: true });
    expect(await 设统计起算日期(过去)).toEqual({ ok: true });
    expect(await 设统计起算日期(null)).toEqual({ ok: true });
    expect(await 设统计起算日期("")).toEqual({ ok: true });
    invalidateSettingsCache();
    expect(await getSetting(统计起算key)).toBeNull();
    const 日志 = await 日志们();
    expect(日志.map((l) => JSON.parse(l.detail!))).toEqual([
      { 改前: "不启用", 改后: 起算日 }, { 改前: 起算日, 改后: 过去 }, { 改前: 过去, 改后: "不启用" },
    ]);
    expect(日志[0]).toMatchObject({ action: "update", entity: "Setting", userId: 老板 });
    expect(日志[0].summary).toBe(`改数据核算起始时间：不启用 → ${起算日}`);
  });

  it("格式不对 / 不存在的日期拒，不写库不写日志", async () => {
    for (const 坏 of [`${年}-13-40`, `${年}-02-30`, "明天", `${年}/03/10`, `${年}-3-10`]) expect(await 设统计起算日期(坏)).toMatchObject({ ok: false });
    expect(await prisma.setting.count({ where: { key: 统计起算key } })).toBe(0);
    expect(await 日志们()).toEqual([]);
  });

  it("别的角色被拒：销售、管理员（只读）、没业务角色的账号 ADMIN、非企业版、勾了不管设置的总管理；一行不写", async () => {
    const 没角色 = (await prisma.user.create({ data: { email: "a2", name: "账号管理员", title: "", role: "ADMIN", password: "x" } })).id;
    const 都 = [() => 当(销售), () => 当(管员, "ADMIN"), () => 当(没角色, "ADMIN"), () => { mocks.企业版 = false; }];
    for (const 设 of 都) {
      mocks.企业版 = true; 当(老板, "ADMIN");
      设();
      expect(await 设统计起算日期(起算日)).toMatchObject({ ok: false, error: "只有总管理能改组织架构" });
    }
    mocks.企业版 = true; 当(老板, "ADMIN");
    await prisma.entMember.update({ where: { userId: 老板 }, data: { noSettings: true } });
    expect(await 设统计起算日期(起算日)).toMatchObject({ ok: false });
    expect(await prisma.setting.count({ where: { key: 统计起算key } })).toBe(0);
    expect(await 日志们()).toEqual([]);
  });
});
