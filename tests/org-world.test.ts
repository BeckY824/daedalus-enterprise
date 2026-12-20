/**
 * T-0568 org-world 夹具自测：钉夹具形状（层数、停用数、兼角色、各状态项目计数、停用前 managerId 保留）。
 * 拷出来的一份库、显式单连接，不碰共用的测试库。时钟注入固定毫秒。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-org-world-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: raw, defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 建组织世界, 冻钟, type 世界 } from "./fixtures/org-world";

let 世: 世界;
const 现在 = new Date(1_700_000_000_000);
beforeAll(async () => { 冻钟(现在); 世 = await 建组织世界(raw, 现在); });
afterAll(async () => { vi.useRealTimers(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("org-world 夹具形状", () => {
  it("角色人数：总管 1、销管 2、市管 1、销售 ≥3 在职、兼角色 1、无上级在职 1、教练 1、财务 1", async () => {
    const 成员 = await raw.entMember.findMany();
    const 在职 = new Set((await raw.user.findMany({ where: { active: true } })).map((u) => u.id));
    const 在职成员 = 成员.filter((m) => 在职.has(m.userId));
    const 含 = (r: string) => 在职成员.filter((m) => m.bizRole.split(",").includes(r));
    expect(含("director")).toHaveLength(1);
    expect(在职成员.filter((m) => m.bizRole === "sales_mgr")).toHaveLength(1 + 1); // 销管甲、销管乙；兼管另算
    expect(含("sales_mgr")).toHaveLength(3);
    expect(在职成员.filter((m) => m.bizRole === "marketing_mgr")).toHaveLength(1);
    expect(在职成员.filter((m) => m.bizRole === "sales").length).toBeGreaterThanOrEqual(3);
    expect(在职成员.filter((m) => m.bizRole.includes(",") && m.bizRole.includes("sales_mgr") && m.bizRole.includes("marketing_mgr"))).toHaveLength(1);
    expect(含("coach")).toHaveLength(1);
    expect(在职成员.filter((m) => m.managerId === null && m.bizRole !== "director")).toHaveLength(1);
    expect((await raw.user.findFirstOrThrow({ where: { id: 世.人.财务.id } })).title).toBe("财务");
  });
  it("停用 5 人，停用前 managerId 保留；停用渠运乙挂在市场管理下、停用销与停用渠运甲挂在销管甲下", async () => {
    expect(await raw.user.count({ where: { active: false } })).toBe(5);
    const 经理 = async (k: "停用销" | "停用渠运甲" | "停用渠运乙") => (await raw.entMember.findUniqueOrThrow({ where: { userId: 世.人[k].id } })).managerId;
    expect(await 经理("停用销")).toBe(世.人.销管甲.id);
    expect(await 经理("停用渠运甲")).toBe(世.人.销管甲.id);
    expect(await 经理("停用渠运乙")).toBe(世.人.市管.id);
    expect((await raw.customerCreator.findFirstOrThrow({ where: { userId: 世.人.停用渠运乙.id } })).customerId).toBe(世.客户.停用渠运建);
  });
  it("停用中层：自己停用、挂总管，下面在职 / 停用下级的 managerId 照留，名下有客户与进行中项目", async () => {
    const 员 = (k: "停用中层" | "停用中层下在职" | "停用中层下停用") => raw.entMember.findUniqueOrThrow({ where: { userId: 世.人[k].id } });
    expect((await 员("停用中层")).managerId).toBe(世.人.总管.id);
    expect((await raw.user.findUniqueOrThrow({ where: { id: 世.人.停用中层.id } })).active).toBe(false);
    for (const k of ["停用中层下在职", "停用中层下停用"] as const) expect((await 员(k)).managerId).toBe(世.人.停用中层.id);
    expect((await raw.user.findUniqueOrThrow({ where: { id: 世.人.停用中层下在职.id } })).active).toBe(true);
    expect((await raw.user.findUniqueOrThrow({ where: { id: 世.人.停用中层下停用.id } })).active).toBe(false);
    expect((await raw.customer.findUniqueOrThrow({ where: { id: 世.客户.停用中层名下 } })).salesOwnerId).toBe(世.人.停用中层.id);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 世.项目.停用中层名下[0] } })).result).toBeNull();
  });
  it("无组织行的号：有 User、没有 EntMember；渠道运营兼市场管理按角色顺序存", async () => {
    expect(await raw.user.count({ where: { id: 世.人.无组织行.id } })).toBe(1);
    expect(await raw.entMember.count({ where: { userId: 世.人.无组织行.id } })).toBe(0);
    expect((await raw.entMember.findUniqueOrThrow({ where: { userId: 世.人.渠运兼市管.id } })).bizRole).toBe("channel_ops,marketing_mgr");
  });
  it("客户业务线含「暂不分配」；多项目客户 2 个进行中项目各带下一步（按 now 往后推）", async () => {
    const 线 = new Set((await raw.customer.findMany()).map((c) => c.bizLine));
    expect(线.has("暂不分配")).toBe(true);
    expect((await raw.customer.findUniqueOrThrow({ where: { id: 世.客户.暂不分配 } })).bizLine).toBe("暂不分配");
    const ps = await raw.project.findMany({ where: { customerId: 世.客户.多项目 }, orderBy: { nextStepAt: "asc" } });
    expect(ps).toHaveLength(2);
    expect(ps.every((p) => !p.result && !p.pooledAt && p.nextStepText)).toBe(true);
    expect(ps.map((p) => p.nextStepAt!.getTime() - 世.now.getTime())).toEqual([2 * 86_400_000, 5 * 86_400_000]);
  });
  it("公海客户：Customer.poolPrevOwnerId = 放回人（销三），与项目那列一致；创建人时间按 now 推", async () => {
    expect((await raw.customer.findUniqueOrThrow({ where: { id: 世.客户.公海 } })).poolPrevOwnerId).toBe(世.人.销三.id);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 世.项目.公海[0] } })).poolPrevOwnerId).toBe(世.人.销三.id);
    expect((await raw.customerCreator.findFirstOrThrow({ where: { userId: 世.人.停用销.id } })).at.getTime()).toBe(世.now.getTime() - 60 * 86_400_000);
  });
  it("重建世界会清干净：EntHandover / EntLeadAssign 的残留行不带进来", async () => {
    await raw.entHandover.create({ data: { kind: "离职", fromUserId: "x", toUserId: "y", byUserId: "z" } });
    await raw.entLeadAssign.create({ data: { toUserId: "y", byUserId: "z", month: "2023-11" } });
    世 = await 建组织世界(raw, 现在);
    expect(await raw.entHandover.count()).toBe(0);
    expect(await raw.entLeadAssign.count()).toBe(0);
  });
  it("组织至少 3 层", async () => {
    const 部门 = await raw.entDept.findMany();
    const 深 = (id: string | null, n = 1): number => { const d = 部门.find((x) => x.id === id); return d?.parentId ? 深(d.parentId, n + 1) : n; };
    expect(Math.max(...部门.map((d) => 深(d.id)))).toBe(3);
  });
  it("业务线：内贸、外贸、不挂线的在职销售各有", async () => {
    const 线 = (await raw.entMember.findMany({ where: { bizRole: "sales", userId: { in: Object.values(世.人).filter((p) => p.active).map((p) => p.id) } } })).map((m) => m.line);
    expect(new Set(线)).toEqual(new Set(["内贸", "外贸", null]));
  });
  it("每个客户都有项目；进行中 / 已结局 / 公海 / 软删客户下各至少 1，计数对得上", async () => {
    for (const k of Object.keys(世.客户) as (keyof typeof 世.客户)[]) expect(世.项目[k].length).toBeGreaterThanOrEqual(1);
    const 项目们 = await raw.project.findMany();
    expect(项目们.filter((p) => !p.result && !p.pooledAt && 世.项目按状态.进行中.includes(p.id))).toHaveLength(世.项目按状态.进行中.length);
    expect(项目们.filter((p) => p.result)).toHaveLength(1);
    expect(项目们.filter((p) => p.pooledAt)).toHaveLength(1);
    expect(await raw.customerPool.count()).toBe(1);
    expect(await raw.customer.count({ where: { deletedAt: { not: null } } })).toBe(1);
    expect(世.项目按状态.软删客户下).toHaveLength(1);
  });
  it("停用人名下有未进公海的客户与进行中项目；号码与登录名全是编造", async () => {
    const c = await raw.customer.findUniqueOrThrow({ where: { id: 世.客户.停用销名下 }, include: { pool: true } });
    expect(c.salesOwnerId).toBe(世.人.停用销.id);
    expect(c.pool).toBeNull();
    expect((await raw.user.findMany()).every((u) => u.email.endsWith("@org-world.test"))).toBe(true);
    expect((await raw.customer.findMany()).every((x) => /^139\d{8}$/.test(x.phone))).toBe(true);
  });
});
