/**
 * 带走一位：公海客户（挂占位账号）转给销售时，项目还挂在占位账号名下、又在待分配的，
 * 已经跟着「原负责人 + 占位」一起转了，不能再被当成「同事待分配」重复转、重复通知（12-01 班车审查建议 2）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 带走一位 } from "@/lib/carry-over-db";

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 造人 = async (email: string) => (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;

describe("带走一位：同事待分配不含占位账号名下的", () => {
  it("占位名下待分配的项目照转给接手人，但不进「同事待分配」通知名单；真同事的仍在", async () => {
    const [旧, 占位, 同事, 新, 操作] = [await 造人("old"), await 造人("ph"), await 造人("col"), await 造人("new"), await 造人("op")];
    const c = (await prisma.customer.create({ data: { name: "客", phone: "", salesOwnerId: 占位, contacts: { create: { name: "客联", phone: "13900000001", isPrimary: true } } } })).id;
    await prisma.customerOwnerLog.create({ data: { customerId: c, fromOwnerId: 旧, toOwnerId: 占位, kind: "pool-release", userId: 操作 } });
    const at = new Date();
    const 占位的 = (await prisma.project.create({ data: { name: "占位名下", customerId: c, ownerId: 占位, creatorId: 操作, awaitAssignAt: at } })).id;
    const 同事的 = (await prisma.project.create({ data: { name: "同事名下", customerId: c, ownerId: 同事, creatorId: 操作, awaitAssignAt: at } })).id;
    const 带 = await prisma.$transaction((tx) => 带走一位(tx, c, 占位, 新, 操作, "assign"));
    expect(带.同事待分配.map((x) => x.id)).toEqual([同事的]);
    // 占位名下的跟着转、清了待分配，要记进清待分配（撤销按它还回待分配）；同事的另走「同事待分配」，也记
    expect(带.清待分配.find((x) => x.id === 占位的)?.at).toBe(at.toISOString());
    expect(await prisma.project.findUniqueOrThrow({ where: { id: 占位的 } })).toMatchObject({ ownerId: 新, awaitAssignAt: null });
  });
});
