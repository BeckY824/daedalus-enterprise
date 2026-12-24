/**
 * 号码全公司唯一（T-0982 补两处）：导入更新已有客户时电话列的号、冲突「采用原系统」建回已删客户时的每个号，写入前都查有没有被别家占着。
 * 公司名、号码都是编造的
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 合成一对, 拆开一对 } from "@/lib/enterprise/contact-merge";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

const 我 = { id: "tester-id", name: "测试员" };
const 头 = ["记录ID", "客户全称", "手机号码", "WhatsApp", "备注"];
const 表 = (行: string[][]): 读出的表 => ({ 名: "客户.xlsx", 实体: "customer", 表头: 头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
async function 备(行: string[][]) {
  const { 批次Id, 报告 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [表(行)], 建议器: null });
  await 定这批业务线(批次Id, "外贸");
  return { 批次Id, 报告 };
}
async function 导(行: string[][]) {
  const x = await 备(行);
  return { ...x, r: await 写一批(x.批次Id, 我) };
}
async function 号们(name: string) {
  const c = await prisma.customer.findFirstOrThrow({ where: { name }, include: { contacts: { include: { contactMethods: true } } } });
  return [...new Set(c.contacts.flatMap((x) => [x.phone ?? "", ...x.contactMethods.filter((m) => m.kind === "phone").map((m) => m.value)]).filter(Boolean))].sort();
}
const 没写 = async (id: string) => JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).note || "[]") as { 行号?: number; 原因: string }[];
const 备注 = async (name: string) => (await prisma.customer.findFirstOrThrow({ where: { name } })).remark;
const 几条 = async (做: () => Promise<unknown>, 要 = (_: string) => true) => {
  记.开 = true;
  try { await 都等齐(记.们, 记.句); 记.句.length = 0; await 做(); await 都等齐(记.们, 记.句); } finally { 记.开 = false; }
  return 记.句.filter(要).length;
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("更新已有客户：电话列的号", () => {
  const 底 = [["C1", "示例甲", "13900000101", "", "旧"], ["C2", "示例乙", "13900000102", "", ""]];

  it.each([
    ["电话列", "13900000102", ""],
    ["WhatsApp 列放进电话的", "", "+86 139 0000 0102"],
  ])("%s：别家占着的不加，写明；别的格照写；那家让出来后同一份表再导能加上", async (_, 电话, wa) => {
    await 导(底);
    const 行 = [["C1", "示例甲", 电话, wa, "新"]];
    const { 批次Id, r } = await 导(行);
    expect(r).toMatchObject({ 更新: 1, 失败: 0 });
    expect(await 号们("示例甲")).toEqual(["13900000101"]);
    expect(await 备注("示例甲")).toBe("新");
    expect(await 没写(批次Id)).toMatchObject([{ 行号: 2, 原因: expect.stringContaining("别的客户") }]);
    await prisma.customer.delete({ where: { id: (await prisma.customer.findFirstOrThrow({ where: { name: "示例乙" } })).id } });
    await 导(行);
    expect(await 号们("示例甲")).toEqual(["13900000101", "13900000102"]);
  });

  it("没人占的照加；自己本来就有的不说撞", async () => {
    await 导(底);
    const { 批次Id } = await 导([["C1", "示例甲", "13900000109", "+86 13900000101", "旧"]]);
    expect(await 号们("示例甲")).toEqual(["13900000101", "13900000109"]);
    expect(await 没写(批次Id)).toEqual([]);
  });

  it("同一份表两家都改成同一个号、两个人同时导同一个号：都只有一家拿到", async () => {
    await 导(底);
    await 导([["C1", "示例甲", "13900000103", "", ""], ["C2", "示例乙", "13900000103", "", ""]]);
    const 有 = async (号: string) => (await Promise.all(["示例甲", "示例乙"].map(号们))).filter((x) => x.includes(号)).length;
    expect(await 有("13900000103")).toBe(1);
    const a = await 备([["C1", "示例甲", "13900000104", "", "改甲"]]);
    const b = await 备([["C2", "示例乙", "13900000104", "", "改乙"]]);
    // 同一来源同时只写一批：被挡回来的那份等前一份写完再写
    const 出 = await Promise.allSettled([写一批(a.批次Id, 我), 写一批(b.批次Id, 我)]);
    for (const [i, x] of 出.entries()) if (x.status === "rejected") await 写一批([a, b][i].批次Id, 我);
    expect(await 有("13900000104")).toBe(1);
    expect([await 备注("示例甲"), await 备注("示例乙")]).toEqual(["改甲", "改乙"]);
  });

  it("人删掉的 WhatsApp 第二个号：同一行再导不加回，写明；原系统换成新号照加；没删的不说", async () => {
    const 行 = (wa: string, 注: string, 电话 = "13900000101") => [["C1", "示例甲", 电话, wa, 注]];
    await 导(行("+44 7700 900123", "一"));
    expect(await 没写((await 导(行("+44 7700 900123", "二"))).批次Id)).toEqual([]);
    expect((await prisma.contactMethod.deleteMany({ where: { value: "+447700900123" } })).count).toBe(1);
    const { 批次Id } = await 导(行("+44 7700 900123", "三"));
    expect(await 号们("示例甲")).toEqual(["13900000101"]);
    expect(await 备注("示例甲")).toBe("三");
    expect(await 没写(批次Id)).toMatchObject([{ 行号: 2, 原因: expect.stringMatching(/\+447700900123.*没加回/) }]);
    // 挪到电话列也还是人删过的那个号
    await 导(行("", "四", "+44 7700 900123"));
    expect(await 号们("示例甲")).toEqual(["13900000101"]);
    await 导(行("+44 7700 900124", "五"));
    expect(await 号们("示例甲")).toEqual(["+447700900124", "13900000101"]);
  });

  it("第二个号当时被别家占着没加上的，不算写过：让出来后再导能加上", async () => {
    await 导(底);
    const 行 = [["C1", "示例甲", "13900000101", "+86 139 0000 0102", "新"]];
    await 导(行);
    expect(await 号们("示例甲")).toEqual(["13900000101"]);
    await prisma.customer.delete({ where: { id: (await prisma.customer.findFirstOrThrow({ where: { name: "示例乙" } })).id } });
    await 导(行);
    expect(await 号们("示例甲")).toEqual(["13900000101", "13900000102"]);
  });

  it("老冲突里的客户电话「采用原系统」、号被别家占着：不加、写明，别的格照写，「上次已写」留旧号", async () => {
    await 导(底);
    await prisma.customer.update({ where: { id: (await prisma.customer.findFirstOrThrow({ where: { name: "示例甲" } })).id }, data: { remark: "我们改的" } });
    await 导([["C1", "示例甲", "13900000101", "", "原系统改的"]]);
    const c = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    const w = JSON.parse(c.incoming);
    w.值.phone = "13900000102";
    await prisma.entConflict.update({ where: { id: c.id }, data: { incoming: JSON.stringify(w), fields: JSON.stringify({ ...JSON.parse(c.fields), phone: { 原系统: "13900000102", 我们: "13900000101", 上次: "13900000101" } }) } });
    const r = await 定冲突([c.id], "采用原系统", 我);
    expect(r).toMatchObject({ 定了: 1, 没定: [] });
    expect(await 号们("示例甲")).toEqual(["13900000101"]);
    expect(await 备注("示例甲")).toBe("原系统改的");
    expect(await 没写(r.批次Id!)).toMatchObject([{ 原因: expect.stringContaining("别的客户") }]);
    expect(JSON.parse((await prisma.entExternalRef.findFirstOrThrow({ where: { externalId: "C1" } })).written).phone).toBe("13900000101");
  });

  // 一趟 25 条，两个行数都在一趟以内
  it("查占用的 SQL 条数不随行数涨", async () => {
    const 批 = (n: number, 尾: string) => Array.from({ length: n }, (_, i) => [`N${n}-${i}`, `示例${n}-${i}`, `139${String(n).padStart(2, "0")}${尾}${String(i).padStart(4, "0")}`, "", ""]);
    const 占用句 = (q: string) => q.includes("CustomerExtra") && q.includes("UNION") && !/IN \(\?\)/.test(q);
    const 数: number[] = [];
    for (const n of [12, 24]) {
      await 导(批(n, "00"));
      const { 批次Id } = await 备(批(n, "11"));
      数.push(await 几条(() => 写一批(批次Id, 我), (q) => 占用句(q) && (q.match(/\?/g)?.length ?? 0) > 60));
    }
    expect(数[0]).toBeGreaterThan(0);
    expect(数[1]).toBe(数[0]);
  });
});

describe("冲突「采用原系统」建回已删客户", () => {
  /** C1..Cn 建好又删掉、原系统再改备注：记下 n 笔「我们这边已删」 */
  async function 删了的(行: string[][]) {
    await 导(行);
    for (const r of 行) await prisma.customer.delete({ where: { id: (await prisma.customer.findFirstOrThrow({ where: { name: r[1] } })).id } });
    await 导(行.map((r) => [...r.slice(0, 4), "原系统补的"]));
    return (await prisma.entConflict.findMany({ where: { status: "待定" }, orderBy: { externalId: "asc" } })).map((c) => c.id);
  }

  it.each([
    ["主号", "13900000101"],
    ["WhatsApp 多出的号", "+447700900123"],
  ])("%s被别家占着：不建，写明和谁撞，冲突留着待定；让出来后能建", async (_, 号) => {
    const ids = await 删了的([["C1", "示例甲", "13900000101", "+44 7700 900123", ""]]);
    await 导([["C9", "示例乙", 号, "", ""]]);
    const 乙 = await prisma.customer.findFirstOrThrow({ where: { name: "示例乙" }, include: { pool: true } });
    await prisma.customerPool.deleteMany({ where: { customerId: 乙.id } });
    const r = await 定冲突(ids, "采用原系统", 我);
    expect(r).toMatchObject({ 定了: 0, 没定: [{ 原因: expect.stringContaining(`号码 ${号} 和客户「示例乙」撞了`) }] });
    expect(await prisma.customer.count({ where: { name: "示例甲" } })).toBe(0);
    expect((await prisma.entConflict.findUniqueOrThrow({ where: { id: ids[0] } })).status).toBe("待定");
    await prisma.customer.delete({ where: { id: 乙.id } });
    expect(await 定冲突(ids, "采用原系统", 我)).toMatchObject({ 定了: 1, 没定: [] });
    expect(await 号们("示例甲")).toEqual(["+447700900123", "13900000101"]);
  });

  it("撞的是公海客户：号码、名字都打码", async () => {
    const ids = await 删了的([["C1", "示例甲", "13900000101", "", ""]]);
    await 导([["C9", "示例乙", "13900000101", "", ""]]);
    const 乙 = await prisma.customer.findFirstOrThrow({ where: { name: "示例乙" }, include: { pool: true } });
    if (!乙.pool) await prisma.customerPool.create({ data: { customerId: 乙.id } as never });
    // 公海只打号码型的名字（pool-phone-mask.ts 公海名打码），所以名字用号码
    await prisma.customer.update({ where: { id: 乙.id }, data: { name: "13900000101" } });
    const { 没定 } = await 定冲突(ids, "采用原系统", 我);
    expect(没定[0].原因).toContain("139****0101");
    expect(没定[0].原因).not.toContain("13900000101");
    expect(没定[0].原因).toMatch(/客户「[^」]*\*[^」]*」/);
  });

  it("一次定两笔、同一个号：只建回一家", async () => {
    const ids = await 删了的([["C1", "示例甲", "13900000101", "", ""], ["C2", "示例乙", "13900000102", "", ""]]);
    const 二 = await prisma.entConflict.findUniqueOrThrow({ where: { id: ids[1] } });
    const w = JSON.parse(二.incoming);
    await prisma.entConflict.update({ where: { id: 二.id }, data: { incoming: JSON.stringify({ ...w, 另号: ["13900000101"] }) } });
    const r = await 定冲突(ids, "采用原系统", 我);
    expect(r).toMatchObject({ 定了: 1, 没定: [{ 原因: expect.stringContaining("撞了") }] });
  });
});

