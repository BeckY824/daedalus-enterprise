/** T-1394 飞书里发来的纯提问不当沟通记：回一句、不进待挑、不写跟进；是沟通的照旧走识别 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { defaultClient as prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 是提问, 提问回话, 两位客户话 } from "@/packs/feishu/lib/feishu-ask-judge";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";

const 原开关 = process.env.CRM_ENTERPRISE, 原地址 = process.env.ENT_PUBLIC_URL;

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.ENT_PUBLIC_URL = "https://crm.example.test";
  await resetDb();
  清回执记录();
  const u = await prisma.user.create({ data: { email: "me@t.local", name: "销售甲", role: "SALES", password: "x", feishuOpenId: "ou_me" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
});
afterAll(async () => {
  if (原开关 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原开关;
  if (原地址 === undefined) delete process.env.ENT_PUBLIC_URL; else process.env.ENT_PUBLIC_URL = 原地址;
  await prisma.$disconnect();
});

let 号 = 0;
async function 建客(name: string, 联系人 = "编某某", 主?: string) {
  const owner = 主 ?? (await prisma.user.findFirstOrThrow({ where: { email: "me@t.local" } })).id;
  await prisma.customer.create({ data: { name, phone: `1390000${String(++号).padStart(4, "0")}`, salesOwnerId: owner, contacts: { create: { name: 联系人 } } } });
}
const 以我问 = async (t: string) => 以谁的身份((await prisma.user.findFirstOrThrow({ where: { email: "me@t.local" } })).id, () => 是提问(t));
async function 发(文: string, 卡们: { kind: string; customerId: string }[] = []) {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "om_1", senderExternalId: "ou_me", status: "pending", rawContent: JSON.stringify({ event: { message: { message_id: "om_1", message_type: "text", content: JSON.stringify({ text: 文 }) } } }) } });
  const 出卡 = vi.fn(async () => ({ 卡们: 卡们.map((c, i) => ({ id: `c${i}`, customerName: "示例", content: "聊了", subject: "回访", ...c })) as never }));
  const 回执发 = vi.fn(async (_o: string, _m: { 正文: string; 链接: string | null }) => {});
  await 处理入站消息(行.id, { 出卡, 回执发, 卡: { 不发卡: true } });
  await new Promise((r) => setTimeout(r, 0));
  return { 行: await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } }), 出卡, 回执发 };
}

describe("是提问", () => {
  it.each(["今天要做什么", "今天我该做啥？", "今天我有什么安排", "我们这个月开票多少？", "这个月我成交多少", "有哪些客户没跟？", "本月回款多少"])("问系统：%s", async (t) => expect(await 以我问(t)).toBe(true));
  it.each(["合同现在怎么样了？", "设备现在怎么样了", "方案现在怎么样了？", "发票现在怎么样了", "安装现在怎么样了？", "机器最近怎么样", "物流现在如何", "今天有什么安排？", "这个月开票多少？", "这个月成交多少？"])("审查列的客户原话，照记：%s", async (t) => {
    const r = await 发(t);
    expect(r.出卡).toHaveBeenCalled();
    expect(r.行.status).toBe("draft");
  });
  it.each(["示例甲最近怎样", "示例甲最近怎么样了", "张示例最近如何"])("对得上客户 / 联系人才算提问：%s", async (t) => {
    const 我 = (await prisma.user.findFirstOrThrow({ where: { email: "me@t.local" } })).id;
    expect(await 以谁的身份(我, () => 是提问(t))).toBe(false);
    await 建客("示例甲", "张示例");
    expect(await 以谁的身份(我, () => 是提问(t))).toBe(true);
  });
  it("发送人看不到的那位：当沟通，不露有没有", async () => {
    await prisma.entMember.updateMany({ data: { bizRole: "sales" } });
    await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
    const 他 = await prisma.user.create({ data: { email: "o@t.local", name: "销售乙", role: "SALES", password: "x" } });
    await 建客("示例乙", "李示例", 他.id);
    const r = await 发("示例乙最近怎样？");
    expect(r.出卡).toHaveBeenCalled();
    expect(r.行.status).toBe("draft");
    expect(r.回执发.mock.calls.map((c) => c[1].正文)).not.toContain(提问回话);
  });
  it.each(["示例最近怎样", "示例怎么样了？", "示例什么情况", "帮我查下示例现在是什么情况"])("只说全称里的一部分也认：%s", async (t) => {
    const 我 = (await prisma.user.findFirstOrThrow({ where: { email: "me@t.local" } })).id;
    await 建客("甲市示例科技有限公司", "张某某");
    expect(await 以谁的身份(我, () => 是提问(t))).toBe(true);
  });
  it("两位的名字或简称都含：也是提问", async () => {
    const 我 = (await prisma.user.findFirstOrThrow({ where: { email: "me@t.local" } })).id;
    await 建客("甲市示例科技有限公司", "张某某");
    await 建客("乙市测试有限公司", "李某某");
    await prisma.customer.updateMany({ where: { name: "乙市测试有限公司" }, data: { shortName: "乙示例" } });
    expect(await 以谁的身份(我, () => 是提问("示例最近怎样"))).toBe(true);
  });
  it("部分名字只对得上看不到的客户：当沟通", async () => {
    await prisma.entMember.updateMany({ data: { bizRole: "sales" } });
    await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
    const 他 = await prisma.user.create({ data: { email: "o@t.local", name: "销售乙", role: "SALES", password: "x" } });
    await 建客("甲市示例科技有限公司", "李某某", 他.id);
    const r = await 发("示例最近怎样？");
    expect(r.出卡).toHaveBeenCalled();
    expect(r.行.status).toBe("draft");
    expect(r.回执发.mock.calls.map((c) => c[1].正文)).not.toContain(提问回话);
  });
  it.each(["设备现在怎么样了？", "公司最近怎么样？", "客户最近怎样", "项目现在什么情况", "机器怎么样了", "厂最近如何", "集团现在怎样", "科技有限公司最近怎样", "这个设备现在怎么样了"])("全是通用词，照记：%s", async (t) => {
    await 建客("甲市示例设备科技集团机器厂项目客户有限公司");
    expect(await 以我问(t)).toBe(false);
  });
  it.each(["示例最近怎样", "示例设备最近怎样", "示例设备科技现在什么情况"])("带专有字照旧认：%s", async (t) => {
    await 建客("示例设备科技有限公司");
    expect(await 以我问(t)).toBe(true);
  });
  it("整名 / 简称 / 联系人整名就是通用词：照旧认", async () => {
    await 建客("科技集团", "项目");
    expect(await 以我问("科技集团最近怎样")).toBe(true);
    expect(await 以我问("项目最近怎样")).toBe(true);
  });
  it.each(["示最近怎样", "示例最近怎样，今天去拜访了，对方要报价", "示例什么情况，今天聊过了"])("只剩一个字、或带了实际内容，照记：%s", async (t) => {
    await 建客("甲市示例科技有限公司", "张某某");
    const r = await 发(t);
    expect(r.出卡).toHaveBeenCalled();
    expect(r.行.status).toBe("draft");
  });
  it.each(["能不能便宜点？", "什么时候发货？", "价格最近怎么样？", "你们最近怎么样", "回款多少？", "价格表在哪里？"])("像客户原话，照记：%s", async (t) => expect(await 以我问(t)).toBe(false));
  it.each(["客户问我们价格多少，我回了", "上午见了示例甲，最近怎样？", "打了电话，他要不要样品？", "跟示例甲聊了下最近怎么样", "示例甲要报价", "问题已解决。下次再看？"])("说了做了什么，照记：%s", async (t) => expect(await 以我问(t)).toBe(false));
});

describe("飞书里发提问", () => {
  it("纯提问：不识别、不进待挑、不写跟进，回一句带链接", async () => {
    await 建客("示例甲", "张示例");
    const r = await 发("示例甲最近怎样？");
    expect(r.出卡).not.toHaveBeenCalled();
    expect(r.行.status).toBe("discarded");
    expect(await prisma.followUp.count()).toBe(0);
    expect(r.回执发.mock.calls[0]?.[1]).toMatchObject({ 正文: 提问回话, 链接: "https://crm.example.test/dashboard" });
  });

  it("说了做了什么：照旧走识别", async () => {
    const r = await 发("客户问我们价格多少，我回了");
    expect(r.出卡).toHaveBeenCalled();
    expect(r.行.status).toBe("draft");
  });

  it("说到两位客户：不记，请分开发", async () => {
    const r = await 发("见了示例甲和示例乙", [{ kind: "add_followup", customerId: "c_a" }, { kind: "add_plan", customerId: "c_b" }]);
    expect(r.行.status).toBe("discarded");
    expect(await prisma.followUp.count()).toBe(0);
    expect(r.回执发.mock.calls[0]?.[1]).toMatchObject({ 正文: 两位客户话 });
  });

  it("半截名字对上两位：列出是哪两位，说清只记一位怎么发", async () => {
    await 建客("示例半截名科技甲");
    await 建客("示例半截名科技乙");
    const 们 = await prisma.customer.findMany({ select: { id: true } });
    const r = await 发("示例半截名要报价", 们.map((x) => ({ kind: "add_followup", customerId: x.id })));
    expect(r.行.status).toBe("discarded");
    const 话 = r.回执发.mock.calls[0]?.[1].正文;
    expect(话).toContain("「示例半截名科技甲」");
    expect(话).toContain("「示例半截名科技乙」");
    expect(话).toContain("请写全客户名");
  });

  it("其中一位不在自己看得到的范围：不列名字", async () => {
    await prisma.entMember.updateMany({ data: { bizRole: "sales" } });
    await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
    const 他 = await prisma.user.create({ data: { email: "o2@t.local", name: "销售乙", role: "SALES", password: "x" } });
    await 建客("示例半截名科技甲");
    await 建客("示例半截名科技乙", "编某某", 他.id);
    const 们 = await prisma.customer.findMany({ select: { id: true } });
    const r = await 发("示例半截名要报价", 们.map((x) => ({ kind: "add_followup", customerId: x.id })));
    expect(r.回执发.mock.calls[0]?.[1]).toMatchObject({ 正文: 两位客户话 });
  });

  it("两个名字是同一位：照记", async () => {
    const r = await 发("见了示例甲，示例甲公司要报价", [{ kind: "add_followup", customerId: "c_a" }, { kind: "add_plan", customerId: "c_a" }]);
    expect(r.行.status).toBe("draft");
  });
});
