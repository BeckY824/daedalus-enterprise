import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 导出个人资产, 隐去敏感, 隐去标记 } from "@/lib/enterprise/personal-export";
import { 个人资产白名单, 明确排除的列, 禁用列名片段 } from "@/lib/enterprise/personal-export-whitelist";

const 客户名 = "张衡测试客户";
const 手机 = "13912345678";
let 甲: string;
let 乙: string;

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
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
afterAll(async () => { await prisma.$disconnect(); });

describe("个人资产导出", () => {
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
