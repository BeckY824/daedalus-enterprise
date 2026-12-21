/**
 * 247 停表引擎二修 · 连库用例：全部走真实的存设置函数再读停表版本，不自己造版本；星期按固定注入的日子现扫，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写能力开关 } from "@/lib/capability-store";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 北京日, 是工作日, 刷新公司自定日, 设公司自定日, 设免打扰, 下一天 } from "@/lib/enterprise/cn-workday";
import { 本人接收key } from "@/lib/enterprise/receive-self";
import { 首条步后 } from "@/lib/enterprise/reply-overdue";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 存回收上限, 记回收, 解除回收暂停, 回收事件key, 回收解除key } from "@/lib/enterprise/recycle-cap";
import { 存停表设置, 加请假, 设停表开关, 读停表起, 读停表版本, 下一步时刻, 读停表上下文, 真日历, 手拨后追加版本, 扫管理员暂停, 认停表设置, 停表开关key } from "@/lib/enterprise/stop-clock-settings";
import { 到点可执行, 走表毫秒分段, 这天接收, 默认停表设置 } from "@/lib/enterprise/stop-clock-engine";

const 日 = 24 * 3600 * 1000;
const 分 = 60_000;
const 今天零点 = () => 北京时刻(北京日期(0)).getTime();
const 周几 = (串: string) => new Date(`${串}T00:00:00Z`).getUTCDay();
/** 从今天往后找满足条件的北京日（星期 + 日历） */
async function 找(满足: (串: string) => boolean): Promise<string> {
  await 刷新公司自定日();
  for (let i = 1; i < 900; i++) {
    const 串 = 北京日(new Date(今天零点() + i * 日));
    if (满足(串)) return 串;
  }
  throw new Error("日历里找不到这种日子");
}
const 周一 = () => 找((d) => 周几(d) === 1 && 是工作日(d) && 是工作日(下一天(d)));
/** 周五是工作日、周六是周末（不是放假日） */
const 周五 = () => 找((d) => 周几(d) === 5 && 是工作日(d) && !是工作日(下一天(d)) && 真日历().日类型(下一天(d)) === "周末");
const 时 = (d: string, hm: string) => 北京时刻(`${d} ${hm}`);
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
const 到点 = async (a: string, 起: Date, 看: Date) => 到点可执行(起, 30 * 分, await 读停表版本(a, 看));
/** 扫一遍，只数这个人新追加了几行（库里别的测试留下的人不算） */
const 扫 = async (a: string, t: Date) => { const n = await prisma.entReceiveVersion.count({ where: { userId: a } }); await 扫管理员暂停(t); return (await prisma.entReceiveVersion.count({ where: { userId: a } })) - n; };
let 原企业版: string | undefined;
beforeEach(async () => { await resetDb(); invalidateSettingsCache(); 设公司自定日([]); 设免打扰({ 起: 22, 止: 8.5 }, undefined); 原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; await 写能力开关("receive-calendar", true); invalidateSettingsCache(); /* 这些用例测的是付费档细判断：先开付费开关（分档见 ent-stop-clock-tier-db） */ });
afterEach(() => { 设公司自定日([]); if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("1 首次改设置不倒改历史（没有版本的人）", () => {
  it("周一 21:50 起 30 分钟、23:00 第一次开夜间 → 23:20", async () => {
    const a = await 建人("甲"); const d = await 周一();
    await 存停表设置(a, { 夜间: true }, 时(d, "23:00"));
    expect((await 到点(a, 时(d, "21:50"), 时(d, "23:30")))?.getTime()).toBe(时(d, "23:20").getTime());
  });
  it("周五 21:50 起、周末原来关、周六 11:00 第一次开周末 → 11:20", async () => {
    const a = await 建人("甲"); const 五 = await 周五(); const 六 = 下一天(五);
    await setSetting(本人接收key, { [a]: { 接收: true, 周末假日接收: false } });
    await 存停表设置(a, { 周末: true }, 时(六, "11:00"));
    expect((await 到点(a, 时(五, "21:50"), 时(六, "12:00")))?.getTime()).toBe(时(六, "11:20").getTime());
  });
  it("第一次关接收：关之前走的照算、关之后停", async () => {
    const a = await 建人("甲"); const d = await 周一();
    await 存停表设置(a, { 接收: false }, 时(d, "10:00"));
    expect(走表毫秒分段(时(d, "09:50"), 时(d, "15:00"), await 读停表版本(a, 时(d, "15:00")))).toBe(10 * 分);
  });
  it("第一次加当天请假：加之前走的照算、之后停", async () => {
    const a = await 建人("甲"); const d = await 周一();
    await 加请假(a, d, d, 时(d, "10:00"));
    expect(走表毫秒分段(时(d, "09:50"), 时(d, "15:00"), await 读停表版本(a, 时(d, "15:00")))).toBe(10 * 分);
  });
});

describe("2 管理员暂停那段也停表", () => {
  beforeEach(async () => { await setSetting(停表开关key, true); invalidateSettingsCache(); }); // 审后⑥：总开关关着不写版本行，这组要看追加版本，先开着
  const 手拨 = async (a: string, 态: "暂停" | "允许", t: Date) => {
    await prisma.$transaction(async (tx) => {
      const v = JSON.stringify(态 === "允许" ? {} : { [a]: 态 });
      await tx.setting.upsert({ where: { key: 自动分配不参与key }, update: { value: v }, create: { key: 自动分配不参与key, value: v } });
      await 手拨后追加版本(tx, a, 态, t);
    });
    invalidateSettingsCache();
  };
  it("手拨：09:50 起、10:00 暂停、15:00 扫描、16:00 解除、16:01 再扫 → 16:20", async () => {
    const a = await 建人("甲"); const d = await 周一();
    await setSetting(规则["线索分配"].key, true);
    await 手拨(a, "暂停", 时(d, "10:00"));
    expect(await 扫(a, 时(d, "15:00"))).toBe(0); // 手拨入口已追加，扫描不重复
    await 手拨(a, "允许", 时(d, "16:00"));
    expect(await 扫(a, 时(d, "16:01"))).toBe(0);
    expect((await 到点(a, 时(d, "09:50"), 时(d, "16:01")))?.getTime()).toBe(时(d, "16:20").getTime());
  });
  it("回收满：记回收满 10:00、解除 16:00，同样 16:20", async () => {
    const a = await 建人("甲"); const d = await 周一();
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, 时(d, "09:00"));
    await 记回收(a, "超时", "o1", 时(d, "10:00"));
    expect(await 扫(a, 时(d, "15:00"))).toBe(0);
    await 解除回收暂停(a, 时(d, "16:00"));
    expect(await 扫(a, 时(d, "16:01"))).toBe(0);
    expect((await 到点(a, 时(d, "09:50"), 时(d, "16:01")))?.getTime()).toBe(时(d, "16:20").getTime());
  });
  it("回收满没有拨动动作（事件和解除直接写库）：扫描发现状态变了才追加，误差 = 扫描间隔", async () => {
    const a = await 建人("甲"); const d = await 周一();
    await setSetting("enterprise.recycle_cap", { 超时: 1, 沉睡: null, 能自领公海: false, 启用于: 时(d, "09:00").toISOString() });
    await setSetting(回收事件key, [{ userId: a, 种: "超时", 对象: "o1", at: 时(d, "10:00").toISOString() }]);
    await 设停表开关(true, 时(d, "09:00")); // 260：扫描先判总开关，关着一行不写
    expect(await 扫(a, 时(d, "10:00"))).toBe(2); // 没有版本的人：补改前一行 + 暂停一行
    expect(await 扫(a, 时(d, "10:00"))).toBe(0);
    await setSetting(回收解除key, { [a]: 时(d, "16:00").toISOString() });
    expect(await 扫(a, 时(d, "16:00"))).toBe(1);
    expect((await 到点(a, 时(d, "09:50"), 时(d, "16:01")))?.getTime()).toBe(时(d, "16:20").getTime());
  });
});

describe("3 两处同时改：最后一版始终是现在的设置", () => {
  it("先用较晚时刻存、再用较早时刻存；同一时刻连存两次：生效时刻严格递增、最后一版 = 现在的设置", async () => {
    const a = await 建人("甲"); const d = await 周一();
    await 存停表设置(a, { 夜间: true }, 时(d, "12:00"));
    await 存停表设置(a, { 周末: false }, 时(d, "10:00"));
    await 存停表设置(a, { 节假日: false }, 时(d, "10:00"));
    await 存停表设置(a, { 请假: true }, 时(d, "10:00"));
    const 行 = await prisma.entReceiveVersion.findMany({ where: { userId: a }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    for (let i = 1; i < 行.length; i++) expect(行[i]!.effectiveAt.getTime()).toBeGreaterThan(行[i - 1]!.effectiveAt.getTime());
    const 末 = JSON.parse(行.at(-1)!.snapshot).设置;
    expect(末).toEqual(认停表设置((await getSetting<Record<string, unknown>>(本人接收key))![a]));
    expect(末).toMatchObject({ 夜间: true, 周末: false, 节假日: false, 请假: true });
  });
});

describe("4 / 5 / 6 其他", () => {
  it("4 开启时刻为 null → 旧算法；设停表开关已经开着再开不重写起点", async () => {
    const d = await 周一(); const 前 = 时(d, "21:50");
    const c = await 读停表上下文("无此人");
    expect(下一步时刻(true, 前, 30, c, null)?.getTime()).toBe(首条步后(前).getTime());
    await 设停表开关(true, 时(d, "08:00"));
    await 设停表开关(true, 时(d, "09:00"));
    expect((await 读停表起())?.getTime()).toBe(时(d, "08:00").getTime());
  });
  it("5 工作日不看例外；没改到东西的保存不追加版本", async () => {
    const d = await 周一();
    expect(这天接收(d, { 设置: 默认停表设置, 请假: [], 日例外: { [d]: false }, 日历: 真日历() })).toBe(true);
    const a = await 建人("甲");
    await 存停表设置(a, { 夜间: true }, 时(d, "10:00"));
    const n = await prisma.entReceiveVersion.count({ where: { userId: a } });
    await 存停表设置(a, { 夜间: true }, 时(d, "11:00"));
    expect(await prisma.entReceiveVersion.count({ where: { userId: a } })).toBe(n);
  });
  it("6 旧算法带休息日照常：开着周末的人周五夜里 → 周六 08:30，不是周一", async () => {
    const 五 = await 周五(); const 六 = 下一天(五); const 前 = 时(五, "21:50"); const c = await 读停表上下文("无此人");
    expect(下一步时刻(false, 前, 30, c, null, true)?.getTime()).toBe(时(六, "08:30").getTime());
    expect(下一步时刻(false, 前, 30, c, null)!.getTime()).toBeGreaterThan(时(六, "23:59").getTime());
  });
});
