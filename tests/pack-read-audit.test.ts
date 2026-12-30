/** 统计脚本（解耦验收第 6 条）：经读取口（lib/pack-read）的读不算直接查库 */
import { describe, expect, it } from "vitest";
import { 查库处 } from "../scripts/pack-read-audit.mjs";

const 模型 = ["Customer", "Contact", "Contract", "FollowUp"];

describe("pack-read-audit", () => {
  it("经读取口的四类不计，同一文件里直接查的照计", () => {
    const 正文 = [
      `await 读客户("看板").customer.findMany({});`,
      `await 读联系人号码("看板").contact.count();`,
      `await 读金额("看板").contract.aggregate({});`,
      `await 读沟通原文("看板", 人).followUp.findMany({});`,
      `await prisma.customer.findMany({});`,
      `await db().contract.findMany({});`,
    ].join("\n");
    expect(查库处("a.ts", 正文, 模型).map((x: { 表: string; 行: number }) => [x.表, x.行])).toEqual([["customer", 5], ["contract", 6]]);
  });
});
