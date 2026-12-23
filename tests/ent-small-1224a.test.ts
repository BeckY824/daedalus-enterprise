/**
 * 小包 1224a：
 *   T-0987 没有恢复权的人删完联系人不摆「撤销」，写找谁；能恢复的照旧能撤，恢复权限不放宽
 *   T-0988 冷项目列表：客户今晚进公海、项目跟着进的写「今晚进公海」，不写「还差 0 天」
 *   T-0989 夜扫没到点 / 开关关着提前返回的，标「没跑」：不清连败、不写「跑成」、也不报出错
 */
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@x", role: "SALES", title: "", avatar: null }, 行: [] as Record<string, unknown>[], 撤销条: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/components/UndoBar", () => ({ showUndo: mocks.撤销条 }));
vi.mock("@/lib/telemetry/store", async (原) => ({ ...(await 原<object>()), 遥测开着: () => true, 写一条: (x: Record<string, unknown>) => { mocks.行.push(x); return true; } }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 回收站副手键 } from "@/lib/enterprise/org-core";
import { deleteContact, deleteUnassignedContact, restoreContact } from "@/app/(app)/customers/[id]/actions";
import { 删完提示 } from "@/app/(app)/customers/[id]/useContactRemoval";
import { 能选字 } from "@/app/(app)/projects/cold/ColdListView";
import { 盯夜扫任务, 重置夜扫连败 } from "@/lib/telemetry/job-error";
import { 夜里扫三态 } from "@/lib/project/nightly";
import { 钟上三态提醒, 钟上交接挂起兜底 } from "@/lib/enterprise/tri-state-notice";
import { 钟上扫库检测 } from "@/lib/enterprise/scan-notice";
import { 扫库检测开关key } from "@/lib/enterprise/scan-query";
import { 钟上清使用计数 } from "@/lib/enterprise/use-count";
import { 钟上待认领提醒 } from "@/lib/enterprise/pending-claim-remind";
import { 钟上特殊裁定月通知 } from "@/lib/enterprise/objection-judge";
import { 钟上待裁提醒, 钟上手工退回提醒 } from "@/lib/enterprise/objection-remind";

let 甲 = "", 客 = "";
const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 以甲 = <T,>(fn: () => Promise<T>) => { mocks.user.id = 甲; 忘掉企业版范围(); return 以谁的身份(甲, fn); };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  mocks.行 = []; mocks.撤销条.mockClear(); 重置夜扫连败();
  甲 = (await prisma.user.create({ data: { email: "s1224a@x.com", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales", line: "内贸" } });
  客 = (await prisma.customer.create({ data: { name: "QA甲公司", phone: "", salesOwnerId: 甲, bizLine: "内贸" } })).id;
  await prisma.unassignedContact.create({ data: { id: "u1", name: "王经理", ownerId: 甲, fromCustomerId: 客, fromCustomerName: "QA甲公司" } });
  await prisma.contact.create({ data: { id: "c1", name: "李经理", customerId: 客 } });
  重算();
});
afterEach(() => { vi.unstubAllEnvs(); 重算(); });
afterAll(() => prisma.$disconnect());

describe("T-0987 删联系人后的撤销", () => {
  it("没有恢复权：两种删除都回 能撤 = false，硬撤仍被拒", async () => {
    const r = await 以甲(() => deleteUnassignedContact("u1"));
    expect(r).toMatchObject({ ok: true, 能撤: false });
    expect(await 以甲(() => deleteContact("c1"))).toMatchObject({ ok: true, 能撤: false });
    if (!r.ok) throw new Error("没删成");
    expect(await 以甲(() => restoreContact(r.快照))).toEqual({ ok: false, error: "只有系统管理员或回收站副手能恢复删掉的记录" });
  });
  it("回收站副手：能撤 = true，撤了真回来", async () => {
    await setSetting(回收站副手键, [甲]); 重算();
    const r = await 以甲(() => deleteUnassignedContact("u1"));
    expect(r).toMatchObject({ ok: true, 能撤: true });
    if (!r.ok) throw new Error("没删成");
    expect(await 以甲(() => restoreContact(r.快照))).toEqual({ ok: true });
    expect(await prisma.unassignedContact.count({ where: { id: "u1" } })).toBe(1);
  });
  it("提示：客户上的（进回收站）写找谁，未归属的（真删）写不能找回；能撤的只摆撤销条", async () => {
    const success = vi.fn(), 撤销 = () => ({ ok: true });
    const 挂着 = await 以甲(() => deleteContact("c1")), 未归属 = await 以甲(() => deleteUnassignedContact("u1"));
    if (!挂着.ok || !未归属.ok) throw new Error("没删成");
    // 两条路各自留没留：客户上的软删、行还在；未归属的整行没了
    expect(await 看已删(() => prisma.contact.count({ where: { id: "c1" } }))).toBe(1);
    expect(await prisma.unassignedContact.count({ where: { id: "u1" } })).toBe(0);
    删完提示({ success }, 挂着, "「李经理」已删除", 撤销);
    expect(success).toHaveBeenLastCalledWith("「李经理」已删除，要找回请联系系统管理员");
    删完提示({ success }, 未归属, "「王经理」已删除", 撤销);
    expect(success).toHaveBeenLastCalledWith("「王经理」已删除，不能找回");
    expect(mocks.撤销条).not.toHaveBeenCalled();
    删完提示({ success }, { ...未归属, 能撤: true }, "「王经理」已删除", 撤销);
    expect(mocks.撤销条).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledTimes(2);
  });
  it("删之前那句：未归属的就地确认写明不能找回", () => {
    expect(readFileSync("src/app/(app)/customers/[id]/ContactForm.tsx", "utf8")).toContain('问="彻底删掉这位联系人？删了不能找回"');
  });
});

it("T-0988 冷项目「能不能选」：差 0 天写今晚进公海，还差几天照写", () => {
  const 行 = { 到三选一: false, 能选: true, 能继续跟: true } as Parameters<typeof 能选字>[0];
  expect(能选字({ ...行, 还差: 0 })).toBe("今晚进公海");
  expect(能选字({ ...行, 还差: 2 })).toBe("还差 2 天");
});

describe("T-0989 夜扫提前返回标「没跑」", () => {
  const 没到点 = 北京时刻(`${北京日期()} 00:02`); // 注入的钟：北京 00:02，各项都没到点
  const 到点 = 北京时刻(`${北京日期()} 11:00`); // 注入的钟：北京 11:00，过了各项的点
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 没到点 }); });
  afterEach(() => { vi.useRealTimers(); });
  const 没跑 = async (名: string, 做: () => Promise<unknown>) => {
    await 盯夜扫任务(名, () => { throw new Error("x"); }).catch(() => null);
    mocks.行 = [];
    await 盯夜扫任务(名, 做);
    expect(mocks.行, `${名} 没跑：不写跑成、也不报出错`).toEqual([]);
    await 盯夜扫任务(名, () => 1);
    expect(mocks.行.map((x) => x.type), `${名} 真跑成才写`).toEqual(["夜扫任务跑成"]);
  };
  it.each<[string, (d: Date) => Promise<unknown>]>([
    ["客户三态", 夜里扫三态], ["三态提醒", 钟上三态提醒], ["交接兜底", 钟上交接挂起兜底], ["扫库检测", 钟上扫库检测], ["使用计数清理", 钟上清使用计数],
    ["待认领提醒", 钟上待认领提醒], ["特殊裁定月通知", 钟上特殊裁定月通知], ["异议待裁提醒", 钟上待裁提醒], ["异议手工退回提醒", 钟上手工退回提醒],
  ])("没到点：%s", (名, 做) => 没跑(名, () => 做(没到点)));
  it("开关关着：扫库检测、待认领提醒", async () => {
    vi.setSystemTime(到点);
    await setSetting(扫库检测开关key, false); 重算();
    await 没跑("扫库检测", () => 钟上扫库检测(到点));
    await 没跑("待认领提醒", () => 钟上待认领提醒(到点));
  });
});
