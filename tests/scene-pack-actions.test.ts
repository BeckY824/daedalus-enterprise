/**
 * 场景包应用（P2-L3k 阶段 2）：能力关 / 非系统管理员 / 指纹不一致 / 缺二次确认都拒绝；
 * 正常应用后各项取值、单项留痕、总留痕都对；中途失败不回滚、结果分成功 / 失败。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
  坏键: null as string | null,
  坏记包: false,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/settings", async (orig) => {
  const m = await orig<typeof import("@/lib/settings")>();
  return { ...m, setSetting: async (k: string, v: string) => { if (mocks.坏记包 && k === "enterprise.scenePack.current") throw new Error("模拟记包失败"); return m.setSetting(k, v); } };
});
vi.mock("@/lib/capability-store", async (orig) => {
  const m = await orig<typeof import("@/lib/capability-store")>();
  return { ...m, 写能力开关: async (k: string, v: boolean | undefined) => { if (mocks.坏键 === k) throw new Error("模拟写失败"); return m.写能力开关(k, v); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 注入授权读取, 注入能力来源, 新功能开着, 能力, 能力来源, 能力表 } from "@/lib/capability";
import { 载入能力开关, 能力键前缀, 清能力缓存, 读能力开关 } from "@/lib/capability-store";
import { 包开关值, 包能力值 } from "@/lib/scene-packs";
import { 应用场景包, 预览场景包 } from "@/app/(app)/settings/scene-pack-actions";
import { 开关现状 } from "@/app/(app)/settings/switch-actions";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 当前包key, 读当前包, 读现状值, 拼现状值 } from "@/app/(app)/settings/scene-pack-state";
import { 读库能力开关 } from "@/lib/capability-store";
import { readFileSync } from "node:fs";

let 系统: string, 销售: string;
const 还原: (() => void)[] = [];
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id === 系统 ? "系统管理员甲" : "别人" }; };
const 授权 = (试验田: boolean, 启用功能: string[] = []) => 注入授权读取(() => ({
  状态: "有效",
  授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 试验田, 签发时间: new Date().toISOString() },
}));

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  // scene-pack 是新增 key：现状 / 授权下都要显式 true 才开（用例要「关着」时自己删掉这行）
  await prisma.setting.upsert({ where: { key: 能力键前缀 + "scene-pack" }, update: { value: "true" }, create: { key: 能力键前缀 + "scene-pack", value: "true" } });
  invalidateSettingsCache();
  清能力缓存();
  await 载入能力开关(); // 能力() 读的是进程缓存，要先载入
  mocks.坏键 = null;
  mocks.坏记包 = false;
  const 建人 = async (email: string, bizRole: string, role: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  系统 = await 建人("sys", "director", "ADMIN");
  销售 = await 建人("s", "sales", "SALES");
  当(系统, "ADMIN");
});
afterEach(async () => {
  while (还原.length) 还原.pop()!();
  vi.unstubAllEnvs();
  await prisma.setting.deleteMany({ where: { key: { startsWith: 能力键前缀 } } });
  清能力缓存();
});

const 预 = async (包: "轻量" | "协同" | "强管控") => {
  const r = await 预览场景包(包);
  if (!r.ok) throw new Error(r.error);
  return r.预览;
};

describe("门", () => {
  it("scene-pack 没设 / 显式 false（c2 现状：无授权；白名单只放行不代开）：直接拒绝，什么都不写；显式 true 才放行", async () => {
    // 不注入授权 = 缺失 = 现状模式，scene-pack 在白名单里，但开关没设 = 关
    await prisma.setting.deleteMany({ where: { key: 能力键前缀 + "scene-pack" } });
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    expect(await 预览场景包("协同")).toMatchObject({ ok: false });
    await prisma.setting.upsert({ where: { key: 能力键前缀 + "scene-pack" }, update: { value: "false" }, create: { key: 能力键前缀 + "scene-pack", value: "false" } });
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    expect(await 预览场景包("协同")).toMatchObject({ ok: false });
    const r = await 应用场景包("协同", "x");
    expect(r).toMatchObject({ ok: false, 成功: [], 失败: [] });
    expect(await 预览场景包("协同")).toMatchObject({ ok: false });
    expect(await prisma.auditLog.count({ where: { entityId: "scenePack" } })).toBe(0);
    expect(await prisma.setting.count({ where: { key: { startsWith: 能力键前缀 }, NOT: { key: 能力键前缀 + "scene-pack" } } })).toBe(0);
    await prisma.setting.update({ where: { key: 能力键前缀 + "scene-pack" }, data: { value: "true" } });
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    expect(await 预览场景包("协同")).toMatchObject({ ok: true });
  });

  it("授权按启用功能、没列 scene-pack：也拒绝", async () => {
    还原.push(授权(false, ["project"]));
    expect(await 应用场景包("协同", "x")).toMatchObject({ ok: false });
  });

  it("非系统管理员（销售 / 销售管理 / 总管理勾不管设置）：拒绝", async () => {
    还原.push(授权(true));
    const 预览指纹 = (await 预("协同")).指纹;
    当(销售);
    expect(await 应用场景包("协同", 预览指纹, "协同")).toMatchObject({ ok: false, error: "只有系统管理员能用场景包" });
    expect(await 预览场景包("协同")).toMatchObject({ ok: false });
    expect(await prisma.auditLog.count({ where: { entityId: "scenePack" } })).toBe(0);
  });

  it("指纹不一致：拒绝，提示重新预览，没写任何项", async () => {
    还原.push(授权(true));
    const r = await 应用场景包("协同", "0000000000000000", "协同");
    expect(r).toMatchObject({ ok: false, error: "设置已被别人改过，请重新预览" });
    expect((await 开关现状() as { 值: Record<string, unknown> }).值.org_scope).toBe(false);
  });

  it("预览之后有人改了一项：指纹变，拒绝", async () => {
    还原.push(授权(true));
    const 指纹 = (await 预("协同")).指纹;
    await prisma.setting.upsert({ where: { key: 规则.线索分配.key }, update: { value: "true" }, create: { key: 规则.线索分配.key, value: "true" } });
    invalidateSettingsCache();
    expect(await 应用场景包("协同", 指纹, "协同")).toMatchObject({ ok: false, error: "设置已被别人改过，请重新预览" });
  });

  it("需二次确认却没传 / 传错确认包名：拒绝", async () => {
    还原.push(授权(true));
    const p = await 预("协同");
    expect(p.需二次确认).toBe(true);
    expect(await 应用场景包("协同", p.指纹)).toMatchObject({ ok: false, 成功: [] });
    expect(await 应用场景包("协同", p.指纹, "强管控")).toMatchObject({ ok: false, 成功: [] });
    expect((await 开关现状() as { 值: Record<string, unknown> }).值.org_scope).toBe(false);
  });
});

describe("预览的「能不能用」同真实判定（新增 key 要显式 true）", () => {
  const 写 = async (k: string, v: boolean | null) => {
    if (v !== null) await prisma.setting.upsert({ where: { key: 能力键前缀 + k }, update: { value: String(v) }, create: { key: 能力键前缀 + k, value: String(v) } });
    invalidateSettingsCache();
    清能力缓存();
    await 载入能力开关();
  };
  const 条 = (p: Awaited<ReturnType<typeof 预>>, k: string) => [...p.打开, ...p.关掉].find((x) => x.键 === `cap:${k}`);

  it("新增 key 没设：预览从「关」；显式 true：从「开」（和 新功能开着 一致）；显式 false：关", async () => {
    还原.push(授权(true), 注入能力来源({ "ai-assistant": "新增" }));
    // 协同包 ai-assistant 要开：没设 / 显式 false 都是「关 → 开」，显式 true 已一致不出现
    expect(条(await 预("协同"), "ai-assistant")).toMatchObject({ 从: false, 到: true });
    expect(新功能开着("ai-assistant")).toBe(false);
    await 写("ai-assistant", true);
    expect(条(await 预("协同"), "ai-assistant")).toBeUndefined();
    expect(新功能开着("ai-assistant")).toBe(true);
    await 写("ai-assistant", false);
    expect(条(await 预("协同"), "ai-assistant")).toMatchObject({ 从: false, 到: true });
    expect(新功能开着("ai-assistant")).toBe(false);
    // 轻量包要关它：没设 = 关 → 已一致；显式 true → 开 → 要关掉
    await prisma.setting.deleteMany({ where: { key: 能力键前缀 + "ai-assistant" } });
    await 写("ai-assistant", null);
    expect(条(await 预("轻量"), "ai-assistant")).toBeUndefined();
    await 写("ai-assistant", true);
    expect(条(await 预("轻量"), "ai-assistant")).toMatchObject({ 从: true, 到: false });
  });

  it("旧有 key 行为不变：没设 = 开，显式 false = 关", async () => {
    还原.push(授权(true));
    // 协同包 ai-assistant 要开：没设 = 开 → 已一致
    expect(条(await 预("协同"), "ai-assistant")).toBeUndefined();
    // 轻量包要关它：没设 = 开 → 要关掉
    expect(条(await 预("轻量"), "ai-assistant")).toMatchObject({ 从: true, 到: false });
    await 写("ai-assistant", false);
    expect(条(await 预("协同"), "ai-assistant")).toMatchObject({ 从: false, 到: true });
    expect(条(await 预("轻量"), "ai-assistant")).toBeUndefined();
  });

  it("按授权模式：新增 key 授权含了但没设开关，预览也是关", async () => {
    还原.push(授权(false, ["scene-pack", "ai-assistant"]), 注入能力来源({ "ai-assistant": "新增" }));
    expect(条(await 预("协同"), "ai-assistant")).toMatchObject({ 从: false, 到: true });
  });
});

describe("应用", () => {
  it("协同包：各项取值对、单项留痕在、总留痕带快照和改了哪些", async () => {
    还原.push(授权(true));
    const p = await 预("协同");
    const r = await 应用场景包("协同", p.指纹, "协同");
    expect(r.ok).toBe(true);
    expect(r.失败).toEqual([]);
    expect(r.成功.length).toBe(p.打开.length + p.关掉.length);

    const 现 = await 开关现状();
    if (!现.ok) throw new Error(现.error);
    for (const [k, v] of Object.entries(包开关值)) if (v.协同 !== undefined) expect(现.值[k as keyof typeof 现.值], k).toBe(v.协同);
    invalidateSettingsCache();
    // 真实入口的判法：新增 key（含白名单里的 prebrief / review-card / personal-export）用 新功能开着（显式 true 才开）；现有 key 用 能力()
    for (const [k, v] of Object.entries(包能力值.协同)) {
      const 新增 = 能力来源[k as keyof typeof 能力来源] === "新增";
      expect(新增 ? 新功能开着(k) : 能力(k as never), k).toBe(v);
    }
    // 协同包把 prebrief 设 false：预览（已是关，不出现在要改的项里）、真实（新功能开着）一致
    expect(包能力值.协同["prebrief" as never]).toBe(false);
    expect(新功能开着("prebrief")).toBe(false);

    // 单项留痕：org_scope 走 设规则，写的是规则那行 Setting 日志
    const 单 = await prisma.auditLog.findFirst({ where: { entityId: 规则.按组织看客户.key } });
    expect(单?.summary).toMatch(/打开规则/);
    // 能力项各一行
    const 能行 = await prisma.auditLog.findMany({ where: { entityId: { startsWith: "enterprise.cap." } } });
    expect(能行.length).toBe(r.成功.filter((x) => x.键.startsWith("cap:")).length);
    // 总留痕
    const 总 = await prisma.auditLog.findMany({ where: { entityId: "scenePack" } });
    expect(总).toHaveLength(1);
    expect(总[0]).toMatchObject({ entity: "Setting", action: "scene-pack", userName: "系统管理员甲" });
    const d = JSON.parse(总[0].detail!);
    expect(d.包).toBe("协同");
    expect(Object.keys(d.应用前).sort()).toEqual(r.成功.map((x) => x.键).sort());
    expect(d.应用前.org_scope).toBe(false);
    expect(d.改了.map((x: { 键: string }) => x.键).sort()).toEqual(r.成功.map((x) => x.键).sort());
    expect(d.没成功).toBeUndefined();

    // 再点一次：已一致，什么都不改
    const 再 = await 预("协同");
    expect(再.打开.length + 再.关掉.length).toBe(0);
  });

  it("中途失败：已写的不回滚，结果列成功项和失败项，总留痕带没成功", async () => {
    还原.push(授权(true));
    const p = await 预("协同");
    const 坏 = p.打开.concat(p.关掉).find((x) => x.键.startsWith("cap:"));
    if (!坏) throw new Error("协同包应当有能力项会变");
    mocks.坏键 = 坏.键.slice(4);
    const r = await 应用场景包("协同", p.指纹, "协同");
    expect(r.ok).toBe(false);
    expect(r.失败.map((x) => x.键)).toEqual([坏.键]);
    expect(r.失败[0].错).toMatch(/模拟写失败/);
    expect(r.成功.length).toBe(p.打开.length + p.关掉.length - 1);
    // 已写进去的没回滚
    const 现 = await 开关现状();
    if (!现.ok) throw new Error(现.error);
    expect(现.值.org_scope).toBe(true);
    expect(读能力开关(坏.键.slice(4))).toBeUndefined();
    const d = JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { entityId: "scenePack" } })).detail!);
    expect(d.没成功.map((x: { 键: string }) => x.键)).toEqual([坏.键]);
    expect(能力表.场景包).toBe("scene-pack");
  });
});

describe("L3l 小修", () => {
  it("指纹读库算：别的进程刚改的能力值，本进程缓存没换上也按库里的算，「从」不错", async () => {
    还原.push(授权(true));
    await 读能力开关("ai-assistant"); // 缓存先载一遍（此时库里没有）
    await new Promise((r) => setTimeout(r, 30));
    // 绕过本进程缓存，直接改库（模拟别的进程）
    await prisma.setting.create({ data: { key: `${能力键前缀}ai-assistant`, value: "false" } });
    expect(能力("ai-assistant" as never)).toBe(true); // 缓存还是旧的
    const p = await 预("协同");
    const 条 = p.打开.find((x) => x.键 === "cap:ai-assistant");
    expect(条?.从).toBe(false);
  });

  it("键们取三个包 key 的并集：授权未含覆盖三个包里出现过的所有 key", async () => {
    还原.push(授权(false, [能力表.场景包]));
    const 并 = new Set(Object.values(包能力值).flatMap((v) => Object.keys(v)));
    const p = await 预("强管控");
    expect(new Set(p.不动.授权未含)).toEqual(new Set([...并].filter((k) => k !== "scene-pack")));
  });

  it("包内容和现状完全一致：回成功 + 提示，不写总留痕", async () => {
    还原.push(授权(true));
    const p = await 预("协同");
    expect((await 应用场景包("协同", p.指纹, "协同")).ok).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: "scenePack" } })).toBe(1);
    const 再 = await 预("协同");
    const r = await 应用场景包("协同", 再.指纹, "协同");
    expect(r).toMatchObject({ ok: true, 成功: [], 失败: [] });
    expect(r.提示).toMatch(/没有要改的/);
    expect(await prisma.auditLog.count({ where: { entityId: "scenePack" } })).toBe(1);
  });

  it("总留痕 detail 带需二次确认和已打确认包名", async () => {
    还原.push(授权(true));
    const p = await 预("协同");
    await 应用场景包("协同", p.指纹, "协同");
    const d = JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { entityId: "scenePack" } })).detail!);
    expect(d.需二次确认).toBe(true);
    expect(d.已打确认包名).toBe(true);
  });
});

describe("3.3 阶段二审后建议 5 条守卫", () => {
  it("建议 3：开关都写成、记当前包抛错：仍报成功，不记当前包", async () => {
    还原.push(授权(true));
    const p = await 预("协同");
    mocks.坏记包 = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await 应用场景包("协同", p.指纹, "协同");
    err.mockRestore();
    expect(r.ok).toBe(true);
    expect(r.失败).toEqual([]);
    expect((await 读当前包()).当前).toBeNull();
  });

  it("建议 4：拼现状值（全览复用已读值）与 读现状值 逐项一致", async () => {
    还原.push(授权(true));
    const 现 = await 开关现状();
    if (!现.ok) throw new Error(现.error);
    const 读 = await 读现状值();
    if (!读.ok) throw new Error(读.error);
    expect(拼现状值(现, await 读库能力开关())).toEqual(读.值);
    expect(当前包key).toBe("enterprise.scenePack.current");
  });

  it("建议 1、2、5：上一档轻量不可用时回退按钮禁用并写原因；窄屏提示换行；部分失败文案说明当前包没变", () => {
    const tsx = readFileSync("src/app/(app)/settings/ScenePackTab.tsx", "utf8");
    expect(tsx).toMatch(/上一档 === "轻量" && !轻量\.可用/);
    expect(tsx).toMatch(/disabled=\{忙 \|\| !行们 \|\| 不可用\}/);
    expect(tsx).toContain("当前包没变");
    const css = readFileSync("src/app/(app)/settings/scene-pack.css", "utf8");
    expect(css).toMatch(/@media \(max-width: 767px\) \{ \.scp-now \{[^}]*white-space: normal/);
  });
  it("org-rules-diff 的 组织规则开关 每个键都要在 scene-pack-actions 里有着落（整文件取回丢键当场报）", () => {
    const diff = readFileSync("src/lib/project/org-rules-diff.ts", "utf8");
    const 键们 = [...(/export type 组织规则开关 = ([^;]+);/.exec(diff)?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    expect(键们.length).toBeGreaterThan(5);
    const src = readFileSync("src/app/(app)/settings/scene-pack-actions.ts", "utf8");
    const 不入包 = ["fill_period"]; // scene-packs.ts 注明不入包（临时态），写开关项里本来就没有
    for (const k of 键们.filter((x) => !不入包.includes(x))) {
      expect(new RegExp(`\\b${k}\\s*:|"${k}"`).test(src), `${k} 在场景包写入里没着落`).toBe(true);
    }
  });
});
