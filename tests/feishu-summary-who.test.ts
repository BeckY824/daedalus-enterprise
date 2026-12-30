/** T-0524 追加：先认清我方与客方。固定输入、模型替身，不读真实今天 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 谁是谁说明, 总结提示 } from "@/packs/feishu/lib/feishu-summary";
import { 推我方昵称, 推我方昵称含两人, 按昵称定客户 } from "@/packs/feishu/lib/feishu-who";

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

describe("两人聊天学我方昵称（读已写入的入站行；只给总结与上次选的用，不给直写）", () => {
  let seq = 0;
  let 用户id = "";
  const 落 = async (客id: string, 条: { 谁: string }[], 选: { 人点?: boolean; 删?: boolean } = {}) => {
    seq++;
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "x", status: "已完成", customerId: 客id, ownerId: 用户id, ...(选.删 ? { deletedAt: new Date(0) } : {}) } as never });
    return prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${seq}`, senderExternalId: "ou_x", rawContent: "{}", status: "confirmed", followUpId: f.id, customerId: 客id, draftJson: JSON.stringify({ ...(选.人点 === false ? {} : { 原因: "人点选了这位" }), 卡片态: { 附: [], 条: 条.map((t) => ({ ...t, 时间: "", 类: "文字", 文: "x" })) } }) } });
  };
  let 客id = "";
  beforeEach(async () => {
    await resetDb();
    const u = await prisma.user.create({ data: { email: "m", name: "雷鸣", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_x" } });
    用户id = u.id;
    客id = (await prisma.customer.create({ data: { name: "阿杰", phone: "13800000001", salesOwnerId: u.id } as never })).id;
  });
  afterAll(() => prisma.$disconnect());
  it("人点写入一次两人聊天后：对方之外的那位记为我方昵称（含两人那支）", async () => {
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }, { 谁: "阿杰" }]);
    expect([...(await 推我方昵称含两人("ou_x"))]).toEqual(["小鱼儿"]);
  });
  it("直写用的旧规则不学两人聊天", async () => {
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }]);
    expect((await 推我方昵称("ou_x")).size).toBe(0);
  });
  it("群聊（三位说话人）不学", async () => {
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }, { 谁: "老周" }]);
    expect((await 推我方昵称含两人("ou_x")).size).toBe(0);
  });
  it("两人都对不上客户名：认不准不学", async () => {
    await 落(客id, [{ 谁: "甲" }, { 谁: "乙" }]);
    expect((await 推我方昵称含两人("ou_x")).size).toBe(0);
  });
  it("已删跟进的行不学", async () => {
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }], { 删: true });
    expect((await 推我方昵称含两人("ou_x")).size).toBe(0);
  });
  it("不是人点写入的行（直写自动写的）不学", async () => {
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }], { 人点: false });
    expect((await 推我方昵称含两人("ou_x")).size).toBe(0);
  });
  it("表情昵称 + 两位的群聊不学", async () => {
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }, { 谁: "😀" }]);
    expect((await 推我方昵称含两人("ou_x")).size).toBe(0);
  });
  it("学错也不许直写：我方昵称甲恰是他客户的联系人名，第二条与另一位乙的聊天按昵称定客户不定唯一", async () => {
    const 他 = await prisma.customer.create({ data: { name: "他家公司", phone: "13800000002", salesOwnerId: 用户id } as never });
    await prisma.contact.create({ data: { customerId: 他.id, name: "小鱼儿", phone: "13900000001" } as never });
    await 落(客id, [{ 谁: "阿杰" }, { 谁: "小鱼儿" }]);
    const r = await 按昵称定客户({ 条: [{ 谁: "小鱼儿", 时: "", 文: "x" }, { 谁: "阿杰", 时: "", 文: "y" }] as never, 我: { id: 用户id, name: "雷鸣" }, 发送人号: "ou_x" });
    expect(r.种).not.toBe("唯一");
  });
});
