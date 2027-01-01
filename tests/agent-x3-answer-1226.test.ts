/** X³ 回答三处：find_person 的客户给链接、按回款日期问没到账的固定话、回答里不写内部编号。素材全编造，不涉日期 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { resetDb } from "./reset";
import { listCustomers } from "@/lib/agent/list-customers";
import { 找实体 } from "@/lib/ai-entity-link";
import { 去内部编号, 去编号流 } from "@/lib/agent/strip-ids";

const 模型 = vi.hoisted(() => ({ 调用: [] as { name: string; args: unknown }[], 答: "" }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    const next = 模型.调用.shift();
    return { text: "", toolCalls: next ? [{ id: "c1", function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { for (const ch of 模型.答) token(ch); return 模型.答; },
}));
vi.mock("@/lib/project-core/finance-board/switch", async (原) => ({ ...(await 原<object>()), 财务板块开着: () => true }));

const 甲 = "c000000000000000000000001", 乙 = "c000000000000000000000002";

describe("find_person 的结果给客户链接", () => {
  const data = {
    找到: 6,
    结果: [
      { 表: "客户", 条数: 3, 记录: [
        { id: 甲, 姓名: "张三（同名第 1 位）", 跟进状态: "意向较高", 负责人: "销售甲" },
        { id: 乙, 姓名: "张三（同名第 2 位）", 跟进状态: "意向较高", 负责人: "公海" },
        { id: "c-other-line", 姓名: "张三丰", 归属: "公海" },
      ] },
      { 表: "线索", 条数: 1, 记录: [{ 线索: "张三公司", 联系人: "张三" }] },
      { 表: "联系人", 条数: 1, 记录: [{ 姓名: "张三", 客户id: "c-contact" }] },
      { 表: "团队成员", 条数: 1, 记录: [{ 姓名: "张三" }] },
    ],
  };
  it("只收客户那组里看得全的行；别线公海只给名的、线索、联系人不收", () => {
    expect(listCustomers(data).map((c) => [c.id, c.name, c.owner])).toEqual([[甲, "张三（同名第 1 位）", "销售甲"], [乙, "张三（同名第 2 位）", undefined]]);
  });
  it("同名两位的链接各指各的", () => {
    const 段 = 找实体("有两位：张三（同名第 1 位）和张三（同名第 2 位）。", listCustomers(data));
    expect(段.map((s) => s.id)).toEqual([甲, 乙]);
  });
});

describe("回答里不写内部编号", () => {
  it.each([
    [`第 1 位（id ${甲}）是销售甲的`, "第 1 位是销售甲的"],
    [`第 1 位（ID：\`${甲}\`）。`, "第 1 位。"],
    [`两位（id ${甲}、id ${乙}）`, "两位"],
    [`客户 id: ${甲}，负责人甲`, "，负责人甲"],
    ["第 2 位（id c0000000…）在公海", "第 2 位在公海"],
    [`编号是 ${甲}`, ""],
    [`客户/${甲}`, "客户"],
    [`两个：${甲}/${乙}。`, "两个：。"],
    [`（${甲}/${乙}）在公海`, "在公海"],
    [`张三（销售甲负责，编号 ${甲}）`, "张三（销售甲负责）"],
    [`沟通记录编号：${甲}`, "沟通记录"],
  ])("摘掉：%s", (原, 出) => expect(去内部编号(原)).toBe(出));
  it.each([
    "客户编号 NO.00012（沟通记录 FUL20000101000001）",
    `[打开](/customers/${甲}?project=${乙})`,
    `https://example.com/p?id=${甲}`,
    "compare customer contract123，微信号 c12345678",
    "（id 见详情页）",
    "微信ID：chenwei2023，电话在档案里",
    "微信 ID: candy88520",
    "旺旺ID：cnsteel2020。",
    "Skype ID: carlos1985",
    "Facebook ID 是 cathy20201",
    "WhatsApp id：c8613800",
    "Paid c1234567 ok",
    `Paid ${甲.slice(0, 9)}…`,
    "内部编号 cq2024001",
    "项目ID：cp20240001",
    `https://a.example/客户?id=${甲}`,
    `/customers?q=张三&id=${甲}`,
    `链接：/customers/${甲}`,
    `见 https://a.example/客户/${甲}`,
  ])("不动：%s", (原) => expect(去内部编号(原)).toBe(原));
  it("流式：怎么切块，推出去的拼起来都和整段摘的一样，中途不露编号", () => {
    const 原 = `第 1 位（id ${甲}）和客户 id ${乙}，看 [这里](/customers/${甲})。NO.00012`;
    for (const 步 of [1, 3, 7, 11, 40]) {
      let 出 = "";
      const 流 = 去编号流((t) => { 出 += t; expect(出.replace(`/customers/${甲}`, "")).not.toMatch(/c0000/); });
      for (let i = 0; i < 原.length; i += 步) 流.推入(原.slice(i, i + 步));
      流.收尾();
      expect(出, `步 ${步}`).toBe(去内部编号(原));
    }
  });
});

/** 固定种子的随机切法 */
const 随机 = (种: number) => () => (种 = (种 * 48271) % 2147483647) / 2147483647;
const 推一遍 = (原: string, 步: () => number) => {
  const 块: string[] = [];
  const 流 = 去编号流((t) => 块.push(t));
  for (let i = 0; i < 原.length; ) { const n = 步(); 流.推入(原.slice(i, i + n)); i += n; }
  const 收尾前 = 块.join("");
  流.收尾();
  return { 收尾前, 全: 块.join("") };
};

