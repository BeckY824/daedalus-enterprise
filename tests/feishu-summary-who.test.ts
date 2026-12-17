/** T-0524 追加：先认清我方与客方。固定输入、模型替身，不读真实今天 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 谁是谁说明, 总结提示 } from "@/lib/enterprise/feishu-summary";
import { 推我方昵称 } from "@/lib/enterprise/feishu-who";

const 两人 = "阿杰：你们六座多少钱\n小鱼儿：9.8 万含安装";
const 群 = "阿杰：你们六座多少钱\n小鱼儿：9.8 万含安装\n老周：我也要一台";

describe("谁是谁说明（昵称和系统姓名无关）", () => {
  it("两人聊天、姓名对不上、没有别的线索：写「谁是我方不确定」，不猜", () => {
    const t = 谁是谁说明(两人, { 姓名: "雷鸣" });
    expect(t).toContain("谁是我方不确定");
    expect(t).not.toContain("是我方（发送人本人）");
  });
  it("已认出客户的名字等于其中一位昵称：那位是客户、另一位是我方", () => {
    const t = 谁是谁说明(两人, { 姓名: "雷鸣", 客方名们: ["阿杰"] });
    expect(t).toContain("「小鱼儿」是我方");
    expect(t).toContain("另一位「阿杰」是客户");
  });
  it("已学到的我方昵称：第二次用就认得", () => {
    expect(谁是谁说明(两人, { 姓名: "雷鸣", 昵称们: ["小鱼儿"] })).toContain("「小鱼儿」是我方");
  });
  it("群聊不靠客户名猜我方", () => {
    const t = 谁是谁说明(群, { 姓名: "雷鸣", 客方名们: ["阿杰"] });
    expect(t).not.toContain("是我方（发送人本人）");
    expect(t).toContain("多人聊天");
  });
  it("提示里带上「别家的话不混」与「表态不算答应」", () => {
    const p = 总结提示(两人, { 姓名: "雷鸣", 客方名们: ["阿杰"] });
    expect(p).toContain("分开写，不混");
    expect(p).toContain("不算答应");
  });
});

describe("两人聊天学我方昵称（读已写入的入站行）", () => {
  let seq = 0;
  const 落 = (客id: string, 条: { 谁: string }[]) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${++seq}`, senderExternalId: "ou_x", rawContent: "{}", status: "confirmed", followUpId: `f${seq}`, customerId: 客id, draftJson: JSON.stringify({ 卡片态: { 附: [], 条: 条.map((t) => ({ ...t, 时间: "", 类: "文字", 文: "x" })) } }) } });
  let 客id = "";
  beforeEach(async () => {
    await resetDb();
    const u = await prisma.user.create({ data: { email: "m", name: "雷鸣", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_x" } });
    客id = (await prisma.customer.create({ data: { name: "阿杰", phone: "13800000001", salesOwnerId: u.id } as never })).id;
  });
  afterAll(() => prisma.$disconnect());
  it("一次两人聊天写入后：对方之外的那位记为我方昵称", async () => {
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }, { 谁: "阿杰" }]);
    expect([...(await 推我方昵称("ou_x"))]).toEqual(["小鱼儿"]);
  });
  it("群聊（三位说话人）不学", async () => {
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }, { 谁: "老周" }]);
    expect((await 推我方昵称("ou_x")).size).toBe(0);
  });
  it("两人都对不上客户名：认不准不学", async () => {
    await 落(客id, [{ 谁: "甲" }, { 谁: "乙" }]);
    expect((await 推我方昵称("ou_x")).size).toBe(0);
  });
});
