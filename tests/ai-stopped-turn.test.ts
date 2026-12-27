/**
 * 停下的那一轮落库（T-1219）：原地顶掉、关页面时经 /api/ai/stream 的 mode=stopped 存、重开对话读得出「已停止」。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 读对话, 落一轮 } from "@/app/(app)/dashboard/threads";
import { 历史成屏 } from "@/lib/thread-history";
import { POST } from "@/app/api/ai/stream/route";

let 甲: { id: string };
let 乙: { id: string };
const 换成 = (u: { id: string }) => { mocks.user = { ...mocks.user, id: u.id }; };

beforeEach(async () => {
  await resetDb();
  甲 = await prisma.user.create({ data: { email: "jia", name: "甲", title: "销售", role: "ADMIN", password: "x" } });
  乙 = await prisma.user.create({ data: { email: "yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
  换成(甲);
});

afterAll(async () => { await prisma.$disconnect(); });

const 消息 = async (id: string) => (await 读对话(id))!.messages;
const 发 = (body: unknown, type = "application/json") => POST(new Request("http://qa.test/api/ai/stream", { method: "POST", headers: { "Content-Type": type }, body: JSON.stringify(body) }));

describe("落一轮的「换掉」", () => {
  it("顶掉停下的那半截：不多出一轮，换完不再算停下", async () => {
    const a = await 落一轮({ question: "问", answer: "半截", refs: { 停了: true } });
    expect(a.messageId).toBeTruthy();
    await 落一轮({ conversationId: a.conversationId, question: "问", answer: "整段", refs: { records: [], customers: [] }, 换掉: a.messageId });
    const m = await 消息(a.conversationId);
    expect(m.map((x) => x.text)).toEqual(["问", "整段"]);
    expect(历史成屏(m).turns[0].停存).toBeUndefined();
  });

  it("只认本人这条对话里停下的那一行：答完的、别的对话的、别人的都不动", async () => {
    const 停 = await 落一轮({ question: "停", answer: "半截", refs: { 停了: true } });
    const 整 = await 落一轮({ question: "整", answer: "整段" });
    const 整行 = (await 消息(整.conversationId))[1].id;
    await 落一轮({ conversationId: 整.conversationId, question: "改答完的", answer: "x", 换掉: 整行 });
    await 落一轮({ conversationId: 整.conversationId, question: "跨对话", answer: "y", 换掉: 停.messageId });
    换成(乙);
    const 乙的 = await 落一轮({ conversationId: 停.conversationId, question: "别人的", answer: "z", 换掉: 停.messageId });
    expect(乙的.conversationId).not.toBe(停.conversationId);
    换成(甲);
    expect((await 消息(停.conversationId)).map((x) => x.text)).toEqual(["停", "半截"]);
    expect((await 消息(整.conversationId)).map((x) => x.text)).toEqual(["整", "整段", "改答完的", "x", "跨对话", "y"]);
  });
});

describe("POST /api/ai/stream mode=stopped", () => {
  it("存一轮停下的：refs 在服务端定死，重开对话读得出；还没出字也留问题", async () => {
    const r = await 发({ mode: "stopped", turn: { question: "关页面那一问", answer: "", refs: { records: [{ id: "伪" }] }, scope: "home" } });
    expect(r.status).toBe(200);
    const { conversationId, messageId } = (await r.json()) as { conversationId: string; messageId: string };
    const m = await 消息(conversationId);
    expect(m.map((x) => [x.role, x.text])).toEqual([["user", "关页面那一问"], ["assistant", ""]]);
    expect(m[1].refs).toEqual({ 停了: true });
    const 屏 = 历史成屏(m);
    expect(屏.turns[0].停存).toEqual({ 行: messageId });
    expect(屏.jobs[0].value.answer?.停了).toBe(true);
  });

  it("不是 JSON 头、没有问题：400，一行不写；别人的对话号写不进去", async () => {
    const 甲的 = await 落一轮({ question: "甲问", answer: "答" });
    expect((await 发({ mode: "stopped", turn: { question: "问" } }, "text/plain")).status).toBe(400);
    expect((await 发({ mode: "stopped", turn: { question: " " } })).status).toBe(400);
    expect(await prisma.aiMessage.count()).toBe(2);
    换成(乙);
    const r = await 发({ mode: "stopped", turn: { question: "乙问", conversationId: 甲的.conversationId } });
    expect(((await r.json()) as { conversationId: string }).conversationId).not.toBe(甲的.conversationId);
    expect(await prisma.aiMessage.count({ where: { conversationId: 甲的.conversationId } })).toBe(2);
  });
});
