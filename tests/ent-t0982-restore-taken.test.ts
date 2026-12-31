/**
 * 号码全公司唯一（T-0982 最后一处）：撤回导入后再恢复，写回之前查有没有被别家占着；自己这家占着的不算。
 * 公司名、号码都是编造的
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

const 我 = { id: "tester-id", name: "测试员" };
const 客头 = ["记录ID", "客户全称", "手机号码", "WhatsApp", "备注"];
const 人头 = ["记录ID", "姓名", "所属客户ID", "手机", "邮箱", "微信", "备注"];
async function 导(实体: "customer" | "contact", 行: string[][]) {
  const 表: 读出的表 = { 名: `${实体}.xlsx`, 实体, 表头: 实体 === "customer" ? 客头 : 人头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] };
  const { 批次Id, 报告 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [表], 建议器: null });
  await 定这批业务线(批次Id, "外贸");
  return { 批次Id, 报告, r: await 写一批(批次Id, 我) };
}
const 导客户 = (...行: string[][]) => 导("customer", 行);
const 导人 = (...行: string[][]) => 导("contact", 行);
const 人 = async (name: string) => {
  const c = await prisma.contact.findFirstOrThrow({ where: { name, deletedAt: null }, include: { contactMethods: true } });
  return { id: c.id, 格: [c.phone, c.email, c.wechat], 子: c.contactMethods.map((m) => m.value).sort(), 备注: c.remark };
};
/** 这家身上所有的号（联系人电话格 + 子表） */
async function 号们(name: string) {
  const c = await prisma.customer.findFirstOrThrow({ where: { name }, include: { contacts: { where: { deletedAt: null } }, contactMethods: true } });
  return [...new Set([c.phone, ...c.contacts.map((x) => x.phone), ...c.contactMethods.map((m) => m.value)].filter(Boolean))].sort();
}
const 删客户 = async (name: string) => { await prisma.customer.delete({ where: { id: (await prisma.customer.findFirstOrThrow({ where: { name } })).id } }); };
const 上次写 = async (externalId: string) => JSON.parse((await prisma.entExternalRef.findFirstOrThrow({ where: { externalId } })).written ?? "{}") as Record<string, unknown>;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 甲 = ["C1", "示例甲", "13800000101", "", ""];
const 乙 = ["C2", "示例乙", "13800000102", "", ""];

