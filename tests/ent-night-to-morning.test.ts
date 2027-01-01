/** E-1786：夜里系统自己到点的催办推到早上（免打扰结束后第一遍）。时间全用固定瞬间，数据编造。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 免打扰开关key, 设免打扰, 推出夜里 } from "@/lib/enterprise/quiet-hours";
import { 申请到期, 到期时刻, 到期了 } from "@/lib/enterprise/merge-expiry";
import { 扫过期合并申请, 申请状态 } from "@/lib/enterprise/merge-request";
import { 扫过期跨并申请, 跨并暂停中的项目 } from "@/lib/enterprise/project-merge-request";
import { 扫二次新建超时 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 钟上分错线提醒 } from "@/lib/enterprise/line-fix";
import { 挂起移交作废 } from "@/lib/enterprise/handover-expire";
import { notify, 早上补推 } from "@/lib/enterprise/notify";
import { 在一轮里 } from "@/lib/enterprise/digest-round";

const 夜 = new Date(1_700_000_000_000); // 注入的固定时钟（北京 06:13，在默认免打扰里）
const 分 = 60_000, 时 = 60 * 分, 天 = 24 * 时;
const 早上 = new Date(推出夜里(夜).getTime());

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ now: 夜, toFake: ["Date"] });
  设免打扰(null);
  await 刷新公司自定日(true);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 设免打扰(null); });

describe("推出夜里", () => {
  it("夜里推到 08:30 整；08:30 和白天原样；跨零点也对；开关关着原样", () => {
    expect(早上.getTime() - 夜.getTime()).toBe(2 * 时 + 16 * 分 + 40_000); // 06:13:20 → 08:30
    expect(推出夜里(早上)).toEqual(早上);
    const 晚 = new Date(早上.getTime() - 10 * 时); // 前一晚 22:30
    expect(推出夜里(晚)).toEqual(早上);
    设免打扰(null, false);
    expect(推出夜里(夜)).toEqual(夜);
  });
});

describe("合并申请", () => {
  it("夜里发起的，到期存成早上；白天发起的不变", () => {
    expect(申请到期(夜)).toEqual(推出夜里(到期时刻(夜)));
    expect(申请到期(夜).getTime()).toBeGreaterThan(到期时刻(夜).getTime());
    expect(申请到期(早上)).toEqual(到期时刻(早上));
  });
  it("以前存的夜里时刻：夜里点同意还作数，早上才算到期", () => {
    const r = { expiresAt: new Date(夜.getTime() - 分) };
    expect(到期了(r, 夜)).toBe(false);
    expect(到期了(r, 早上)).toBe(true);
  });
  it("钟上：夜里不动，早上第一遍失效；客户、项目两套一样", async () => {
    const u = await raw.user.create({ data: { id: "u1", email: "u1@x", name: "甲", title: "", role: "sales", password: "x" } });
    const [a, b] = [await raw.customer.create({ data: { name: "编造甲", phone: "", salesOwnerId: "u1" } }), await raw.customer.create({ data: { name: "编造乙", phone: "", salesOwnerId: "u1" } })];
    const r = await raw.entMergeRequest.create({ data: { fromId: a.id, intoId: b.id, byUserId: u.id, status: 申请状态.待同意, snapshot: "{}", expiresAt: new Date(夜.getTime() - 分) } });
    expect(await 扫过期合并申请(raw, 夜)).toBe(0);
    expect((await raw.entMergeRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe(申请状态.待同意);
    expect(await 扫过期跨并申请(raw, 夜)).toBe(0);
    vi.setSystemTime(早上);
    expect(await 扫过期合并申请(raw, 早上)).toBe(1);
    expect((await raw.entMergeRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe(申请状态.已失效);
  });
});

describe("夜里还在等：别处判的和点确认时一致", () => {
  it("存着夜里到期的跨并申请：夜里照样算在等，早上到点才算过期；免打扰关着当场过期", async () => {
    await raw.user.create({ data: { id: "k1", email: "k1@x", name: "k1", title: "", role: "sales", password: "x" } });
    const c = await raw.customer.create({ data: { name: "编造丁", phone: "", salesOwnerId: "k1" } });
    const [甲, 乙] = await Promise.all(["编造甲项", "编造乙项"].map((name) => raw.project.create({ data: { name, customerId: c.id, ownerId: "k1", creatorId: "k1" } })));
    await raw.entProjectMergeRequest.create({ data: { customerId: c.id, fromProjectId: 甲.id, intoProjectId: 乙.id, byUserId: "k1", fromOwnerId: "k1", intoOwnerId: "k1", confirmerRole: "sales", snapshot: "{}", status: "待确认", at: new Date(夜.getTime() - 86_400_000), expiresAt: new Date(夜.getTime() - 3_600_000) } as never });
    const 暂停 = async (t: Date) => (await 跨并暂停中的项目(raw, [甲.id, 乙.id], t)).size;
    expect(await 暂停(夜)).toBe(2);
    expect(await 暂停(早上)).toBe(0);
    设免打扰(null, false);
    expect(await 暂停(夜)).toBe(0);
  });
});

describe("夜里这一遍不查也不发", () => {
  it("二次新建、分错业务线、移交作废：夜里连单子都不取，早上才取", async () => {
    const 查 = [vi.spyOn(raw.entRepeatCreateGate, "findMany"), vi.spyOn(raw.entLineFix, "findMany"), vi.spyOn(raw.entHandover, "findMany")];
    expect(await 扫二次新建超时(夜)).toBe(0);
    expect(await 钟上分错线提醒(夜)).toBe(0);
    expect(await 挂起移交作废(夜)).toBe(0);
    for (const s of 查) { expect(s).not.toHaveBeenCalled(); s.mockRestore(); }
  });
  it("分错业务线等满一天：夜里没提醒，早上那一遍提醒", async () => {
    for (const [id, biz] of [["m1", "marketing_mgr"], ["s1", "sales"]] as const) {
      await raw.user.create({ data: { id, email: `${id}@x`, name: id, title: "", role: biz === "sales" ? "sales" : "operations", password: "x" } });
      await raw.entMember.create({ data: { userId: id, bizRole: biz, ...(biz === "sales" ? { line: "内贸" } : {}) } });
    }
    const c = await raw.customer.create({ data: { name: "编造丙", phone: "", salesOwnerId: "s1", bizLine: "内贸" } });
    const p = await raw.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: "s1", creatorId: "m1" } });
    await raw.entLineFix.create({ data: { projectId: p.id, customerId: c.id, customerName: "编造丙", fromLine: "内贸", toLine: "外贸", reason: "理由", byUserId: "s1", status: "待确认", createdAt: new Date(夜.getTime() - 天 - 时) } as never });
    expect(await 钟上分错线提醒(夜)).toBe(0);
    expect(await raw.entNotice.count({ where: { kind: "分错业务线" } })).toBe(0);
    expect(await 钟上分错线提醒(早上)).toBe(1);
  });
});

describe("收回公海：站内当场有，飞书早上推", () => {
  it("一轮汇总里带「早上再推」的不进汇总，早上补推认得它", async () => {
    await setSetting(免打扰开关key, true);
    await raw.user.create({ data: { id: "u2", email: "u2@x", name: "乙", title: "", role: "sales", password: "x" } });
    const 种 = { 种: "测", kind: "回收", 文: () => ({ 标题: "汇总", 正文: "", 链接: "/pool" }) } as never;
    await 在一轮里((轮) => 轮.记(["u2"], 种, "条", { kind: "回收", title: "已回客户公海", body: "正文", link: "/pool", key: "k1", 早上再推: true }).then(() => undefined));
    const 行 = await raw.entNotice.findFirstOrThrow({ where: { userId: "u2" } });
    expect(行).toMatchObject({ feishuStatus: "没推", readAt: null });
    await 早上补推();
    expect((await raw.entNotice.findUniqueOrThrow({ where: { id: 行.id } })).feishuError).not.toBe(行.feishuError);
  });
  it("没带的照旧", async () => {
    await raw.user.create({ data: { id: "u3", email: "u3@x", name: "丙", title: "", role: "sales", password: "x" } });
    expect(await notify(["u3"], { kind: "回收", title: "照旧", key: "k2" })).toBe(1);
  });
});
