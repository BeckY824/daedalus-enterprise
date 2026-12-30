/**
 * 财务板块设置和打开准备（T-1056）：两个提醒天数只有系统管理员能改、只收 1–90 的整数；设置页写明财务确认、发票识别开没开；
 * 名单里没有业务角色的账号标「岗位账号」；在途件数脚本只出数；打开脚本先看后写。人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const 谁 = vi.hoisted(() => ({ me: null as unknown }));
vi.mock("antd", async (原) => {
  const { createElement: h } = await import("react");
  const Select = (p: { "aria-label"?: string; options?: { value: string; label: string; disabled?: boolean }[] }) =>
    h("select", { "aria-label": p["aria-label"] }, p.options?.map((o) => h("option", { key: o.value, value: o.value, disabled: o.disabled }, o.label)));
  return { ...(await 原<object>()), Select };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<typeof import("@/lib/auth")>()), requireUser: async () => 谁.me, getCurrentUser: async () => 谁.me }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 设提醒天数Action } from "@/packs/finance/ui/settings/finance-gate-actions";
import { 到期提前天数键, 催验收天数键 } from "@/packs/finance/lib/board/due-remind";
import { 启用时间键 } from "@/packs/finance/lib/board/settings";
import FinanceGateMode from "@/packs/finance/ui/settings/seg/FinanceGateMode";
import FinancePeople from "@/packs/finance/ui/settings/seg/FinancePeople";

type 人 = { id: string; name: string; role: string };
const 造 = async (key: string, bizRole: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, role };
};
const 清 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 开 = async (v: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", v); 清(); };
const 库文件 = () => process.env.DATABASE_URL!.replace(/^file:/, "");
const 跑 = (脚本: string, ...参: string[]) => execFileSync(process.execPath, ["--no-warnings", `scripts/${脚本}`, 库文件(), ...参], { encoding: "utf8" });
const 打开脚本 = (...参: string[]) => execFileSync("node_modules/.bin/tsx", ["scripts/finance-open-switches.ts", 库文件(), ...参], { encoding: "utf8" });
// 备份要是另一个文件（库自己不算）；不在本进程拷库：关掉那个句柄会把正开着的库的锁一起放掉
const 备份目录: string[] = [];
const 备份 = () => { const d = mkdtempSync(path.join(tmpdir(), "finhead-备份-")); 备份目录.push(d); const f = path.join(d, "test.db.备份"); writeFileSync(f, "编的备份"); return f; };
const 打开写 = () => 打开脚本("--write", "--已备份", 备份(), "--依据", "E-测试", "--批准人", "测试批准人");

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { for (const d of 备份目录.splice(0)) rmSync(d, { recursive: true, force: true }); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("设提醒天数Action", () => {
  it("逐角色：只有系统管理员能改；别人直接调也拦、库里不落", async () => {
    await 开(true);
    for (const 角色 of ["admin", "sales_mgr", "sales", "channel_ops", "marketing_mgr", "project_ops", "coach", ""]) {
      谁.me = await 造(`r${角色}`, 角色, 角色 === "admin" ? "ADMIN" : "SALES");
      expect((await 设提醒天数Action("到期", 3)).ok, 角色).toBe(false);
    }
    expect(await getSetting(到期提前天数键)).toBeNull();
    谁.me = await 造("dir", "director");
    expect(await 设提醒天数Action("到期", 3)).toEqual({ ok: true });
    expect(await 设提醒天数Action("验收", 20)).toEqual({ ok: true });
    清();
    expect(await getSetting(到期提前天数键)).toBe(3);
    expect(await getSetting(催验收天数键)).toBe(20);
    const 志 = (await prisma.auditLog.findMany({ where: { entity: "Setting" } })).map((x) => x.summary);
    expect(志).toEqual(expect.arrayContaining(["到期提前提醒改成 3 天", "发货后催验收日期改成 20 天"]));
  });
  it("范围：1 和 90 可以；0、91、小数、不是数、项写错都拦", async () => {
    await 开(true); 谁.me = await 造("dir", "director");
    for (const n of [0, 91, -1, 1.5, Number.NaN, "7" as unknown as number]) {
      expect(await 设提醒天数Action("到期", n), String(n)).toEqual({ ok: false, error: "请填 1 到 90 的整数" });
    }
    expect((await 设提醒天数Action("别的" as "到期", 5)).ok).toBe(false);
    expect(await getSetting(到期提前天数键)).toBeNull();
    for (const n of [1, 90]) expect(await 设提醒天数Action("验收", n)).toEqual({ ok: true });
  });
  it("总开关关着：照旧，什么都不写", async () => {
    await 开(false); 谁.me = await 造("dir", "director");
    expect((await 设提醒天数Action("到期", 5)).ok).toBe(false);
    expect(await getSetting(到期提前天数键)).toBeNull();
    expect(await prisma.auditLog.count({ where: { entity: "Setting" } })).toBe(0);
  });
});

describe("设置页", () => {
  const 画 = (能改: boolean, 现: unknown, 开着 = true) => {
    const ctx = { value: { 财务两道拦: 现 }, 能改, 忙: () => false, 占: () => {}, 刷新: () => {}, 就地: {} };
    return renderToStaticMarkup(createElement(FinanceGateMode as never, { ctx, 开着 } as never));
  };
  const 现 = { 起作用: true, 推进开: true, 拦法: { 首款到账: "照旧拦", 交付结清: "照旧拦" }, 低价: "附同意可继续", 天数: { 到期: 7, 验收: 15 }, 识别开: false };

  it("两行天数带现值；财务确认、发票识别开没开写明", () => {
    const html = 画(true, 现);
    expect(html).toContain("到期提前");
    expect(html).toContain("催验收日期");
    expect(html).toMatch(/aria-label="到期提前几天提醒"[^>]*value="7"/);
    expect(html).toMatch(/aria-label="发货后几天催验收日期"[^>]*value="15"/);
    expect(html).toContain("财务确认：已打开 · 发票识别：没打开");
    expect(画(true, { ...现, 起作用: false, 识别开: true })).toContain("财务确认：没打开 · 发票识别：已打开");
  });
  it("不能改的人只看：框是灰的", () => {
    expect(画(false, 现)).toMatch(/<input[^>]*disabled=""[^>]*aria-label="到期提前几天提醒"|<input[^>]*aria-label="到期提前几天提醒"[^>]*disabled=""/);
  });
  it("总开关关着什么都不画", () => {
    expect(画(true, 现, false)).toBe("");
    expect(画(true, undefined)).toBe("");
  });
  it("三份名单里没有业务角色的账号标「岗位账号」", () => {
    const 成员 = [{ id: "a", name: "测试甲" }, { id: "b", name: "测试乙" }, { id: "c", name: "测试丙" }];
    const 数据 = { 名单: { 财务: ["a"], 生产: ["b"], 发运: ["c"] }, 停用: [], 财务候选: ["a"], 可进: ["a", "b", "c"], 财务缺角色: ["a"], 岗位账号: ["a", "b"], 能改: true };
    const ctx = { value: { 成员 }, 能改: true, 只看: null, 忙: () => false, 存: () => {} };
    const html = renderToStaticMarkup(createElement(FinancePeople as never, { ctx, 数据 } as never));
    const 段 = (k: string) => html.slice(html.indexOf(`data-testid="org-finance-people-${k}"`)).split("</select>")[0];
    expect(段("财务")).toContain(">测试甲（岗位账号）</option>");
    expect(段("生产")).toContain(">测试乙（岗位账号）</option>");
    expect(段("发运")).toContain(">测试乙（岗位账号）</option>");
    expect(段("发运")).toContain(">测试丙</option>");
  });
});

describe("脚本", () => {
  it("在途件数：按节点出件数，不出项目、客户、人名；只读", async () => {
    const u = await 造("销", "sales");
    const 客 = await prisma.customer.create({ data: { name: "编造客户甲", phone: "13800000001", salesOwnerId: u.id } });
    const 建 = (name: string, x: Record<string, unknown>) => prisma.project.create({ data: { name, customerId: 客.id, ownerId: u.id, creatorId: u.id, ...x } });
    await 建("单一", { phase: "订单", node: "生产备货" });
    await 建("单二", { phase: "订单", node: "生产备货" });
    await 建("单三", { phase: "订单", node: "验收交付", acceptancePassed: true });
    await 建("单四", { phase: "商机", node: "共识方案" });
    await 建("单五", { phase: "订单", node: "生产备货", deletedAt: new Date(0) });
    await 建("单六", { phase: "商机", node: "成交推进", result: "丢单" });
    const 前 = await prisma.project.findMany({ orderBy: { id: "asc" } });
    const 出 = 跑("finance-inflight-count.mjs");
    expect(出).toContain("订单 · 生产备货：2");
    expect(出).toContain("订单 · 交付验收：1");
    expect(出).toContain("商机 · 方案敲定：1");
    expect(出).toContain("订单 · 安装实施：0");
    expect(出).toContain("已验收还没交付结清：1");
    expect(出).toContain("合计在途：4");
    expect(出).not.toMatch(/单[一二三四五六]|编造客户|测试销/);
    expect(await prisma.project.findMany({ orderBy: { id: "asc" } })).toEqual(前);
  });
  it("打开脚本：不加参数只看不写；加 --write 写三个开关（不含发票识别）和启用时间、记日志；再跑不改启用时间", async () => {
    await 写能力开关("finance-mgmt", true);
    const 财 = await prisma.user.create({ data: { email: "fin@x", name: "测试财务甲", title: "财务", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 财.id, bizRole: "admin" } });
    await setSetting("enterprise.finance_people", { 财务: [财.id] });
    const 键们 = ["finance-proof", "invoice-by-amount", "invoice-ocr", "finance-board"].map((k) => `enterprise.cap.${k}`);
    const 读 = () => prisma.setting.findMany({ where: { key: { in: [...键们, 启用时间键] } } });
    const 看 = 打开脚本();
    expect(看).toContain("只看，没写");
    expect(await 读()).toEqual([]);
    expect(await prisma.auditLog.count()).toBe(0);
    expect(打开写()).toContain("已写");
    const 后 = await 读();
    expect(后.filter((r) => 键们.includes(r.key)).map((r) => r.value)).toEqual(["true", "true", "true"]);
    expect(后.some((r) => r.key === "enterprise.cap.invoice-ocr")).toBe(false);
    const 启 = 后.find((r) => r.key === 启用时间键)!;
    expect(Number.isNaN(Date.parse(JSON.parse(启.value) as string))).toBe(false);
    expect(启.updatedAt.getTime()).toBeGreaterThan(0);
    expect(await prisma.auditLog.count({ where: { entity: "Setting" } })).toBe(4);
    expect((await prisma.auditLog.findFirstOrThrow()).at.getTime()).toBeGreaterThan(0);
    expect(打开写()).toContain("没有要改的");
    expect((await 读()).find((r) => r.key === 启用时间键)!.value).toBe(启.value);
    expect(await prisma.auditLog.count({ where: { entity: "Setting" } })).toBe(4);
  });
  it("打开脚本：财务管理没开就不写；参数写错不跑", async () => {
    const 码 = (...参: string[]) => { try { 打开脚本(...参); return 0; } catch (e) { return (e as { status: number }).status; } };
    expect(码("--write")).toBe(1);
    expect(码("--wrtie")).toBe(2);
    expect(await prisma.setting.count({ where: { key: "enterprise.cap.finance-board" } })).toBe(0);
  });
});
