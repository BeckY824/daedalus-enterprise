/**
 * 号码全公司唯一（T-0982 联系人表）：导入联系人表时电话 / 邮箱 / 微信，写之前都查有没有被别家占着；自己这家占着的不算。
 * 公司名、号码都是编造的
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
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
const 没写 = async (id: string) => (JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).note || "[]") as { 原因: string }[]).map((x) => x.原因);
const 人 = async (name: string) => {
  const c = await prisma.contact.findFirstOrThrow({ where: { name, deletedAt: null }, include: { contactMethods: true } });
  return { id: c.id, 格: [c.phone, c.email, c.wechat], 子: c.contactMethods.map((m) => m.value).sort(), 备注: c.remark };
};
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
const 乙的人 = ["K9", "乙人", "C2", "13800000109", "taken@example.com", "wx_taken_1", ""];

describe("联系人表", () => {
  it("新建：三格都被别家占着 → 都留空、逐格写明，人和别的格照写；让出来后同一份表再导补上", async () => {
    await 导客户(甲, 乙);
    await 导人(乙的人);
    const 行 = ["K1", "丙", "C1", "13800000109", "Taken@example.com", "wx_taken_1", "备"];
    const { 批次Id, r, 报告 } = await 导人(行);
    expect(r).toMatchObject({ 新建: 1, 失败: 0 });
    expect(await 人("丙")).toMatchObject({ 格: [null, null, null], 子: [], 备注: "备" });
    const 话 = await 没写(批次Id);
    expect(话).toHaveLength(3);
    for (const x of ["电话", "邮箱", "微信"]) expect(话.some((y) => y.startsWith(x) && y.includes("别的客户"))).toBe(true);
    expect(JSON.stringify(报告)).not.toContain("照写、不合并");
    expect(await 上次写("K1")).toMatchObject({ phone: null, email: null, wechat: null });
    await 删客户("示例乙");
    await 导人(行);
    expect((await 人("丙")).格.map((x) => String(x).toLowerCase())).toEqual(["13800000109", "taken@example.com", "wx_taken_1"]);
  });

  it("邮箱只在别家联系人的邮箱格、子表没有那一行，也算占着", async () => {
    await 导客户(甲, 乙);
    const 家 = await prisma.customer.findFirstOrThrow({ where: { name: "示例乙" } });
    await prisma.contact.create({ data: { name: "老人", email: "Old@Example.com", customerId: 家.id } });
    await 导人(["K1", "丙", "C1", "", "old@example.com", "", ""]);
    expect((await 人("丙")).格).toEqual([null, null, null]);
  });

  it("自己这家占着的号不误拦：和自家客户电话一样、和自家另一位一样，新建和更新都照写", async () => {
    await 导客户(甲, 乙);
    const a = await 导人(["K1", "丙", "C1", "13800000101", "", "", ""], ["K2", "丁", "C1", "13800000101", "", "", ""]);
    expect(await 没写(a.批次Id)).toEqual([]);
    expect([(await 人("丙")).格[0], (await 人("丁")).格[0]]).toEqual(["13800000101", "13800000101"]);
    await 导人(["K3", "戊", "C1", "13800000103", "", "", ""]);
    const b = await 导人(["K3", "戊", "C1", "13800000101", "", "", ""]);
    expect(await 没写(b.批次Id)).toEqual([]);
    expect((await 人("戊")).格[0]).toBe("13800000101");
  });

  it("更新：改成别家的号 → 原来的号不动、别的格照写，「上次已写」和导入记录都记实写的；让出来后再导能改", async () => {
    await 导客户(甲, 乙);
    await 导人(["K1", "丙", "C1", "13800000103", "", "", "旧"]);
    const 行 = ["K1", "丙", "C1", "13800000102", "", "", "新"];
    const { 批次Id } = await 导人(行);
    expect(await 人("丙")).toMatchObject({ 格: ["13800000103", null, null], 子: ["13800000103"], 备注: "新" });
    expect(await 没写(批次Id)).toEqual([expect.stringContaining("13800000102")]);
    expect((await 上次写("K1")).phone).toBe("13800000103");
    const 记 = await prisma.entImportRow.findFirstOrThrow({ where: { batchId: 批次Id, entity: "contact" } });
    expect(JSON.parse(记.written ?? "{}")).toEqual({ remark: "新" });
    await 删客户("示例乙");
    await 导人(行);
    expect((await 人("丙")).格[0]).toBe("13800000102");
  });

  it("同一份表里两家的联系人写同一个号：只有前一位拿到；提醒分同一客户和不同客户两句", async () => {
    await 导客户(甲, 乙);
    const { 批次Id, 报告 } = await 导人(["K1", "丙", "C1", "13800000105", "", "", ""], ["K2", "丁", "C2", "13800000105", "", "", ""], ["K3", "戊", "C1", "13800000105", "", "", ""]);
    expect([(await 人("丙")).格[0], (await 人("丁")).格[0], (await 人("戊")).格[0]]).toEqual(["13800000105", null, "13800000105"]);
    expect(await 没写(批次Id)).toHaveLength(1);
    const 文 = JSON.stringify(报告);
    expect(文).toContain("照写两位");
    expect(文).toContain("不是同一位客户");
  });

  describe("冲突「采用原系统」", () => {
    async function 冲突(号: string) {
      await 导客户(甲, 乙);
      await 导人(["K1", "丙", "C1", "13800000103", "", "", ""]);
      await prisma.contact.updateMany({ where: { name: "丙" }, data: { phone: "13800000104" } });
      await 导人(["K1", "丙", "C1", 号, "", "", "新备注"]);
      return prisma.entConflict.findFirstOrThrow({ where: { status: "待定", entity: "contact" } });
    }
    it("改：号被别家占着不改、写明；自己这家的照改", async () => {
      const r = await 定冲突([(await 冲突("13800000102")).id], "采用原系统", 我);
      expect(r.定了).toBe(1);
      expect((await 人("丙")).格[0]).toBe("13800000104");
      expect(await 没写(r.批次Id!)).toEqual([expect.stringContaining("13800000102")]);
      expect((await 上次写("K1")).phone).toBe("13800000103");
    });
    it("改：自己这家占着的不误拦", async () => {
      const r = await 定冲突([(await 冲突("13800000101")).id], "采用原系统", 我);
      expect(await 没写(r.批次Id!)).toEqual([]);
      expect((await 人("丙")).格[0]).toBe("13800000101");
    });
    it.each([["改", false, "C2"], ["改", false, "C1"], ["建回", true, "C2"], ["建回", true, "C1"]])("老冲突里没清过的微信号（%s），%s，号在 %s 身上：先清再比、再写", async (_名, 删了, 占的家) => {
      await 导客户(甲, 乙);
      await 导人(["K9", "别人", 占的家, "", "", "wx_old1", ""]);
      await 导人(["K1", "丙", "C1", "13800000103", "", "", ""]);
      if (删了) await prisma.contact.deleteMany({ where: { name: "丙" } });
      else await prisma.contact.updateMany({ where: { name: "丙" }, data: { wechat: "wx_mine" } });
      await 导人(["K1", "丙", "C1", "13800000103", "", "wx_old1", "新"]);
      const c = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定", entity: "contact" } });
      // 清洗上线前记下的冲突：incoming、fields 里是原文
      const 老 = (x: string) => x.replaceAll('"wx_old1"', '"微信：wx_old1"');
      await prisma.entConflict.update({ where: { id: c.id }, data: { incoming: 老(c.incoming), fields: 老(c.fields) } });
      const r = await 定冲突([c.id], "采用原系统", 我);
      expect(r.定了).toBe(1);
      const 得 = 占的家 === "C1" ? "wx_old1" : 删了 ? null : "wx_mine";
      expect((await 人("丙")).格[2]).toBe(得);
      expect(await 没写(r.批次Id!)).toHaveLength(占的家 === "C1" ? 0 : 1);
      if (占的家 === "C1") expect((await 上次写("K1")).wechat).toBe("wx_old1");
    });
    it.each([["13800000102", null], ["13800000101", "13800000101"]])("建回已删的联系人，号是 %s → 电话格 %s", async (号, 得) => {
      await 导客户(甲, 乙);
      await 导人(["K1", "丙", "C1", "13800000103", "", "", ""]);
      await prisma.contact.deleteMany({ where: { name: "丙" } });
      await 导人(["K1", "丙", "C1", 号, "", "", "新"]);
      const c = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定", entity: "contact" } });
      const r = await 定冲突([c.id], "采用原系统", 我);
      expect(r.定了).toBe(1);
      expect(await 人("丙")).toMatchObject({ 格: [得, null, null], 备注: "新" });
      expect(await 没写(r.批次Id!)).toHaveLength(得 ? 0 : 1);
      expect((await 上次写("K1")).phone).toBe(得);
    });
  });
});

it.each([false, true])("带标签的老号，老冲突清洗后撞号：原样留、写明、别的格照写；没撞写干净（撞 = %s）", async (撞) => {
  const 老 = (x: string) => x.replaceAll('"wx_old1"', '"微信：wx_old1"');
  await 导客户(甲, 乙);
  if (撞) await 导人(["K9", "别人", "C2", "", "", "wx_old1", ""]);
  await 导人(["K1", "丙", "C1", "", "", "", "旧"]);
  await prisma.contact.updateMany({ where: { name: "丙" }, data: { wechat: "微信：wx_old1", remark: "人改" } });
  await 导人(["K1", "丙", "C1", "", "", "wx_old1", "新"]);
  const c = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定", entity: "contact" } });
  await prisma.entConflict.update({ where: { id: c.id }, data: { incoming: 老(c.incoming), fields: 老(c.fields) } });
  const r = await 定冲突([c.id], "采用原系统", 我);
  expect(r.定了).toBe(1);
  expect(await prisma.contact.findFirst({ where: { name: "丙" }, select: { wechat: true, remark: true } })).toEqual({ wechat: 撞 ? "微信：wx_old1" : "wx_old1", remark: "新" });
  expect(await 没写(r.批次Id!)).toHaveLength(撞 ? 1 : 0);
  expect((await 撤回一批(r.批次Id!, 我)).留下).toEqual([]);
});