describe("流式扣字", () => {
  const 丙 = "c000000000000000000000003", 丁 = "c000000000000000000000004";
  it.each([
    [`三位（${甲}、${乙}、${丙}）都在公海，请看。`, "三位都在公海，请看。"],
    [`四位（${甲}、${乙}、${丙}、${丁}）都在公海，请看。`, "四位都在公海，请看。"],
    [`四位（id：${甲}、id：${乙}、id：${丙}、id：${丁}）都在公海，请看。`, "四位都在公海，请看。"],
  ])("逐字推不吞正文：%s", (原, 出) => expect(推一遍(原, () => 1).全).toBe(出));
  it("任意切法：流出来拼起来就是整段过一遍的", () => {
    const 片 = [甲, 乙, "c0000000…", "c12345678", "id", "ID：", "客户", "编号", "沟通记录", "微信", "Paid ", "case ", "（", "(", "）", ")", "、", "，", "/", " ", "\n", "`", "…", "...", ".", "@", "x", "是", "https://a.example/", "/customers/", "张三", "。"];
    const 抽 = 随机(7);
    for (let 轮 = 0; 轮 < 1500; 轮++) {
      const 原 = Array.from({ length: 1 + Math.floor(抽() * 12) }, () => 片[Math.floor(抽() * 片.length)]).join("");
      expect(推一遍(原, () => 1 + Math.floor(抽() * 9)).全, `轮 ${轮}：${JSON.stringify(原)}`).toBe(去内部编号(原));
      expect(推一遍(原, () => 1).全, `轮 ${轮} 逐字：${JSON.stringify(原)}`).toBe(去内部编号(原));
    }
  });
  it("英文长句边写边出，不攒到最后", () => {
    const 原 = "This is an English draft email to the customer about delivery terms. ".repeat(20);
    expect(原.length - 推一遍(原, () => 3).收尾前.length).toBeLessThan(20);
  });
});

