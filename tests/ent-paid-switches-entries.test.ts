/**
 * 付费能力 9 键置开后（c2 现状模式：没有授权文件）各入口的可见性，三角色：总管理、销售管理、销售；飞书入站 / 个人资产导出仍关。
 * 开关值直接写 enterprise.cap.<key>（等同 scripts/ent-paid-switches.ts 的结果）。并入：授权按「启用功能」且未含 feishu-inbound 时 /feishu-inbox 入口仍 404。不依赖日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 新功能开着, 注入授权读取, type 授权 } from "@/lib/capability";
import { 能看附件占比 } from "@/lib/enterprise/attach-usage";
import { 读引导状态 } from "@/lib/enterprise/guide";
import { 复盘卡已开通 } from "@/packs/board/lib/review-card";
import { 查重留痕卡开着 } from "@/lib/enterprise/dupe-trail";
import { 手机底栏开关 } from "@/lib/enterprise/mobile-tabs";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 能导出个人资产 } from "@/lib/enterprise/personal-export";

const 九键 = ["guide-agent", 手机底栏开关, "attach-usage", "onboarding-guide", "prebrief", "review-card", "dedup-trace-card", "scene-pack", 直写功能键];
let 还原: (() => void) | null = null;
let 总管: { id: string; role: string }, 销管: { id: string; role: string }, 销售: { id: string; role: string };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
  const 造 = async (email: string, role: string, bizRole: string) => {
    const u = await raw.user.create({ data: { email, name: email, title: "", role, password: "x", guideSeen: false } });
    await raw.entMember.create({ data: { userId: u.id, bizRole } });
    return { id: u.id, role };
  };
  总管 = await 造("pd-boss", "ADMIN", "director");
  销管 = await 造("pd-mgr", "SALES", "sales_mgr");
  销售 = await 造("pd-sale", "SALES", "sales");
});
afterEach(async () => {
  还原?.();
  await raw.setting.deleteMany({ where: { key: { startsWith: "enterprise.cap." } } });
  清能力缓存();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("9 键没开（c2 现状）：入口全关", () => {
  it("每个键的门都是关的", async () => {
    for (const k of 九键) expect(新功能开着(k)).toBe(false);
    expect(await 能看附件占比(总管)).toBe(false);
    expect(复盘卡已开通()).toBe(false);
    expect(查重留痕卡开着()).toBe(false);
  });
});

describe("9 键置开后", () => {
  beforeEach(async () => {
    for (const k of 九键) await 写能力开关(k, true);
  });
  // P-全局-18
  it("9 个门在现状模式下都开（注册落点对得上：能力表里的 4 个在现状放行名单里，未登记的 5 个不被当新增关死）", () => {
    for (const k of 九键) expect(新功能开着(k), k).toBe(true);
    expect(复盘卡已开通()).toBe(true);
    expect(查重留痕卡开着()).toBe(true);
  });
  it("附件占比：只有总管理看得到，销售管理、销售看不到", async () => {
    expect(await 能看附件占比(总管)).toBe(true);
    expect(await 能看附件占比(销管)).toBe(false);
    expect(await 能看附件占比(销售)).toBe(false);
  });
  it("新成员上手引导：三个角色都弹（没看过的账号），看过的不弹", async () => {
    for (const u of [总管, 销管, 销售]) expect((await 读引导状态(u.id)).弹, u.role).toBe(true);
    expect((await 读引导状态(销售.id, true)).弹).toBe(false);
  });
  it("飞书入站、个人资产导出仍关", () => {
    expect(飞书直写开着()).toBe(false);
    expect(新功能开着("feishu-inbound")).toBe(false);
    expect(新功能开着("personal-export")).toBe(false);
    expect(能导出个人资产()).toBe(false);
  });
});

describe("并入 #663：授权未含 feishu-inbound 时 /feishu-inbox 仍 404", () => {
  it("授权按启用功能、没含 feishu-inbound：开关写 true 也不开（页面 notFound 的判断 = false）", async () => {
    const 授权按功能: 授权 = { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["prebrief", "scene-pack"], 签发时间: "x" };
    还原?.();
    还原 = 注入授权读取(() => ({ 状态: "有效", 授权: 授权按功能 }));
    await 写能力开关("feishu-inbound", true);
    await 写能力开关("prebrief", true);
    expect(飞书直写开着()).toBe(false);
    expect(新功能开着("prebrief")).toBe(true);
    const src = (await import("node:fs")).readFileSync("src/app/(app)/feishu-inbox/page.tsx", "utf8");
    expect(src).toMatch(/if \(!飞书直写开着\(\)\) notFound\(\)/);
  });
});
