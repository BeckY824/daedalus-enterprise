/**
 * T-0309：场景包可撤回 / 可开回。应用前预览列出开关项、确认才写；撤回还原到应用前并留日志；被关掉的功能模块有开回入口。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
  坏键: null as string | null,
  坏记包: false,
  坏设键: null as string | null,
  关不回: false,
  写后钩: null as null | (() => Promise<void>),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/settings", async (orig) => {
  const m = await orig<typeof import("@/lib/settings")>();
  return { ...m, setSetting: async (k: string, v: string) => { if (mocks.坏记包 && k === "enterprise.scenePack.current") throw new Error("模拟记包失败"); if (mocks.坏设键 === k) throw new Error("模拟设置写失败"); return m.setSetting(k, v); } };
});
vi.mock("@/lib/capability-store", async (orig) => {
  const m = await orig<typeof import("@/lib/capability-store")>();
  return { ...m, 写能力开关: async (k: string, v: boolean | undefined) => { if (mocks.坏键 === k || (mocks.关不回 && k === "lead-quota" && v === false)) throw new Error("模拟写失败"); await m.写能力开关(k, v); const 钩 = mocks.写后钩; mocks.写后钩 = null; if (钩) await 钩(); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 注入授权读取, 注入能力来源, 新功能开着, 能力, 能力来源, 能力表 } from "@/lib/capability";
import { 载入能力开关, 能力键前缀, 清能力缓存, 读能力开关 } from "@/lib/capability-store";
import { 包开关值, 包能力值 } from "@/lib/enterprise/scene-packs";
import { 应用场景包, 预览场景包, 预览撤回场景包, 撤回场景包, 开回功能模块 } from "@/app/(app)/settings/scene-pack-actions";
import { 开关现状 } from "@/app/(app)/settings/switch-actions";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 当前包key, 读当前包, 读现状值, 拼现状值, 读撤回快照, 写撤回快照 } from "@/app/(app)/settings/scene-pack-state";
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
  mocks.写后钩 = null;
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
const 开着 = async (k: string) => (await 读库能力开关()).get(k);
const 应用轻量 = async () => {
  const p = await 预("轻量");
  return { p, r: await 应用场景包("轻量", p.指纹, p.需二次确认 ? "轻量" : undefined) };
};

describe("应用前预览、确认才写", () => {
  it("预览列出会关掉的功能模块，且不写库；没确认包名（需二次确认时）不写", async () => {
    还原.push(授权(true));
    const p = await 预("轻量");
    const 名们 = p.关掉.map((x) => x.键);
    expect(名们).toEqual(expect.arrayContaining(["cap:ai-research", "cap:coach-recording", "cap:coach-topic"]));
    expect(await prisma.setting.count({ where: { key: { startsWith: 能力键前缀 }, NOT: { key: 能力键前缀 + "scene-pack" } } })).toBe(0);
    expect(await 读撤回快照()).toBeNull();
    if (p.需二次确认) expect(await 应用场景包("轻量", p.指纹)).toMatchObject({ ok: false });
    expect(await 读撤回快照()).toBeNull();
  });
});

describe("撤回", () => {
  it("应用后有撤回快照；撤回还原到应用前（含当前包），并留撤回日志", async () => {
    还原.push(授权(true));
    const 前 = (await 读库能力开关()).get("ai-research");
    const { r } = await 应用轻量();
    expect(r.ok).toBe(true);
    expect(await 开着("ai-research")).toBe(false);
    expect((await 读当前包()).当前).toBe("轻量");
    const u = await 预览撤回场景包();
    expect(u).toMatchObject({ ok: true, 有: true });
    if (!u.ok || !u.有) throw new Error("应有撤回");
    expect(u.预览.还原.map((x) => x.键)).toContain("cap:ai-research");
    // 指纹不对 / 需二次确认没打：拒绝
    expect(await 撤回场景包("bad", "撤回")).toMatchObject({ ok: false });
    if (u.预览.需二次确认) expect(await 撤回场景包(u.预览.指纹)).toMatchObject({ ok: false });
    expect(await 开着("ai-research")).toBe(false);
    const 结果 = await 撤回场景包(u.预览.指纹, "撤回");
    expect(结果).toMatchObject({ ok: true });
    expect(await 开着("ai-research")).toBe(前 === undefined ? true : 前);
    expect((await 读当前包()).当前).toBeNull();
    expect(await 读撤回快照()).toBeNull();
    expect(await 预览撤回场景包()).toEqual({ ok: true, 有: false });
    expect(await prisma.auditLog.count({ where: { entityId: "scenePack", action: "scene-pack-undo" } })).toBe(1);
  });

  it("应用后被别人又改过的项，撤回不动它", async () => {
    还原.push(授权(true));
    await 应用轻量();
    await 开回功能模块("coach-topic");
    const u = await 预览撤回场景包();
    if (!u.ok || !u.有) throw new Error("应有撤回");
    expect(u.预览.还原.map((x) => x.键)).not.toContain("cap:coach-topic");
    expect(u.预览.不动.some((x) => x.名.includes("教练话题"))).toBe(true);
  });

  it("旧快照里有已经取消的开关（T-0760「仅记录用」两项）：不报错、不动它，别的照撤", async () => {
    还原.push(授权(true));
    await 应用轻量();
    const 快 = (await 读撤回快照())!;
    await 写撤回快照({ ...快, 项: [...快.项, { 键: "record_only", 名: "「仅记录用」项目", 从: false, 到: true }] });
    const u = await 预览撤回场景包();
    if (!u.ok || !u.有) throw new Error("应有撤回");
    expect(u.预览.不动).toContainEqual({ 名: "「仅记录用」项目", 原因: "这个选项已经取消" });
    expect(await 撤回场景包(u.预览.指纹, "撤回")).toMatchObject({ ok: true });
    expect(await 读撤回快照()).toBeNull();
  });

  it("销售不能预览 / 撤回", async () => {
    还原.push(授权(true));
    await 应用轻量();
    当(销售);
    expect(await 预览撤回场景包()).toMatchObject({ ok: false });
    expect(await 撤回场景包("x", "撤回")).toMatchObject({ ok: false, error: "只有系统管理员能用场景包" });
  });
});

describe("快照只许收尾方动自己那份（两个系统管理员并发）", () => {
  it("A 撤回期间 B 应用了另一个包：A 收尾不删 B 的快照，也不把「当前包」还原掉，B 仍可撤", async () => {
    还原.push(授权(true));
    await 应用轻量();
    const u = await 预览撤回场景包();
    if (!u.ok || !u.有) throw new Error("应有撤回");
    const 我的id = (await 读撤回快照())!.id;
    expect(我的id).toBeTruthy();
    let B结果: Awaited<ReturnType<typeof 应用场景包>> | null = null;
    // A 写回第一项之后、收尾之前，B 把「协同」应用了
    mocks.写后钩 = async () => {
      const p = await 预("协同");
      B结果 = await 应用场景包("协同", p.指纹, "协同");
    };
    const A结果 = await 撤回场景包(u.预览.指纹, "撤回");
    expect(A结果.ok).toBe(true);
    expect(B结果).toMatchObject({ ok: true });
    const 快 = await 读撤回快照();
    expect(快).not.toBeNull();
    expect(快!.包).toBe("协同");
    expect(快!.id).not.toBe(我的id);
    expect((await 读当前包()).当前).toBe("协同");
    // B 的快照还能撤
    const ub = await 预览撤回场景包();
    expect(ub).toMatchObject({ ok: true, 有: true });
  });

  it("撤回收尾：清快照与还原当前包同一事务；条件清不中（快照已被别人换了）就不往下写", async () => {
    还原.push(授权(true));
    await 应用轻量();
    const u = await 预览撤回场景包();
    if (!u.ok || !u.有) throw new Error("应有撤回");
    // 把快照换成「别人」的（id 不同）：A 的条件清 count 为 0，当前包保持 B 的，不被还原
    const 旧 = (await 读撤回快照())!;
    mocks.写后钩 = async () => {
      const { 写撤回快照, 新快照id } = await import("@/app/(app)/settings/scene-pack-state");
      await 写撤回快照({ ...旧, id: 新快照id(), 包: "协同" });
      await prisma.setting.upsert({ where: { key: 当前包key }, update: { value: JSON.stringify("协同") }, create: { key: 当前包key, value: JSON.stringify("协同") } });
      invalidateSettingsCache();
    };
    expect(await 撤回场景包(u.预览.指纹, "撤回")).toMatchObject({ ok: true });
    expect((await 读当前包()).当前).toBe("协同");
    expect((await 读撤回快照())?.包).toBe("协同");
  });

  it("撤回收尾：还原当前包的写失败 → 整个事务回滚，快照不清，管理员可再撤", async () => {
    还原.push(授权(true));
    await 应用轻量();
    const id = (await 读撤回快照())!.id;
    const u = await 预览撤回场景包();
    if (!u.ok || !u.有) throw new Error("应有撤回");
    // 库里加触发器：删「当前包」那行就报错 = 还原写失败（应用前没有当前包 → 还原要删它）
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t0309_坏还原 BEFORE DELETE ON "Setting" WHEN OLD."key" = '${当前包key}' BEGIN SELECT RAISE(ABORT, '模拟还原写失败'); END`);
    try {
      await expect(撤回场景包(u.预览.指纹, "撤回")).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS t0309_坏还原");
    }
    expect((await 读撤回快照())?.id).toBe(id);
    expect((await 读当前包()).当前).toBe("轻量");
  });

  it("A 应用收尾时快照已被 B 换成他的：A 不覆盖、不清掉", async () => {
    还原.push(授权(true));
    const p = await 预("轻量");
    let B快id = "";
    mocks.写后钩 = async () => {
      // B 在 A 写入中途应用（直接写快照 = 他的应用开头那一步）
      const { 写撤回快照, 新快照id } = await import("@/app/(app)/settings/scene-pack-state");
      B快id = 新快照id();
      await 写撤回快照({ id: B快id, 包: "协同", 时间: "t", 项: [{ 键: "cap:coach-topic", 名: "x", 从: true, 到: false }], 前当前包: null, 前上一档: null });
    };
    const r = await 应用场景包("轻量", p.指纹, p.需二次确认 ? "轻量" : undefined);
    expect(r.ok).toBe(true);
    expect((await 读撤回快照())?.id).toBe(B快id);
  });

  it("撤回部分失败后快照只留没成的项（id 不变），再撤一次就清掉", async () => {
    还原.push(授权(true));
    await 应用轻量();
    const id = (await 读撤回快照())!.id;
    mocks.坏键 = "ai-research";
    const u1 = await 预览撤回场景包();
    if (!u1.ok || !u1.有) throw new Error("应有撤回");
    const r1 = await 撤回场景包(u1.预览.指纹, "撤回");
    expect(r1.ok).toBe(false);
    expect(r1.失败.map((x) => x.键)).toEqual(["cap:ai-research"]);
    const 留 = await 读撤回快照();
    expect(留?.id).toBe(id);
    expect(留?.项.map((x) => x.键)).toEqual(["cap:ai-research"]);
    expect(await 开着("ai-research")).toBe(false);
    mocks.坏键 = null;
    const u2 = await 预览撤回场景包();
    if (!u2.ok || !u2.有) throw new Error("应还能撤");
    expect(u2.预览.还原.map((x) => x.键)).toEqual(["cap:ai-research"]);
    expect(await 撤回场景包(u2.预览.指纹, u2.预览.需二次确认 ? "撤回" : undefined)).toMatchObject({ ok: true });
    expect(await 读撤回快照()).toBeNull();
  });
});

describe("开回被关掉的功能模块", () => {
  it("授权文件没包含的模块开回被拒，不写库", async () => {
    还原.push(授权(false, ["scene-pack"]));
    const r = await 开回功能模块("coach-recording");
    expect(r).toMatchObject({ ok: false });
    expect(r.ok === false && r.error).toContain("授权");
    expect(await prisma.auditLog.count({ where: { summary: { contains: "手动开回" } } })).toBe(0);
  });

  it("系统管理员逐个开回，留日志；销售不行；不归场景包管的 / 底线模块不行", async () => {
    还原.push(授权(true));
    await 应用轻量();
    expect(await 开着("coach-recording")).toBe(false);
    当(销售);
    expect(await 开回功能模块("coach-recording")).toMatchObject({ ok: false });
    当(系统);
    expect(await 开回功能模块("coach-recording")).toEqual({ ok: true });
    expect(await 开着("coach-recording")).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: "enterprise.cap.coach-recording", summary: { contains: "手动开回" } } })).toBe(1);
    expect(await 开回功能模块("soft-delete")).toMatchObject({ ok: false });
    expect(await 开回功能模块("不存在")).toMatchObject({ ok: false });
  });

  it("设置页场景包组件有「已关掉的功能模块」和「撤回上次应用」入口", () => {
    const t = readFileSync("src/app/(app)/settings/ScenePackTab.tsx", "utf8");
    expect(t).toContain("已关掉的功能模块");
    expect(t).toContain("撤回上次应用");
    expect(t).toContain("开回功能模块");
    expect(t).toContain("只能撤最近一次应用");
  });
});

/** T-0813 审后：每人限额关着时「不设配额」一律当开着，场景包要按库里存的算 */
describe("每人限额关着：「不设配额」按库里存的值算", () => {
  const 写 = async (k: string, v: unknown) => { await prisma.setting.upsert({ where: { key: k }, update: { value: JSON.stringify(v) }, create: { key: k, value: JSON.stringify(v) } }); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
  const 存的 = async () => (await prisma.setting.findUnique({ where: { key: "enterprise.lead_assign.no_quota" } }))?.value;
  beforeEach(async () => { 还原.push(授权(true)); await 写(能力键前缀 + "lead-quota", false); await 写("enterprise.lead_assign.no_quota", false); });

  it("存的是「按配额」：套「协同」列出这一项，并真写成不设配额；撤回写回", async () => {
    const p = await 预("协同");
    expect(p.打开).toContainEqual(expect.objectContaining({ 键: "no_quota", 从: false, 到: true }));
    expect(await 应用场景包("协同", p.指纹, "协同")).toMatchObject({ ok: true, 失败: [] });
    expect([await 开着("lead-quota"), await 存的()]).toEqual([true, "true"]);
    const u = await 预览撤回场景包();
    if (!u.ok || !u.有) throw new Error("应有撤回");
    expect(await 撤回场景包(u.预览.指纹, "撤回")).toMatchObject({ ok: true, 失败: [] });
    expect([await 开着("lead-quota"), await 存的()]).toEqual([false, "false"]);
  });
  it("T-0819：限额开了、「不设配额」没写成：限额关回原样，两项都列进没写成，不进撤回快照", async () => {
    const p = await 预("协同");
    mocks.坏设键 = "enterprise.lead_assign.no_quota";
    const r = await 应用场景包("协同", p.指纹, "协同").finally(() => { mocks.坏设键 = null; });
    expect(r.ok).toBe(false);
    expect([await 开着("lead-quota"), await 存的()]).toEqual([false, "false"]);
    expect(r.失败.map((x) => x.键).sort()).toEqual(["cap:lead-quota", "no_quota"]);
    expect(r.失败.find((x) => x.键 === "cap:lead-quota")!.错).toContain("已关回原样");
    expect(r.成功.map((x) => x.键)).not.toContain("cap:lead-quota");
    expect((await 读撤回快照())!.项.map((x) => x.键)).not.toContain("cap:lead-quota");
  });
  it("T-0819：限额也没关回去：仍算写成（能撤回），结果里说清现在按旧配额限人", async () => {
    const p = await 预("协同");
    mocks.坏设键 = "enterprise.lead_assign.no_quota";
    mocks.关不回 = true;
    const r = await 应用场景包("协同", p.指纹, "协同").finally(() => { mocks.坏设键 = null; mocks.关不回 = false; });
    expect(await 开着("lead-quota")).toBe(true);
    expect(r.成功.map((x) => x.键)).toContain("cap:lead-quota");
    expect(r.失败.map((x) => x.键)).toEqual(["no_quota"]);
    expect(r.失败[0].错).toContain("按旧配额限人");
    expect(r.error).toContain("按旧配额限人"); // 界面只摆 error，不摆逐项的错（T-0821）
  });
  const 套上协同 = async () => {
    const p = await 预("协同");
    expect(await 应用场景包("协同", p.指纹, "协同")).toMatchObject({ ok: true });
    const u = await 预览撤回场景包();
    if (!u.ok || !u.有) throw new Error("应有撤回");
    return u.预览.指纹;
  };
  it("T-0821：撤回时限额没关成（线索分配本来就开着）：「不设配额」写回开、两项都记失败，留在快照里，再撤一次撤得完", async () => {
    await 写("enterprise.rule.lead_assign", true);
    const 纹 = await 套上协同();
    mocks.关不回 = true;
    const r = await 撤回场景包(纹, "撤回").finally(() => { mocks.关不回 = false; });
    expect([await 开着("lead-quota"), await 存的(), r.error]).toEqual([true, "true", "有 2 项没写成，已写成的不回滚"]);
    expect(r.ok).toBe(false);
    expect(r.失败.map((x) => x.键).sort()).toEqual(["cap:lead-quota", "no_quota"]);
    expect(r.成功.map((x) => x.键)).not.toContain("no_quota");
    expect((await 读撤回快照())!.项.map((x) => x.键).sort()).toEqual(["cap:lead-quota", "no_quota"]);
    const 再 = await 预览撤回场景包();
    if (!再.ok || !再.有) throw new Error("应还能撤");
    expect(await 撤回场景包(再.预览.指纹, "撤回")).toMatchObject({ ok: true, 失败: [] });
    expect([await 开着("lead-quota"), await 存的()]).toEqual([false, "false"]);
  });
  it("T-0821：撤回时限额没关成、「不设配额」也写不回（线索分配已先还原成关，拒写）：error 里说清现在按旧配额限人，再撤一次撤得完", async () => {
    const 纹 = await 套上协同();
    mocks.关不回 = true;
    const r = await 撤回场景包(纹, "撤回").finally(() => { mocks.关不回 = false; });
    expect([await 开着("lead-quota"), await 存的()]).toEqual([true, "false"]);
    expect(r.失败.map((x) => x.键)).toEqual(["cap:lead-quota"]);
    expect(r.error).toContain("按旧配额限人");
    const 再 = await 预览撤回场景包();
    if (!再.ok || !再.有) throw new Error("应还能撤");
    expect(await 撤回场景包(再.预览.指纹, 再.预览.需二次确认 ? "撤回" : undefined)).toMatchObject({ ok: true, 失败: [] });
    expect([await 开着("lead-quota"), await 存的()]).toEqual([false, "false"]);
  });
  it("存的是「按配额」：套「强管控」再撤回，存的值一直是 false", async () => {
    const p = await 预("强管控");
    expect(p.关掉.map((x) => x.键)).not.toContain("no_quota");
    expect(await 应用场景包("强管控", p.指纹, "强管控")).toMatchObject({ ok: true });
    const u = await 预览撤回场景包();
    if (!u.ok || !u.有) throw new Error("应有撤回");
    expect(await 撤回场景包(u.预览.指纹, "撤回")).toMatchObject({ ok: true });
    expect([await 开着("lead-quota"), await 存的()]).toEqual([false, "false"]);
  });
});
