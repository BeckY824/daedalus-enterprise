import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 导出个人资产, 隐去敏感, 隐去标记, 拆敏感词, 误隐去说明 } from "@/lib/enterprise/personal-export";
import { 个人资产白名单, 明确排除的列, 禁用列名片段 } from "@/lib/enterprise/personal-export-whitelist";

const 客户名 = "张衡测试客户";
const 手机 = "13912345678";
let 甲: string;
let 乙: string;

let 还原授权: (() => void) | null = null;
let 还原开关: (() => void) | null = null;
let 导出开关: boolean | undefined = true; // 新增 key：显式 true 才开
beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  还原授权?.();
  还原开关?.();
  导出开关 = true;
  还原开关 = 注入开关读取((k) => (k === "personal-export" ? 导出开关 : undefined));
  还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["personal-export"], 签发时间: "2000-12-01T00:00:00Z" } }));
  await resetDb();
  甲 = (await prisma.user.create({ data: { email: "a", name: "甲", password: "x" } })).id;
  乙 = (await prisma.user.create({ data: { email: "b", name: "乙", password: "x" } })).id;
  const c = await prisma.customer.create({ data: { name: 客户名, phone: 手机, salesOwnerId: 甲 } });
  await prisma.contact.create({ data: { name: "李联系人", phone: "13800001111", wechat: "wx_lilian", customerId: c.id } });
  await prisma.aiConversation.create({
    data: {
      ownerId: 甲,
      title: `问 ${客户名} 的情况`,
      messages: {
        create: [
          { role: "user", text: `${客户名} 电话 ${手机}，李联系人微信 wx_lilian` },
          { role: "assistant", text: "好的，另一个号码 02112345678 和 a@b.com", steps: `[{"c":"${客户名}"}]`, refs: `["${c.id}"]` },
        ],
      },
    },
  });
  await prisma.aiConversation.create({ data: { ownerId: 乙, title: "乙的私密对话", messages: { create: [{ role: "user", text: "乙的内容" }] } } });
});
afterAll(async () => {
  还原授权?.(); 还原开关?.(); await prisma.$disconnect(); });

describe("个人资产导出", () => {
  it("开关：没设 = 关、false = 关、true = 开；关时导出直接拒", async () => {
    for (const v of [undefined, false]) {
      导出开关 = v;
      await expect(导出个人资产(甲)).rejects.toThrow("个人资产导出未开启");
    }
    导出开关 = true;
    await expect(导出个人资产(甲)).resolves.toBeTruthy();
  });

  it("只导出本人的记录", async () => {
    const r = await 导出个人资产(甲);
    expect(r.AI对话).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain("乙的");
    expect((await 导出个人资产(乙)).AI对话[0].消息).toHaveLength(1);
    expect((await 导出个人资产("nobody")).AI对话).toHaveLength(0);
  });
  it("白名单之外的字段不出现", async () => {
    const r = await 导出个人资产(甲);
    const c = r.AI对话[0];
    expect(Object.keys(c).sort()).toEqual([...个人资产白名单.AI对话.列, "消息"].sort());
    expect(Object.keys(c.消息[0]).sort()).toEqual([...个人资产白名单.AI消息.列].sort());
    for (const k of ["ownerId", "projectId", "steps", "refs"]) {
      expect(c).not.toHaveProperty(k);
      expect(c.消息[0]).not.toHaveProperty(k);
    }
  });
  it("守卫：所有字符串都不含客户名、联系人名、手机号、邮箱、微信", async () => {
    const r = await 导出个人资产(甲);
    const 全部: string[] = [];
    (function 走(v: unknown) {
      if (typeof v === "string") 全部.push(v);
      else if (Array.isArray(v)) v.forEach(走);
      else if (v && typeof v === "object") Object.values(v).forEach(走);
    })(r);
    expect(全部.some((s) => s.includes(隐去标记))).toBe(true);
    for (const s of 全部) {
      for (const bad of [客户名, 手机, "李联系人", "13800001111", "wx_lilian", "02112345678", "a@b.com"]) expect(s).not.toContain(bad);
    }
  });
  it("复盘笔记、能力卡暂无表：导出给说明、记录为空", async () => {
    const r = await 导出个人资产(甲);
    expect(r.复盘笔记.记录).toEqual([]);
    expect(r.复盘笔记.状态).toContain("还没有");
    expect(r.能力卡.状态).toContain("6.1");
  });
  it("未开企业版时拒绝", async () => {
    process.env.CRM_ENTERPRISE = "0";
    await expect(导出个人资产(甲)).rejects.toThrow("未开启");
  });
});

