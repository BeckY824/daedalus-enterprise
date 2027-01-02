/**
 * 回款汇率在设置页的拨块（1218A T-0508 ③）：原来业务代码读 enterprise.cap.payment-fx，设置页没有这个开关，只能改库键。
 * 核：开关表有、挂在「财务管理」下（父关着只拦打开）；设置页卡片真的渲了它（拨块 + testid + 锚）；
 *     只有系统管理员能拨、落的就是业务代码读的那个键；打开后实际生效 = 财务管理也开着；关着一字不变（默认关、没写库）。
 * 数据都是编的；不依赖今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 开关现状 } from "@/app/(app)/settings/switch-actions";
import { 设粘贴开关 } from "@/app/(app)/settings/paste-switch-actions";
import { 开关of, 开关后果of } from "@/lib/enterprise/switch-table";
import { 粘贴开关们 } from "@/lib/enterprise/paste-switches";
import { 清能力缓存 } from "@/lib/capability-store";
import { 回款汇率开着, 回款汇率键 } from "@/lib/project-core/payment-fx-switch";

let 系统: string, 销售: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 值 = async () => { const r = await 开关现状(); if (!r.ok) throw new Error(r.error); return r.值 as Record<string, boolean>; };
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

describe("开关表和设置页卡片", () => {
  it("开关表有「回款汇率」：流程组、父 = 财务管理、默认关；键和业务代码读的是同一个", () => {
    const s = 开关of.payment_fx;
    expect(s).toMatchObject({ 名: "回款汇率", g: "flow", parent: "finance_mgmt", 默认: false });
    expect(粘贴开关们.find((x) => x.k === "payment_fx")).toMatchObject({ 键: 回款汇率键, 默认: false });
    expect(开关后果of("payment_fx", true, {}).后果.length).toBeGreaterThan(0);
  });
  it("设置页功能开关卡片真的渲了它：有拨块、testid、锚；父开关走现有联动（父关着只拦打开）", () => {
    const 源 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/settings/seg/FeatureSwitches.tsx"), "utf8");
    expect(源).toContain('键: "payment_fx"');
    expect(源).toContain('data-set-id="org.switch.payment_fx"');
    expect(源).toContain('testid: "feat-switch-payment-fx"');
    expect(源).toContain("设粘贴开关(\"payment_fx\", v)");
    // 联动是按开关表 parent 通用写的：卡里不再为它单独写判断
    expect(源).toContain("父开关of(p.键)");
    expect(源).toContain("父关着打不开");
  });
});

describe("拨它：谁能拨、落哪个键、实际生效", () => {
  it("默认关、库里没键；财务管理没开时打开它：落库为开，但业务读法仍是关（不起作用）", async () => {
    expect((await 值()).payment_fx).toBe(false);
    expect(await 库(回款汇率键)).toBeNull();
    expect(回款汇率开着()).toBe(false);
    expect(await 设粘贴开关("payment_fx", true)).toEqual({ ok: true });
    expect(JSON.parse((await 库(回款汇率键))!.value)).toBe(true);
    expect((await 值()).payment_fx).toBe(true);
    expect(回款汇率开着()).toBe(false);
  });
  it("财务管理也开着：业务读法才是开；再关回款汇率 = 回到关", async () => {
    expect(await 设粘贴开关("finance_mgmt", true)).toEqual({ ok: true });
    expect(await 设粘贴开关("payment_fx", true)).toEqual({ ok: true });
    expect(回款汇率开着()).toBe(true);
    expect(await 设粘贴开关("payment_fx", false)).toEqual({ ok: true });
    expect(回款汇率开着()).toBe(false);
    expect((await 值()).payment_fx).toBe(false);
  });
  it("只有系统管理员能拨：销售拒、库里没变", async () => {
    当(销售, "SALES");
    const r = await 设粘贴开关("payment_fx", true);
    expect(r).toMatchObject({ ok: false });
    expect(await 库(回款汇率键)).toBeNull();
  });
  it("操作日志留一条「打开回款汇率」", async () => {
    await 设粘贴开关("payment_fx", true);
    const 日志 = await prisma.auditLog.findFirst({ where: { entityId: `enterprise.cap.${回款汇率键}` } });
    expect(日志?.summary).toBe("打开回款汇率");
  });
});
