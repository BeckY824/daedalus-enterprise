/** 245 起算日审后修：数和点进去的名单同一个条件；不设时逐字不变。时钟冻结在远期，日期全相对它算 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => state.user, getCurrentUser: async () => state.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 统计起算key } from "@/lib/enterprise/stats-start";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { TOOLS } from "@/lib/agent/tools";

const 年 = 2099;
const 今 = new Date(Date.UTC(年, 2, 25, 4, 0, 0));
const 范围外建 = new Date(Date.UTC(年, 2, 15, 4, 0, 0));
const 记 = new Date(Date.UTC(年, 2, 24, 4, 0, 0));
const 起算 = `${年}-03-10`;
const 工具 = (n: string) => TOOLS.find((x) => x.name === n)!;
const ctx = () => ({ userId: state.user.id, userName: "QA", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] });
const 设 = async (v: string) => { await setSetting(统计起算key, v); invalidateSettingsCache(); 忘掉企业版范围(); };
let 老板 = "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(今);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  state.user = { id: 老板, name: "老板", email: "boss", role: "ADMIN", title: "", avatar: null };
  // 建档日在起算日之后、但在「最近 3 天」范围之外；本周导入 / 新建留痕落在范围内
  const c = await prisma.customer.create({ data: { name: "客户新", phone: "13900000012", salesOwnerId: 老板, createdAt: 范围外建 } });
  await prisma.auditLog.create({ data: { userId: 老板, userName: "老板", summary: "建档", action: "create", entity: "Customer", entityId: c.id, at: 记 } as never });
});
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => void (await prisma.$disconnect()));

const 回顾新建 = async () => ((await 工具("my_recap").run({ period: "recent", days: 3 }, ctx())).data as { 新建的客户: unknown[] }).新建的客户.length;

describe("245-1 my_recap 新建几位：起算条件不盖掉时间范围", () => {
  it("建档日在范围外但晚于起算日：不设 / 设前 / 设后都是 0", async () => {
    await 设("");
    expect(await 以谁的身份(老板, 回顾新建)).toBe(0);
    await 设(`${年 - 1}-01-01`);
    expect(await 以谁的身份(老板, 回顾新建)).toBe(0);
    await 设(起算);
    expect(await 以谁的身份(老板, 回顾新建)).toBe(0);
  });
});
