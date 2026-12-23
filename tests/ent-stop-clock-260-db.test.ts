/**
 * 260 停表三修 · 连库用例：下一步时刻 旧算法分三步、同步管理员暂停在事务里读、扫描先判总开关、设停表开关补坏起点、回收三入口追加版本。
 * 日子全从「今天往后现扫」，时钟用注入的时刻，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
// 不能 spyOn prisma.$transaction（prisma 是分流代理，spy 会让它自己调自己）：改包 查完再写，所有写事务都从它进
vi.mock("@/lib/check-then-write", async (orig) => {
  const m = await orig<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: vi.fn(m.查完再写) };
});
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { resetDb } from "./reset";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 北京日, 是工作日, 刷新公司自定日, 设公司自定日, 设免打扰, 下一天 } from "@/lib/enterprise/cn-workday";
import { 首条提醒到期, 首条步后, 收回落点 } from "@/lib/enterprise/reply-overdue";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 存回收上限, 记回收, 撤回收, 解除回收暂停 } from "@/lib/enterprise/recycle-cap";
import { 设停表开关, 读停表起, 读停表上下文, 下一步时刻, 同步管理员暂停, 扫管理员暂停, 停表起key, 停表开关key } from "@/lib/enterprise/stop-clock-settings";

const 日 = 24 * 3600 * 1000;
const 分 = 60_000;
const 今天零点 = () => 北京时刻(北京日期(0)).getTime();
async function 找日(休息: boolean): Promise<Date> {
  await 刷新公司自定日();
  for (let i = 0; i < 800; i++) {
    const d = new Date(今天零点() + i * 日);
    if (是工作日(北京日(d)) !== 休息) return d;
  }
  throw new Error("日历里找不到这种日子");
}
const 时 = (d: string, hm: string) => 北京时刻(`${d} ${hm}`);
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
const 末暂停 = async (userId: string) => {
  const 行 = await prisma.entReceiveVersion.findFirst({ where: { userId }, orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }, { id: "desc" }] });
  return 行 ? (JSON.parse(行.snapshot).暂停 === true) : null;
};
const 版本数 = (userId: string) => prisma.entReceiveVersion.count({ where: { userId } });
let 原企业版: string | undefined;
beforeEach(async () => { await resetDb(); invalidateSettingsCache(); 设公司自定日([]); 设免打扰({ 起: 22, 止: 8.5 }, undefined); 原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; });
afterEach(() => { vi.mocked(查完再写).mockClear(); 设公司自定日([]); if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("1 下一步时刻 关着：提醒 / 转走 / 收回 三步各与线上一一相等", () => {
  const 随机对拍 = async (步: "提醒" | "转走" | "收回", 线上: (前: Date, 照常: boolean) => Date) => {
    const 基 = (await 找日(false)).getTime();
    const c = await 读停表上下文("无此人");
    for (const 照常 of [false, true]) {
      let 种 = 20261216;
      const 随 = () => ((种 = (种 * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let i = 0; i < 200; i++) {
        const 前 = new Date(基 + Math.floor(随() * 300 * 24 * 60) * 分);
        expect(下一步时刻(false, 前, 30, c, null, 照常, 步)?.getTime()).toBe(线上(前, 照常).getTime());
      }
    }
  };
  it("提醒 = 首条提醒到期（200 组 × 休息日照常 关 / 开）", async () => { await 随机对拍("提醒", 首条提醒到期); });
  it("转走 = 首条步后（200 组 × 休息日照常 关 / 开）", async () => { await 随机对拍("转走", 首条步后); });
  it("收回 = 收回落点（200 组 × 休息日照常 关 / 开）", async () => { await 随机对拍("收回", 收回落点); });
  it("两个线上例子：23:00 分来 → 次日 09:00 提醒；21:50 的第二次提醒 → 08:30 先晨提醒、09:00 才转（收回落点）", async () => {
    const 工作 = await 找日(false);
    const d = 北京日(工作);
    const c = await 读停表上下文("无此人");
    expect(下一步时刻(false, 时(d, "23:00"), 30, c, null, false, "提醒")?.getTime()).toBe(首条提醒到期(时(d, "23:00")).getTime());
    const 提醒 = 下一步时刻(false, 时(d, "23:00"), 30, c, null, false, "提醒")!;
    expect(提醒.getTime()).toBe(北京时刻(`${北京日(提醒)} 09:00`).getTime());
    const 收 = 下一步时刻(false, 时(d, "21:50"), 30, c, null, false, "收回")!;
    expect(收.getTime()).toBe(收回落点(时(d, "21:50")).getTime());
    expect(收.getTime() % (30 * 分)).toBe(0);
    expect(收.getTime()).toBe(北京时刻(`${北京日(收)} 09:00`).getTime()); // 次日 08:30 先晨提醒、09:00 才转：落点是 09:00，不是 08:30
  });
});

describe("2 同步管理员暂停：状态在写事务里用 tx 读", () => {
  beforeEach(async () => { await setSetting(停表开关key, true); invalidateSettingsCache(); }); // 审后⑥：总开关关着不写版本行，这组要看追加版本，先开着
  it("读完状态、进事务前插一次解除 → 最后一版 = 未暂停", async () => {
    const a = await 建人("甲"); const d = 北京日(await 找日(false));
    await setSetting(规则["线索分配"].key, true);
    await setSetting(自动分配不参与key, { [a]: "暂停" });
    await 同步管理员暂停([a], 时(d, "10:00"));
    expect(await 末暂停(a)).toBe(true);
    const 真 = vi.mocked(查完再写).getMockImplementation()!;
    // 进事务之前（状态若是事务外读的，此刻已读完）插一次解除；新写法在事务里读，读到的就是解除后的
    vi.mocked(查完再写).mockImplementationOnce(async (fn, ...rest) => {
      await prisma.setting.upsert({ where: { key: 自动分配不参与key }, update: { value: "{}" }, create: { key: 自动分配不参与key, value: "{}" } });
      return 真(fn, ...rest);
    });
    expect(await 同步管理员暂停([a], 时(d, "11:00"))).toBe(1);
    expect(await 末暂停(a)).toBe(false);
  });
});

describe("3 扫管理员暂停：总开关关着不写；没变化不开事务", () => {
  it("总开关关着：返回 0、版本行数不变（哪怕有人被暂停）", async () => {
    const a = await 建人("甲"); const d = 北京日(await 找日(false));
    await setSetting(规则["线索分配"].key, true);
    await setSetting(自动分配不参与key, { [a]: "暂停" });
    expect(await 扫管理员暂停(时(d, "10:00"))).toBe(0);
    expect(await 版本数(a)).toBe(0);
  });
  it("总开关开着：第一遍追加，第二遍没变化 = 写事务数 0", async () => {
    const a = await 建人("甲"); const b = await 建人("乙"); const d = 北京日(await 找日(false));
    await setSetting(规则["线索分配"].key, true);
    await setSetting(自动分配不参与key, { [a]: "暂停" });
    await 设停表开关(true, 时(d, "09:00"));
    expect(await 扫管理员暂停(时(d, "10:00"))).toBeGreaterThan(0);
    expect(await 末暂停(a)).toBe(true);
    const 共 = await prisma.entReceiveVersion.count();
    vi.mocked(查完再写).mockClear();
    expect(await 扫管理员暂停(时(d, "10:05"))).toBe(0);
    expect(查完再写).toHaveBeenCalledTimes(0);
    expect(await prisma.entReceiveVersion.count()).toBe(共);
    expect(await 版本数(b)).toBe(0);
  });
});

describe("4 设停表开关：已开且起点有效才返回，起点缺失 / 坏了补成现在", () => {
  it.each([["缺失", null], ["坏了", JSON.stringify("不是时间")]])("已开、起点%s：再开一次补成现在", async (_n, 起) => {
    const d = 北京日(await 找日(false));
    await prisma.setting.create({ data: { key: 停表开关key, value: "true" } });
    if (起 !== null) await prisma.setting.create({ data: { key: 停表起key, value: 起 } });
    invalidateSettingsCache();
    await 设停表开关(true, 时(d, "10:00"));
    expect((await 读停表起())?.getTime()).toBe(时(d, "10:00").getTime());
  });
  it("已开且起点有效：再开不重写", async () => {
    const d = 北京日(await 找日(false));
    await 设停表开关(true, 时(d, "09:00"));
    await 设停表开关(true, 时(d, "10:00"));
    expect((await 读停表起())?.getTime()).toBe(时(d, "09:00").getTime());
  });
});

describe("6 回收三入口（撤回收、存回收上限、解除）真实动作追加暂停版本", () => {
  beforeEach(async () => { await setSetting(停表开关key, true); invalidateSettingsCache(); }); // 审后⑥：总开关关着不写版本行，这组要看追加版本，先开着
  it("撤回收：记满（暂停）→ 撤回（未暂停）", async () => {
    const a = await 建人("甲"); const d = 北京日(await 找日(false));
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, 时(d, "09:00"));
    await 记回收(a, "超时", "o1", 时(d, "10:00"));
    expect(await 末暂停(a)).toBe(true);
    await 撤回收("o1", 时(d, "11:00"));
    expect(await 末暂停(a)).toBe(false);
  });
  it("存回收上限：调低不当场暂停、调高不恢复，都不追加版本（T-0880）", async () => {
    const a = await 建人("甲"); const d = 北京日(await 找日(false));
    await 存回收上限({ 超时: 2, 沉睡: null, 能自领公海: false }, 时(d, "09:00"));
    await 记回收(a, "超时", "o1", 时(d, "10:00"));
    expect(await 末暂停(a)).toBeNull(); // 没满、没版本
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, 时(d, "11:00"));
    expect(await 末暂停(a)).toBeNull();
    await 记回收(a, "超时", "o2", 时(d, "11:30"));
    expect(await 末暂停(a)).toBe(true);
    await 存回收上限({ 超时: 3, 沉睡: null, 能自领公海: false }, 时(d, "12:00"));
    expect(await 末暂停(a)).toBe(true);
  });
  it("解除回收暂停：暂停 → 解除（未暂停）", async () => {
    const a = await 建人("甲"); const d = 北京日(await 找日(false));
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, 时(d, "09:00"));
    await 记回收(a, "超时", "o1", 时(d, "10:00"));
    await 解除回收暂停(a, 时(d, "11:00"));
    expect(await 末暂停(a)).toBe(false);
  });
});
void 下一天;