describe("白名单守卫", () => {
  it("隐去敏感：长词优先、号码和邮箱兜底", () => {
    expect(隐去敏感("甲公司 13912345678", ["甲公司"])).toBe(`${隐去标记} ${隐去标记}`);
  });
  it("白名单列都真实存在于 schema，且 schema 模型存在", async () => {
    const fs = await import("node:fs");
    const schema = fs.readFileSync("prisma/schema.prisma", "utf8");
    for (const t of Object.values(个人资产白名单)) {
      if (!t.模型) continue;
      const body = schema.split(new RegExp(`^model ${t.模型} \\{`, "m"))[1]?.split(/^\}/m)[0] ?? "";
      expect(body, t.模型).not.toBe("");
      for (const 列 of t.列) expect(body, `${t.模型}.${列}`).toMatch(new RegExp(`^\\s+${列}\\s`, "m"));
    }
  });
  it("白名单列名不含客户 / 联系方式 / 沟通原文类片段，明确排除的列不在白名单", () => {
    for (const t of Object.values(个人资产白名单)) {
      for (const 列 of t.列) for (const 片段 of 禁用列名片段) expect(列.toLowerCase(), `${t.名称}.${列}`).not.toContain(片段);
    }
    for (const e of 明确排除的列) {
      const t = Object.values(个人资产白名单).find((x) => x.模型 === e.表);
      if (t) expect(t.列).not.toContain(e.列);
    }
  });
  it("没有表的两类：模型为 null 且列为空", () => {
    expect(个人资产白名单.复盘笔记.模型).toBeNull();
    expect(个人资产白名单.能力卡.列).toEqual([]);
  });
});