describe("撤回导入后再恢复", () => {
  it("客户的两个号撤回后被别家录了：人和客户照样回来，号不加回、列进留下；让出来后再导能补上", async () => {
    const 行 = ["C1", "示例甲", "13800000101", "+86 138 0000 0111", ""];
    const { 批次Id } = await 导客户(行);
    expect(await 号们("示例甲")).toEqual(["13800000101", "13800000111"]);
    await 撤回一批(批次Id, 我);
    await 导客户(["C9", "示例乙", "13800000101", "+86 138 0000 0111", ""]);
    const r = await 恢复一批(批次Id, 我);
    expect(r.完了).toBe(true);
    expect(await 号们("示例甲")).toEqual([]);
    expect(await 号们("示例乙")).toEqual(["13800000101", "13800000111"]);
    const 话 = r.留下.map((x) => x.原因).join("\n");
    expect(话).toContain("138******01");
    expect(话).toContain("138******11");
    expect(话).not.toMatch(/\d{11}/); // 原因里不带原号（占着它的那家可能在公海）
    await 删客户("示例乙");
    await 导客户(行);
    expect(await 号们("示例甲")).toEqual(["13800000101", "13800000111"]);
  });

  it("没人占：两个号都照记回，不说留下", async () => {
    const { 批次Id } = await 导客户(["C1", "示例甲", "13800000101", "+86 138 0000 0111", ""]);
    await 撤回一批(批次Id, 我);
    const r = await 恢复一批(批次Id, 我);
    expect(r.留下).toEqual([]);
    expect(await 号们("示例甲")).toEqual(["13800000101", "13800000111"]);
  });

  it("联系人建回：被占的格留空，记录和对照行同步；再撤回不说「又改过」；自己这家占着的照写回", async () => {
    await 导客户(甲, 乙);
    const 行 = ["K1", "丙", "C1", "13800000103", "c@example.com", "", ""];
    const { 批次Id } = await 导人(行);
    await 撤回一批(批次Id, 我);
    // 邮箱被自家另一位占着、电话被别家占着
    await 导人(["K7", "庚", "C2", "13800000103", "", "", ""], ["K8", "辛", "C1", "", "c@example.com", "", ""]);
    const r = await 恢复一批(批次Id, 我);
    expect((await 人("丙")).格).toEqual([null, "c@example.com", null]);
    expect(r.留下).toEqual([expect.objectContaining({ 实体: "contact", 原因: expect.stringContaining("138******03") })]);
    expect(JSON.stringify(r.留下)).not.toContain("13800000103"); // 占着它的那家可能在公海，原因里不写整号
    expect((await 上次写("K1")).phone).toBeNull();
    const 再撤 = await 撤回一批(批次Id, 我);
    expect(再撤.留下).toEqual([]);
    expect(await prisma.contact.count({ where: { name: "丙", deletedAt: null } })).toBe(0);
  });

  it("联系人改过的格：号被别家占着的那格不改、别的照恢复；让出来后再导能改；再撤回照退", async () => {
    await 导客户(甲, 乙);
    await 导人(["K1", "丙", "C1", "13800000103", "", "", "旧"]);
    const 行 = ["K1", "丙", "C1", "13800000106", "", "", "新"];
    const { 批次Id } = await 导人(行);
    await 撤回一批(批次Id, 我);
    await 导人(["K7", "庚", "C2", "13800000106", "", "", ""]);
    const r = await 恢复一批(批次Id, 我);
    expect(await 人("丙")).toMatchObject({ 格: ["13800000103", null, null], 备注: "新" });
    expect(r.留下).toHaveLength(1);
    expect((await 上次写("K1")).phone).toBe("13800000103");
    expect((await 撤回一批(批次Id, 我)).留下).toEqual([]);
    expect(await 人("丙")).toMatchObject({ 格: ["13800000103", null, null], 备注: "旧" });
    await 恢复一批(批次Id, 我);
    await 删客户("示例乙");
    await 导人(行);
    expect((await 人("丙")).格[0]).toBe("13800000106");
  });

  it("联系人改过的格：自己这家占着的照恢复", async () => {
    await 导客户(甲, 乙);
    await 导人(["K1", "丙", "C1", "13800000103", "", "", ""]);
    const { 批次Id } = await 导人(["K1", "丙", "C1", "13800000101", "", "", ""]);
    await 撤回一批(批次Id, 我);
    expect((await 恢复一批(批次Id, 我)).留下).toEqual([]);
    expect((await 人("丙")).格[0]).toBe("13800000101");
  });

  it.each([[true, []], [false, ["13800000107"]]])("老批次：快照里客户电话格非空，被别家占着 = %s", async (占, 得) => {
    const { 批次Id } = await 导客户(["C1", "示例甲", "", "", ""].map((x, i) => (i === 2 ? "13800000101" : x)));
    await 撤回一批(批次Id, 我);
    const t = await prisma.entTrash.findFirstOrThrow({ where: { batchId: 批次Id, entity: "customer" } });
    await prisma.entTrash.update({ where: { id: t.id }, data: { data: JSON.stringify({ ...JSON.parse(t.data), phone: "13800000107" }) } });
    await prisma.entTrash.deleteMany({ where: { batchId: 批次Id, entity: "contact" } });
    if (占) await 导客户(["C9", "示例乙", "13800000107", "", ""]);
    const r = await 恢复一批(批次Id, 我);
    expect(await 号们("示例甲")).toEqual(得);
    expect(r.留下).toHaveLength(占 ? 1 : 0);
  });
});

/** 清洗上线前导进来的批次：回收区快照里的微信号还带着标签字、空格、不可见字符 */
async function 改快照(批次Id: string, name: string, wechat: string) {
  const t = (await prisma.entTrash.findMany({ where: { batchId: 批次Id } })).find((x) => JSON.parse(x.data).name === name)!;
  await prisma.entTrash.update({ where: { id: t.id }, data: { data: JSON.stringify({ ...JSON.parse(t.data), wechat }) } });
}
const 老写法 = [["标签字", "微信：wx_old1"], ["英文标签", "wx wx_old1"], ["零宽字符", "wx\u200b_old1"], ["空格", "wx_ old1"]];

