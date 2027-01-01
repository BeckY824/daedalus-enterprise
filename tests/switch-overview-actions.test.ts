/**
 * 开关全览（P2-3.3 阶段一）：门（能力关 / 非系统管理员拒绝）、全览带来源（默认 → 场景包 → 手动改过）、强管控包「销售主动放弃线索」已开（E-827）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
  坏键: null as string | null,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/capability-store", async (orig) => {
  const m = await orig<typeof import("@/lib/capability-store")>();
  return { ...m, 写能力开关: async (k: string, v: boolean | undefined) => { if (mocks.坏键 === k) throw new Error("模拟写失败"); return m.写能力开关(k, v); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 注入授权读取 } from "@/lib/capability";
import { 载入能力开关, 能力键前缀, 清能力缓存 } from "@/lib/capability-store";
import { 包开关值 } from "@/lib/enterprise/scene-packs";
import { 应用场景包, 预览场景包 } from "@/app/(app)/settings/scene-pack-actions";
import { 读开关全览 } from "@/app/(app)/settings/switch-overview-actions";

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


const 全 = async () => {
  const r = await 读开关全览();
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("门", () => {
  it("scene-pack 没设 / false（现状无授权）：拒绝；显式 true 放行", async () => {
    for (const v of [null, "false"]) {
      await prisma.setting.deleteMany({ where: { key: 能力键前缀 + "scene-pack" } });
      if (v) await prisma.setting.create({ data: { key: 能力键前缀 + "scene-pack", value: v } });
      invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
      expect(await 读开关全览()).toMatchObject({ ok: false });
    }
    await prisma.setting.deleteMany({ where: { key: 能力键前缀 + "scene-pack" } });
    await prisma.setting.create({ data: { key: 能力键前缀 + "scene-pack", value: "true" } });
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    expect(await 读开关全览()).toMatchObject({ ok: true });
  });

  it("非系统管理员：拒绝", async () => {
    还原.push(授权(true));
    当(销售);
    expect(await 读开关全览()).toMatchObject({ ok: false, error: "只有系统管理员能看开关全览" });
  });
});

describe("全览", () => {
  it("开关 + 功能模块都在，没拨过的是「默认」，scene-pack 本身不列", async () => {
    还原.push(授权(true));
    const r = await 全();
    expect(r.最近包).toBeNull();
    expect(r.行们.filter((x) => x.种 === "开关").length).toBeGreaterThanOrEqual(23);
    expect(r.行们.some((x) => x.键 === "cap:scene-pack")).toBe(false);
    expect(r.行们.find((x) => x.键 === "org_scope")).toMatchObject({ 值: false, 来源: "默认" });
    expect(r.行们.find((x) => x.键 === "cap:soft-delete")).toMatchObject({ 来源: "恒开" });
  });

  it("套用协同包后：被包写的是「场景包」，最近包记着；之后有人手动改一项就变「手动」", async () => {
    还原.push(授权(true));
    const p = (await 预览场景包("协同")) as { ok: true; 预览: { 指纹: string } };
    const a = await 应用场景包("协同", p.预览.指纹, "协同");
    expect(a.ok).toBe(true);
    const r = await 全();
    expect(r.最近包?.包).toBe("协同");
    expect(r.行们.find((x) => x.键 === "org_scope")).toMatchObject({ 值: true, 来源: "场景包" });
    expect(r.行们.find((x) => x.键 === "hold_cap")?.值话).toMatch(/^开 · 每人 \d+ 个$/);
  });

  const 套 = async (包: "轻量" | "协同" | "强管控") => {
    const p = (await 预览场景包(包)) as { ok: true; 预览: { 指纹: string } };
    return 应用场景包(包, p.预览.指纹, 包);
  };

  it("先套协同再套强管控：两档都开的 org_scope 仍是「场景包」（审后必改 1）", async () => {
    还原.push(授权(true));
    expect((await 套("协同")).ok).toBe(true);
    expect((await 套("强管控")).ok).toBe(true);
    const r = await 全();
    expect(r.行们.find((x) => x.键 === "org_scope")).toMatchObject({ 来源: "场景包" });
    expect(r.行们.find((x) => x.键 === "cap:ai-research")).toMatchObject({ 来源: "场景包", 值: false });
  });

  it("新库首次套强管控：组织规则类开关 hold_cap 是「场景包」（审后必改 2）", async () => {
    还原.push(授权(true));
    const 结果 = await 套("强管控");
    expect(结果, JSON.stringify(结果)).toMatchObject({ ok: true });
    const r = await 全();
    expect(r.行们.find((x) => x.键 === "hold_cap")).toMatchObject({ 来源: "场景包" });
    expect(r.行们.find((x) => x.键 === "tri_state")).toMatchObject({ 来源: "场景包" });
  });

  it("套用成功写当前包、换包写上一档；已偏离 = 当前值和包定义不同的项数", async () => {
    还原.push(授权(true));
    expect((await 全()).当前包).toBeNull();
    expect((await 套("协同")).ok).toBe(true);
    let r = await 全();
    expect(r).toMatchObject({ 当前包: "协同", 上一档: null, 偏离: 0 });
    expect((await 套("强管控")).ok).toBe(true);
    r = await 全();
    expect(r).toMatchObject({ 当前包: "强管控", 上一档: "协同", 偏离: 0 });
    // 手动改一项：偏离 1
    await prisma.setting.upsert({ where: { key: "enterprise.rule.lead_assign" }, update: { value: "false" }, create: { key: "enterprise.rule.lead_assign", value: "false" } });
    invalidateSettingsCache();
    expect((await 全()).偏离).toBeGreaterThanOrEqual(1);
  });

  it("节点推进范围随包写：协同 = 新建，强管控 = 全部，并留在总留痕里", async () => {
    还原.push(授权(true));
    expect((await 套("协同")).ok).toBe(true);
    const { 读组织规则 } = await import("@/lib/project-core/org-rules-store");
    expect((await 读组织规则()).节点推进.范围).toBe("新建");
    expect((await 套("强管控")).ok).toBe(true);
    expect((await 读组织规则()).节点推进.范围).toBe("全部");
    const 总 = await prisma.auditLog.findMany({ where: { entityId: "scenePack" }, orderBy: { at: "asc" } });
    expect(总[0].detail).toContain("node_range");
  });

  it("库里已有客户：轻量不提供（全览置灰 + 预览 / 套用都拒）；空库可用", async () => {
    还原.push(授权(true));
    expect((await 全()).轻量).toEqual({ 可用: true });
    await prisma.customer.create({ data: { name: "在用客户", phone: "13800000001", salesOwnerId: 销售 } });
    const r = await 全();
    expect(r.轻量).toEqual({ 可用: false, 原因: "已有业务数据的服务器不提供轻量，避免关掉在用开关" });
    expect(await 预览场景包("轻量")).toMatchObject({ ok: false, error: r.轻量.原因 });
    expect(await 应用场景包("轻量", "x", "轻量")).toMatchObject({ ok: false, error: r.轻量.原因 });
    expect((await 预览场景包("协同")).ok).toBe(true);
  });

  it("强管控包里「豁免」是开（E-827 第 1 条）", () => {
    expect(包开关值.lead_giveup.强管控).toBe(true);
    expect(包开关值.lead_giveup.协同).toBe(true);
  });
});