const 此刻 = new Date(1_800_000_000_000);
describe("撤回合并联系人：被并那位的老号码格写回之前查占用", () => {
  const 人 = (customerId: string, name: string, phone: string, isPrimary = false) =>
    prisma.contact.create({ data: { customerId, name, phone, isPrimary, contactMethods: { create: { customerId, kind: "phone", value: phone, numberKey: phone } } } });
  const 客 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我.id } });
  async function 合好() {
    const 甲 = await 客("示例甲");
    const 留 = await 人(甲.id, "留的", "13900000111", true);
    const 并 = await 人(甲.id, "并的", "13900000112");
    const 明 = JSON.stringify(await prisma.$transaction((tx) => 合成一对(tx, 留, 并, 此刻)));
    return { 甲, 留, 并, 拆: () => 看已删(() => prisma.$transaction((tx) => 拆开一对(tx, 明, 留.id, 并.id))) };
  }
  const 电话 = async (id: string) => (await prisma.contact.findUniqueOrThrow({ where: { id } })).phone;

  it("合并后号从这家去掉、别家录了：电话格留空并写明，人照样回来", async () => {
    const { 留, 并, 拆 } = await 合好();
    await prisma.contactMethod.deleteMany({ where: { contactId: 留.id, numberKey: "13900000112" } });
    const 乙人 = await 人((await 客("示例乙")).id, "乙的人", "13900000112");
    const 没还原 = await 拆();
    expect(await 电话(并.id)).toBeNull();
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 并.id } })).deletedAt).toBeNull();
    expect(没还原).toContainEqual({ 类: "联系人资料", id: "电话", 原因: "这个号现在是别的客户的号码，没放回去，留空了" });
    expect(await 电话(乙人.id)).toBe("13900000112");
  });

  it("号一直在这家（自己占着自己的号）：照写回，不说没还原", async () => {
    const a = await 合好();
    expect(await a.拆()).toEqual([]);
    expect(await 电话(a.并.id)).toBe("13900000112");
    expect(await 电话(a.留.id)).toBe("13900000111");
  });

  it("占着号的那家在回收站里：不算占，照写回", async () => {
    const { 留, 并, 拆 } = await 合好();
    await prisma.contactMethod.deleteMany({ where: { contactId: 留.id, numberKey: "13900000112" } });
    const 乙 = await 客("示例乙");
    await 人(乙.id, "乙的人", "13900000112");
    await prisma.customer.update({ where: { id: 乙.id }, data: { deletedAt: 此刻 } });
    await 拆();
    expect(await 电话(并.id)).toBe("13900000112");
  });
});