describe("同一结果里别人也叫这个名字，这位不给链接", () => {
  const 查 = (别的: object) => listCustomers({ 结果: [{ 表: "客户", 记录: [{ id: 甲, 姓名: "陈小宝", 跟进状态: "意向较高", 负责人: "销售甲" }] }, 别的] });
  it.each([
    ["线索名包含", { 表: "线索", 记录: [{ 线索: "陈小宝公司", 联系人: null }] }],
    ["别家的同名联系人", { 表: "联系人", 记录: [{ 姓名: "陈小宝", 客户id: 乙 }] }],
    ["同名同事", { 表: "团队成员", 记录: [{ 姓名: "陈小宝" }] }],
    ["渠道名包含", { 表: "渠道", 记录: [{ 名称: "陈小宝商行" }] }],
    ["别线公海只给名", { 表: "客户", 记录: [{ id: 乙, 姓名: "陈小宝贸易", 归属: "公海" }] }],
  ])("%s", (_名, 别的) => expect(查(别的)).toEqual([]));
  it.each([
    ["自己的同名联系人", { 表: "联系人", 记录: [{ 姓名: "陈小宝", 客户id: 甲 }] }],
    ["转成这位的线索", { 表: "线索", 记录: [{ 线索: "陈小宝", 联系人: "陈小宝", 客户id: 甲 }] }],
  ])("%s 是同一位，照给", (_名, 别的) => expect(查(别的).map((c) => c.id)).toEqual([甲]));
  it("自己的联系人之外还有别家的同名联系人，仍不给", () => {
    expect(查({ 表: "联系人", 记录: [{ 姓名: "陈小宝", 客户id: 甲 }, { 姓名: "陈小宝", 客户id: 乙 }] })).toEqual([]);
  });
  it("名字不相干的照给；联系人的「属于」是客户名，不算", () => {
    expect(查({ 表: "联系人", 记录: [{ 姓名: "王五", 属于: "陈小宝" }] }).map((c) => c.id)).toEqual([甲]);
  });
});

describe("整轮", () => {
  beforeAll(async () => {
    process.env.CRM_ENTERPRISE = "1";
    await resetDb();
    await prisma.user.create({ data: { id: "x3-u", email: "x3@example.invalid", name: "测试员", password: "x", role: "ADMIN" } });
    await prisma.entMember.create({ data: { userId: "x3-u", bizRole: "director" } });
  });
  afterAll(async () => { await prisma.$disconnect(); });
  const 问 = async (question: string) => {
    const { runAgent } = await import("@/lib/agent/run");
    let 流出 = "";
    const r = await runAgent({ question, user: { id: "x3-u", name: "测试员" }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { onToken: (t) => { 流出 += t; } });
    return { ...r, 流出 };
  };
  it("按回款日期问、没到账：固定话带口径", async () => {
    模型.调用 = [{ name: "query_records", args: { 表: "项目回款", 条件: [{ 字段: "回款日期", 运算: "不早于", 值: "2000-01-01" }] } }];
    模型.答 = "没有。";
    const r = await 问("那段时间回款多少");
    expect(r.text).toContain("这段时间没有到账；退款算在原来到账的那天，不算在退款那天");
    expect(r.text).toContain("无权访问");
    expect(r.流出).toBe(r.text);
  });
  it("还带了金额条件、没查到：说没有符合条件的到账", async () => {
    模型.调用 = [{ name: "query_records", args: { 表: "项目回款", 条件: [{ 字段: "回款日期", 运算: "不早于", 值: "2000-01-01" }, { 字段: "回款金额", 运算: "大于", 值: 5000 }] } }];
    模型.答 = "没有。";
    const r = await 问("那段时间大额回款有哪些");
    expect(r.text).toContain("这段时间没有符合条件的到账；退款算在原来到账的那天，不算在退款那天");
    expect(r.text).not.toContain("这段时间没有到账");
  });
  it("直接问同名两位：有涉及客户、各指各的；回答里的编号流和存下来的都没有", async () => {
    for (const id of [甲, 乙]) await prisma.customer.create({ data: { id, name: "编造同名人", phone: "", salesOwnerId: "x3-u" } });
    模型.调用 = [{ name: "find_person", args: { name: "编造同名人" } }];
    模型.答 = `两位：编造同名人（同名第 1 位）（id ${甲}）、编造同名人（同名第 2 位）（id ${乙}）。`;
    const r = await 问("编造同名人");
    expect(r.text).toBe("两位：编造同名人（同名第 1 位）、编造同名人（同名第 2 位）。");
    expect(r.流出).toBe(r.text);
    expect(找实体(r.text, r.customers).map((s) => s.id).sort()).toEqual([甲, 乙]);
  });
});
