/** T-1830 记沟通表单里麦麦整理的正文：整理记原稿，保存记改没改 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";

const 境 = vi.hoisted(() => ({ 开: true, 视图由: undefined as string | undefined, 我: "", 稿: "" }));
const 我 = async () => ({ id: 境.我, name: "甲", role: "ADMIN", 视图由: 境.视图由 });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/capability", async (orig) => ({ ...(await orig<typeof import("@/lib/capability")>()), 新功能开着: () => 境.开 }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), getCurrentUser: () => 我(), requireUser: () => 我() }));
vi.mock("@/lib/house-rules", async (orig) => ({ ...(await orig<typeof import("@/lib/house-rules")>()), 有规矩: () => false }));
vi.mock("@/lib/enterprise/view-as", async (orig) => ({ ...(await orig<typeof import("@/lib/enterprise/view-as")>()), 视图外部拒: async () => (境.视图由 ? { ok: false, error: "只读" } : null) }));
vi.mock("@/lib/llm", async (orig) => ({ ...(await orig<typeof import("@/lib/llm")>()), chatJSON: async () => ({ followUp: { type: "PHONE", content: 境.稿, status: "已完成" }, tasks: [], plan: null }) }));

import { parseFollowUpDraft } from "@/app/(app)/customers/[id]/ai";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 关留底连接 } from "@/lib/enterprise/ai-card-trace";
import { 记表单结果 } from "@/lib/enterprise/ai-draft-keep";
import { resetDb } from "./reset";

let 客 = "";
const 行们 = () => prisma.entAiCardTrace.findMany({ orderBy: { card: "asc" } });
const 整理 = async (稿: string) => {
  境.稿 = 稿;
  const r = await parseFollowUpDraft({ customerId: 客, text: "电话里聊了报价的事" });
  if (!r.ok) throw new Error(r.error);
  return r;
};
const 存 = async (content: string, 卡号?: string) => {
  const r = await saveFollowUp({ customerId: 客, type: "PHONE", title: "", content, status: "已完成", occurredAt: new Date(1_700_020_000_000).toISOString(), 卡号 });
  expect(r).toMatchObject({ ok: true });
};

afterAll(() => 关留底连接());
beforeEach(async () => {
  Object.assign(境, { 开: true, 视图由: undefined });
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(1_700_020_000_000) });
  await resetDb();
  境.我 = (await prisma.user.create({ data: { email: "a@example.test", name: "甲", role: "ADMIN", title: "", password: "x" } })).id;
  客 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13800000001", salesOwnerId: 境.我 } })).id;
});

describe("记沟通表单留底", () => {
  it("开关关着：不发卡号，一行不写", async () => {
    境.开 = false;
    const r = await 整理("对方说下周给答复");
    expect(r).not.toHaveProperty("卡号");
    await 存("对方说下周给答复", r.卡号);
    expect(await 行们()).toHaveLength(0);
    // 开着时出的号、关了才保存：也不记
    await prisma.entAiCardTrace.create({ data: { userId: 境.我, cardNo: "早出的号", kind: "followup_form", card: "{}" } });
    await 存("对方说下周给答复", "早出的号");
    expect((await 行们())[0].result).toBe("");
  });
  it("切换视图：不写", async () => {
    境.视图由 = "u_admin";
    境.稿 = "x";
    expect((await parseFollowUpDraft({ customerId: 客, text: "电话里聊了报价的事" })).ok).toBe(false);
    expect(await 行们()).toHaveLength(0);
  });
  it("原样保存记没改", async () => {
    const r = await 整理("对方说下周给答复");
    await 存("对方说下周给答复", r.卡号);
    const [行] = await 行们();
    expect([行.kind, 行.result, 行.changed]).toEqual(["followup_form", "确认", ""]);
  });
  it("改了字再保存：记原来和改成的", async () => {
    const r = await 整理("对方说下周给答复");
    await 存("对方说月底给答复", r.卡号);
    expect(JSON.parse((await 行们())[0].changed)).toEqual({ content: { 原: "对方说下周给答复", 新: "对方说月底给答复" } });
  });
  it("整理了没保存：只有原稿", async () => {
    await 整理("对方说下周给答复");
    const r = await 行们();
    expect(r).toHaveLength(1);
    expect([r[0].result, JSON.parse(r[0].card).content]).toEqual(["", "对方说下周给答复"]);
  });
  it("整理两次再保存：记在最后那一次", async () => {
    await 整理("甲稿内容在此");
    const r = await 整理("乙稿内容在此");
    await 存("乙稿内容在此", r.卡号);
    expect(Object.fromEntries((await 行们()).map((x) => [JSON.parse(x.card).content, x.result]))).toEqual({ 甲稿内容在此: "", 乙稿内容在此: "确认" });
  });
  it("别人的或编的卡号：不记，照常保存", async () => {
    await prisma.entAiCardTrace.create({ data: { userId: "别人", cardNo: "他的号", kind: "followup_form", card: "{}" } });
    await 存("对方说下周给答复", "他的号");
    await 存("对方说月底给答复", "编的号");
    const r = await 行们();
    expect(r.map((x) => x.result)).toEqual([""]);
    expect(await prisma.followUp.count()).toBe(2);
  });
  it("留底写失败：整理和保存照常", async () => {
    const 坏 = async () => { throw new Error("写不进"); };
    await 关留底连接();
    (globalThis as unknown as { __留底连接?: unknown }).__留底连接 = { entAiCardTrace: { createMany: 坏, findUnique: 坏 }, $disconnect: async () => {} };
    const 静 = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await 整理("对方说下周给答复");
    expect(r).not.toHaveProperty("卡号");
    await 存("对方说下周给答复", "某号");
    expect(静).toHaveBeenCalled();
    静.mockRestore();
    await 关留底连接(); // 坏连接拆掉，别带到下一条
  });
  it("项目沟通那条路用的记结果：没存成不记，存成才记", async () => {
    const r = await 整理("对方说下周给答复");
    await 记表单结果({ ok: false }, { 卡号: r.卡号, content: "改过" });
    expect((await 行们())[0].result).toBe("");
    await 记表单结果({ ok: true }, { 卡号: r.卡号, content: " 对方说下周给答复 " });
    expect([(await 行们())[0].result, (await 行们())[0].changed]).toEqual(["确认", ""]);
  });
});
