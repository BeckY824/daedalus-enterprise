/**
 * T-1277：批量转让框写「其中 N 位正在离职交接中」——位数由服务端一次算。数据全是编的，不依赖今天。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

// 数「离职交接中的客户」被调了几次、每次带几位：一次查完，不逐位查
const 查过 = vi.hoisted(() => [] as number[]);
vi.mock("@/lib/enterprise/handover-db", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/handover-db")>();
  return { ...m, 离职交接中的客户: (...a: Parameters<typeof m.离职交接中的客户>) => { 查过.push(a[0].length); return m.离职交接中的客户(...a); } };
});
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 取离职交接数 } from "@/app/(app)/customers/pick-actions";

let 主管: string, 离职: string, 在职: string, 外人: string;
let 号 = 0;
const 建人 = async (key: string, bizRole: string, managerId: string | null = null) => {
  const id = (await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = async (salesOwnerId: string) =>
  (await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进" } })).id;
const 问 = (id: string, ids: string[]) => { mocks.user = { ...mocks.user, id, name: id }; 忘掉企业版范围(); return 以谁的身份(id, () => 取离职交接数(ids)); };

let 交两位: string[], 不交: string, 在职的: string;
beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting(规则.按组织看客户.key, true); // 销售只看自己名下的客户
  主管 = await 建人("mgr", "sales_mgr");
  离职 = await 建人("leaver", "sales", 主管);
  在职 = await 建人("stay", "sales", 主管);
  外人 = await 建人("other", "sales");
  交两位 = [await 建客户(离职), await 建客户(离职)];
  不交 = await 建客户(离职);
  在职的 = await 建客户(在职);
  await prisma.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: 离职, toUserId: 在职, byUserId: 主管, customerIds: JSON.stringify(交两位), counts: "{}" } });
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("取离职交接数", () => {
  it("勾选里 2 位在离职交接 → 2", async () => {
    expect(await 问(主管, [...交两位, 不交, 在职的])).toBe(2);
  });

  it("一位没有 → 0", async () => {
    expect(await 问(主管, [不交, 在职的])).toBe(0);
  });

  it("跨页全选：几百上千个编号，交接表只查一次、不逐位查", async () => {
    查过.length = 0;
    const 多 = [...Array.from({ length: 1200 }, (_, i) => `none-${i}`), ...交两位, 在职的];
    expect(await 问(主管, 多)).toBe(2);
    expect(查过).toEqual([3]);
  });

  it("勾到看不见的编号：不算进去", async () => {
    expect(await 问(外人, [...交两位, 在职的])).toBe(0);
  });
});
