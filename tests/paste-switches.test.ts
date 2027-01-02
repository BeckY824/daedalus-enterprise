/**
 * 首页粘贴聊天四个开关的设置页入口（E-1084）：
 *   - 开关总览（开关现状）显示四项和各自默认值：直写、写前确认没设 = 关；自动填入、自动推进没设 = 开
 *   - 系统管理员改了能落库（enterprise.cap.home-paste-*），读法和业务代码一致；别的身份拒绝
 *   - 两个默认开的：关掉写显式 false、再打开写 true，不会被开关页写成误关；没设时点「打开」不写库
 *   - 文案表：后两个挂在「粘贴聊天自动写跟进」下（父关着打不开）；键和业务代码里的常量一致
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/packs/feishu/lib/feishu-inbox", () => ({ 待确认列表: async () => [], 行拷平: (r: unknown) => r }));
vi.mock("@/packs/feishu/ui/feishu-inbox/FeishuInboxView", () => ({ default: () => null }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 开关现状, 读开关改动 } from "@/app/(app)/settings/switch-actions";
import { 设粘贴开关 } from "@/app/(app)/settings/paste-switch-actions";
import { 开关表, 开关of } from "@/lib/enterprise/switch-table";
import { 粘贴开关们 } from "@/lib/enterprise/paste-switches";
import { 附件占比键 } from "@/lib/enterprise/attach-usage";
import { 查重留痕卡KEY } from "@/lib/enterprise/dupe-trail";
import FeishuInboxPage from "@/app/(app)/feishu-inbox/page";
import { 注入授权读取 } from "@/lib/capability";
import { 清能力缓存, 读能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 直写功能键, 写前确认键 } from "@/lib/agent/direct-write";
import { 自动填入键, 自动推进键 } from "@/lib/agent/paste-autofill";
import { 自动填入开着, 自动推进开着 } from "@/lib/biz-core/autofill-switch";

let 系统: string, 销售: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id === 系统 ? "系统管理员甲" : "别人" }; };
const 值 = async () => { const r = await 开关现状(); if (!r.ok) throw new Error(r.error); return r.值; };
const 授权含 = (启用功能: string[]) => 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "t", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 签发时间: "x" } }));
let 还原授权: (() => void) | null = null;
afterEach(() => { 还原授权?.(); 还原授权 = null; });
const 库 = (k: string) => prisma.setting.findUnique({ where: { key: `enterprise.cap.${k}` } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  const 建人 = async (email: string, bizRole: string, role: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  系统 = await 建人("sys", "director", "ADMIN");
  销售 = await 建人("s", "sales", "SALES");
  当(系统, "ADMIN");
});
afterEach(() => { vi.unstubAllEnvs(); 清能力缓存(); });

describe("设置页显示四开关和默认值", () => {
  it("文案表有五项、挂在同一组（四个粘贴开关 + 飞书总入口），默认值对：关 / 关 / 开 / 开 / 关；后两个是付费项、单独拨", () => {
    const 四 = 开关表.filter((s) => s.g === "paste");
    expect(四.map((s) => [s.名, s.默认])).toEqual([["粘贴聊天自动写跟进", false], ["写入前确认", false], ["自动填入字段（付费）", true], ["自动推进（付费）", true], ["飞书消息直写（总入口）", false]]);
    expect(开关of.feishu_inbound.parent).toBeUndefined();
    expect(开关of.paste_autofill.parent).toBeUndefined();
    // T-0814：两项现在首页粘贴、飞书转发、手动记沟通三处都用，说明里不能再写成要先开「粘贴聊天自动写跟进」
    for (const k of ["paste_autofill", "paste_autoadvance"] as const) {
      const 项 = 开关of[k];
      expect(`${项.what}${项.when}${项.off}`).not.toContain("自动写跟进");
      expect(项.what).toContain("首页粘贴、飞书转发、手动记沟通");
    }
    expect(开关of.paste_autoadvance.parent).toBeUndefined();
    expect(开关of.paste_direct_write.parent).toBeUndefined();
    expect(开关of.paste_confirm_first.parent).toBeUndefined();
  });
  it("键和业务代码里读的常量一致", () => {
    expect(粘贴开关们.map((x) => x.键)).toEqual([直写功能键, 写前确认键, 自动填入键, 自动推进键, "feishu-inbound", "feishu-notice-card", "script-library", "recording-star", "finance-mgmt", "multi-contract", "invoice-ocr", "payment-fx", "settle-pick", "settle-base-off", "finance-board", "receipt-ocr", "contract-ocr", "attach-usage", "onboarding-guide", "dedup-trace-card", "receive-calendar", "prebrief-push", "auto-assign", "bulk-transfer", "lead-quota"]);
  });
  it("库里什么都没设：直写关、确认关、自动填入开、自动推进开（和业务读法一致）", async () => {
    expect(await 值()).toMatchObject({ paste_direct_write: false, paste_confirm_first: false, paste_autofill: true, paste_autoadvance: true });
    expect(自动填入开着()).toBe(true);
    expect(自动推进开着()).toBe(true);
  });
  it("库里设了显式值：照实显示", async () => {
    还原授权 = 授权含([直写功能键]);
    for (const [k, v] of [[直写功能键, true], [写前确认键, true], [自动填入键, false], [自动推进键, false]] as const)
      await prisma.setting.create({ data: { key: `enterprise.cap.${k}`, value: JSON.stringify(v) } });
    expect(await 值()).toMatchObject({ paste_direct_write: true, paste_confirm_first: true, paste_autofill: false, paste_autoadvance: false });
  });
  it("直写：库里开着但授权未含 = 总览显示关并带「授权未含」标记，授权含了才显示开", async () => {
    await prisma.setting.create({ data: { key: `enterprise.cap.${直写功能键}`, value: "true" } });
    还原授权 = 授权含(["别的功能"]);
    const 现 = await 开关现状();
    if (!现.ok) throw new Error(现.error);
    expect(现.值.paste_direct_write).toBe(false);
    expect(现.粘贴直写授权未含).toBe(true);
    还原授权();
    还原授权 = 授权含([直写功能键]);
    const 后 = await 开关现状();
    if (!后.ok) throw new Error(后.error);
    expect(后.值.paste_direct_write).toBe(true);
    expect(后.粘贴直写授权未含).toBe(false);
  });
  it("自动分配（付费，T-0577）：没设 = 开；拨得关、开得回；有授权但没含 = 显示关并带「授权未含」", async () => {
    expect(await 值()).toMatchObject({ auto_assign: true });
    expect(await 设粘贴开关("auto_assign", false)).toEqual({ ok: true });
    expect((await 值()).auto_assign).toBe(false);
    expect(读能力开关("auto-assign")).toBe(false);
    expect(await 设粘贴开关("auto_assign", true)).toEqual({ ok: true });
    expect((await 值()).auto_assign).toBe(true);
    还原授权 = 授权含(["别的功能"]);
    const 现 = await 开关现状();
    if (!现.ok) throw new Error(现.error);
    expect([现.值.auto_assign, 现.自动分配授权未含]).toEqual([false, true]);
  });
  it("每人选结算口径、隐藏结算底价（T-0810）：库里开着但授权未含 = 显示关并列进「授权未含」；授权含了显示开", async () => {
    for (const k of ["settle_pick", "settle_base_off"] as const) expect(await 设粘贴开关(k, true)).toEqual({ ok: true });
    expect(await 值()).toMatchObject({ settle_pick: true, settle_base_off: true }); // 没有授权文件：和改前一样
    还原授权 = 授权含(["settle-pick"]);
    const 现 = await 开关现状();
    if (!现.ok) throw new Error(现.error);
    expect([现.值.settle_pick, 现.值.settle_base_off]).toEqual([true, false]);
    expect(现.授权未含们).toContain("settle_base_off");
    expect(现.授权未含们).not.toContain("settle_pick");
  });
  it("接收日历（付费）：没设 = 关；库里开着但授权未含 = 显示关并带「授权未含」，授权含了才显示开；拨钮能拨、关得回", async () => {
    expect(await 值()).toMatchObject({ receive_calendar: false });
    expect(await 设粘贴开关("receive_calendar", true)).toEqual({ ok: true });
    还原授权 = 授权含(["别的功能"]);
    const 现 = await 开关现状();
    if (!现.ok) throw new Error(现.error);
    expect(现.值.receive_calendar).toBe(false);
    expect(现.接收日历授权未含).toBe(true);
    还原授权();
    还原授权 = 授权含(["receive-calendar"]);
    const 后 = await 开关现状();
    if (!后.ok) throw new Error(后.error);
    expect(后.值.receive_calendar).toBe(true);
    expect(后.接收日历授权未含).toBe(false);
    expect(await 设粘贴开关("receive_calendar", false)).toEqual({ ok: true });
    expect((await 值()).receive_calendar).toBe(false);
  });
  it("直写：库里没开时不带「授权未含」标记", async () => {
    还原授权 = 授权含(["别的功能"]);
    const 现 = await 开关现状();
    if (!现.ok) throw new Error(现.error);
    expect(现.值.paste_direct_write).toBe(false);
    expect(现.粘贴直写授权未含).toBe(false);
  });
  it("库里存了坏值：当没设（默认开的仍显示开）", async () => {
    await prisma.setting.create({ data: { key: `enterprise.cap.${自动填入键}`, value: "\"abc\"" } });
    expect((await 值()).paste_autofill).toBe(true);
  });
});

describe("改了能落库", () => {
  it("打开直写、写前确认：落 true，业务读法跟上，操作日志有「打开」", async () => {
    expect(await 设粘贴开关("paste_direct_write", true)).toEqual({ ok: true });
    expect(await 设粘贴开关("paste_confirm_first", true)).toEqual({ ok: true });
    expect(JSON.parse((await 库(直写功能键))!.value)).toBe(true);
    expect(读能力开关(直写功能键)).toBe(true);
    expect(读能力开关(写前确认键)).toBe(true);
    expect(await 值()).toMatchObject({ paste_direct_write: true, paste_confirm_first: true });
    const 改 = await 读开关改动();
    if (!改.ok) throw new Error("读不到");
    expect(改.上次.paste_direct_write).toMatchObject({ 动作: "打开" });
  });
  it("默认开的两项：关掉写显式 false（业务读成关），再打开写 true（业务读成开），不会误关", async () => {
    expect(await 设粘贴开关("paste_autofill", false)).toEqual({ ok: true });
    expect(JSON.parse((await 库(自动填入键))!.value)).toBe(false);
    expect(自动填入开着()).toBe(false);
    expect((await 值()).paste_autofill).toBe(false);
    expect(自动推进开着()).toBe(true); // 另一项不受影响
    expect(await 设粘贴开关("paste_autofill", true)).toEqual({ ok: true });
    expect(JSON.parse((await 库(自动填入键))!.value)).toBe(true);
    expect(自动填入开着()).toBe(true);
    expect(await 设粘贴开关("paste_autoadvance", false)).toEqual({ ok: true });
    expect(自动推进开着()).toBe(false);
    expect(自动填入开着()).toBe(true);
  });
  it("没设时点「打开」默认开的：不写库、仍是开；已是目标值也不重复记日志", async () => {
    expect(await 设粘贴开关("paste_autoadvance", true)).toEqual({ ok: true });
    expect(await 库(自动推进键)).toBeNull();
    expect(自动推进开着()).toBe(true);
    expect(await 设粘贴开关("paste_confirm_first", false)).toEqual({ ok: true });
    expect(await prisma.auditLog.count({ where: { entity: "Setting", entityId: { startsWith: "enterprise.cap.home-paste" } } })).toBe(0);
  });
  it("关掉写操作日志；非系统管理员拒绝、不落库", async () => {
    await 设粘贴开关("paste_direct_write", true);
    await 设粘贴开关("paste_direct_write", false);
    const 行 = await prisma.auditLog.findMany({ where: { entityId: `enterprise.cap.${直写功能键}` }, orderBy: { at: "asc" } });
    expect(行.map((x) => x.summary)).toEqual(["打开粘贴聊天自动写跟进", "关掉粘贴聊天自动写跟进"]);
    当(销售);
    expect(await 设粘贴开关("paste_confirm_first", true)).toMatchObject({ ok: false });
    expect(await 库(写前确认键)).toBeNull();
  });
  it("不认识的开关键 / 非布尔：拒绝", async () => {
    expect(await 设粘贴开关("nope" as never, true)).toMatchObject({ ok: false });
    expect(await 设粘贴开关("paste_autofill", "x" as never)).toMatchObject({ ok: false });
  });
});

// P-沟通-19
describe("飞书消息直写（总入口，feishu-inbound）", () => {
  const 开页 = async () => { await 载入能力开关(); try { await FeishuInboxPage(); return "打开"; } catch (e) { return (e as Error).message === "NEXT_NOT_FOUND" ? "没有找到" : "出错"; } };
  it("总览出现该行、默认关；库里没设 /feishu-inbox 没有找到", async () => {
    expect(开关of.feishu_inbound.g).toBe("paste");
    expect((await 值()).feishu_inbound).toBe(false);
    expect(await 开页()).toBe("没有找到");
  });
  it("系统管理员拨开：落显式 true、留痕、/feishu-inbox 能打开；拨关后回到没有找到", async () => {
    expect(await 设粘贴开关("feishu_inbound", true)).toEqual({ ok: true });
    expect(JSON.parse((await 库("feishu-inbound"))!.value)).toBe(true);
    expect((await 值()).feishu_inbound).toBe(true);
    expect(await 开页()).toBe("打开");
    expect((await 读开关改动()) as { ok: true; 上次: Record<string, unknown> }).toMatchObject({ 上次: { feishu_inbound: { 动作: "打开" } } });
    expect(await 设粘贴开关("feishu_inbound", false)).toEqual({ ok: true });
    expect(JSON.parse((await 库("feishu-inbound"))!.value)).toBe(false);
    expect(await 开页()).toBe("没有找到");
    const 行 = await prisma.auditLog.findMany({ where: { entityId: "enterprise.cap.feishu-inbound" }, orderBy: { at: "asc" } });
    expect(行.map((x) => x.summary)).toEqual(["打开飞书消息直写（总入口）", "关掉飞书消息直写（总入口）"]);
  });
  it("非系统管理员拨不了：拒绝、不落库", async () => {
    当(销售);
    expect(await 设粘贴开关("feishu_inbound", true)).toMatchObject({ ok: false });
    expect(await 库("feishu-inbound")).toBeNull();
    当(系统, "ADMIN");
    expect(await 开页()).toBe("没有找到");
  });
  it("守卫：guide-agent、mobile-bottom-nav 现状模式下总览里不出现、没有写入入口（有意锁住）", () => {
    const 锁 = ["guide-agent", "mobile-bottom-nav"];
    const 表文本 = JSON.stringify(开关表) + JSON.stringify(粘贴开关们);
    for (const k of 锁) expect(表文本).not.toContain(k);
    expect(粘贴开关们.map((x) => x.键)).not.toEqual(expect.arrayContaining(锁));
    const 写入口 = [
      "src/app/(app)/settings/paste-switch-actions.ts", "src/app/(app)/settings/scene-pack-actions.ts", "src/app/(app)/settings/switch-actions.ts",
      "src/app/(app)/settings/seg/FeatureSwitches.tsx", "src/lib/enterprise/paste-switches.ts", "src/lib/enterprise/switch-table.ts",
    ].map((f) => fs.readFileSync(path.join(process.cwd(), f), "utf8")).join("\n");
    for (const k of 锁) expect(写入口).not.toContain(k);
  });
});

describe("界面规矩", () => {
  it("设置页入口没有行内样式、没有写死颜色（总览删后补进功能开关卡，只加了动作分支）", () => {
    const tab = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/settings/seg/FeatureSwitches.tsx"), "utf8");
    expect(tab).toContain('设粘贴开关("paste_direct_write", v)');
    expect(tab).not.toMatch(/style=/);
    const act = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/settings/paste-switch-actions.ts"), "utf8");
    expect(act).not.toMatch(/style=/);
  });
});

describe("三个原先没有入口的开关（1216A-UI）：附件占比、场景引导、查重留痕卡", () => {
  const 三 = [["attach_usage", "attach-usage"], ["onboarding_guide", "onboarding-guide"], ["dedup_trace_card", "dedup-trace-card", "receive-calendar"]] as const;
  it("库里没设 = 关；键和业务代码里读的常量一致", async () => {
    expect(粘贴开关们.filter((x) => 三.some(([k]) => k === x.k)).map((x) => [x.k, x.键, x.默认])).toEqual(三.map(([k, 键]) => [k, 键, false]));
    expect(附件占比键).toBe("attach-usage");
    expect(查重留痕卡KEY).toBe("dedup-trace-card");
    expect(await 值()).toMatchObject({ attach_usage: false, onboarding_guide: false, dedup_trace_card: false });
  });
  it("开关表里有、挂在组里、不是别的开关的子项", () => {
    for (const [k] of 三) { expect(开关of[k]).toBeTruthy(); expect(开关of[k].parent).toBeUndefined(); expect(开关of[k].默认).toBe(false); }
  });
  it("系统管理员能拨、业务读法跟上、关着能再开回；销售拒绝", async () => {
    for (const [k, 键] of 三) {
      expect(await 设粘贴开关(k, true)).toEqual({ ok: true });
      expect(读能力开关(键)).toBe(true);
      expect((await 值())[k]).toBe(true);
      expect(await 设粘贴开关(k, false)).toEqual({ ok: true });
      expect((await 值())[k]).toBe(false);
      expect(await 设粘贴开关(k, true)).toEqual({ ok: true });
      expect((await 值())[k]).toBe(true);
    }
    当(销售, "SALES");
    expect((await 设粘贴开关("attach_usage", false)).ok).toBe(false);
  });
  it("库里已经显式开着的（现在开着）仍显示开", async () => {
    for (const [, 键] of 三) await prisma.setting.create({ data: { key: `enterprise.cap.${键}`, value: "true" } });
    expect(await 值()).toMatchObject({ attach_usage: true, onboarding_guide: true, dedup_trace_card: true });
  });
});
