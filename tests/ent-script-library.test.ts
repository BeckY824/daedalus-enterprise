/**
 * 话术库（6.3 组织内教练·话术库）：开关两态、权限各角色、搜索 / 筛选、场景字典默认值与增改停用。
 * 不依赖日期：停用时刻、软删时刻都用注入的固定 Date。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 新功能开着, 能力表, 注入授权读取 } from "@/lib/capability";
import { 读组织于 } from "@/lib/enterprise/org";
import { 可看的线, 能看这条话术, 能看话术库, 能写话术, 能改话术, 能管场景, 话术口径 } from "@/lib/enterprise/script-perm";
import { 读话术库角色, 存话术库角色, 能进话术库, 话术库默认角色 } from "@/lib/enterprise/script-roles";
import { 企业版根目录, 企业版亮项, 企业版页名 } from "@/lib/enterprise/nav";
import { 粘贴开关们, 粘贴开关值of } from "@/lib/enterprise/paste-switches";
import { 默认场景们, 读场景, 查话术, 新建话术, 改话术, 删话术, 读一条, 新增场景, 改场景名, 停用场景 } from "@/lib/enterprise/script-lib";

type 人 = { id: string; role: string };
const 角色们 = ["director", "sales_mgr", "sales", "coach", "admin", "marketing_mgr"] as const;
const 人们: Record<string, 人> = {};
let 还原: (() => void) | null = null;
const 固定时刻 = new Date(1_000_000_000_000);

async function 组织() {
  return 读组织于(raw as never);
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
  for (const r of 角色们) {
    const u = await raw.user.create({ data: { email: `sl-${r}`, name: `名-${r}`, title: "", role: r === "director" || r === "admin" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: r } });
    人们[r] = { id: u.id, role: u.role };
  }
  // 第二个销售，用来验「销售只能改自己写的」
  const u2 = await raw.user.create({ data: { email: "sl-sales2", name: "名-sales2", title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u2.id, bizRole: "sales" } });
  人们.sales2 = { id: u2.id, role: u2.role };
});
afterEach(async () => {
  还原?.();
  await raw.setting.deleteMany({ where: { key: { startsWith: "enterprise.cap." } } });
  清能力缓存();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("功能开关两态", () => {
  it("没设 = 关；写 true = 开；写 false 回到关（现状模式也认，白名单里）", async () => {
    expect(新功能开着(能力表.话术库)).toBe(false);
    await 写能力开关("script-library", true);
    expect(新功能开着(能力表.话术库)).toBe(true);
    await 写能力开关("script-library", false);
    expect(新功能开着(能力表.话术库)).toBe(false);
  });
  it("设置页开关登记：键名对得上、默认关", () => {
    const 项 = 粘贴开关们.find((x) => x.k === "script_library")!;
    expect(项.键).toBe(能力表.话术库);
    expect(项.默认).toBe(false);
    expect(粘贴开关值of("script_library", new Map())).toBe(false);
    expect(粘贴开关值of("script_library", new Map([["script-library", true]]))).toBe(true);
  });
  it("左栏入口：开着才有，关着不出现；开着时 /script-library 亮自己、页名「话术库」", () => {
    expect(企业版根目录("客户", false, false).some((n) => n.key === "/script-library")).toBe(false);
    expect(企业版根目录("客户", true, false).some((n) => n.key === "/script-library")).toBe(false);
    expect(企业版根目录("客户", false, true).map((n) => n.label)).toContain("话术库");
    expect(企业版亮项("/script-library", null)).toBe("/script-library");
    expect(企业版页名("/script-library", null, "客户")).toBe("话术库");
  });
  it("页面和每个动作都先看开关（源码守：notFound / 没开话）", () => {
    const 页 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/script-library/page.tsx"), "utf8");
    const 动作 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/script-library/actions.ts"), "utf8");
    expect(页).toMatch(/if \(!新功能开着\(能力表\.话术库\)\) notFound\(\)/);
    expect(动作).toMatch(/if \(!新功能开着\(能力表\.话术库\)\) return \{ ok: false, 错: 没开话 \}/);
    expect((动作.match(/const g = await 门\(\)/g) ?? []).length).toBe(6);
  });
  it("待确认页签：录音加精关着时不显示页签、tab=pending 回落话术页签（源码守）", () => {
    const 页 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/script-library/page.tsx"), "utf8");
    expect(页).toMatch(/const 加精开 = 录音加精开着\(\)/);
    expect(页).toMatch(/if \(只待确认 \|\| \(加精开 && sp\.tab === "pending"\)\)/);
    expect(页).toMatch(/\{加精开 && <StarTabs 当前="library" \/>\}/);
    expect(页).not.toMatch(/\n\s*<StarTabs 当前="library" \/>/);
  });
});

describe("权限各角色", () => {
  it("看：默认只有总管理（含系统管理员）、销售管理；销售等其他角色不行，没组织的不行", async () => {
    const org = await 组织();
    const 能 = Object.fromEntries(Object.keys(人们).map((k) => [k, 能看话术库(人们[k], org)]));
    expect(能).toMatchObject({ director: true, sales_mgr: true, sales: false, sales2: false, coach: false, admin: false, marketing_mgr: false });
    expect(能看话术库(人们.director, null)).toBe(false);
  });
  it("设置里加角色：名单存进设置，加了销售销售就能进；不认得的角色丢掉；系统管理员永远能进", async () => {
    const org = await 组织();
    expect((await 读话术库角色()).slice().sort()).toEqual([...话术库默认角色].sort());
    expect(await 能进话术库(人们.sales, org)).toBe(false);
    await 存话术库角色(["sales", "不存在的角色"]);
    expect(await 读话术库角色()).toEqual(["sales"]);
    expect(await 能进话术库(人们.sales, org)).toBe(true);
    expect(await 能进话术库(人们.sales_mgr, org)).toBe(false);
    expect(await 能进话术库(人们.director, org)).toBe(true);
    await 存话术库角色([]);
    expect(await 能进话术库(人们.director, org)).toBe(true);
  });
  it("接口：六个动作的门、页面、左栏入口都过 能进话术库；录音加精提名不经这一道", () => {
    const 动作 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/script-library/actions.ts"), "utf8");
    const 页 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/script-library/page.tsx"), "utf8");
    const 壳 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/layout.tsx"), "utf8");
    expect(动作).toMatch(/if \(!\(await 能进话术库\(me, org\)\)\) return \{ ok: false, 错: 没开话 \}/);
    expect(页).toMatch(/const 进库 = await 能进话术库\(me, org\)/);
    expect(页).toMatch(/if \(!进库 && !只待确认\) notFound\(\)/);
    expect(壳).toMatch(/新功能开着\(能力表\.话术库\) && \(\(await 能进话术库\(user/);
    expect(动作).toMatch(/只有系统管理员能改谁能用话术库/);
  });
  it("存话术库名单：先查开关、权限用 能改后台设置（不管设置的系统管理员不能改）、一个角色都不勾拦下（1212A-65b）", () => {
    const 动作 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/script-library/actions.ts"), "utf8");
    const 段 = 动作.slice(动作.indexOf("export async function 存话术库名单"));
    expect(段.indexOf("新功能开着(能力表.话术库)")).toBeGreaterThan(0);
    expect(段.indexOf("新功能开着(能力表.话术库)")).toBeLessThan(段.indexOf("能改后台设置(me, org)"));
    expect(段).toMatch(/if \(!能改后台设置\(me, org\)\) return \{ ok: false, error: "只有系统管理员能改谁能用话术库" \}/);
    expect(段).not.toContain("是系统管理员(me, org)");
    expect(段).toMatch(/if \(!要存\.length\) return \{ ok: false, error: "至少选一个角色" \}/);
    expect(段.indexOf("至少选一个角色")).toBeLessThan(段.indexOf("存话术库角色("));
  });
  it("名单卡：用共享 Card + SaveButton，类名对得上 CSS（sl-roles 已没有）；页面里按 能改后台设置 显示", () => {
    const 卡 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/script-library/ScriptRolesCard.tsx"), "utf8");
    const css = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/script-library/script-library-page.css"), "utf8");
    const 页 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/script-library/page.tsx"), "utf8");
    expect(卡).toContain('import SaveButton from "@/components/SaveButton"');
    expect(卡).toMatch(/<Card [^>]*className="slib-roles"/);
    expect(卡).not.toContain("sl-roles");
    expect(css).toMatch(/\.slib-roles \{/);
    expect(页).toContain("能改后台设置(me, org)");
  });
  it("写话术：销售、销售管理、总管理能；教练、管理员（只读）、市场管理不能", async () => {
    const org = await 组织();
    const 能 = Object.fromEntries(Object.keys(人们).map((k) => [k, 能写话术(人们[k], org)]));
    expect(能).toMatchObject({ director: true, sales_mgr: true, sales: true, sales2: true, coach: false, admin: false, marketing_mgr: false });
  });
  it("改 / 删：销售只能动自己写的；销售管理、总管理、系统管理员能动全部；只读角色都不行", async () => {
    const org = await 组织();
    const 条 = { createdById: 人们.sales.id };
    expect(能改话术(人们.sales, org, 条)).toBe(true);
    expect(能改话术(人们.sales2, org, 条)).toBe(false);
    expect(能改话术(人们.sales_mgr, org, 条)).toBe(true);
    expect(能改话术(人们.director, org, 条)).toBe(true);
    for (const k of ["coach", "admin", "marketing_mgr"]) expect(能改话术(人们[k], org, 条), k).toBe(false);
    // 只读角色就算是创建人也不行
    expect(能改话术(人们.coach, org, { createdById: 人们.coach.id })).toBe(false);
  });
  it("场景增改（E-1203 方案 A）：销售管理及以上能；销售、只读都不行", async () => {
    const org = await 组织();
    const 能 = Object.fromEntries(Object.keys(人们).map((k) => [k, 能管场景(人们[k], org)]));
    expect(能).toMatchObject({ director: true, sales_mgr: true, sales: false, sales2: false, coach: false, admin: false, marketing_mgr: false });
    const 旧 = 话术口径.场景仅系统管理员;
    话术口径.场景仅系统管理员 = true;
    try {
      expect(能管场景(人们.sales_mgr, org)).toBe(false);
      expect(能管场景(人们.director, org)).toBe(true);
    } finally {
      话术口径.场景仅系统管理员 = 旧;
    }
  });
});

describe("业务线与可见（Even E-1207）", () => {
  it("业务线必填且只认 内贸 / 外贸 / 通用", async () => {
    for (const 坏 of [null, "", "乱写", undefined]) expect((await 新建话术(人们.sales.id, { title: "t", body: "x", sceneId: null, bizLine: 坏 as never })).ok).toBe(false);
    for (const 好 of ["内贸", "外贸", "通用"]) {
      const r = (await 新建话术(人们.sales.id, { title: `线${好}`, body: "x", sceneId: null, bizLine: 好 })) as { id: string };
      expect((await 读一条(r.id))?.bizLine).toBe(好);
    }
    const r = (await 新建话术(人们.sales.id, { title: "改线", body: "x", sceneId: null, bizLine: "内贸" })) as { id: string };
    expect((await 改话术(r.id, { title: "改线", body: "x", sceneId: null, bizLine: "" })).ok).toBe(false);
    expect((await 改话术(r.id, { title: "改线", body: "x", sceneId: null, bizLine: "外贸" })).ok).toBe(true);
    expect((await 读一条(r.id))?.bizLine).toBe("外贸");
  });
  it("各角色看什么：内贸人看内贸+通用、外贸人看外贸+通用、没设线只看通用、系统管理员和教练看全部、条线总管理本线+通用", async () => {
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { line: "内贸" } });
    await raw.entMember.update({ where: { userId: 人们.sales2.id }, data: { line: "外贸" } });
    await raw.entMember.update({ where: { userId: 人们.sales_mgr.id }, data: { line: "内贸" } });
    // 条线总管理：总管理设了业务线（不带系统管理员标记）
    const 线总 = await raw.user.create({ data: { email: "sl-linedir", name: "线总", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 线总.id, bizRole: "director", line: "外贸" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const org = await 组织();
    const 看 = (k: string | { id: string; role: string }, 线: string) => 能看这条话术(typeof k === "string" ? 人们[k] : k, org, { bizLine: 线 });
    expect(["内贸", "外贸", "通用"].map((x) => 看("sales", x))).toEqual([true, false, true]);
    expect(["内贸", "外贸", "通用"].map((x) => 看("sales2", x))).toEqual([false, true, true]);
    expect(["内贸", "外贸", "通用"].map((x) => 看("sales_mgr", x))).toEqual([true, false, true]);
    expect(["内贸", "外贸", "通用"].map((x) => 看({ id: 线总.id, role: "SALES" }, x))).toEqual([false, true, true]);
    expect(["内贸", "外贸", "通用"].map((x) => 看("marketing_mgr", x))).toEqual([false, false, true]);
    expect(["内贸", "外贸", "通用"].map((x) => 看("director", x))).toEqual([true, true, true]);
    expect(["内贸", "外贸", "通用"].map((x) => 看("coach", x))).toEqual([true, true, true]);
    expect(能看这条话术(人们.sales, null, { bizLine: "通用" })).toBe(false);
  });
});

describe("业务线可见：两线都做 / 部门判线 / 越线改删", () => {
  async function 建部门们() {
    const 内部 = await raw.entDept.create({ data: { name: "甲部", parentId: null } });
    const 外部 = await raw.entDept.create({ data: { name: "乙部", parentId: null } });
    const 孤部 = await raw.entDept.create({ data: { name: "丙部", parentId: null } });
    return { 内部, 外部, 孤部 };
  }
  const 设 = (内: string[], 外: string[]) => ({ 内贸: 内, 外贸: 外 });
  it("可看的线：有线 = 本线；没线、部门在两条线 = 两线；只在一条 = 那条；判不出 = 空（只看通用）", async () => {
    const { 内部, 外部, 孤部 } = await 建部门们();
    const 两 = await raw.user.create({ data: { email: "sl-both", name: "两线", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 两.id, bizRole: "sales", deptId: 内部.id } });
    const 单 = await raw.user.create({ data: { email: "sl-one", name: "单线", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 单.id, bizRole: "sales", deptId: 外部.id } });
    const 无 = await raw.user.create({ data: { email: "sl-none", name: "无线", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 无.id, bizRole: "sales", deptId: 孤部.id } });
    const 有 = await raw.user.create({ data: { email: "sl-has", name: "有线", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 有.id, bizRole: "sales", deptId: 内部.id, line: "外贸" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const org = await 组织();
    const u = (x: { id: string }) => ({ id: x.id, role: "SALES" });
    // 两条线都勾了甲部（两线都做的部门）
    expect(可看的线(u(两), org, 设([内部.id], [内部.id]))).toEqual(["内贸", "外贸"]);
    expect(能看这条话术(u(两), org, { bizLine: "外贸" }, 设([内部.id], [内部.id]))).toBe(true);
    expect(能看这条话术(u(两), org, { bizLine: "内贸" }, 设([内部.id], [内部.id]))).toBe(true);
    // 只落一条
    expect(可看的线(u(单), org, 设([内部.id], [外部.id]))).toEqual(["外贸"]);
    // 判不出：只看通用
    expect(可看的线(u(无), org, 设([内部.id], [外部.id]))).toEqual([]);
    expect(能看这条话术(u(无), org, { bizLine: "内贸" }, 设([内部.id], [外部.id]))).toBe(false);
    expect(能看这条话术(u(无), org, { bizLine: "通用" }, 设([内部.id], [外部.id]))).toBe(true);
    // 成员有线：以本线为准，不看部门
    expect(可看的线(u(有), org, 设([内部.id], [内部.id]))).toEqual(["外贸"]);
  });
  it("越线：内贸销售管理改不了外贸话术、外贸条线总管理删不了内贸话术；改业务线落到看不见的线也拒", async () => {
    await raw.entMember.update({ where: { userId: 人们.sales_mgr.id }, data: { line: "内贸" } });
    const 线总 = await raw.user.create({ data: { email: "sl-linedir2", name: "线总2", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 线总.id, bizRole: "director", line: "外贸" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const org = await 组织();
    const 外话 = { createdById: 人们.sales2.id, bizLine: "外贸" };
    const 内话 = { createdById: 人们.sales.id, bizLine: "内贸" };
    expect(能改话术(人们.sales_mgr, org, 外话)).toBe(false);
    expect(能改话术(人们.sales_mgr, org, 内话)).toBe(true);
    expect(能改话术(人们.sales_mgr, org, { createdById: 人们.sales.id, bizLine: "通用" })).toBe(true);
    const 总 = { id: 线总.id, role: "SALES" };
    expect(能改话术(总, org, 内话)).toBe(false);
    expect(能改话术(总, org, 外话)).toBe(true);
    // 系统管理员 / 没设线的总管理看全部，不受影响
    expect(能改话术(人们.director, org, 内话)).toBe(true);
    // 改业务线的新值：销售管理（内贸）改到外贸 = 看不见，动作层用 能看这条话术 拒
    expect(能看这条话术(人们.sales_mgr, org, { bizLine: "外贸" })).toBe(false);
    expect(能看这条话术(人们.sales_mgr, org, { bizLine: "通用" })).toBe(true);
  });
  it("动作层：改 / 删 / 新建都过 能看这条话术（源码守）", () => {
    const 动作 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/script-library/actions.ts"), "utf8");
    expect((动作.match(/能改话术\(g\.me, g\.org, 条, g\.设\)/g) ?? []).length).toBe(2);
    expect((动作.match(/能看这条话术\(g\.me, g\.org, \{ bizLine: 场景值\(bizLine\) \}, g\.设\)/g) ?? []).length).toBe(2);
  });
});

describe("场景字典", () => {
  it("默认四项：首次联系、价格异议、催回复、复购，按序、预置、在用；重复读不重复补", async () => {
    expect(默认场景们).toEqual(["首次联系", "价格异议", "催回复", "复购"]);
    const a = await 读场景();
    expect(a.map((s) => s.name)).toEqual(["首次联系", "价格异议", "催回复", "复购"]);
    expect(a.every((s) => s.preset && s.在用)).toBe(true);
    await 读场景();
    expect(await raw.entScriptScene.count()).toBe(4);
  });
  it("起始场景只补一份：读场景和查话术同时发（双标签 / 多进程）也是四个；已有重复的库打开时合并，话术挂到留下那份；停光后不补回", async () => {
    await Promise.all([读场景(), 查话术({}), 读场景(), 查话术({}), 读场景(), 查话术({})]);
    expect(await raw.entScriptScene.count()).toBe(4);
    // 老库里已经重复的：每项两份，话术挂在后建的那份上
    const 重 = await raw.entScriptScene.create({ data: { name: "价格异议", sortOrder: 1, preset: true } });
    const 话 = await raw.entScript.create({ data: { title: "t", body: "b", sceneId: 重.id, bizLine: "通用", createdById: 人们.sales.id } });
    expect(await raw.entScriptScene.count()).toBe(5);
    const 场景们 = await 读场景();
    expect(场景们.map((s) => s.name)).toEqual(["首次联系", "价格异议", "催回复", "复购"]);
    expect(await raw.entScriptScene.count()).toBe(4);
    const 留 = 场景们.find((s) => s.name === "价格异议")!;
    expect((await raw.entScript.findUnique({ where: { id: 话.id } }))?.sceneId).toBe(留.id);
    expect((await 查话术({ sceneId: 留.id })).length).toBe(1);
    // 管理员把四项都停用后不会又自动补回
    for (const s of 场景们) await 停用场景(s.id, 固定时刻);
    expect(await 读场景()).toEqual([]);
    expect(await raw.entScriptScene.count()).toBe(4);
  });
  it("新增、重名拦、改名（话术跟着走）、起始四项也可停用（只是不能删）、自建的可停用且话术归未分类", async () => {
    const [首次] = await 读场景();
    const 新 = await 新增场景(人们.director.id, "老客户回访");
    expect(新.ok).toBe(true);
    const 新id = (新 as { id: string }).id;
    expect((await 新增场景(人们.director.id, "老客户回访")).ok).toBe(false);
    expect((await 新增场景(人们.director.id, "  ")).ok).toBe(false);
    const 话 = await 新建话术(人们.sales.id, { title: "开场", body: "你好，我是…", sceneId: 新id, bizLine: "通用" });
    expect(话.ok).toBe(true);
    expect((await 改场景名(新id, "回访")).ok).toBe(true);
    expect((await 查话术({}))[0].场景名).toBe("回访");
    expect((await 停用场景(新id, 固定时刻)).ok).toBe(true);
    const 之后 = (await 查话术({}))[0];
    expect(之后.场景名).toBe("未分类");
    expect((await 查话术({ sceneId: "未分类" })).map((r) => r.id)).toEqual([之后.id]);
    // 停用的场景不能再挂新话术
    expect((await 新建话术(人们.sales.id, { title: "x", body: "y", sceneId: 新id, bizLine: "通用" })).ok).toBe(false);
    expect((await 读场景()).map((s) => s.name)).not.toContain("回访");
    expect((await 停用场景(首次.id, 固定时刻)).ok).toBe(true);
    expect((await 读场景()).map((s) => s.name)).not.toContain("首次联系");
    expect(await raw.entScriptScene.count()).toBe(5);
  });
});

describe("话术增改删、搜索与筛选", () => {
  it("新建校验：空标题 / 空正文 / 超长拦；来源默认手写；来源接口可写录音", async () => {
    expect((await 新建话术(人们.sales.id, { title: "", body: "x", sceneId: null, bizLine: "通用" })).ok).toBe(false);
    expect((await 新建话术(人们.sales.id, { title: "x", body: " ", sceneId: null, bizLine: "通用" })).ok).toBe(false);
    expect((await 新建话术(人们.sales.id, { title: "x".repeat(41), body: "y", sceneId: null, bizLine: "通用" })).ok).toBe(false);
    expect((await 新建话术(人们.sales.id, { title: "x", body: "y".repeat(2001), sceneId: null, bizLine: "通用" })).ok).toBe(false);
    const a = await 新建话术(人们.sales.id, { title: "手写一条", body: "正文", sceneId: null, bizLine: "通用" });
    const b = await 新建话术(人们.sales.id, { title: "录音一条", body: "正文2", sceneId: null, bizLine: "通用", 来源: { kind: "录音", recordingId: "rec-1" } });
    expect(a.ok && b.ok).toBe(true);
    const 行 = await 查话术({});
    expect(行.find((r) => r.title === "手写一条")?.来源).toBe("手写");
    expect(行.find((r) => r.title === "录音一条")?.来源).toBe("录音");
    expect(行[0].创建人).toBe("名-sales");
  });
  it("搜索（标题或正文）、按场景筛、编辑、软删", async () => {
    const [首次, 价格] = await 读场景();
    await 新建话术(人们.sales.id, { title: "报价太高怎么说", body: "先问预算再谈价值", sceneId: 价格.id, bizLine: "通用" });
    await 新建话术(人们.sales.id, { title: "第一次打电话", body: "先自我介绍，再问方便吗", sceneId: 首次.id, bizLine: "通用" });
    await 新建话术(人们.sales2.id, { title: "没分类的", body: "随便", sceneId: null, bizLine: "通用" });
    expect((await 查话术({})).length).toBe(3);
    expect((await 查话术({ q: "预算" })).map((r) => r.title)).toEqual(["报价太高怎么说"]);
    expect((await 查话术({ q: "打电话" })).map((r) => r.title)).toEqual(["第一次打电话"]);
    expect((await 查话术({ q: "不存在的词" })).length).toBe(0);
    expect((await 查话术({ sceneId: 价格.id })).map((r) => r.title)).toEqual(["报价太高怎么说"]);
    expect((await 查话术({ sceneId: "未分类" })).map((r) => r.title)).toEqual(["没分类的"]);
    expect((await 查话术({ q: "先", sceneId: 首次.id })).map((r) => r.title)).toEqual(["第一次打电话"]);
    const 条 = (await 查话术({ q: "预算" }))[0];
    expect((await 改话术(条.id, { title: "报价太高", body: "改后的正文", sceneId: 首次.id, bizLine: "通用" })).ok).toBe(true);
    expect((await 读一条(条.id))?.body).toBe("改后的正文");
    await 删话术(条.id, 固定时刻);
    expect(await 读一条(条.id)).toBeNull();
    expect((await 查话术({})).length).toBe(2);
    expect((await raw.entScript.findUnique({ where: { id: 条.id } }))?.deletedAt?.getTime()).toBe(固定时刻.getTime());
  });
});
