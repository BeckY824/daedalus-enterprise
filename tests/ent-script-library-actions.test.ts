/**
 * 话术库 / 录音加精的动作行为（1212A-65c）：直接调 server action，不看源码。
 *   ① 存话术库名单：开关关着 / 无权 / 一个都不勾都不落库；成功时写审计
 *   ② 不在话术库名单的确认人：确认录音成功，直接存新话术被拒
 *   ③ 撤销提名：旁人被拒、提名人成功；待确认行只对能撤销的人带「能撤销」
 * 不依赖日期；开关用注入的能力载入器。
 */
import "@/app/api/attachments/access"; // 生产上开机时登记（instrumentation-node），用例里照样接上
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } as Record<string, unknown> }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));

vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 注入授权读取 } from "@/lib/capability";
import { 清能力缓存, 注入能力载入器, 载入能力开关, 能力键前缀 } from "@/lib/capability-store";
import { 读组织于 } from "@/lib/biz-core/org";
import { 查待确认 } from "@/packs/coach/lib/recording-star";
import { 读话术库角色, 存话术库角色, 话术库默认角色 } from "@/packs/coach/lib/script-roles";
import { 存话术库名单, 存新话术 } from "@/packs/coach/ui/script-library/actions";
import { 停用话 } from "@/lib/packs-off";
import { 撤销录音提名, 确认录音提名, 提名录音, 存加精设置 } from "@/packs/coach/ui/script-library/star-actions";

const 人们: Record<string, { id: string; name: string }> = {};
let 还原: (() => void) | null = null;
const 还原们: (() => void)[] = [];
let 录音: string;

