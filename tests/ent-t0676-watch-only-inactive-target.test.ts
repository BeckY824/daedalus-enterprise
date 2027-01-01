/**
 * T-0676（P-看-09，1221A）：「只看某人」的目标被停用后，设置不能被悄悄丢掉。
 * 口径（总控 12-21，同 E-1456 A / E-1432 精神）：停用人的数据对原来看得到的人继续只读可见——目标认在职 + 停用成员；只读全拦不变；
 * 目标、本人都不在库里的、本人已停用的、自己看自己的照旧丢。
 * 入口：读（org.ts / visibility.ts 的 填组织设置）和写（设置页 设只看某人 整张表规整后覆盖）共用 规整只看某人，本文件两头都测。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 当前: { me: { id: string; role: string; name: string; email: string } } = { me: { id: "", role: "ADMIN", name: "", email: "" } };
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.me, getCurrentUser: async () => 当前.me }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache, getSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键, 建组织, 规整只看某人, 管理员类别们of, 是市场成员of } from "@/lib/project-core/org-core";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 能看项目, 只看的人 } from "@/lib/enterprise/permissions";
import { 规则 } from "@/lib/enterprise/rules";
import { 设只看某人 } from "@/app/(app)/settings/org-actions";

const 人们: Record<string, string> = {};
let 客户id: string;

async function 造人(key: string, bizRole: string) {
  const u = await prisma.user.create({ data: { email: key, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  人们[key] = u.id;
}
const 建 = (名: string, 创: string, 负责: string) =>
  prisma.project.create({ data: { name: 名, customerId: 客户id, creatorId: 人们[创], ownerId: 人们[负责], phase: "线索", node: "潜客培育" } as never });
const 列表看得到 = (谁: string, id: string) =>
  以谁的身份(人们[谁], async () => !!(await prisma.project.findFirst({ where: { id }, select: { id: true } })));
const 停用 = async (key: string) => { await prisma.user.update({ where: { id: 人们[key] }, data: { active: false } }); invalidateSettingsCache(); 忘掉企业版范围(); };
const 存的表 = async () => (await getSetting<Record<string, string>>(只看某人键)) ?? {};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["管", "乙", "目标", "目标二", "只看人", "只看人二"]) await 造人(k, k === "管" ? "director" : k.startsWith("只看") ? "marketing_mgr" : "sales");
  当前.me = { id: 人们["管"], role: "ADMIN", name: "管", email: "管" };
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(只看某人键, { [人们["只看人"]]: 人们["目标"] });
  invalidateSettingsCache();
  忘掉企业版范围();
  客户id = (await prisma.customer.create({ data: { name: "客户一", phone: "13800000003", salesOwnerId: 人们["乙"] } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("规整只看某人：目标停用照留（边界两侧）", () => {
  const 组 = (停用们: string[]) =>
    建组织([{ id: "w", role: "SALES", active: true }, { id: "t", role: "SALES", active: !停用们.includes("t") }, { id: "s", role: "SALES", active: true }, { id: "x", role: "SALES", active: !停用们.includes("x") }],
      [{ userId: "w", deptId: null, bizRole: "marketing_mgr", line: null, managerId: null, dottedManagerId: null }, { userId: "t", deptId: null, bizRole: "sales", line: null, managerId: null, dottedManagerId: null }], []);
  it("目标停用、本人在职 → 留；目标在职 → 留（原样）", () => {
    expect([...规整只看某人(JSON.stringify({ w: "t" }), 组(["t"]))], "目标 t 已停用，期望留着 w→t").toEqual([["w", "t"]]);
    expect([...规整只看某人(JSON.stringify({ w: "t" }), 组([]))]).toEqual([["w", "t"]]);
  });
  it("本人停用也留（目标在职）；本人、目标都停用也留", () => {
    expect([...规整只看某人(JSON.stringify({ x: "t" }), 组(["x"]))], "本人 x 停用").toEqual([["x", "t"]]);
    expect([...规整只看某人(JSON.stringify({ x: "t" }), 组(["x", "t"]))]).toEqual([["x", "t"]]);
  });
  it("仍丢：本人 = 目标（含停用）、库里根本没这个人、坏 JSON", () => {
    expect(规整只看某人(JSON.stringify({ x: "x" }), 组(["x"])).size, "本人=目标").toBe(0);
    expect(规整只看某人(JSON.stringify({ 不存在的人: "t" }), 组([])).size, "本人库里没有").toBe(0);
    expect(规整只看某人(JSON.stringify({ w: "w" }), 组([])).size).toBe(0);
    expect(规整只看某人(JSON.stringify({ w: "不存在的人" }), 组([])).size).toBe(0);
    expect(规整只看某人("{坏", 组([])).size).toBe(0);
  });
});

describe("读：目标停用后只看某人照旧生效（列表 / 详情只读可见；不退回市场管理）", () => {
  it("目标停用：本人仍是「只看某人」，不算任何一类管理员、不算市场成员；目标负责 / 建的项目照旧看得到、别人的看不到", async () => {
    const 目标负责 = await 建("目标负责的", "乙", "目标");
    const 目标建的 = await 建("目标建的", "目标", "乙");
    const 别人的 = await 建("别人的", "乙", "乙");
    await 停用("目标");
    const org = (await 权限组织())!;
    expect(只看的人(org, 人们["只看人"]), "停用后只看的人应仍是目标").toBe(人们["目标"]);
    expect(管理员类别们of(org, 人们["只看人"]).size, "不该退回市场管理").toBe(0);
    expect(是市场成员of(org, 人们["只看人"])).toBe(false);
    expect(await 列表看得到("只看人", 目标负责.id), "目标负责的").toBe(true);
    expect(await 列表看得到("只看人", 目标建的.id), "目标建的").toBe(true);
    expect(await 列表看得到("只看人", 别人的.id), "别人的不露").toBe(false);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: 目标负责.id }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } });
    expect(能看项目({ id: 人们["只看人"], role: "SALES" } as never, { ownerId: p.ownerId, creatorId: p.creatorId, pooledAt: p.pooledAt, 已加入: [] }, org), "详情").toBe(true);
  });
});

describe("本人停用再启用：映射不丢，启用后仍只看目标、只读", () => {
  it("本人停用后给别人设只看某人保存：只看人→目标 仍在；启用后仍只看目标、别人的不露", async () => {
    await 停用("只看人");
    expect(await 设只看某人(人们["只看人二"], 人们["目标二"])).toEqual({ ok: true });
    expect(await 存的表(), "本人停用后保存，映射不该丢").toEqual({ [人们["只看人"]]: 人们["目标"], [人们["只看人二"]]: 人们["目标二"] });
    const 目标负责 = await 建("目标负责的", "乙", "目标");
    const 别人的 = await 建("别人的", "乙", "乙");
    await prisma.user.update({ where: { id: 人们["只看人"] }, data: { active: true } });
    invalidateSettingsCache(); 忘掉企业版范围();
    const org = (await 权限组织())!;
    expect(只看的人(org, 人们["只看人"])).toBe(人们["目标"]);
    expect(await 列表看得到("只看人", 目标负责.id)).toBe(true);
    expect(await 列表看得到("只看人", 别人的.id)).toBe(false);
  });
});

describe("客户列表：目标建的、不在公海的客户看得到，别人的看不到", () => {
  it("目标停用后同样", async () => {
    const 目标建 = await prisma.customer.create({ data: { name: "目标建的客户", phone: "13800000004", salesOwnerId: 人们["乙"] } });
    await prisma.customerCreator.create({ data: { customerId: 目标建.id, userId: 人们["目标"] } });
    const 乙建 = await prisma.customer.create({ data: { name: "乙建的客户", phone: "13800000005", salesOwnerId: 人们["乙"] } });
    await prisma.customerCreator.create({ data: { customerId: 乙建.id, userId: 人们["乙"] } });
    await 停用("目标");
    const 看 = (id: string) => 以谁的身份(人们["只看人"], async () => !!(await prisma.customer.findFirst({ where: { id }, select: { id: true } })));
    expect(await 看(目标建.id), "目标建的").toBe(true);
    expect(await 看(乙建.id), "别人的不露").toBe(false);
  });
});

describe("写：设置页给别人设只看某人，不能把「目标已停用」的那条冲掉", () => {
  it("只看人 → 目标 已停用；给「只看人二」设只看「目标二」：整张表覆盖后两条都在", async () => {
    await 停用("目标");
    const r = await 设只看某人(人们["只看人二"], 人们["目标二"]);
    expect(r, JSON.stringify(r)).toEqual({ ok: true });
    expect(await 存的表(), "保存后只看人→已停用目标 那条不该丢").toEqual({ [人们["只看人"]]: 人们["目标"], [人们["只看人二"]]: 人们["目标二"] });
  });
  it("取消别人的设置同样不冲掉；新选停用的人当目标仍拒（只有「原来就设着的」才留）", async () => {
    await 停用("目标");
    await setSetting(只看某人键, { [人们["只看人"]]: 人们["目标"], [人们["只看人二"]]: 人们["目标二"] });
    invalidateSettingsCache();
    expect(await 设只看某人(人们["只看人二"], null)).toEqual({ ok: true });
    expect(await 存的表()).toEqual({ [人们["只看人"]]: 人们["目标"] });
    const 拒 = await 设只看某人(人们["只看人二"], 人们["目标"]);
    expect(拒.ok, "新选已停用的人当目标应拒").toBe(false);
    const 在 = await 读组织();
    expect(在.只看某人?.get(人们["只看人"])).toBe(人们["目标"]);
  });
});

describe("T-0720 本人已停用：只放取消，新设、改设仍要在职", () => {
  it("取消成功、只删他自己那条，别人的（含目标已停用的）照留", async () => {
    await setSetting(只看某人键, { [人们["只看人"]]: 人们["目标"], [人们["只看人二"]]: 人们["目标二"] });
    await 停用("只看人");
    await 停用("目标二");
    expect(await 设只看某人(人们["只看人"], null)).toEqual({ ok: true });
    expect(await 存的表()).toEqual({ [人们["只看人二"]]: 人们["目标二"] });
  });
  it("改设成别人、没设过的停用人新设或取消都拒，映射不动", async () => {
    await 停用("只看人");
    await 停用("只看人二");
    const 拒 = { ok: false, error: "这个人不在职" };
    expect(await 设只看某人(人们["只看人"], 人们["目标二"]), "改设").toEqual(拒);
    expect(await 设只看某人(人们["只看人二"], 人们["目标二"]), "新设").toEqual(拒);
    expect(await 设只看某人(人们["只看人二"], null), "没设过、没东西可取消").toEqual(拒);
    expect(await 存的表()).toEqual({ [人们["只看人"]]: 人们["目标"] });
  });
  it("不是系统管理员的取消不了", async () => {
    await 停用("只看人");
    当前.me = { id: 人们["乙"], role: "SALES", name: "乙", email: "乙" };
    expect((await 设只看某人(人们["只看人"], null)).ok).toBe(false);
    expect(await 存的表()).toEqual({ [人们["只看人"]]: 人们["目标"] });
  });
});
