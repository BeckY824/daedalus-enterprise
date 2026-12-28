/** T-1209：纯教练看沟通正文，手写的号码、微信号打码（认号纯函数和打码器这一层；角色和出口在 ent-t1099-name-mask.test.ts） */
import { describe, it, expect } from "vitest";
import { 正文号打码 } from "@/lib/enterprise/talk-mask";
import { 造打码器, 认不出也打, 记写的人 } from "@/lib/enterprise/name-mask";

describe("认正文里的号", () => {
  it.each([
    ["手机", "电话 13900001234，明天回", "电话 139****1234，明天回"],
    ["空格短横", "打 139 0000-1234 找他", "打 139****1234 找他"],
    ["+86", "打 +86 139 0000 1234 找他", "打 139****1234 找他"],
  ])("%s", (_n, 原, 出) => expect(正文号打码(原)).toBe(出));
  it.each([
    ["座机", "座机 021-55550000 转前台", "55550000"],
    ["字母微信号", "微信：zhang_san88 已加", "zhang_san88"],
    ["wxid", "wxid_13900001234 加了", "13900001234"],
    ["数字微信号", "vx 1234567 通过了", "1234567"],
  ])("%s", (_n, 原, 号) => {
    const 出 = 正文号打码(原);
    expect(出).not.toContain(号);
    expect(出.slice(-3)).toBe(原.slice(-3));
  });
  it.each([
    ["座机不带区号", "座机55550000 转前台", "55550000"],
    ["电话不带区号带短横", "电话 5555-0000", "5555-0000"],
    ["固话全角", "固话：５５５５００００", "５５５５００００"],
    ["7 位座机", "座机号码是 5550000", "5550000"],
    ["加微", "加微 liming88", "liming88"],
    ["微信号码", "微信号码 liming88", "liming88"],
  ])("带称呼的 %s", (_n, 原, 号) => expect(正文号打码(原)).not.toContain(号));
  it.each(["电话会议 20261227", "电话 20261227 约的", "来电话 1280000 元的单子", "座机型号 XJ-2000", "加微信聊了报价"])("带称呼也不误打 %s", (s) => expect(正文号打码(s)).toBe(s));
  it.each(["预算金额 128000 元", "订单号 27000000001", "合同号 100200300400", "2015-03-08 到厂，2015-2016 年度", "尺寸 1200*800，型号 XJ-2000-3500-12", "采购 500 台"])("不误打 %s", (s) => expect(正文号打码(s)).toBe(s));
});

describe("打码器：正文键按行上的 ownerId", () => {
  const 原 = "电话 13900001234";
  const 码 = "电话 139****1234";
  const 打 = 造打码器(() => true, false, () => false, "me");
  it("别人写的打，自己写的原样，没带 ownerId 的打", () => {
    const [他, 我, 无] = 打.深([{ ownerId: "x", content: 原, sourceText: 原 }, { ownerId: "me", content: 原, sourceText: 原 }, { excerpt: 原, content: 原 }]);
    expect([他.content, 他.sourceText, 我.content, 我.sourceText, 无.excerpt, 无.content]).toEqual([码, 码, 原, 原, 码, 码]);
  });
  it("AI 读数（每段字都过）：自己写的正文也原样", () => expect(打.深({ ownerId: "me", content: 原 }, null, true).content).toBe(原));
  it("不是纯教练（不给本人编号）：正文不动", () => {
    const 行 = [{ ownerId: "x", content: 原 }];
    expect(造打码器(() => true).深(行)).toBe(行);
  });
});

describe("T-1209 乙：X³、通知", () => {
  const 纯 = 造打码器(() => true, false, () => false, "me");
  const 兼 = 造打码器(() => true);
  it("X³ 搜沟通的行：自己写的原样，别人写的打；写的人不进模型读数", () => {
    const 行 = [记写的人("me", { 内容: "微信：zhang_san88" }), 记写的人("x", { 内容: "微信：zhang_san88" })];
    const 出 = 纯.深(行, null, true);
    expect(出[0].内容).toBe("微信：zhang_san88");
    expect(出[1].内容).not.toContain("zhang_san88");
    expect(JSON.stringify(行)).not.toContain("ownerId");
  });
  it("通知里的微信号：纯教练打，别的角色和以前一样只打手机号", () => {
    const 话 = "微信：zhang_san88，电话 13900001234";
    expect(认不出也打(纯, 话)).not.toMatch(/zhang_san88|13900001234/);
    expect(认不出也打(兼, 话)).toBe("微信：zhang_san88，电话 139****1234");
  });
});
