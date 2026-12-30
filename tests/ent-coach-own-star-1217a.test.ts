/**
 * T-0442：只有教练角色的人能进话术库「待确认」页，只看自己提名的、能撤销自己待确认的；
 * 不能确认 / 驳回、不能进话术库的话术页、看不到别人提名的。权限在服务端判（直接调库函数）。
 * 不依赖日期：时刻用注入的固定 Date。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清能力缓存, 注入能力载入器, 载入能力开关, 能力键前缀 } from "@/lib/capability-store";
import { 注入授权读取 } from "@/lib/capability";
import { 读组织于 } from "@/lib/enterprise/org";
import { 能进话术库 } from "@/packs/coach/lib/script-roles";
import { 提名, 撤销提名, 驳回提名, 确认提名, 查待确认, 能进待确认 } from "@/packs/coach/lib/recording-star";

type 人 = { id: string; role: string; name: string };
const 人们: Record<string, 人> = {};
let 还原: (() => void) | null = null;
let 还原开关: (() => void) | null = null;
const 固定时刻 = new Date(1_000_000_000_000);
const 可见 = async () => true;
const 组织 = () => 读组织于(raw as never);
const 入 = { title: "开场先问用量", body: "先问月用量再报价", sceneId: null as string | null, bizLine: "内贸" as string | null };
let 录音甲: string;
let 录音乙: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
  还原开关 = 注入能力载入器(async () => new Map(Object.entries({ "script-library": "true", "recording-star": "true" }).map(([k, v]) => [`${能力键前缀}${k}`, v])));
  清能力缓存();
  await 载入能力开关();
  for (const r of ["director", "sales_mgr", "sales", "coach", "other"] as const) {
    const u = await raw.user.create({ data: { email: `co-${r}`, name: `名-${r}`, title: "", role: r === "director" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: r === "other" ? "sales" : r } });
    人们[r] = { id: u.id, role: u.role, name: u.name };
  }
  await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { managerId: 人们.sales_mgr.id } });
  const c = await raw.customer.create({ data: { name: "测试客户甲", phone: "13700000000", salesOwnerId: 人们.sales.id, bizLine: "外贸" } });
  const f = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: c.id, ownerId: 人们.sales.id, occurredAt: 固定时刻 } });
  const 建 = async (n: string) => (await raw.attachment.create({ data: { followUpId: f.id, name: n, mime: "audio/mpeg", size: 10, sha256: "0".repeat(64), userId: 人们.sales.id } })).id;
  录音甲 = await 建("甲.mp3");
  录音乙 = await 建("乙.mp3");
});
afterEach(() => {
  还原?.();
  还原开关?.();
  清能力缓存();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("纯教练看自己提名的待确认", () => {
  it("教练能进待确认页，但进不了话术库话术页（现状不放宽）", async () => {
    const org = await 组织();
    expect(await 能进待确认(人们.coach, org)).toBe(true);
    expect(await 能进话术库(人们.coach, org)).toBe(false);
  });
  it("只看自己提名的：自己提名的列出，别人提名的看不到", async () => {
    const org = await 组织();
    await 提名(人们.coach, org, 录音甲, "讲得好", 可见);
    await 提名(人们.other, org, 录音乙, "", 可见);
    const 行 = await 查待确认(人们.coach, org, 可见);
    expect(行.map((x) => x.attachmentId)).toEqual([录音甲]);
    expect(行[0].进度.我能确认).toBe(false);
    expect(行[0].能撤销).toBe(true);
  });
  it("能撤销自己待确认的，撤销别人的被拒", async () => {
    const org = await 组织();
    await 提名(人们.coach, org, 录音甲, "", 可见);
    await 提名(人们.other, org, 录音乙, "", 可见);
    const 甲 = (await raw.entRecordingStar.findUnique({ where: { attachmentId: 录音甲 } }))!;
    const 乙 = (await raw.entRecordingStar.findUnique({ where: { attachmentId: 录音乙 } }))!;
    expect((await 撤销提名(人们.coach, org, 乙.id)).ok).toBe(false);
    expect((await 撤销提名(人们.coach, org, 甲.id)).ok).toBe(true);
    expect((await 查待确认(人们.coach, org, 可见)).length).toBe(0);
  });
  it("越权确认 / 驳回：直接调服务端被拒，库里不落话术", async () => {
    const org = await 组织();
    await 提名(人们.coach, org, 录音甲, "", 可见);
    const 甲 = (await raw.entRecordingStar.findUnique({ where: { attachmentId: 录音甲 } }))!;
    expect((await 确认提名(人们.coach, org, 甲.id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 驳回提名(人们.coach, org, 甲.id, "", 固定时刻, 可见)).ok).toBe(false);
    expect(await raw.entScript.count()).toBe(0);
    expect((await raw.entRecordingStar.findUnique({ where: { id: 甲.id } }))?.status).toBe("待确认");
  });
  it("没提名过的教练进得了页但列表为空", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音乙, "", 可见);
    expect(await 查待确认(人们.coach, org, 可见)).toEqual([]);
  });
});

describe("其他角色不变", () => {
  it("销售管理（默认确认人）能进、能看到下级录音的提名；总管理 / 系统管理员能进", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音乙, "", 可见);
    expect(await 能进待确认(人们.sales_mgr, org)).toBe(true);
    expect((await 查待确认(人们.sales_mgr, org, 可见)).length).toBe(1);
    expect(await 能进待确认(人们.director, org)).toBe(true);
  });
  it("销售：进不了待确认页，看不到别人提名的", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音乙, "", 可见);
    expect(await 能进待确认(人们.sales, org)).toBe(false);
    expect((await 查待确认(人们.sales, org, 可见)).length).toBe(0);
  });
});