describe("恢复时微信号先清洗再比、再写", () => {
  it.each(老写法)("%s：别家已经有干净的号，不写回", async (_名, 老) => {
    await 导客户(甲, 乙);
    const { 批次Id } = await 导人(["K1", "示例丙", "C1", "", "", "wx_old1", ""]);
    await 撤回一批(批次Id, 我);
    await 改快照(批次Id, "示例丙", 老);
    await 导人(["K7", "示例庚", "C2", "", "", "wx_old1", ""]);
    const r = await 恢复一批(批次Id, 我);
    expect(r.留下.map((x) => x.原因).join()).toContain("微信「wx***」");
    expect(await 人("示例丙")).toMatchObject({ 格: [null, null, null], 子: [] });
  });

  it("没人占：联系人那格、子表、对照行都是干净值，再撤不说又改过", async () => {
    await 导客户(甲);
    const { 批次Id } = await 导人(["K1", "示例丙", "C1", "", "", "wx_old1", ""]);
    await 撤回一批(批次Id, 我);
    await 改快照(批次Id, "示例丙", "微信：wx_old1");
    expect((await 恢复一批(批次Id, 我)).留下).toEqual([]);
    expect(await 人("示例丙")).toMatchObject({ 格: [null, null, "wx_old1"], 子: ["wx_old1"] });
    expect((await 上次写("K1")).wechat).toBe("wx_old1");
    expect((await 撤回一批(批次Id, 我)).留下).toEqual([]);
  });

  it("同一批两条同号：只写回一条，另一条留空、写明", async () => {
    await 导客户(甲, 乙);
    const { 批次Id } = await 导人(["K1", "示例丙", "C1", "", "", "wx_old1", ""], ["K2", "示例丁", "C2", "", "", "wx_old2", ""]);
    await 撤回一批(批次Id, 我);
    await 改快照(批次Id, "示例丁", "wx wx_old1");
    const r = await 恢复一批(批次Id, 我);
    expect(r.留下).toHaveLength(1);
    expect([(await 人("示例丙")).格[2], (await 人("示例丁")).格[2]].filter(Boolean)).toEqual(["wx_old1"]);
  });

  it("三格都被占，恢复、再撤两个来回：没有留下，标记只打一层", async () => {
    await 导客户(甲, 乙);
    const 号 = ["13800000103", "p@example.com", "wx_old1"];
    const { 批次Id } = await 导人(["K1", "示例丙", "C1", ...号, ""]);
    await 撤回一批(批次Id, 我);
    await 导人(["K7", "示例庚", "C2", ...号, ""]);
    await 恢复一批(批次Id, 我);
    for (let i = 0; i < 2; i++) {
      expect((await 撤回一批(批次Id, 我)).留下).toEqual([]);
      await 恢复一批(批次Id, 我);
    }
    const { fingerprint } = await prisma.entExternalRef.findFirstOrThrow({ where: { externalId: "K1" } });
    expect(fingerprint.split("amount-skipped")).toHaveLength(2);
  });

  it("改回的那一支：导入记录里没清过的号，别家占着不写回、没人占写干净值", async () => {
    await 导客户(甲, 乙);
    await 导人(["K1", "示例丙", "C1", "", "", "", ""], ["K2", "示例丁", "C1", "", "", "", ""]);
    const { 批次Id } = await 导人(["K1", "示例丙", "C1", "", "", "wx_old1", ""], ["K2", "示例丁", "C1", "", "", "wx_old2", ""]);
    await 撤回一批(批次Id, 我);
    for (const r of await prisma.entImportRow.findMany({ where: { batchId: 批次Id, entity: "contact" } })) {
      await prisma.entImportRow.update({ where: { id: r.id }, data: { written: r.written.replace('"wx_old', '"微信：wx_old') } });
    }
    await 导人(["K7", "示例庚", "C2", "", "", "wx_old1", ""]);
    const r = await 恢复一批(批次Id, 我);
    expect(r.留下.map((x) => x.原因).join()).toContain("微信「wx***」");
    expect(await 人("示例丙")).toMatchObject({ 格: [null, null, null], 子: [] });
    expect(await 人("示例丁")).toMatchObject({ 格: [null, null, "wx_old2"], 子: ["wx_old2"] });
  });
});