describe("返工：敏感词来源、号码格式、占位词、列范围", () => {
  it("号码格式：+86 / 86 连写、空格、横杠、括号区号都隐去", () => {
    for (const t of ["+8613812345678", "8613812345678", "+86 138 1234 5678", "138 1234 5678", "138-1234-5678", "021-1234-5678", "021 12345678"]) {
      const out = 隐去敏感(`联系 ${t} 谢谢`, []);
      expect(out, t).toBe(`联系 ${隐去标记} 谢谢`);
    }
    // 括号区号：号码段隐去、左括号是原文，不再自己写正则
    expect(隐去敏感("联系 (021)12345678 谢谢", [])).not.toMatch(/12345678/);
  });
  it("第二轮：全角数字 / 全角横线 / 破折号 / 下划线 / 点 / 斜杠 / 全角括号区号的号码都隐去，日期金额不误伤，中文标点原样", () => {
    for (const t of ["１３８１２３４５６７８", "138－1234－5678", "138—1234—5678", "138–1234–5678", "138_1234_5678", "138/1234/5678", "138.1234.5678", "０２１－１２３４５６７８", "021_12345678", "021/12345678"]) {
      expect(隐去敏感(`联系 ${t} 谢谢`, []), t).toBe(`联系 ${隐去标记} 谢谢`);
    }
    expect(隐去敏感("（021）12345678", [])).not.toMatch(/12345678|１２３４５６７８/);
    for (const t of ["2000-12-03", "2000/12/03", "2000-12-03 09:11", "1500000", "13,800,000"]) expect(隐去敏感(`日期 ${t}，完`, []), t).toBe(`日期 ${t}，完`);
    expect(隐去敏感("甲，乙（丙）。", [])).toBe("甲，乙（丙）。");
  });
  it("第二轮：敏感词忽略大小写、全角字母认、只换命中段", () => {
    expect(隐去敏感("微信 zhangsan88 呢", ["ZhangSan88"])).toBe(`微信 ${隐去标记} 呢`);
    expect(隐去敏感("微信 ZHANGSAN88，好", ["zhangsan88"])).toBe(`微信 ${隐去标记}，好`);
    expect(隐去敏感("邮箱 lead@x.com 和 LEAD@X.COM", ["Lead@X.com"])).toBe(`邮箱 ${隐去标记} 和 ${隐去标记}`);
    expect(隐去敏感("来自 ABC公司，（总部）", ["ＡＢＣ公司"])).toBe(`来自 ${隐去标记}，（总部）`);
    expect(隐去敏感("来自 ＡＢＣ公司。", ["abc公司"])).toBe(`来自 ${隐去标记}。`);
  });
  it("拆敏感词：竖线拆段、占位词和短数字剔除", () => {
    expect(拆敏感词("甲公司|乙集团").sort()).toEqual(["乙集团", "甲公司", "甲公司|乙集团"].sort());
    for (const v of ["暂无", "未知", "N/A", "--", "—", "无", " ", null, undefined, "123"]) expect(拆敏感词(v), String(v)).toEqual([]);
  });
  it("补充来源：shortName、Lead、UnassignedContact、Project 的名字都被隐去", async () => {
    const c = await prisma.customer.findFirstOrThrow();
    await prisma.customer.update({ where: { id: c.id }, data: { shortName: "衡测简称" } });
    await prisma.lead.create({ data: { name: "线索甲某人", phone: "13700002222", email: "lead@x.com" } as never });
    await prisma.unassignedContact.create({ data: { id: "uc1", name: "待分某人", phone: "13600003333", fromCustomerName: "来源客户公司" } as never });
    await prisma.project.create({ data: { name: "星河专项项目", customerId: c.id, ownerId: 甲, creatorId: 甲 } as never });
    await prisma.aiConversation.create({
      data: { ownerId: 甲, title: "补充", messages: { create: [{ role: "user", text: "衡测简称 线索甲某人 lead@x.com 待分某人 来源客户公司 星河专项项目 13600003333" }] } },
    });
    const r = await 导出个人资产(甲);
    const all = JSON.stringify(r);
    for (const bad of ["衡测简称", "线索甲某人", "待分某人", "来源客户公司", "星河专项项目", "13600003333", "lead@x.com"]) expect(all, bad).not.toContain(bad);
  });
  it("占位词不会把普通词隐去", async () => {
    await prisma.contact.create({ data: { name: "占位联系人", wechat: "暂无", customerId: (await prisma.customer.findFirstOrThrow()).id } });
    await prisma.aiConversation.create({ data: { ownerId: 甲, title: "占位", messages: { create: [{ role: "user", text: "暂无进展，未知风险" }] } } });
    const m = (await 导出个人资产(甲)).AI对话.flatMap((x) => x.消息).map((x) => x.text as string);
    expect(m).toContain("暂无进展，未知风险");
  });
  it("只洗 title、text：id 类列不动", async () => {
    const r = await 导出个人资产(甲);
    const conv = await prisma.aiConversation.findFirstOrThrow({ where: { ownerId: 甲 }, include: { messages: true } });
    const ids = r.AI对话.flatMap((x) => [x.id, ...x.消息.map((m) => m.id)]);
    expect(ids).toContain(conv.id);
    expect(ids.every((i) => !String(i).includes(隐去标记))).toBe(true);
  });
  it("导出带误隐去说明", async () => {
    expect((await 导出个人资产(甲)).说明).toContain(误隐去说明);
  });
});