const 设开关 = async (m: Record<string, string>) => {
  还原们.push(注入能力载入器(async () => new Map(Object.entries(m).map(([k, v]) => [`${能力键前缀}${k}`, v]))));
  清能力缓存();
  await 载入能力开关();
};
const 作为 = async <T,>(k: string, f: () => Promise<T>) => {
  登录.user = { id: 人们[k].id, name: 人们[k].name, email: `${k}@x.com`, role: k === "admin" || k === "director" || k === "lineDir" ? "ADMIN" : "SALES", title: "", avatar: null };
  return 以谁的身份(人们[k].id, f);
};
const 星 = () => raw.entRecordingStar.findUnique({ where: { attachmentId: 录音 } });
const 名单审计 = () => raw.auditLog.findMany({ where: { entity: "EntScript", entityId: "roles" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
  // director = 没设业务线的总管理 = 系统管理员；admin = 只读管理员；lineDir = 设了业务线的总管理（条线总管理）
  for (const r of ["director", "sales_mgr", "sales", "admin", "other", "lineDir"] as const) {
    const u = await raw.user.create({ data: { email: `sa-${r}`, name: `名-${r}`, title: "", role: r === "director" || r === "admin" || r === "lineDir" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: r === "other" ? "sales" : r === "lineDir" ? "director" : r, line: r === "lineDir" ? "内贸" : null } });
    人们[r] = { id: u.id, name: u.name };
  }
  await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { managerId: 人们.sales_mgr.id } });
  const c = await raw.customer.create({ data: { name: "测试客户甲", phone: "13700000000", salesOwnerId: 人们.sales.id, bizLine: "内贸" } });
  const f = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: c.id, ownerId: 人们.sales.id, occurredAt: new Date(1_000_000_000_000) } });
  // 沟通要挂在项目上，录音才算看得到（api/attachments/access.ts 认沟通）；项目模式由上面的 mock 打开
  const p = await raw.project.create({ data: { name: "测试项目", customerId: c.id, ownerId: 人们.sales.id, creatorId: 人们.sales.id } });
  await raw.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "lead" } });
  录音 = (await raw.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 10, sha256: "0".repeat(64), userId: 人们.sales.id } })).id;
});
afterEach(() => {
  vi.unstubAllEnvs();
  还原?.();
  while (还原们.length) 还原们.pop()!();
  清能力缓存();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("存话术库名单", () => {
  it("开关关着：系统管理员也被拒，不落库、不写审计", async () => {
    await 设开关({});
    const r = await 作为("director", () => 存话术库名单(["director", "sales"]));
    expect(r).toMatchObject({ ok: false });
    expect(await raw.setting.count({ where: { key: "enterprise.script_library.roles" } })).toBe(0);
    expect((await 名单审计()).length).toBe(0);
  });
  it("无权（只读管理员、条线总管理、销售管理、销售）被拒，不落库、不写审计", async () => {
    await 设开关({ "script-library": "true" });
    for (const k of ["admin", "lineDir", "sales_mgr", "sales"]) {
      expect(await 作为(k, () => 存话术库名单(["director", "sales"])), k).toMatchObject({ ok: false, error: "只有系统管理员能改谁能用话术库" });
    }
    expect(await raw.setting.count({ where: { key: "enterprise.script_library.roles" } })).toBe(0);
    expect((await 名单审计()).length).toBe(0);
  });
  it("一个都不勾（空 / 全是不认识的角色 / 不是数组）被拒，名单原样", async () => {
    await 设开关({ "script-library": "true" });
    for (const 入 of [[], ["不存在的角色"], null as unknown as string[]]) {
      expect(await 作为("director", () => 存话术库名单(入))).toMatchObject({ ok: false, error: "至少选一个角色" });
    }
    expect(await raw.setting.count({ where: { key: "enterprise.script_library.roles" } })).toBe(0);
    expect(await 读话术库角色()).toEqual(话术库默认角色);
    expect((await 名单审计()).length).toBe(0);
  });
  it("系统管理员勾选成功：落库，并写一条前后对照的审计", async () => {
    await 设开关({ "script-library": "true" });
    expect(await 作为("director", () => 存话术库名单(["director", "sales", "乱写"]))).toEqual({ ok: true });
    invalidateSettingsCache();
    expect(await 读话术库角色()).toEqual(["director", "sales"]);
    const 审 = await 名单审计();
    expect(审.length).toBe(1);
    expect(审[0]).toMatchObject({ action: "update", userId: 人们.director.id });
    expect(审[0].summary).toContain("→");
  });
});

describe("不在话术库名单的确认人", () => {
  it("销售管理（带这条录音的确认人）不在名单：确认录音成功、话术入库；直接存新话术被拒", async () => {
    await 设开关({ "script-library": "true", "recording-star": "true" });
    await 存话术库角色(["director"]); // 名单里没有销售管理
    invalidateSettingsCache();
    expect(await 作为("sales", () => 提名录音(录音, ""))).toEqual({ ok: true });
    const id = (await 星())!.id;
    expect(await 作为("sales_mgr", () => 存新话术("直接写", "正文", null, "内贸"))).toMatchObject({ ok: false });
    expect(await raw.entScript.count()).toBe(0);
    const r = await 作为("sales_mgr", () => 确认录音提名(id, "开场先问用量", "先问月用量再报价", null, "内贸"));
    expect(r).toMatchObject({ ok: true });
    expect((await 星())?.status).toBe("已确认");
    expect(await raw.entScript.count()).toBe(1);
  });
});

describe("撤销提名", () => {
  it("旁人撤销被拒、状态不变；提名人撤销成功；待确认行的「能撤销」只对提名人 / 系统管理员（没设线的总管理）为真", async () => {
    await 设开关({ "script-library": "true", "recording-star": "true" });
    expect(await 作为("sales", () => 提名录音(录音, ""))).toEqual({ ok: true });
    const id = (await 星())!.id;
    const org = await 读组织于(raw as never);
    const 可见 = async () => true;
    const 行 = async (k: string) => (await 查待确认({ id: 人们[k].id, role: k === "admin" || k === "director" || k === "lineDir" ? "ADMIN" : "SALES" }, org, 可见)).find((x) => x.id === id);
    expect((await 行("sales"))?.能撤销).toBe(true);
    expect((await 行("sales_mgr"))?.能撤销).toBe(false); // 能确认但不是提名人
    expect((await 行("director"))?.能撤销).toBe(true);
    expect((await 行("other"))?.能撤销 ?? false).toBe(false);
    expect(await 作为("sales_mgr", () => 撤销录音提名(id))).toMatchObject({ ok: false });
    expect(await 作为("other", () => 撤销录音提名(id))).toMatchObject({ ok: false });
    expect(await 作为("admin", () => 撤销录音提名(id))).toMatchObject({ ok: false }); // 只读管理员不是系统管理员
    expect((await 星())?.status).toBe("待确认");
    expect(await 作为("sales", () => 撤销录音提名(id))).toEqual({ ok: true });
    expect((await 星())?.status).toBe("撤销");
  });
});

describe("停着教练：两个设置不给存（T-1798）", () => {
  const 设置们 = () => raw.setting.findMany({ select: { key: true, value: true }, orderBy: { key: "asc" } });
  it.each([
    ["存话术库名单", () => 存话术库名单(["director", "sales"])],
    ["存加精设置", () => 存加精设置(["总管理"])],
  ])("%s：停着回停用原话、库里没变；没停照旧能存", async (_名, 存) => {
    await 设开关({ "script-library": "true", "recording-star": "true" });
    const 前 = await 设置们();
    vi.stubEnv("CRM_PACKS_PAUSED", "教练");
    expect(await 作为("director", 存)).toEqual({ ok: false, error: 停用话("教练") });
    expect(await 设置们()).toEqual(前);
    vi.stubEnv("CRM_PACKS_PAUSED", "");
    expect(await 作为("director", 存)).toEqual({ ok: true });
    expect(await 设置们()).not.toEqual(前);
  });
});
