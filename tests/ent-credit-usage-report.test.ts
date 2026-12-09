/**
 * T-0208：结算行存 token + 模型名；报表「人 × 功能 × 天」。时钟全部注入，期望值跟着输入算；老行 / 拿不到 usage 的 token 为空。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 对账 } from "@/lib/enterprise/credit";
import { 计量调用, 清授权缓存 } from "@/lib/enterprise/credit-meter";
import { 记模型用量 } from "@/lib/enterprise/credit-meter-ctx";
import { 用量报表, 北京日 } from "@/lib/enterprise/credit-usage-report";
import type { 授权状态 } from "@/lib/license";

const 授权: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: "1970-01-01T00:00:00.000Z" } };
const 参 = (入口: string, 用户: string) => ({ 入口, 用户, 预估点数: 5, 授权状态: 授权 });

beforeEach(async () => {
  await resetDb();
  清授权缓存();
  await 入账({ 点数: 1000, 来源: "月额" });
});

describe("结算行写 token + 模型", () => {
  afterEach(async () => {
    expect(await 对账()).toMatchObject({ 成立: true });
  });
  it("回包带 usage：写输入 / 输出 / 合计 / 模型名", async () => {
    await 计量调用(参("ai-ask", "u1"), async () => {
      记模型用量(undefined, { prompt_tokens: 300, completion_tokens: 200 }, 0, "m-a");
      记模型用量(undefined, { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }, 0, "m-b");
      记模型用量(undefined, { prompt_tokens: 10, completion_tokens: 5 }, 0, "m-a");
    });
    expect(await prisma.entCreditSettle.findFirstOrThrow()).toMatchObject({ tokensIn: 410, tokensOut: 255, tokens: 665, model: "m-a,m-b" });
  });

  it("只回了 total：只留合计；拆分对不上合计时也只留合计", async () => {
    await 计量调用(参("ai-ask", "u1"), async () => 记模型用量(undefined, { total_tokens: 700 }, 0, "m"));
    await 计量调用(参("ai-ask", "u2"), async () => {
      记模型用量(undefined, { prompt_tokens: 1, completion_tokens: 2 }, 0, "m");
      记模型用量(undefined, { total_tokens: 90 }, 0, "m");
    });
    const 行 = await prisma.entCreditSettle.findMany({ orderBy: { userId: "asc" } });
    expect(行[0]).toMatchObject({ tokensIn: null, tokensOut: null, tokens: 700 });
    expect(行[1]).toMatchObject({ tokensIn: null, tokensOut: null, tokens: 93 });
  });

  it("没带 usage（按字符估过）：token 三列留空、不估算，模型名仍记；点数照估算结算", async () => {
    await 计量调用(参("ai-ask", "u1"), async () => 记模型用量({}, undefined, 4000, "m"));
    const 行 = await prisma.entCreditSettle.findFirstOrThrow();
    expect(行).toMatchObject({ tokensIn: null, tokensOut: null, tokens: null, model: "m" });
    expect(行.points).toBe(2);
  });

  it("有的带 usage、有的没带：合计不完整，token 留空", async () => {
    await 计量调用(参("ai-ask", "u1"), async () => {
      记模型用量(undefined, { prompt_tokens: 100, completion_tokens: 100 }, 0, "m");
      记模型用量({}, undefined, 100, "m");
    });
    expect(await prisma.entCreditSettle.findFirstOrThrow()).toMatchObject({ tokens: null, tokensIn: null });
  });

  it("usage 异常（小数 / Infinity / 负数 / 超大）：扣点照常成功，不合法的列为 null", async () => {
    const 例: [string, Record<string, unknown>][] = [
      ["u1", { prompt_tokens: 10.5, completion_tokens: 20.5, total_tokens: 31 }],
      ["u2", { prompt_tokens: Infinity, completion_tokens: Infinity, total_tokens: Infinity }],
      ["u3", { prompt_tokens: -5, completion_tokens: -7, total_tokens: -12 }],
      ["u4", { prompt_tokens: 3000000000, completion_tokens: 1, total_tokens: 3000000001 }],
    ];
    for (const [用户, usage] of 例) {
      await 计量调用(参("ai-ask", 用户), async () => 记模型用量({}, usage, 4000, "m"));
    }
    const 行 = await prisma.entCreditSettle.findMany({ orderBy: { userId: "asc" } });
    expect(行).toHaveLength(4);
    expect(行[0]).toMatchObject({ tokensIn: null, tokensOut: null, tokens: 31 }); // 小数拆分不合法，合计 31 合法
    for (const r of 行.slice(1)) expect(r).toMatchObject({ tokensIn: null, tokensOut: null, tokens: null });
    for (const r of 行) expect(r.points).toBeGreaterThan(0);
  });

  it("没调过模型（转写事后记账）：全空", async () => {
    await 计量调用({ ...参("asr", "u1"), 事后记账: true }, async () => undefined, () => 5);
    expect(await prisma.entCreditSettle.findFirstOrThrow()).toMatchObject({ points: 5, tokensIn: null, tokensOut: null, tokens: null, model: null });
  });

  it("调过模型后抛错：照累计结算，token 同样写进去", async () => {
    await expect(计量调用(参("ai-ask", "u1"), async () => {
      记模型用量(undefined, { prompt_tokens: 20, completion_tokens: 10 }, 0, "m");
      throw new Error("后半段挂了");
    })).rejects.toThrow();
    expect(await prisma.entCreditSettle.findFirstOrThrow()).toMatchObject({ tokens: 30, model: "m" });
  });
});

describe("报表：人 × 功能 × 天（北京日，时钟注入）", () => {
  const 现在 = new Date(40_000 * 86_400_000 + 17.5 * 3_600_000); // 远期、UTC 17:30 = 北京次日 01:30
  const 今 = 北京日(现在);
  const 昨 = 北京日(new Date(现在.getTime() - 24 * 3_600_000));
  const 种 = (用户: string, 入口: string, 距今小时: number, 点: number, token: number | null, model: string | null) =>
    prisma.entCreditSettle.create({ data: { holdId: `h${Math.random()}`, entry: 入口, userId: 用户, points: 点, frozen: 点, tokens: token, model, createdAt: new Date(现在.getTime() - 距今小时 * 3_600_000) } });

  it("北京日分界、同人同功能同天合并、空 token 只计次不计量", async () => {
    await 种("u1", "ai-ask", 0.5, 1, 1000, "m");
    await 种("u1", "ai-ask", 1, 1, null, null); // 同一北京日，老行空 token
    await 种("u1", "ai-ask", 2, 1, 500, "m2"); // 北京前一天 23:30
    await 种("u2", "ai-research", 0.5, 10, 4000, "m");
    const r = await 用量报表(现在);
    expect(今 > 昨).toBe(true);
    const 甲今 = r.find((x) => x.用户id === "u1" && x.日 === 今)!;
    expect(甲今).toMatchObject({ 功能: "问数据", 次数: 2, 点数: 2, token: 1000, 有token次数: 1, 模型: ["m"] });
    expect(r.find((x) => x.用户id === "u1" && x.日 === 昨)).toMatchObject({ 次数: 1, token: 500 });
    expect(r.find((x) => x.用户id === "u2")).toMatchObject({ 功能: "联网背调", 点数: 10, 用户名: "（已删除成员）" });
    expect(r[0].日).toBe(今);
  });

  it("全是空 token 的行 token 为 null；超出天数窗口的不出；只看某人", async () => {
    await 种("u1", "asr", 1, 5, null, null);
    await 种("u1", "ai-ask", 24 * 20, 1, 9, "m");
    await 种("u2", "ai-ask", 1, 1, 9, "m");
    const r = await 用量报表(现在, 14);
    expect(r.find((x) => x.入口 === "asr")).toMatchObject({ token: null, 有token次数: 0, 次数: 1 });
    expect(r.some((x) => x.token === 9 && x.用户id === "u1")).toBe(false);
    expect((await 用量报表(现在, 14, "u2")).map((x) => x.用户id)).toEqual(["u2"]);
  });
});
