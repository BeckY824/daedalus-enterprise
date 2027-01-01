/** 事务里读（T-1808）：同一笔事务、回滚、没装、没声明；统计脚本只认写全的一整句。数据全是编造的。 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultClient } from "@/lib/prisma";
import { 事务里读 } from "@/lib/pack-read";
import { 包要看 } from "@/packs/needs";
import { resetDb } from "./reset";
// @ts-expect-error 统计脚本没有类型
import { 查库处 } from "../scripts/pack-read-audit.mjs";

const 人 = "tx_a";
beforeEach(async () => {
  await resetDb();
  await defaultClient.user.create({ data: { id: 人, name: "原名", email: "tx_a@t", password: "x", title: "" } });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => defaultClient.$disconnect());

describe("事务里读", () => {
  it("事务里刚改过的读得到改后的；回滚后和改前一样", async () => {
    let 事务里 = "";
    await expect(defaultClient.$transaction(async (tx) => {
      await tx.user.update({ where: { id: 人 }, data: { name: "新名" } });
      事务里 = (await 事务里读("财务", "人员", tx).user.findUniqueOrThrow({ where: { id: 人 } })).name;
      throw new Error("退");
    })).rejects.toThrow("退");
    expect(事务里).toBe("新名");
    expect((await 事务里读("财务", "人员", defaultClient).user.findUniqueOrThrow({ where: { id: 人 } })).name).toBe("原名");
  });
  it("原样还回传进来的库，只给了一张表的也收", () => {
    const 库 = { user: defaultClient.user };
    expect(事务里读("财务", "人员", 库)).toBe(库);
  });
  it("没装财务：当场拒", () => {
    vi.stubEnv("CRM_PACKS_OFF", "财务");
    expect(() => 事务里读("财务", "项目", defaultClient)).toThrow("财务包没装，不能读项目");
  });
  it("没声明的类：当场拒，报哪一类", () => {
    const 原 = 包要看.财务;
    包要看.财务 = ["人员"];
    try {
      expect(() => 事务里读("财务", "附件", defaultClient)).toThrow("财务包没声明要看附件");
    } finally {
      包要看.财务 = 原;
    }
  });
});

describe("统计脚本", () => {
  const 数 = (句: string, 引 = "@/lib/pack-read") => 查库处("a.ts", `import { 事务里读 } from "${引}";\nasync function f(tx) { ${句} }`, ["Project", "User", "Setting"], "财务").length;
  it("写全的一整句不算直查", () => expect(数('await 事务里读("财务", "项目", tx).project.findFirst({});')).toBe(0));
  it.each([
    ["别的包名", '事务里读("看板", "项目", tx).project.findFirst({});'],
    ["类和表对不上", '事务里读("财务", "项目", tx).user.findFirst({});'],
    ["四类以外的类", '事务里读("财务", "金额", tx).project.findFirst({});'],
    ["类是变量", '事务里读("财务", 类, tx).project.findFirst({});'],
    ["少传库", '事务里读("财务", "项目").project.findFirst({});'],
    ["写法", '事务里读("财务", "项目", tx).project.update({});'],
    ["名单外的表", '事务里读("财务", "项目", tx).setting.findFirst({});'],
    ["照旧直查", "tx.project.findFirst({});"],
  ])("%s：照旧数成直查", (_, 句) => expect(数(句)).toBe(1));
  it("不是从读取口引来的同名函数：照旧数成直查", () => expect(数('事务里读("财务", "项目", tx).project.findFirst({});', "./x")).toBe(1));
});
