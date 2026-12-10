/**
 * E-846 列表 / 看板：创建人（市场成员）建的、负责人在圈外的行，点得进自己建的项目（只读详情）；行里不带钱。
 * 非创建人的圈外行（市场管理看下属建的）仍然只看进度、无链接。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ReactElement } from "react";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null }, 在请求: false }));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: () => undefined };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/SameNumberBanner", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import ProjectPage from "@/app/(app)/projects/[id]/page";
import CustomersPage from "@/app/(app)/customers/page";
import { 读项目列表 } from "@/lib/project/list";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";


import { 看板卡片版 } from "@/lib/project/list";

let 渠运: string, 渠运乙: string, 市场管理: string, 同事: string, 序 = 0;
async function 人(name: string, bizRole: string, managerId: string | null = null) {
  const id = (await prisma.user.create({ data: { email: `${name}@t`, name, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, deptId: null, managerId } });
  return id;
}
async function 项目(名: string, 负责: string, 建的: string) {
  序++;
  const c = (await prisma.customer.create({ data: { name: `客户${序}`, phone: `1380000${String(序).padStart(4, "0")}`, salesOwnerId: 负责, creator: { create: { userId: 建的 } } } })).id;
  return (await prisma.project.create({ data: { name: 名, customerId: c, ownerId: 负责, creatorId: 建的, phase: "线索", node: "线索验证", amount: 4321, contractAmount: 8765 } })).id;
}
async function 读行(谁: string) {
  mocks.user = { ...mocks.user, id: 谁, name: 谁 };
  return (await 以谁的身份(谁, () => 读项目列表(mocks.user, { pageSize: "100" }))).行;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  序 = 0;
  市场管理 = await 人("mktmgr", "marketing_mgr");
  渠运 = await 人("chan", "channel_ops", 市场管理);
  渠运乙 = await 人("chanb", "channel_ops");
  同事 = await 人("peer", "sales");
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true);
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("E-846 项目列表 / 看板：创建人点得进自己建的项目", () => {
  it("创建人（渠道运营）建的、负责人在圈外：不标只看进度（行有链接）、带 创建人只读，金额 / 合同金额不在行数据里；看板卡片同", async () => {
    const id = await 项目("创建人那条", 同事, 渠运);
    const 行 = (await 读行(渠运)).find((r) => r.id === id)!;
    expect(行).toBeDefined();
    expect(行.只看进度 ?? false).toBe(false);
    expect(行.创建人只读).toBe(true);
    expect(行.amount).toBe(0);
    expect(行.contractAmount).toBeNull();
    const 卡 = 看板卡片版(行);
    expect(卡.只看进度 ?? false).toBe(false);
    expect(卡.创建人只读).toBe(true);
    expect(卡.amount).toBe(0);
    expect(卡.contractAmount).toBeNull();
    // 接口不透出「金额待核」、也不能改下一步
    expect(行.amountPending).toBeUndefined();
    expect(卡.amountPending).toBeUndefined();
    expect(行.能改下一步 ?? false).toBe(false);
    // 行数据里没有底价 / 提成 / 客户负责人 / 客户级别这类键，也没有原金额（4321 / 8765 按字段值断言，不扫整串）
    for (const r of [行, 卡]) {
      expect(Object.keys(r).filter((k) => /底价|提成|commission|floor|客户负责|客户级别/i.test(k))).toEqual([]);
      expect([r.amount, r.contractAmount]).not.toContain(4321);
      expect([r.amount, r.contractAmount]).not.toContain(8765);
    }
  });

  it("非创建人的圈外行（市场管理看下属建的、负责人在圈外）：仍只看进度、不带 创建人只读（无链接）", async () => {
    const id = await 项目("下属建的", 同事, 渠运);
    const 行 = (await 读行(市场管理)).find((r) => r.id === id)!;
    expect(行).toBeDefined();
    expect(行.只看进度).toBe(true);
    expect(行.创建人只读).toBeUndefined();
  });

  it("别的市场成员不因此多看到别人建的圈外项目", async () => {
    const id = await 项目("别人建的", 同事, 渠运);
    expect((await 读行(渠运乙)).map((r) => r.id)).not.toContain(id);
  });
});

describe("E-846 看板：创建人只读卡不可拖", () => {
  it("board-drag 的 能拖 同时认 只看进度 与 创建人只读（源码守门）", async () => {
    const { readFileSync } = await import("node:fs");
    const 源 = readFileSync("src/app/(app)/projects/board-drag.tsx", "utf8");
    const 行 = 源.split("\n").find((l) => l.includes("const 能拖 ="))!;
    expect(行).toContain("!r.只看进度");
    expect(行).toContain("!r.创建人只读");
  });
});

describe("E-846 列表 / 看板点项目名的去向（项目行地址）", () => {
  it("创建人只读行 → /projects/<id> 只读详情；负责人 / 可编辑行仍去客户页项目区；客户看不到的仍进项目详情", async () => {
    const { 项目行地址 } = await import("@/lib/project/customer-detail-href");
    const 底 = { id: "p1", customerId: "c1", customerName: "某客户" };
    expect(项目行地址({ ...底, 创建人只读: true }, true)).toBe("/projects/p1");
    expect(项目行地址(底, true)).toBe("/customers/c1?project=p1");
    expect(项目行地址({ ...底, 进不了客户详情: true }, true)).toBe("/projects/p1");
    expect(项目行地址(底, false)).toBe("/projects/p1");
  });
  it("ProjectsView 的 项目地址 走 项目行地址（列表行链接与看板卡片共用，源码守门）", async () => {
    const { readFileSync } = await import("node:fs");
    const 源 = readFileSync("src/app/(app)/projects/ProjectsView.tsx", "utf8");
    expect(源).toContain("项目行地址(r, 企业版)");
    expect(源).not.toContain("客户页项目地址(");
  });
});
