/**
 * 1212A-70 补完（E-1246-回）：创建人也不跨线。
 *  1 销售 / 销售管理 / 条线总管理、市场管理、渠道运营、项目组员（E-1247 B、E-1246）不能新建别线的客户 / 项目；系统管理员、没设业务线的人不管；暂不分配不拦；存量跨线客户名下负责人本人照常建同线项目；导入按表里的负责人判
 *  2 同样不能把名下客户 / 项目改成别线（含从暂不分配改过去），找系统管理员
 *  3 同一次改业务线又改负责人：按提交后的新线判负责人
 * 数据全是编的，不依赖真实今天。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 改成别线问题 } from "@/lib/enterprise/owner-same-line";
import { 受线管的线, 新建别线话, 改成别线话, 留自己名下话 } from "@/lib/enterprise/owner-same-line-core";
import { 新建别线问题, 导入新建别线问题, 我被限在的线 } from "@/lib/enterprise/owner-same-line-new";
import { 线下拉选项, 线锁说明 } from "@/lib/enterprise/assign-line";
import type { 组织 } from "@/lib/enterprise/org-core";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 内渠道: 人, 无线渠道: 人, 内项目组员: 人, 外项目教练: 人, 无线项目组员: 人, 系统管理员: 人, 内甲: 人, 内乙: 人, 外甲: 人, 无线: 人, 内总: 人, 内市场: 人, 外渠道: 人, 外兼销售市场: 人, 标记总管: 人;
const ids: Record<string, string> = {};

const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 建 = async (key: string, owner: string, bizLine: string | null) => {
  const c = await prisma.customer.create({ data: { name: `客户${key}`, phone: "", salesOwnerId: owner, bizLine } });
  const p = await prisma.project.create({ data: { name: `项目${key}`, customerId: c.id, ownerId: owner, creatorId: owner, bizLine, phase: "商机", node: "痛点挖掘" } });
  ids[`c${key}`] = c.id; ids[`p${key}`] = p.id;
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  系统管理员 = await 造人("sysadm", "ADMIN", "director", null);
  内甲 = await 造人("n1", "SALES", "sales", "内贸");
  内乙 = await 造人("n2", "SALES", "sales", "内贸");
  外甲 = await 造人("w1", "SALES", "sales", "外贸");
  无线 = await 造人("x1", "SALES", "sales", null);
  内总 = await 造人("n-dir", "ADMIN", "director", "内贸");
  内市场 = await 造人("n-mkt", "SALES", "marketing_mgr", "内贸");
  外渠道 = await 造人("w-ch", "SALES", "channel_ops", "外贸");
  外兼销售市场 = await 造人("w-mix", "SALES", "marketing_mgr,sales", "外贸");
  内渠道 = await 造人("n-ch", "SALES", "channel_ops", "内贸");
  无线渠道 = await 造人("x-ch", "SALES", "channel_ops", null);
  内项目组员 = await 造人("n-po", "SALES", "project_ops", "内贸");
  外项目教练 = await 造人("w-pocoach", "SALES", "project_ops,coach", "外贸");
  无线项目组员 = await 造人("x-po", "SALES", "project_ops", null);
  标记总管 = await 造人("n-flag", "ADMIN", "director", "内贸");
  await setSetting("enterprise.sysadmin_flag", [标记总管.id]);
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  await 建("A1", 内甲.id, "内贸"); // 编辑业务线：自己名下内贸
  await 建("A2", 内甲.id, "暂不分配"); // 从暂不分配改过去也拦
  await 建("A3", 内甲.id, "外贸"); // 存量跨线：保存不拦、改回自己的线不拦
  await 建("M1", 外甲.id, "外贸"); // 同一次改线 + 改负责人
  await 建("M2", 内甲.id, "内贸");
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 话 = "你是内贸，不能新建外贸客户。请让外贸的同事建好后，邀请你加入项目组";

describe("受线管的线（豁免名单一处）", () => {
  const org = (成员: Record<string, { 角色们: string[]; line: string | null }>, 标记: string[] = []) =>
    ({ 成员: new Map(Object.entries(成员)), 系统管理员标记: new Set(标记) }) as unknown as 组织;
  it("有线的销售 / 销售管理 / 市场管理 / 渠道运营 / 条线总管理管（E-1247 B）；系统管理员、没设线的（含没设线的渠道运营）不管", () => {
    const o = org({
      a: { 角色们: ["sales"], line: "内贸" }, b: { 角色们: ["sales_mgr"], line: "外贸" }, c: { 角色们: ["director"], line: "内贸" },
      d: { 角色们: ["marketing_mgr"], line: "内贸" }, e: { 角色们: ["channel_ops"], line: "外贸" }, j: { 角色们: ["channel_ops"], line: null }, f: { 角色们: ["marketing_mgr", "sales"], line: "外贸" },
      k: { 角色们: ["project_ops"], line: "内贸" }, l: { 角色们: ["project_ops", "coach"], line: "外贸" }, m: { 角色们: ["project_ops"], line: null },
      g: { 角色们: ["director"], line: null }, h: { 角色们: ["sales"], line: null }, i: { 角色们: ["director"], line: "内贸" },
      n: { 角色们: ["director", "sales"], line: "内贸" },
    }, ["i", "n"]);
    expect(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n"].map((k) => 受线管的线(o, k))).toEqual(["内贸", "外贸", "内贸", "内贸", "外贸", "外贸", null, null, null, null, "内贸", "外贸", null, null]);
  });
  it("话：新建别线点明两条线并给「邀请加入项目组」；暂不分配 / 同线 / 不受管不拦；改成别线话写找系统管理员", () => {
    expect(新建别线话("内贸", "外贸", "客户")).toBe(话);
    expect(新建别线话("内贸", "外贸", "项目")).toContain("不能新建外贸项目");
    expect(新建别线话("内贸", "暂不分配", "客户")).toBeNull();
    expect(新建别线话("内贸", "内贸", "客户")).toBeNull();
    expect(新建别线话(null, "外贸", "客户")).toBeNull();
    expect(改成别线话("内贸", "内贸", "外贸", "客户")).toContain("找系统管理员");
    expect(改成别线话("内贸", "暂不分配", "外贸", "项目")).toContain("找系统管理员");
    expect(改成别线话("内贸", "外贸", "外贸", "客户")).toBeNull(); // 存量没改线
    expect(改成别线话("内贸", "外贸", "内贸", "客户")).toBeNull(); // 改回自己的线
    expect(改成别线话("内贸", "内贸", "暂不分配", "客户")).toBeNull();
  });
  it("下拉：别线置灰写明原因，暂不分配和当前值不灰；不受管三项都能选", () => {
    expect(线下拉选项("内贸").map((x) => [x.value, !!x.disabled])).toEqual([["内贸", false], ["外贸", true], ["暂不分配", false]]);
    expect(线下拉选项("内贸")[1].label).toContain("你是内贸，不能选");
    expect(线下拉选项("内贸", "外贸")[1].disabled).toBeFalsy();
    expect(线下拉选项(null).every((x) => !x.disabled)).toBe(true);
    expect(线锁说明(null)).toBeNull();
    expect(线锁说明("外贸")).toContain("邀请你加入项目组");
  });
});

describe("一 新建别线（各入口共用的一处判定）", () => {
  it("销售 / 销售管理 / 条线总管理 / 兼销售的市场管理：别线客户、项目拒，原句；暂不分配、自己线过", async () => {
    expect(await 新建别线问题(内甲.id, "外贸", "客户")).toBe(话);
    expect(await 新建别线问题(内甲.id, "外贸", "项目")).toContain("不能新建外贸项目");
    expect(await 新建别线问题(内总.id, "外贸", "客户")).not.toBeNull();
    expect(await 新建别线问题(外兼销售市场.id, "内贸", "客户")).not.toBeNull();
    expect(await 新建别线问题(内甲.id, "暂不分配", "客户")).toBeNull();
    expect(await 新建别线问题(内甲.id, "内贸", "客户")).toBeNull();
  });
  it("市场管理、渠道运营也管（E-1247 B）：内贸渠道运营建外贸拒、建内贸 / 暂不分配过；没设线的渠道运营不变", async () => {
    expect(await 新建别线问题(内渠道.id, "外贸", "客户")).toBe(留自己名下话("外贸")); // E-1535：会留在自己名下才拒
    expect(await 新建别线问题(内渠道.id, "外贸", "客户", { 分出去: true })).toBeNull();
    expect(await 新建别线问题(内甲.id, "外贸", "客户", { 分出去: true })).toBe(话); // 销售分出去也不行
    expect(await 新建别线问题(内渠道.id, "内贸", "客户")).toBeNull();
    expect(await 新建别线问题(内渠道.id, "暂不分配", "项目")).toBeNull();
    expect(await 新建别线问题(无线渠道.id, "外贸", "客户")).toBeNull();
    expect(await 新建别线问题(内市场.id, "外贸", "项目")).not.toBeNull();
    expect(await 新建别线问题(外渠道.id, "内贸", "客户")).not.toBeNull();
  });
  it("项目组员也管（E-1246「它都不能创建」）：有线的项目组员、项目组员兼教练建别线拒；没设线的项目组员不拦", async () => {
    expect(await 新建别线问题(内项目组员.id, "外贸", "客户")).toBe(话);
    expect(await 新建别线问题(内项目组员.id, "外贸", "项目")).toContain("不能新建外贸项目");
    expect(await 新建别线问题(内项目组员.id, "内贸", "客户")).toBeNull();
    expect(await 新建别线问题(外项目教练.id, "内贸", "客户")).not.toBeNull();
    expect(await 新建别线问题(外项目教练.id, "外贸", "客户")).toBeNull();
    expect(await 新建别线问题(无线项目组员.id, "外贸", "客户")).toBeNull();
  });
  it("系统管理员（含带系统管理员标记的总管理）、没设线的人不管", async () => {
    for (const u of [系统管理员, 标记总管, 无线]) expect(await 新建别线问题(u.id, "外贸", "客户")).toBeNull();
  });
  it("重复咨询（出口 C、补建、查重领取）不按创建人的线拦（1212A-70d）：建线索项目的函数里不再调新建别线问题", async () => {
    const 文 = (await import("node:fs")).readFileSync("src/lib/enterprise/dedupe-claim.ts", "utf8");
    expect(文).not.toMatch(/新建别线问题/);
  });
  it("存量跨线客户名下，负责人本人建同线项目照常；建别线的项目照拦", async () => {
    expect(await 新建别线问题(内甲.id, "外贸", "项目", { 客户线: "外贸" })).toBeNull();
    expect(await 新建别线问题(内甲.id, "外贸", "项目", { 客户线: null })).not.toBeNull();
    expect(await 新建别线问题(内甲.id, "外贸", "项目", { 客户线: "内贸" })).not.toBeNull();
  });
  it("导入按表里的负责人判：销售名下别线拒；暂不分配、同线、占位账号（不在组织里）不拦；市场管理按线拦（E-1247 B）", async () => {
    expect(await 导入新建别线问题(内甲.id, "外贸", "客户")).toContain("这位负责人是内贸线");
    expect(await 导入新建别线问题(内甲.id, "暂不分配", "客户")).toBeNull();
    expect(await 导入新建别线问题(内甲.id, "内贸", "项目")).toBeNull();
    expect(await 导入新建别线问题("占位账号id", "外贸", "客户")).toBeNull();
    expect(await 导入新建别线问题(内市场.id, "外贸", "项目")).not.toBeNull(); // E-1247 B：市场管理也管
    expect(await 导入新建别线问题(无线渠道.id, "外贸", "项目")).toBeNull();
  });
  it("前端要的锁：受管的人回自己的线，别的人 null", async () => {
    expect(await 我被限在的线(内甲.id)).toBe("内贸");
    expect(await 我被限在的线(外兼销售市场.id)).toBe("外贸");
    expect(await 我被限在的线(系统管理员.id)).toBeNull();
    expect(await 我被限在的线(内市场.id)).toBe("内贸");
    expect(await 我被限在的线(无线渠道.id)).toBeNull();
  });
  it("新建客户入口（saveCustomer）：销售建外贸客户拒、原句；系统管理员建照常", async () => {
    const 入参 = (线: string, owner: string, 名: string, 号 = "13800000011") => ({
      name: 名, phone: 号, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: owner, channelId: null, referrerCustomerId: null, 企业资料: { bizLine: 线 },
    }) as unknown as Parameters<typeof saveCustomer>[0];
    const 拒 = await 以(内甲, () => saveCustomer(入参("外贸", 内甲.id, "新建客户甲")));
    expect(拒).toMatchObject({ ok: false, error: 话 });
    expect(await prisma.customer.count({ where: { name: "新建客户甲" } })).toBe(0);
    const 管过 = await 以(系统管理员, () => saveCustomer(入参("外贸", 内甲.id, "新建客户乙", "13800000012")));
    expect((管过 as { error?: string }).error ?? "").not.toBe(话);
  });
});

describe("二 改成别线（客户 / 项目）", () => {
  it("项目：销售把名下内贸改外贸拒、从暂不分配改过去也拒；改回自己的线、没改线、系统管理员照常", async () => {
    await prisma.project.update({ where: { id: ids.pA2 }, data: { bizLine: "暂不分配" } });
    const 拒 = await 以(内甲, () => 编辑项目(ids.pA1, { 业务线: "外贸" }));
    expect(拒).toMatchObject({ ok: false });
    expect(String((拒 as { error: string }).error)).toContain("找系统管理员");
    expect(String((await 以(内甲, () => 编辑项目(ids.pA2, { 业务线: "外贸" })) as { error: string }).error)).toContain("找系统管理员");
    expect((await prisma.project.findUnique({ where: { id: ids.pA1 } }))?.bizLine).toBe("内贸");
    await prisma.project.update({ where: { id: ids.pA3 }, data: { bizLine: "外贸" } });
    expect((await 以(内甲, () => 编辑项目(ids.pA3, { name: "存量改名" }))).ok).toBe(true); // 存量跨线保存不拦
    expect((await 以(内甲, () => 编辑项目(ids.pA3, { 业务线: "内贸" }))).ok).toBe(true); // 改回自己的线
    expect((await 以(内甲, () => 编辑项目(ids.pA2, { 业务线: "内贸" }))).ok).toBe(true);
    expect((await 以(系统管理员, () => 编辑项目(ids.pA1, { 业务线: "外贸" }))).ok).toBe(true);
  });
  it("客户：数据库层同一判定（销售拒、系统管理员 / 市场管理照常）", async () => {
    expect(await 改成别线问题(内甲.id, { bizLine: "暂不分配", ownerId: 内甲.id }, "外贸", "客户")).toContain("找系统管理员");
    expect(await 改成别线问题(内甲.id, { bizLine: "内贸", ownerId: 内甲.id }, undefined, "客户")).toBeNull();
    expect(await 改成别线问题(系统管理员.id, { bizLine: "内贸", ownerId: 内甲.id }, "外贸", "客户")).toBeNull();
    expect(await 改成别线问题(内市场.id, { bizLine: "内贸", ownerId: 内甲.id }, "外贸", "客户")).toContain("找系统管理员"); // E-1247 B
  });
  it("客户编辑入口（saveCustomer）：销售把名下客户改成外贸拒；没改线的保存过", async () => {
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: ids.cA1 } });
    const 值 = { name: c.name, phone: c.phone, school: c.school, grade: c.grade, major: c.major, followStatus: c.followStatus, decisionStatus: c.decisionStatus, expectedSignAt: c.expectedSignAt, remark: c.remark, salesOwnerId: c.salesOwnerId, channelId: c.channelId, referrerCustomerId: c.referrerCustomerId, channelOwnerId: c.channelOwnerId, custStatus: c.custStatus };
    const 交 = (线: string) => ({ id: c.id, updatedAt: c.updatedAt.toISOString(), base: 值, ...值, 企业资料: { bizLine: 线 } }) as unknown as Parameters<typeof saveCustomer>[0];
    const 拒 = await 以(内甲, () => saveCustomer(交("外贸")));
    expect(String((拒 as { error?: string }).error)).toContain("找系统管理员");
    expect((await prisma.customer.findUnique({ where: { id: ids.cA1 } }))?.bizLine).toBe("内贸");
  });
});

describe("三 同一次改业务线又改负责人：按新线判负责人", () => {
  it("项目：线从外贸改内贸同时换给内贸的人 → 过（以前按库里旧线误拦）；线改成外贸同时换给内贸的人 → 拒", async () => {
    // E-1747：同时换线和负责人算跨线，不带确认拒
    const 未确认 = await 以(系统管理员, () => 编辑项目(ids.pM1, { 业务线: "内贸", ownerId: 内乙.id }));
    expect(String((未确认 as { error?: string }).error)).toContain("还没选业务线");
    expect((await prisma.project.findUnique({ where: { id: ids.pM1 } }))).toMatchObject({ bizLine: "外贸", ownerId: 外甲.id });
    const 过 = await 以(系统管理员, () => 编辑项目(ids.pM1, { 业务线: "内贸", ownerId: 内乙.id, 确认: [{ 种: "项目", id: ids.pM1, 原负责人: 外甲.id, 原线: "外贸", 新线: "内贸" }] }));
    expect(过.ok).toBe(true);
    expect((await prisma.project.findUnique({ where: { id: ids.pM1 } }))).toMatchObject({ bizLine: "内贸", ownerId: 内乙.id });
    const 拒 = await 以(系统管理员, () => 编辑项目(ids.pM2, { 业务线: "外贸", ownerId: 内乙.id, 确认: [{ 种: "项目", id: ids.pM2, 原负责人: 内甲.id, 原线: "内贸", 新线: "外贸" }] }));
    expect(拒).toMatchObject({ ok: false });
    expect(String((拒 as { error: string }).error)).toContain("邀请他做组员");
    expect((await prisma.project.findUnique({ where: { id: ids.pM2 } }))).toMatchObject({ bizLine: "内贸", ownerId: 内甲.id });
  });
  it("项目：线改成外贸同时换给外贸的人 → 过（旧线内贸会误拦）", async () => {
    const 未确认 = await 以(系统管理员, () => 编辑项目(ids.pM2, { 业务线: "外贸", ownerId: 外甲.id }));
    expect(String((未确认 as { error?: string }).error)).toContain("还没选业务线");
    expect((await prisma.project.findUnique({ where: { id: ids.pM2 } }))).toMatchObject({ bizLine: "内贸", ownerId: 内甲.id });
    const 过 = await 以(系统管理员, () => 编辑项目(ids.pM2, { 业务线: "外贸", ownerId: 外甲.id, 确认: [{ 种: "项目", id: ids.pM2, 原负责人: 内甲.id, 原线: "内贸", 新线: "外贸" }] }));
    expect(过.ok).toBe(true);
  });
});