// T-0982 合 2、T-1060：客户行自己的邮箱、微信、WhatsApp（外贸档案那几格）
const 微头 = ["记录ID", "客户全称", "手机号码", "微信", "备注"];
async function 导微客(...行: string[][]) {
  const 表: 读出的表 = { 名: "customer.xlsx", 实体: "customer", 表头: 微头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] };
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [表], 建议器: null });
  await 定这批业务线(批次Id, "外贸");
  return { 批次Id, r: await 写一批(批次Id, 我) };
}
const 档 = async (name: string) => (await prisma.customer.findFirstOrThrow({ where: { name }, include: { extra: true } })).extra;
const 客id = async (name: string) => (await prisma.customer.findFirstOrThrow({ where: { name } })).id;
const 写档 = async (name: string, v: { email?: string; wechat?: string; whatsapp?: string }) => {
  const customerId = await 客id(name);
  await prisma.customerExtra.upsert({ where: { customerId }, create: { customerId, ...v }, update: v });
};
const 老 = (x: string) => x.replaceAll('"wx_old1"', '"微信：wx_old1"');
const 没写 = async (id: string) => (JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).note || "[]") as { 原因: string }[]).map((x) => x.原因).join("\n");
const 带微 = ["C1", "示例甲", "13800000101", "wx_old1", ""];
async function 改客快照(批次Id: string, 改: (d: { extra: Record<string, unknown> }) => void) {
  const t = (await prisma.entTrash.findMany({ where: { batchId: 批次Id, entity: "customer" } })).find((x) => x.data.includes("示例甲"))!;
  const d = JSON.parse(t.data);
  改(d);
  await prisma.entTrash.update({ where: { id: t.id }, data: { data: JSON.stringify(d) } });
}

describe("客户行自己的微信：老快照、老冲突先清洗", () => {
  it("正常导入就是干净值", async () => {
    await 导微客(["C1", "示例甲", "13800000101", "微信：wx_old1", ""]);
    expect((await 档("示例甲"))?.wechat).toBe("wx_old1");
  });

  it("老快照恢复后是干净值，导入记录、对照行同值，别家联系人录不进同一个号，再撤不说又改过", async () => {
    const { 批次Id } = await 导微客(带微, 乙);
    await 撤回一批(批次Id, 我);
    await 改客快照(批次Id, (d) => { d.extra.wechat = "微信：wx_old1"; });
    for (const r of await prisma.entImportRow.findMany({ where: { batchId: 批次Id, entity: "customer" } })) await prisma.entImportRow.update({ where: { id: r.id }, data: { written: 老(r.written) } });
    expect((await 恢复一批(批次Id, 我)).留下).toEqual([]);
    expect((await 档("示例甲"))?.wechat).toBe("wx_old1");
    expect((await 上次写("C1")).wechat).toBe("wx_old1");
    expect(JSON.parse((await prisma.entImportRow.findFirstOrThrow({ where: { batchId: 批次Id, externalId: "C1", entity: "customer" } })).written).wechat).toBe("wx_old1");
    await 导人(["K9", "别人", "C2", "", "", "wx_old1", ""]);
    expect((await 人("别人")).格[2]).toBeNull();
    expect((await 撤回一批(批次Id, 我)).留下.map((x) => x.原因).join()).not.toContain("又改过");
  });

  it.each([false, true])("老冲突采用原系统是干净值（本地已删 = %s）", async (删了) => {
    await 导微客(甲);
    if (删了) await 删客户("示例甲");
    else await 写档("示例甲", { wechat: "wx_mine" });
    await 导微客(["C1", "示例甲", "13800000101", "wx_old1", "新"]);
    const c = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定", entity: "customer" } });
    await prisma.entConflict.update({ where: { id: c.id }, data: { incoming: 老(c.incoming), fields: 老(c.fields) } });
    expect((await 定冲突([c.id], "采用原系统", 我)).定了).toBe(1);
    expect((await 档("示例甲"))?.wechat).toBe("wx_old1");
    expect((await 上次写("C1")).wechat).toBe("wx_old1");
  });
});

