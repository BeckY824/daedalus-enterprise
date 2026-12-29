/** T-1457 首页「名称待补」提醒：只数本人名下、不在公海的占位名。名字全是编的 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 数待补名 } from "@/lib/enterprise/name-todo";
import { 提醒话们 } from "@/app/(app)/dashboard/home-todo-text";

let 我 = "", 同事 = "";
const 人 = async (email: string) => (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
const 建 = (name: string, salesOwnerId = 我) => prisma.customer.create({ data: { name, salesOwnerId, phone: "13900000001" } });

beforeEach(async () => {
  await resetDb();
  [我, 同事] = [await 人("a@t"), await 人("b@t")];
});
afterAll(() => prisma.$disconnect());

describe("名称待补提醒", () => {
  it("只数本人名下以「名称待补」开头的；补好、转走、进公海、删掉都不算", async () => {
    const 甲 = await 建("名称待补");
    const 乙 = await 建("名称待补 测试市");
    await 建("编造公司");
    await 建("编造公司（名称待补）");
    await 建("名称待补", 同事);
    expect(await 数待补名(我)).toBe(2);
    expect(await 数待补名(同事)).toBe(1);
    await prisma.customer.update({ where: { id: 甲.id }, data: { name: "编造公司二" } });
    expect(await 数待补名(我)).toBe(1);
    await prisma.customer.update({ where: { id: 乙.id }, data: { salesOwnerId: 同事 } });
    expect(await 数待补名(我)).toBe(0);
    const 丙 = await 建("名称待补");
    await prisma.customerPool.create({ data: { customerId: 丙.id } });
    expect(await 数待补名(我)).toBe(0);
    const 丁 = await 建("名称待补");
    await prisma.customer.delete({ where: { id: 丁.id } });
    expect(await 数待补名(我)).toBe(0);
  });

  it("项目全都已结束的不挂；还没有项目、还有没结束的照挂（回收站里的不算数）", async () => {
    const 项 = (customerId: string, result: string | null, 余: object = {}) =>
      prisma.project.create({ data: { name: "编造项目", customerId, ownerId: 我, creatorId: 我, result, ...余 } });
    const 全结束 = await 建("名称待补 甲");
    await 项(全结束.id, "丢单");
    await 项(全结束.id, "成功交付");
    const 有进行中 = await 建("名称待补 乙");
    await 项(有进行中.id, "丢单");
    await 项(有进行中.id, null);
    await 建("名称待补 丙"); // 没有项目
    const 只剩回收站 = await 建("名称待补 丁");
    await 项(只剩回收站.id, "丢单", { deletedAt: new Date(0) });
    expect(await 数待补名(我)).toBe(3);
  });

  it("摘要条：0 位不出，有就带一段", () => {
    const 底 = { 删除: 0, 划转: 0, 共享: 0, 放弃: 0, 待分配: null, 主题: null, 客户: null, 复核: 0, 超上限: 0 };
    expect(提醒话们({ ...底, 待补: 0 })).toEqual([]);
    expect(提醒话们({ ...底, 待补: 2 })).toEqual(["客户名称待补 2 位"]);
  });
});
