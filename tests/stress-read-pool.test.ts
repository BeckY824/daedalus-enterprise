/**
 * 10-05 卡死的那条压测（tests/stress.test.ts），开着企业版只读通道再跑一遍。
 * stress.test.ts 一行不改、原样引进来：关着的那一遍是它自己，这里是开着的那一遍（lib/read-pool.ts）。
 * 只读通道多开了 4 个连接，要钉住的就是「多连接 + 交互式事务」这回不会再锁死。
 */
import { vi, it, expect, afterAll, beforeEach } from "vitest";

const 原 = vi.hoisted(() => {
  const 原 = { CRM_ENTERPRISE: process.env.CRM_ENTERPRISE, CRM_READ_POOL: process.env.CRM_READ_POOL };
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.CRM_READ_POOL;
  delete process.env.DESKTOP_LOCAL;
  delete process.env.MULTI_TENANT;
  return 原;
});

// 客户业务线必填（M-必填-13，11-11）：企业版新建客户要有业务线，stress.test 是两种模式共用的、不带这一格。
// 这里在企业版这一遍给新建补个默认「内贸」，stress.test 照旧一行不改；编辑（带 id）不动——没交这一格的编辑本就不拦
vi.mock("@/app/(app)/customers/actions", async (importOriginal) => {
  const m = await importOriginal<typeof import("@/app/(app)/customers/actions")>();
  return {
    ...m,
    saveCustomer: (input: Parameters<typeof m.saveCustomer>[0]) =>
      m.saveCustomer(input.id ? input : { ...input, 企业资料: { bizLine: "内贸", ...(input.企业资料 ?? {}) } }),
  };
});

import "./stress.test";
import { prisma } from "@/lib/prisma";
import { 补内贸线 } from "./helpers/seed-line";

// 11-02 起企业版只认业务角色、没设的不能改：压测的操作人（u0）给个总管理（stress.test 的 beforeEach 先建人，这条后跑）
beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1"; // stress.test 自己按没开企业版跑，引进来时关掉了
  const u = await prisma.user.findUniqueOrThrow({ where: { email: "u0" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  // 11-03 起负责人也只认业务角色（D3-9）：其余四个是建档时的负责人，设成销售
  const 其余 = await prisma.user.findMany({ where: { email: { in: ["u1", "u2", "u3", "u4"] } }, select: { id: true } });
  await prisma.entMember.createMany({ data: 其余.map((x) => ({ userId: x.id, bizRole: "sales" })) });
  await 补内贸线();
});

it("这一遍真的开着只读通道，查询真的走了它", async () => {
  const { 读通道开着 } = await import("@/lib/read-pool");
  expect(读通道开着()).toBe(true);
  expect((globalThis as { __读通道?: unknown }).__读通道).toBeDefined();
});

afterAll(async () => {
  const { 关读通道 } = await import("@/lib/read-pool");
  await 关读通道();
  for (const [k, v] of Object.entries(原)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});
