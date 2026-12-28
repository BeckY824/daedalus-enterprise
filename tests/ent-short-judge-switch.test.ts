/**
 * T-1384 二甲：开关「字数不够的沟通交 AI 看意思」默认关、带启用时刻。判官是注入的假判官；时钟注入，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "乙", email: "乙", role: "SALES", title: "", avatar: null as string | null },
  配置: null as { model: string } | null,
  发出: [] as { content: string }[][],
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  getLlmConfig: async () => mocks.配置,
  chatMessagesJSON: async (msgs: { content: string }[]) => { mocks.发出.push(msgs); return { 认真: true }; },
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则, 规则开着 } from "@/lib/enterprise/rules";
import { 二期起键, 整词起键, 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 读占位词 } from "@/lib/enterprise/tri-state-db";
import { 沟通无意义挡, 读沟通判定须知 } from "@/lib/enterprise/meaningless-follow";
import { 意义话of, 规整判定, 拦与状态同因 } from "@/components/FollowMeaningLine";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { beijingDay } from "@/lib/business-clock";
import { 首条状态of, 短句待看话 } from "@/lib/enterprise/tri-state-quota";
import { 短句起键 } from "@/lib/enterprise/short-judge";
import { AI复核并重判, 设AI复核调度 } from "@/lib/enterprise/ai-judge-run";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 设接收时钟 } from "@/lib/enterprise/receive-clock";
import { 设规则 } from "@/app/(app)/settings/org-actions";
import { 规则设置项们 } from "@/lib/enterprise/settings-registry";
import { 开关表 } from "@/lib/enterprise/switch-table";
import { 包开关值 } from "@/lib/scene-packs";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

const 短句 = "去考察了";
const 基 = Date.now();
const 第 = (分: number) => new Date(基 + 分 * 60_000);
const 拨钟 = (t: Date) => 设接收时钟(() => t);
const 起 = () => getSetting<unknown>(短句起键);

let 管 = "", 乙 = "", 客户 = "";
const 排: string[] = [];
const 沟通 = (createdAt: Date) => prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "电话", content: 短句, createdAt } });
const 当 = (id: string, role: string) => { mocks.user = { ...mocks.user, id, role }; };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  mocks.配置 = { model: "假" };
  管 = (await prisma.user.create({ data: { email: "管", name: "管", title: "", role: "ADMIN", password: "x" } })).id;
  乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 管, bizRole: "director" }, { userId: 乙, bizRole: "sales", line: "内贸" }] });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙 } })).id;
  for (const k of [二期起键, 整词起键, 首条起键]) await setSetting(k, new Date(0).toISOString());
  invalidateSettingsCache();
  当(管, "ADMIN");
  拨钟(第(0));
  排.length = 0;
  设AI复核调度((id) => 排.push(id));
});
afterEach(() => 设接收时钟(null));
afterAll(async () => { 设AI复核调度(null); await 等通知推完(); await prisma.$disconnect(); });

const 拨 = (on: boolean) => 设规则(on, "短句AI看意思");

describe("开关和启用时刻", () => {
  it("默认关：词表不挂短句送AI，也不请复核", async () => {
    expect(await 规则开着("短句AI看意思")).toBe(false);
    const 词 = await 读占位词(prisma);
    expect(词.短句送AI).toBeUndefined();
    expect(词.短句起).toBeUndefined();
    await 记无效标记(prisma, (await 沟通(第(1))).id);
    expect(排).toEqual([]);
  });
  it("开关开着但没有启用时刻：照关着算", async () => {
    await setSetting(规则.短句AI看意思.key, true);
    invalidateSettingsCache();
    expect((await 读占位词(prisma)).短句送AI).toBeUndefined();
  });
  it("从关拨到开写时刻；再保存不改；关了再开换成新时刻", async () => {
    expect(await 拨(true)).toEqual({ ok: true });
    expect(await 起()).toBe(第(0).toISOString());
    expect((await 读占位词(prisma)).短句起).toEqual(第(0));
    拨钟(第(5));
    await 拨(true);
    expect(await 起()).toBe(第(0).toISOString());
    拨钟(第(10));
    await 拨(false);
    expect((await 读占位词(prisma)).短句送AI).toBeUndefined();
    拨钟(第(20));
    await 拨(true);
    expect(await 起()).toBe(第(20).toISOString());
  });
  it("启用时刻以前写的不送、不重判；当刻和以后写的送", async () => {
    await 拨(true);
    const 旧 = await 沟通(第(-1)), 正好 = await 沟通(第(0)), 新 = await 沟通(第(1));
    for (const x of [旧, 正好, 新]) await 记无效标记(prisma, x.id);
    expect(排).toEqual([正好.id, 新.id]);
    const 判官 = vi.fn(async (): Promise<boolean | null> => true);
    expect((await AI复核并重判(旧.id, { 判官 })).结果).toBe("不用复核");
    expect((await AI复核并重判(旧.id, { 判官, 短句送AI: true })).结果).toBe("不用复核");
    expect(判官).not.toHaveBeenCalled();
    expect((await AI复核并重判(新.id, { 判官 })).结果).toBe("已复核");
  });
  it("没权限的人拨：拒，开关和时刻都不动", async () => {
    当(乙, "SALES");
    expect((await 拨(true)).ok).toBe(false);
    expect(await 规则开着("短句AI看意思")).toBe(false);
    expect(await 起()).toBeFalsy();
  });
  it("设置搜索、开关表登记齐，场景包都不带它", () => {
    expect(规则设置项们.map((x) => x.id)).toContain("org.rule.short_judge");
    expect(开关表.find((x) => x.k === "short_judge")?.默认).toBe(false);
    for (const 包 of ["轻量", "协同", "强管控"] as const) expect(包开关值.short_judge[包]).toBeUndefined();
  });
});

describe("短句先存下，不拦（T-1384 乙）", () => {
  const 挡 = (x: string, 选: { 写入?: Date; 附件?: { AI复核?: "有效" | "无效" | "未复核"; 原文?: string } } = {}) => 沟通无意义挡(x, "PHONE", 选 as never);
  it("关着照旧拦；开了放行两个字以上的，一个字、纯数字照拦", async () => {
    expect(await 挡(短句)).toContain("不能保存");
    await 拨(true);
    expect(await 挡(短句)).toBeNull();
    expect(await 挡("嗯")).toContain("不能保存");
    expect(await 挡("12345")).toContain("不能保存");
    expect(await 挡("")).toContain("不能保存");
  });
  it("开了但没配 AI：没人看，照旧拦，框里也照旧说", async () => {
    await 拨(true); mocks.配置 = null;
    expect(await 挡(短句)).toContain("不能保存");
    expect((await 读沟通判定须知()).短句送AI).toBeUndefined();
  });
  it("改一条启用前写的旧沟通：不送 AI，也不放行；启用后写的放行", async () => {
    拨钟(第(10)); await 拨(true);
    expect(await 挡(短句, { 写入: 第(0) })).toContain("不能保存");
    expect(await 挡(短句, { 写入: 第(20) })).toBeNull();
  });
  it("按飞书原文判的不送 AI，照旧拦", async () => {
    await 拨(true);
    expect(await 挡(短句, { 附件: { 原文: 短句 } })).toContain("不能保存");
  });
  it("框里那一行：关着说不能保存，开了说交 AI 看，不说「不算」；和服务端同一个结论", async () => {
    const 话 = async (x: string) => { const 须 = 规整判定(JSON.parse(JSON.stringify(await 读沟通判定须知())))!; return { 须, 行: 意义话of({ 内容: x, 类型: "PHONE" }, 须), 状: 首条状态of(x, "PHONE", 须 as never) }; };
    const 关 = await 话(短句);
    expect(关.行).toContain("不能保存");
    expect(拦与状态同因(短句, "PHONE", 关.须)).toBe(true);
    await 拨(true);
    const 开 = await 话(短句);
    expect(开.行).toBe(短句待看话);
    expect(开.状).toMatchObject({ 算: false, 待看: true, 话: 短句待看话 });
    expect(拦与状态同因(短句, "PHONE", 开.须)).toBe(false);
    expect((await 话("嗯")).行).toContain("不能保存");
    // 和上一条一字不差的不送 AI，不说交 AI 看
    expect(首条状态of(短句, "PHONE", { ...(开.须 as object), 重复上一条: true }).话).not.toContain("AI");
  });
  it("改旧沟通：框里那行和服务端同一把尺，启用前写的说不能保存", async () => {
    拨钟(第(10)); await 拨(true);
    const 须 = 规整判定(JSON.parse(JSON.stringify(await 读沟通判定须知())))!;
    const 行 = (t: Date) => 意义话of({ 内容: 短句, 类型: "PHONE", 写入: t.toISOString() }, 须);
    expect(行(第(0))).toContain("不能保存");
    expect(行(第(20))).toBe(短句待看话);
  });
  it("真点保存：关着存不进，开了存得进并排上复核", async () => {
    const f0 = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "电话", status: "已完成", content: "客户要三十台样机，约了下次看厂", createdAt: 第(1) } });
    当(乙, "SALES");
    const 存 = () => saveFollowUp({ id: f0.id, customerId: 客户, type: "PHONE", title: "电话", status: "已完成", content: 短句, occurredAt: `${beijingDay(new Date())} 00:00` } as never);
    expect((await 存() as { ok: boolean }).ok).toBe(false);
    当(管, "ADMIN"); await 拨(true); 当(乙, "SALES");
    const r = await 存() as { ok: boolean; error?: string };
    expect(r.error).toBeUndefined();
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户 } });
    expect(f.content).toBe(短句);
    expect(排).toContain(f.id);
  });
});