describe("客户行三格查占用（T-1060）", () => {
  const 三格 = { email: "a@example.com", wechat: "wx_old1", whatsapp: "8613800000155" };

  it.each([true, false])("恢复建回，别家占着 = %s：微信、WhatsApp 占着的留空写明、邮箱照写回，没占的照写回", async (占) => {
    const { 批次Id } = await 导微客(带微);
    await 撤回一批(批次Id, 我);
    await 改客快照(批次Id, (d) => Object.assign(d.extra, 三格));
    // 邮箱占着也照写回，导入记录里要有同一个值，再撤才认得是这批写的
    if (占) for (const x of await prisma.entImportRow.findMany({ where: { batchId: 批次Id, entity: "customer" } })) await prisma.entImportRow.update({ where: { id: x.id }, data: { written: JSON.stringify({ ...JSON.parse(x.written), email: 三格.email }) } });
    await 导微客(乙);
    if (占) await 写档("示例乙", 三格);
    const r = await 恢复一批(批次Id, 我);
    expect(await 档("示例甲")).toMatchObject(占 ? { email: 三格.email, wechat: null, whatsapp: null } : 三格);
    const 话 = r.留下.map((x) => x.原因).join();
    for (const 叫 of ["微信「", "WhatsApp「", "邮箱「"]) expect(话.includes(叫)).toBe(占);
    for (const v of Object.values(三格)) expect(话).not.toContain(v); // 原因里只有打码样子
    if (占) expect((await 上次写("C1")).wechat).toBeNull();
    // 没占那组的值是往快照里塞的、导入记录里没有，再撤本来就会说改过
    if (占) expect((await 撤回一批(批次Id, 我)).留下.map((x) => x.原因).join()).not.toContain("又改过");
  });

  const 邮头 = ["记录ID", "客户全称", "手机号码", "邮箱", "备注"];
  async function 导邮客(...行: string[][]) {
    const 表: 读出的表 = { 名: "customer.xlsx", 实体: "customer", 表头: 邮头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] };
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [表], 建议器: null });
    await 定这批业务线(批次Id, "外贸");
    await 写一批(批次Id, 我);
    return 批次Id;
  }
  const 邮 = "a@example.com";
  const 记的邮箱 = async (批次Id: string) => JSON.parse((await prisma.entImportRow.findFirstOrThrow({ where: { batchId: 批次Id, externalId: "C1", entity: "customer" } })).written).email;

  it("两家共用邮箱：撤回再恢复两家都还在、写明同一个邮箱；再撤、再恢复也干净", async () => {
    const 批次Id = await 导邮客(["C1", "示例甲", "13800000101", 邮, ""], ["C2", "示例乙", "13800000102", 邮, ""]);
    expect([(await 档("示例甲"))?.email, (await 档("示例乙"))?.email]).toEqual([邮, 邮]);
    await 撤回一批(批次Id, 我);
    for (let i = 0; i < 2; i++) {
      const r = await 恢复一批(批次Id, 我);
      expect([(await 档("示例甲"))?.email, (await 档("示例乙"))?.email]).toEqual([邮, 邮]);
      expect(r.留下.map((x) => x.原因).join()).toMatch(/邮箱「\*\*\*@example\.com」和「示例[甲乙]」同一个邮箱/);
      expect(await 记的邮箱(批次Id)).toBe(邮);
      expect((await 上次写("C1")).email).toBe(邮);
      expect((await 撤回一批(批次Id, 我)).留下).toEqual([]);
    }
  });

  it("恢复改回：导入改过的邮箱和别家相同，照写回并写明", async () => {
    await 导邮客(["C1", "示例甲", "13800000101", "", ""]);
    const 批次Id = await 导邮客(["C1", "示例甲", "13800000101", 邮, ""]);
    await 撤回一批(批次Id, 我);
    await 导邮客(["C2", "示例乙", "13800000102", 邮, ""]);
    const r = await 恢复一批(批次Id, 我);
    expect((await 档("示例甲"))?.email).toBe(邮);
    expect(r.留下.map((x) => x.原因).join()).toContain("和「示例乙」同一个邮箱");
    expect(await 记的邮箱(批次Id)).toBe(邮);
    expect((await 上次写("C1")).email).toBe(邮);
    expect((await 撤回一批(批次Id, 我)).留下).toEqual([]);
  });

  it("恢复改回：导入改过的微信被别家占着，那格不改、写明", async () => {
    await 导微客(甲);
    const { 批次Id } = await 导微客(带微);
    expect((await 档("示例甲"))?.wechat).toBe("wx_old1");
    await 撤回一批(批次Id, 我);
    await 导微客(["C2", "示例乙", "13800000102", "wx_old1", ""]);
    const r = await 恢复一批(批次Id, 我);
    expect((await 档("示例甲"))?.wechat ?? null).toBeNull();
    expect(r.留下.map((x) => x.原因).join()).toContain("微信「wx***」");
  });

  it("正常导入新建：客户行微信别家占着就留空写明；让出来后同一份表再导补上", async () => {
    await 导微客(["C2", "示例乙", "13800000102", "wx_old1", ""]);
    const { 批次Id } = await 导微客(带微);
    expect((await 档("示例甲"))?.wechat ?? null).toBeNull();
    expect(await 没写(批次Id)).toContain("wx_old1");
    await 删客户("示例乙");
    await 导微客(带微);
    expect((await 档("示例甲"))?.wechat).toBe("wx_old1");
  });

  it("同一份表两家同一个微信：只有前一家拿到", async () => {
    await 导微客(带微, ["C2", "示例乙", "13800000102", "wx_old1", ""]);
    expect([(await 档("示例甲"))?.wechat ?? null, (await 档("示例乙"))?.wechat ?? null]).toEqual(["wx_old1", null]);
  });

  it("再导入改微信撞了别家：原来的老号原样留、写明，别的格照写", async () => {
    await 导微客(甲, ["C2", "示例乙", "13800000102", "wx_old1", ""]);
    await 写档("示例甲", { wechat: "微信：wx_mine" });
    const ref = await prisma.entExternalRef.findFirstOrThrow({ where: { externalId: "C1" } });
    await prisma.entExternalRef.update({ where: { id: ref.id }, data: { written: JSON.stringify({ ...JSON.parse(ref.written!), wechat: "微信：wx_mine" }) } });
    const { 批次Id } = await 导微客(["C1", "示例甲", "13800000101", "wx_old1", "新"]);
    expect((await 档("示例甲"))?.wechat).toBe("微信：wx_mine");
    expect((await prisma.customer.findFirstOrThrow({ where: { name: "示例甲" } })).remark).toBe("新");
    expect(await 没写(批次Id)).toContain("wx_old1");
  });

  it.each([false, true])("老冲突采用原系统撞了别家（本地已删 = %s）：客户照建 / 照改，微信不写、写明", async (删了) => {
    await 导微客(甲);
    if (删了) await 删客户("示例甲");
    else await 写档("示例甲", { wechat: "wx_mine" });
    await 导微客(["C1", "示例甲", "13800000101", "wx_old1", "新"]);
    await 导微客(["C2", "示例乙", "13800000102", "wx_old1", ""]);
    const c = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定", entity: "customer" } });
    const r = await 定冲突([c.id], "采用原系统", 我);
    expect(r.定了).toBe(1);
    expect((await 档("示例甲"))?.wechat ?? null).toBe(删了 ? null : "wx_mine");
    expect(await 没写(r.批次Id!)).toContain("wx_old1");
  });
});

