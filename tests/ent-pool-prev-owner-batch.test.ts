import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 公海前负责人, 公海前负责人们 } from "@/lib/enterprise/owner-log-db";

/*
  公海前负责人们（批量版）对拍逐位版 公海前负责人：1100 位客户，过 999 个参数也要分段，结果逐位相等。
  三类：没进过公海（旧 = 真人，无记录）/ 进过一次 / 多次进出（只认最近一次）/ 旧 非占位但有别人的 pool-release（不算）
*/
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
const N = 1100;
const 号 = (i: number) => `b-${String(i).padStart(5, "0")}`;
const 占位 = "b-holder";

beforeEach(async () => {
  await resetDb();
  await prisma.user.createMany({ data: [
    { id: "b-u1", name: "甲", email: "b-u1@local", password: "x", role: "SALES" },
    { id: "b-u2", name: "乙", email: "b-u2@local", password: "x", role: "SALES" },
    { id: "b-u3", name: "丙", email: "b-u3@local", password: "x", role: "SALES" },
    { id: 占位, name: "公海", email: "b-holder@local", password: "x", role: "SALES" },
  ] });
  await prisma.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: 号(i), name: `c${i}`, phone: "", salesOwnerId: i % 3 === 0 ? "b-u1" : 占位 })) });
  const t = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n));
  const logs: { customerId: string; userId: string; at: Date; fromOwnerId: string; toOwnerId: string; kind: string }[] = [];
  for (let i = 0; i < N; i++) {
    const c = 号(i);
    if (i % 3 === 0) {
      // 真人名下：没记录 / 有别人的进公海记录（to 不等于他）
      if (i % 6 === 0) logs.push({ customerId: c, userId: "b-u2", at: t(1), fromOwnerId: "b-u2", toOwnerId: 占位, kind: "pool-release" });
    } else if (i % 3 === 1) {
      logs.push({ customerId: c, userId: "b-u2", at: t(1), fromOwnerId: "b-u2", toOwnerId: 占位, kind: "pool-release" });
    } else {
      // 多次进出：先 u2 进，再 u3 领、u3 进，最近一次是 u3
      logs.push({ customerId: c, userId: "b-u2", at: t(1), fromOwnerId: "b-u2", toOwnerId: 占位, kind: "pool-release" });
      logs.push({ customerId: c, userId: "b-u3", at: t(2), fromOwnerId: 占位, toOwnerId: "b-u3", kind: "claim" });
      logs.push({ customerId: c, userId: "b-u3", at: t(3), fromOwnerId: "b-u3", toOwnerId: 占位, kind: "pool-release" });
    }
  }
  await prisma.customerOwnerLog.createMany({ data: logs });
}, 60_000);

it("批量版和逐位版对 1100 位客户逐位相等", async () => {
  const cs = await prisma.customer.findMany({ select: { id: true, salesOwnerId: true }, orderBy: { id: "asc" } });
  expect(cs.length).toBe(N);
  const 批 = await 公海前负责人们(prisma, cs.map((c) => ({ id: c.id, 旧: c.salesOwnerId })));
  expect(批.size).toBe(N);
  const 值 = new Set<string>();
  for (const c of cs) {
    const 逐 = await 公海前负责人(prisma, c.id, c.salesOwnerId);
    expect(批.get(c.id)).toBe(逐);
    值.add(逐);
  }
  // 三类都真出现过：真人自己（无记录）、u2（进过一次）、u3（多次进出取最近）
  expect([...值].sort()).toEqual(["b-u1", "b-u2", "b-u3"]);
}, 240_000);
