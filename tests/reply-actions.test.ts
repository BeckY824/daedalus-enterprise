/**
 * 建议回复服务端（T-0660）：真库（拷出来的一份），模型、打法、能力开关用替身；样本全是编造的。
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-reply-"));
  for (const 尾 of ["", "-wal"]) if (fs.existsSync(path.resolve(__dirname, `../prisma/test.db${尾}`))) fs.copyFileSync(path.resolve(__dirname, `../prisma/test.db${尾}`), path.join(dir, `A.db${尾}`));
  return { dir };
});
const 台 = vi.hoisted(() => ({
  能力: true, 只读: false, 视图: false, 金额遮: false, 回: "好的" as string | Error,
  提示词们: [] as string[], 打法: [] as Record<string, unknown>[],
  user: { id: "rp_u", name: "王测", email: "rp_u@x.com", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 台.user, requireUser: async () => 台.user }));
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => k === "suggest-reply" && 台.能力 }));
vi.mock("@/lib/team-scope", async (原) => ({ ...(await 原<object>()), 只读身份中: async () => 台.只读 }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图外部拒: async () => (台.视图 ? { ok: false, error: "切换视图中" } : null) }));
vi.mock("@/lib/project/amount-mask", async (原) => ({ ...(await 原<object>()), 金额遮角色: () => (台.金额遮 ? { 市场管理: true, 渠道运营: false } : null) }));
vi.mock("@/packs/agent-ports", () => ({ 端口: { 取打法: async () => 台.打法 } }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  chatJSON: async (p: string) => { 台.提示词们.push(p); if (台.回 instanceof Error) throw 台.回; return { message: 台.回 }; },
}));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${临时.dir}/A.db?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 取回复建议状态, 设回复建议, 拟回复, 记复制回复 } from "@/app/(app)/dashboard/reply-actions";
import { resetAiQuota } from "@/lib/ai-quota";

const 聊 = "王测：您好\n赵样例：这个怎么卖";
const 痕 = () => raw.auditLog.findMany({ where: { userId: "rp_u" } });
const 稿of = (r: Awaited<ReturnType<typeof 拟回复>>) => (r.ok && "稿" in r ? r.稿 : JSON.stringify(r));

beforeAll(async () => {
  await raw.user.create({ data: { id: "rp_u", email: "rp_u@x.com", name: "王测", password: "x", role: "SALES" } });
});
beforeEach(async () => {
  Object.assign(台, { 能力: true, 只读: false, 视图: false, 金额遮: false, 回: "好的", 打法: [] });
  台.提示词们.length = 0;
  resetAiQuota();
  await raw.auditLog.deleteMany({});
  await 设回复建议(true);
});

describe("建议回复服务端", () => {
  it.each(["能力", "只读", "视图"] as const)("%s不让用：状态不可用、拟和记复制都拒、不调模型", async (k) => {
    if (k === "能力") 台.能力 = false; else 台[k] = true;
    expect(await 取回复建议状态()).toEqual({ 可用: false, 开着: false });
    expect((await 拟回复({ 聊天: 聊 })).ok).toBe(false);
    expect((await 设回复建议(true)).ok).toBe(false);
    expect((await 记复制回复()).ok).toBe(false);
    expect(台.提示词们).toEqual([]);
  });
  it("本人没打开：状态可用但没开，拟回复拒", async () => {
    await 设回复建议(false);
    expect(await 取回复建议状态()).toEqual({ 可用: true, 开着: false });
    expect((await 拟回复({ 聊天: 聊 })).ok).toBe(false);
    expect(台.提示词们).toEqual([]);
  });
  it("最后一句是我方：回等客户，不调模型", async () => {
    expect(await 拟回复({ 聊天: "赵样例：在吗\n王测：在的" })).toEqual({ ok: true, 等客户: true });
    expect(台.提示词们).toEqual([]);
    expect(await 痕()).toEqual([]);
  });
  it("认不出昵称：提示词要求回空，模型回空就说在等客户", async () => {
    台.回 = "";
    expect(await 拟回复({ 聊天: "赵样例：在吗\n小昵称：在的" })).toEqual({ ok: true, 等客户: true });
    expect(台.提示词们[0]).toContain("最后一句如果其实是你");
  });
  it("打法对得上：稿里没有方括号，出处单独回；只有阿拉伯数字紧挨钱单位的换空位", async () => {
    台.打法 = [{ id: "p1", 层: "行业", 标题: "先问用途", 什么情况用: "问价", 怎么判断: "问价", 怎么说: "先问用在哪", 不许说: "乱报价", 出处: { 作者: null, 第几版: 1 } }];
    台.回 = "您用在哪？大概 3 天能给方案，费用 8000元\n[[打法:1]]";
    const r = await 拟回复({ 聊天: 聊 });
    expect(r).toMatchObject({ ok: true, 出处: "参考打法：《先问用途》" });
    expect(稿of(r)).toBe("您用在哪？大概 3 天能给方案，费用 〔价格〕");
    expect(r).toMatchObject({ 要核: ["8000元", "大概 3 天能给方案"] });
  });
  it("说不准的数原样留着，单独回一份要核的清单", async () => {
    台.回 = "有两个点想跟您确认";
    expect(await 拟回复({ 聊天: 聊 })).toEqual({ ok: true, 稿: "有两个点想跟您确认", 要核: ["两个点"] });
  });
  it.each([true, false])("看不到金额=%s：打法里的钱数给模型前抹不抹", async (遮) => {
    台.金额遮 = 遮;
    台.打法 = [{ id: "p1", 层: "行业", 标题: "报价", 什么情况用: "问价", 怎么判断: "问价", 怎么说: "起步价 56000元", 不许说: "无", 出处: { 作者: null, 第几版: 1 } }];
    await 拟回复({ 聊天: 聊 });
    expect(台.提示词们[0].includes("56000")).toBe(!遮);
  });
  it.each([
    "13812345678", "微信号：abc_test99", "我微信是 abc_test99", "加我V abc_test99", "薇信：abc_test99", "加个微 abc_test99", "V信同号 abc_test99",
    "我的v是abc12345", "加我 abc12345", "企微 abc12345", "这是我微信号\nabc12345",
  ])("聊天里的联系方式给模型前打码：%s", async (s) => {
    await 拟回复({ 聊天: `${聊}，${s}` });
    expect(台.提示词们[0]).not.toMatch(/13812345678|abc_test99|abc12345/);
  });
  it("模型失败：回人话不抛，不留痕", async () => {
    台.回 = new Error("AI 响应超时，请稍后重试");
    expect(await 拟回复({ 聊天: 聊 })).toEqual({ ok: false, error: "AI 响应超时，请稍后重试" });
    expect(await 痕()).toEqual([]);
  });
  it("成功、复制各留一条痕，不含聊天原文", async () => {
    await 拟回复({ 聊天: 聊 });
    await 记复制回复();
    const 们 = await 痕();
    expect(们.map((x) => x.action).sort()).toEqual(["ai_reply_copy", "ai_use"]);
    expect(JSON.stringify(们)).not.toContain("怎么卖");
  });
});
