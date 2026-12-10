// T-0208 补用例：计量上下文用量累计与落库校验的边界（纯函数，不碰数据库）
import { describe, expect, it } from "vitest";
import { 在计量里, 记模型用量, 取实测用量, type 计量上下文 } from "@/lib/enterprise/credit-meter-ctx";

const 新 = (): 计量上下文 => ({ token: 0, 次数: 0, 估算次数: 0 });
const 跑 = async (fn: () => void): Promise<计量上下文> => {
  const ctx = 新();
  await 在计量里(ctx, async () => { fn(); });
  return ctx;
};
const 超大 = 2_000_000_000; // 两次相加超过 2^31-1

describe("记模型用量 / 取实测用量：边界", () => {
  it("字符串数字照数用", async () => {
    const ctx = await 跑(() => 记模型用量(undefined, { prompt_tokens: "31", completion_tokens: "9" }, 0));
    expect(ctx.token).toBe(40);
    expect(取实测用量(ctx)).toMatchObject({ 输入token: 31, 输出token: 9, token: 40 });
    const c2 = await 跑(() => 记模型用量(undefined, { total_tokens: "31" }, 0));
    expect(c2.token).toBe(31);
    expect(取实测用量(c2).token).toBe(31);
  });

  it("null / undefined / 缺字段按 0、不进实测累加", async () => {
    const ctx = await 跑(() => {
      记模型用量(undefined, { prompt_tokens: null, completion_tokens: undefined, total_tokens: null }, 0);
      记模型用量(undefined, {}, 0);
      记模型用量(undefined, null, 0);
      记模型用量(undefined, undefined, 0);
    });
    expect(ctx.实测输入).toBeUndefined();
    expect(ctx.实测输出).toBeUndefined();
    expect(ctx.实测合计).toBeUndefined();
    expect(ctx.token).toBe(0);
    expect(ctx.次数).toBe(4);
    expect(ctx.估算次数).toBe(4);
    expect(取实测用量(ctx)).toMatchObject({ 输入token: null, 输出token: null, token: null });
  });

  it("多次调用累加超 2^31-1：用量列写 null，扣点用的累计 token 照常", async () => {
    const ctx = await 跑(() => {
      记模型用量(undefined, { total_tokens: 超大 }, 0);
      记模型用量(undefined, { total_tokens: 超大 }, 0);
    });
    expect(ctx.token).toBe(超大 * 2);
    expect(取实测用量(ctx)).toMatchObject({ 输入token: null, 输出token: null, token: null });
  });

  it("混合：一次只回超大 total、另一次回拆分 10/20（按现实现记录实际结果）", async () => {
    const ctx = await 跑(() => {
      记模型用量(undefined, { total_tokens: 3_000_000_000 }, 0);
      记模型用量(undefined, { prompt_tokens: 10, completion_tokens: 20 }, 0);
    });
    expect(ctx.token).toBe(3_000_000_030); // 扣点照常按全部算
    // 实际：合计超限 → 退回「输入 + 输出」之和，只剩 30，超大那次没进统计（合计记少，只影响用量统计）
    expect(取实测用量(ctx)).toMatchObject({ 输入token: 10, 输出token: 20, token: 30 });
  });
});