it("改回一支：干净值写回后，再撤、再恢复两个来回都不留下，三处同值", async () => {
  await 导客户(甲);
  await 导人(["K1", "丙", "C1", "", "", "", ""]);
  const { 批次Id } = await 导人(["K1", "丙", "C1", "", "", "wx_old1", ""]);
  await 撤回一批(批次Id, 我);
  for (const r of await prisma.entImportRow.findMany({ where: { batchId: 批次Id, entity: "contact" } })) await prisma.entImportRow.update({ where: { id: r.id }, data: { written: 老(r.written) } });
  for (const t of await prisma.entTrash.findMany({ where: { batchId: 批次Id } })) await prisma.entTrash.update({ where: { id: t.id }, data: { ref: 老(t.ref ?? "") } });
  for (let i = 0; i < 2; i++) {
    expect((await 恢复一批(批次Id, 我)).留下).toEqual([]);
    expect((await 人("丙")).格[2]).toBe("wx_old1");
    expect((await 人("丙")).子).toEqual(["wx_old1"]);
    expect((await 上次写("K1")).wechat).toBe("wx_old1");
    expect(JSON.parse((await prisma.entImportRow.findFirstOrThrow({ where: { batchId: 批次Id, entity: "contact" } })).written).wechat).toBe("wx_old1");
    expect((await 撤回一批(批次Id, 我)).留下).toEqual([]);
  }
});
