/**
 * T-1363：离职交接待确认期间客户转走 / 进了公海，接手人确认前就看得到是哪几位、确认时会跳过。
 */
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 待确认的交接, 确认交接 } from "@/app/(app)/customers/handover-actions";

const 转走 = "（已转给别人，确认时会跳过）";
const 公海 = "（已进公海，确认时会跳过）";
let 离职: string, 接手: string, 别人: string;
let 号 = 0;

async function 建人(email: string, bizRole: string, active = true) {
  const id = (await raw.user.create({ data: { email, name: `人-${email}`, title: "", role: "SALES", password: "x", active } })).id;
  await raw.entMember.create({ data: { userId: id, bizRole } });
  return id;
}
async function 建客户(n: number) {
  const 们: { id: string; name: string }[] = [];
  for (let i = 0; i < n; i++) 们.push(await raw.customer.create({ data: { name: `客户${String(++号).padStart(3, "0")}号`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: 离职 } }));
  return 们;
}
const 改归 = (id: string) => raw.customer.update({ where: { id }, data: { salesOwnerId: 别人 } });
const 进公海 = (id: string) => raw.customerPool.create({ data: { customerId: id, userId: 别人, reason: "手动" } });
const 发起 = (们: { id: string }[], kind = "离职", way: string | null = "客户") =>
  raw.entHandover.create({ data: { kind, way, fromUserId: 离职, toUserId: 接手, byUserId: 别人, customerIds: JSON.stringify(们.map((c) => c.id)) } });
const 读 = async () => (await 待确认的交接()).等我确认[0];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  离职 = await 建人("leaver", "sales", false);
  接手 = await 建人("taker", "sales");
  别人 = await 建人("other", "sales");
  mocks.user = { ...mocks.user, id: 接手, name: "人-taker" };
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("离职交接待确认：会跳过的客户先说清", () => {
  it("3 位里 1 位转走：只有那位带注、排在前面", async () => {
    const [甲, 乙, 丙] = await 建客户(3);
    await 改归(丙.id);
    await 发起([甲, 乙, 丙]);
    const h = await 读();
    expect(h.离职说.startsWith(`3 位客户：${丙.name}${转走}、`)).toBe(true);
    expect(h.离职说.split("确认时会跳过")).toHaveLength(2);
    expect(h.有会跳过).toBe(true);
  });

  it("1 位进了公海：写已进公海；名字照公海打码", async () => {
    const [甲, 乙] = await 建客户(2);
    await 进公海(乙.id);
    await 发起([甲, 乙]);
    const h = await 读();
    expect(h.离职说).toBe(`2 位客户：${公海名打码(乙.name, true)}${公海}、${甲.name}`);
  });

  it("全部转走：每位都写，确认照常成功", async () => {
    const 们 = await 建客户(3);
    for (const c of 们) await 改归(c.id);
    await 发起(们);
    const h = await 读();
    expect(h.离职说.split(转走)).toHaveLength(4);
    expect(h.我能确认).toBe(true);
    const r = await 确认交接(h.id);
    expect(r).toMatchObject({ ok: true, 客户: 0 });
  });

  it("转走的超过 10 位：写另有几位", async () => {
    const 们 = await 建客户(13);
    for (const c of 们.slice(1)) await 改归(c.id);
    await 发起(们);
    const h = await 读();
    expect(h.离职说.split(转走)).toHaveLength(11);
    expect(h.离职说).toContain("等 13 个，另有 2 位也会跳过");
  });

  it("交全部：只写几位，不点名", async () => {
    const [甲, 乙] = await 建客户(2);
    await 改归(乙.id);
    await 发起([甲, 乙], "离职", "全部");
    const h = await 读();
    expect(h.离职说).toContain("；其中 1 位已转给别人，确认时会跳过");
    expect(h.离职说).not.toContain(乙.name);
    expect(h.离职说).not.toContain(甲.name);
  });

  it("客户已在接手人名下、现在没有负责人：不写已转给别人", async () => {
    const [甲, 乙] = await 建客户(2);
    await raw.customer.update({ where: { id: 甲.id }, data: { salesOwnerId: 接手 } });
    await raw.customer.update({ where: { id: 乙.id }, data: { salesOwnerId: await 无负责人占位Id(raw) } });
    await 发起([甲, 乙]);
    const h = await 读();
    expect(h.离职说).toContain(`${甲.name}（已在接手人名下，确认时会跳过）`);
    expect(h.离职说).toContain(`${乙.name}（现在没有负责人，确认时会跳过）`);
    expect(h.离职说).not.toContain("已转给别人");
  });

  it("普通转让字样不变", async () => {
    const [甲, 乙] = await 建客户(2);
    await 改归(乙.id);
    await 发起([甲, 乙], "转让", null);
    const h = await 读();
    expect(h.离职说).toBe("");
    expect(h.有会跳过).toBeUndefined();
    expect(h.客户.join()).not.toContain("跳过");
  });
});
