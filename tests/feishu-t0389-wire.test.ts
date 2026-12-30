import { describe, it, expect } from "vitest";
import { 断线重试一次 } from "@/lib/agent/ai-retry";
import { 给人看的原因 } from "@/packs/feishu/lib/feishu-receipt-text";

describe("回执原因过滤", () => {
  it("customerId 这类驼峰字段名换通用话，含 -id 结尾的英文名不误伤", () => {
    expect(给人看的原因("字段 customerId 缺失")).toBe("按系统规则这次不能写入");
    expect(给人看的原因("客户 Mary-id 已存在，请换一个")).toBe("客户 Mary-id 已存在，请换一个");
  });
  it("整句没有汉字的报错换通用话", () => {
    expect(给人看的原因("fetch failed")).toBe("按系统规则这次不能写入");
  });
});

describe("断线重试总时限", () => {
  const 断 = () => Object.assign(new Error("fetch failed"), {});
  it("第一次就耗光总限：不再重跑", async () => {
    let t = 0;
    let n = 0;
    await expect(断线重试一次(async () => { n++; t += 200_000; throw 断(); }, { 总限毫秒: 100_000, 钟: () => t })).rejects.toThrow("fetch failed");
    expect(n).toBe(1);
  });
  it("时间够：重跑一次成功", async () => {
    let n = 0;
    const r = await 断线重试一次(async () => { if (++n === 1) throw 断(); return "ok"; }, { 钟: () => 0 });
    expect([r, n]).toEqual(["ok", 2]);
  });
});
