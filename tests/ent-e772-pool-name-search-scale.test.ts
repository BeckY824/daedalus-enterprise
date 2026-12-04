/**
 * E-772 公海号码型名字搜索：只取「少量例外」的 id，正常名字留在 contains。
 * 造 1200 位公海普通名客户 + 几位号码型名客户，搜常见字不报错、结果对；号码型名在公海被片段搜到要排除、整号搜到要命中。
 * 号码是编的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 客户名或整号, 项目关键词条件, 公海名字例外 } from "@/lib/search-keyword";
import { 排除id们, 并入id们 } from "@/lib/pool-name-exception";

const 普通数 = 1200;
let 主: string;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  const u = await raw.user.create({ data: { email: "own772s@e772.test", name: "own772s", title: "", role: "SALES", password: "x", active: true } });
  主 = u.id;
  const 普通 = Array.from({ length: 普通数 }, (_, i) => ({ id: `e772s-p${i}`, name: `海普通${i}`, phone: "", salesOwnerId: 主, followStatus: "待跟进" }));
  await raw.customer.createMany({ data: 普通 });
  await raw.customerPool.createMany({ data: 普通.map((c) => ({ customerId: c.id, reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) })) });
  await raw.project.createMany({ data: 普通.map((c, i) => ({ id: `e772s-j${i}`, name: `海项目${i}`, customerId: c.id, ownerId: 主, creatorId: 主, phase: "线索" })) });
  // 公海号码型名：纯数字、带空格、带点号
  for (const [id, name] of [["e772s-n1", "10000000001"], ["e772s-n2", "100 0000 0002"], ["e772s-n3", "10000000003"]] as const) {
    await raw.customer.create({ data: { id, name, phone: "", salesOwnerId: 主, followStatus: "待跟进" } });
    await raw.customerPool.create({ data: { customerId: id, reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } });
  }
  // 不在公海的号码型名：照旧 contains
  await raw.customer.create({ data: { id: "e772s-own", name: "10000000009", phone: "", salesOwnerId: 主, followStatus: "待跟进" } });
  await raw.project.create({ data: { id: "e772s-jn", name: "20000000001", customerId: "e772s-n3", ownerId: 主, creatorId: 主, phase: "线索" } });
  await raw.project.create({ data: { id: "e772s-jc", name: "号客户项目", customerId: "e772s-n1", ownerId: 主, creatorId: 主, phase: "线索" } });
}, 180_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

const 客户们 = async (词: string) => (await raw.customer.findMany({ where: await 客户名或整号(词), select: { id: true } })).map((c) => c.id).sort();
const 项目们 = async (词: string) => (await raw.project.findMany({ where: await 项目关键词条件(词), select: { id: true } })).map((c) => c.id).sort();

describe("E-772 公海名字搜索不随普通名个数增长", () => {
  it("例外 id 只含号码型名：搜常见字，普通名 1200 位一个都不进例外", async () => {
    const e = await 公海名字例外("客户", "name", "海");
    expect(e.排除).toEqual([]);
    expect(e.并入).toEqual([]);
    const f = await 公海名字例外("客户", "name", "0000");
    expect(f.排除.sort()).toEqual(["e772s-n1", "e772s-n2", "e772s-n3"]);
    expect(f.并入).toEqual([]);
  });
  it("搜常见字不报错，1200 位公海普通名全中", async () => {
    const r = await 客户们("海");
    expect(r.length).toBe(普通数);
    expect(r.filter((x) => x.startsWith("e772s-n"))).toEqual([]);
    expect((await 客户们("普")).length).toBe(普通数);
    expect((await 项目们("海")).length).toBe(普通数);
  });
  it("公海号码型名被片段搜到要排除；不在公海的照旧包含", async () => {
    expect(await 客户们("0000")).toEqual(["e772s-own"]);
    expect(await 客户们("1000000")).toEqual(["e772s-own"]);
    expect(await 客户们("0001")).toEqual([]);
  });
  it("整号搜到公海号码型名要命中（含带空格的写法）", async () => {
    expect(await 客户们("10000000001")).toEqual(["e772s-n1"]);
    expect(await 客户们("100 0000 0002")).toEqual(["e772s-n2"]);
    expect(await 客户们("10000000002")).toEqual(["e772s-n2"]);
    expect(await 客户们("10000000009")).toEqual(["e772s-own"]);
  });
  it("项目关键词：项目名、客户名同样处理", async () => {
    // 项目名 20000000001 属公海客户：片段不中，整号中
    expect(await 项目们("0000000")).toEqual([]);
    expect(await 项目们("20000000001")).toEqual(["e772s-jn"]);
    // 客户名是公海号码型：片段不中项目，整号中该客户名下项目
    expect(await 项目们("000000000")).toEqual([]);
    expect(await 项目们("10000000001")).toEqual(["e772s-jc"]);
    expect(await 项目们("号客户")).toEqual(["e772s-jc"]);
  });
  it("排除 / 并入按段切：例外多过 500 也不拼成一个超长 in", () => {
    const ids = Array.from({ length: 1201 }, (_, i) => `x${i}`);
    const 排 = 排除id们(ids) as unknown as { NOT: { id: { in: string[] } }[] };
    expect(排.NOT.length).toBe(3);
    expect(排.NOT.every((s) => s.id.in.length <= 500)).toBe(true);
    expect(排除id们([])).toEqual({});
    expect(并入id们(ids).length).toBe(3);
  });
});
