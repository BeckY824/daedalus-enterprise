/** 统计脚本（解耦验收第 6 条）：经读取口（lib/pack-read）的读不算直接查库 */
import { describe, expect, it } from "vitest";
import { 查库处 } from "../scripts/pack-read-audit.mjs";

const 模型 = ["Customer", "Contact", "Contract", "FollowUp"];

describe("pack-read-audit", () => {
  it("经读取口的四类不计，同一文件里直接查的照计", () => {
    const 正文 = [
      `import { 读客户, 读联系人号码, 读金额, 读沟通原文 } from "@/lib/pack-read";`,
      `await 读客户("看板").customer.findMany({});`,
      `await 读联系人号码("看板").contact.count();`,
      `await 读金额("看板").contract.aggregate({});`,
      `await 读沟通原文("看板", 人).followUp.findMany({});`,
      `await prisma.customer.findMany({});`,
      `await db().contract.findMany({});`,
    ].join("\n");
    expect(查库处("a.ts", 正文, 模型, "看板").map((x: { 表: string; 行: number }) => [x.表, x.行])).toEqual([["customer", 6], ["contract", 7]]);
  });

  it.each([
    ["表存变量", `const t = prisma.customer; t.findMany();`],
    ["解构", `const { customer } = prisma;`],
    ["解构改名", `const { customer: c } = 包库("看板");`],
    ["事务参数解构", `prisma.$transaction(({ customer }) => customer.findMany());`],
    ["事务参数换名再存表", `prisma.$transaction(async (t) => { const c = t.customer; });`],
    ["方括号字面量", `prisma["customer"].findMany();`],
    ["方括号变量", `prisma[k].findMany();`],
    ["非空断言", `prisma.customer!.findMany();`],
    ["方法用方括号", `prisma.customer["findMany"]();`],
    ["方法当参数传", `跑(prisma.customer.findMany);`],
    ["类型断言后取表", `跑((prisma as any).customer);`],
    ["updateManyAndReturn", `prisma.customer.updateManyAndReturn({});`],
    ["自己写的同名读取口", `function 读客户(_: string) { return prisma; } 读客户("看板").customer.findMany();`],
    ["借别的包的声明", `import { 读客户 } from "@/lib/pack-read"; 读客户("渠道").customer.findMany();`],
  ])("绕法照记一处：%s", (_, 正文) => {
    expect(查库处("a.ts", 正文, 模型, "看板")).toHaveLength(1);
  });

  it("行对象上同名的字段不算查库", () => {
    expect(查库处("a.ts", `行.customer.name; const { contact } = 行; 行.customer!["name"]; 行[k];`, 模型, "看板")).toEqual([]);
  });

  it.each([
    ["写“金额”类的合同读", "金额", "entProjectContract"],
    ["读 entMember", "人员", "entMember"],
    ["读 projectMember", "项目", "projectMember"],
  ])("事务里读一整句不计：%s", (_, 类名, 表) => {
    const 正文 = `import { 事务里读 } from "@/lib/pack-read"; 事务里读("看板", "${类名}", tx).${表}.findMany({});`;
    expect(查库处("a.ts", 正文, ["EntProjectContract", "EntMember", "ProjectMember"], "看板")).toEqual([]);
  });

  it.each([
    ["项目", "entProjectContract"],
    ["金额", "entMember"],
    ["人员", "projectMember"],
    ["金额", "contract"],
  ])("事务里读类和表对不上照记一处：%s 读 %s", (类名, 表) => {
    const 正文 = `import { 事务里读 } from "@/lib/pack-read"; 事务里读("看板", "${类名}", tx).${表}.findMany({});`;
    expect(查库处("a.ts", 正文, ["EntProjectContract", "EntMember", "ProjectMember", "Contract"], "看板")).toHaveLength(1);
  });
});
