// T-0854 客户页分段计时：过门槛记一行、没过不记、日志里只有步名 / 毫秒 / 编号；计时和日志出错不影响结果
import { afterEach, describe, expect, it } from "vitest";
import { 设客户页计时注入, 页面计步, type 客户页慢步记录 } from "@/lib/biz-core/customer-page-timing";

afterEach(() => 设客户页计时注入());

/** 每看一次钟走 步长 毫秒 */
function 装(步长: number) {
  let t = 0;
  const 行们: 客户页慢步记录[] = [];
  设客户页计时注入({ 计时器: () => (t += 步长), 输出: (x) => 行们.push(x) });
  return 行们;
}

describe("客户页分段计时", () => {
  it("过门槛记一行，只有步名、毫秒、用户编号、客户编号；结果原样返回", async () => {
    const 行们 = 装(600);
    const 结果 = { name: "甲公司", content: "沟通正文" };
    expect(await 页面计步("u1", "c1")("项目区", Promise.resolve(结果))).toBe(结果);
    expect(行们).toEqual([{ 事件: "客户页慢步", 步名: "项目区", 毫秒: 600, userId: "u1", customerId: "c1" }]);
    expect(JSON.stringify(行们)).not.toMatch(/甲公司|沟通正文/);
  });

  it("没过门槛不记；现成值也能包", async () => {
    const 行们 = 装(499);
    expect(await 页面计步("u1", "c1")("号码种类", undefined)).toBeUndefined();
    expect(行们).toEqual([]);
  });

  it("抛错照抛原来那个，仍计时；不像编号的地址参数不进日志", async () => {
    const 行们 = 装(700);
    const 错 = new Error("查不到");
    await expect(页面计步("u1", "张三 13800000000")("客户行", Promise.reject(错))).rejects.toBe(错);
    expect(行们[0].customerId).toBe("");
  });

  it("计时器、输出口出错都不影响结果", async () => {
    设客户页计时注入({ 计时器: () => { throw new Error("钟坏了"); } });
    expect(await 页面计步("u1", "c1")("收藏", 1)).toBe(1);
    let t = 0;
    设客户页计时注入({ 计时器: () => (t += 900), 输出: () => { throw new Error("日志坏了"); } });
    expect(await 页面计步("u1", "c1")("收藏", 2)).toBe(2);
  });
});
