/** AI 断线重试：只认网络 / 中断类，整次重跑 1 次；业务错误、人点停不重试。不连网、不读时钟。 */
import { describe, it, expect } from "vitest";
import { 断线重试一次, 是断线类错误 } from "@/lib/agent/ai-retry";

const 超时 = () => Object.assign(new Error("AI 响应超时，请稍后重试"), { name: "TimeoutError" });

describe("是断线类错误", () => {
  it("网络 / 超时 / 中断 = 是", () => {
    expect(是断线类错误(new Error("连不上 AI 服务，检查一下网络再试"))).toBe(true);
    expect(是断线类错误(new Error("回答还没开始就断了（网络不稳），再问一次试试"))).toBe(true);
    expect(是断线类错误(超时())).toBe(true);
    expect(是断线类错误(Object.assign(new Error("x"), { code: "ECONNRESET" }))).toBe(true);
    expect(是断线类错误(new Error("fetch failed"))).toBe(true);
  });
  it("业务错误 / 人点停 / 不是 Error = 否", () => {
    expect(是断线类错误(new Error("AI 回答被长度限制截断"))).toBe(false);
    expect(是断线类错误(new Error("点数不足"))).toBe(false);
    expect(是断线类错误(new Error("AI 服务回来的东西看不懂（可能网络被拦了）"))).toBe(false);
    expect(是断线类错误(Object.assign(new Error("stop"), { name: "AbortError" }))).toBe(false);
    expect(是断线类错误("连不上 AI 服务")).toBe(false);
  });
});

describe("断线重试一次", () => {
  it("第一次断线、第二次成功 → 跑 2 次拿到结果", async () => {
    let n = 0;
    const r = await 断线重试一次(async () => {
      n++;
      if (n === 1) throw new Error("连不上 AI 服务，检查一下网络再试");
      return "ok";
    });
    expect([r, n]).toEqual(["ok", 2]);
  });
  it("两次都断线 → 最多 2 次，抛第二次的错", async () => {
    let n = 0;
    await expect(
      断线重试一次(async () => {
        n++;
        throw new Error(`连不上 AI 服务 ${n}`);
      }),
    ).rejects.toThrow("连不上 AI 服务 2");
    expect(n).toBe(2);
  });
  it("业务错误不重试", async () => {
    let n = 0;
    await expect(
      断线重试一次(async () => {
        n++;
        throw new Error("AI 回答被长度限制截断");
      }),
    ).rejects.toThrow("截断");
    expect(n).toBe(1);
  });
});
