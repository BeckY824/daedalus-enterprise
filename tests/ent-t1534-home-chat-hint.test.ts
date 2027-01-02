/** T-1534：首页带 WhatsApp 聊天文件：日期写成不会读错的给模型，两句提示由服务端接在回话末尾。真接口、替身模型、时钟固定注入，内容全是编造的 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";

type 回 = { text: string; proposals: unknown[]; 写不了?: string; 拒了写?: true };
const 台 = vi.hoisted(() => ({ 问过: [] as string[], 回: {} as Record<string, unknown>, 错: false, 段料: [] as unknown[], 直写: false, 判: null as null | object }));
vi.mock("@/lib/agent/run", async (原) => ({
  ...(await 原<object>()),
  runAgent: async (x: { question: string }, ev: { onToken?: (t: string) => void }) => {
    台.问过.push(x.question);
    if (台.错) throw new Error("模型没回音");
    if (台.回.text) ev.onToken?.(String(台.回.text));
    return { records: [], customers: [], steps: 0, ...台.回 };
  },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ id: "u1", name: "乙" }) }));
vi.mock("@/lib/biz-core/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => false, 视图外部拦: async () => {} }));
vi.mock("@/lib/ai-quota-db", () => ({ consumeUserAiQuotaPersist: async () => null }));
vi.mock("@/lib/ai-usage", () => ({ recordAiUse: async () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: () => 台.直写 }));
vi.mock("@/lib/agent/direct-write", async (原) => ({ ...(await 原<object>()), 判直写: async () => 台.判 ?? { 直写: true, 卡id: "k1" } }));
vi.mock("@/lib/enterprise/chat-segment", async (原) => ({ ...(await 原<object>()), 带段号: async (卡们: unknown[], _u: string, 料: unknown) => (台.段料.push(料), 卡们) }));

import { POST } from "@/app/api/ai/stream/route";
import { 没出卡片 } from "@/lib/agent/run";
import { 没认出话 } from "@/lib/agent/direct-write";
import { 收文件, 拼文件, 文件字数上限 } from "@/lib/ask-files";
import { beijingDay } from "@/lib/business-clock";
import { resetDb } from "./reset";

const 一天 = 86_400_000;
const 基 = 1_949_767_200_000;
const 年 = Number(beijingDay(new Date(基)).slice(0, 4));
/** 年底收到：9/11 的两种读法都不晚于它，取近的 11 月 9 日 */
const 发出于 = new Date(`${年}-12-20T04:00:00Z`).getTime();
const 存疑话 = "聊天里的日期分不清哪个是日、哪个是月，请核对日期";
const 分不清 = `9/11/${年}, 14:03 - Tom: 样品几时寄\n9/11/${年}, 14:04 - Me: 下周寄`;
const 分得清 = `25/11/${年}, 14:03 - Tom: 样品几时寄\n9/11/${年}, 14:04 - Me: 下周寄`;
const 长 = (日: string) => Array.from({ length: 3000 }, (_, i) => `${日}/${年}, 14:04 - Tom: message number ${i}`).join("\n");
const 名单 = { name: "名单.csv", text: "公司,城市\n编造公司,9/11/2000" };

const 发 = async (files: unknown, 额外: Record<string, unknown> = {}) => {
  // T-1535：发出于和业务钟差太多不认，业务钟跟着这次的发出于走
  vi.setSystemTime((额外.发出于 as number | undefined) ?? 发出于);
  const 全 = await (await POST(new Request("http://x/api/ai/stream", { method: "POST", body: JSON.stringify({ mode: "agent", question: "记一下这段聊天", 发出于, files, ...额外 }) }))).text();
  const 行 = 全.split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)) as { type: string; text?: string; answer?: { text: string; 直写?: string }; error?: string });
  const 末 = 行.findLast((x) => x.type === "result")!;
  /** 页面答完当场显示的字：逐字推来的拼起来，遇 reset 清空（lib/agent/ai-stream.ts）。每条用例都核它和存进历史的一样 */
  const 屏 = 行.reduce((字, x) => (x.type === "reset" ? "" : x.type === "token" ? 字 + x.text : 字), "");
  if (末.answer) expect(屏).toBe(末.answer.text);
  return { 进: 台.问过.at(-1)!, 话: 末.answer?.text, 直写: 末.answer?.直写, 末 };
};
const 聊天 = (text: string, name = "WhatsApp Chat.txt") => ({ name, text });

beforeAll(async () => { await resetDb(); });
beforeEach(() => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  台.问过.length = 0;
  台.段料.length = 0;
  台.错 = false;
  台.直写 = false;
  台.判 = null;
  vi.useFakeTimers({ toFake: ["Date"] });
  台.回 = { text: "好的", proposals: [] } satisfies 回;
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("首页带 WhatsApp 聊天文件", () => {
  it("日月都能读：进模型的是写明年月日的同一种读法，末尾请人核对", async () => {
    const r = await 发([聊天(分不清)]);
    expect(r.进).toContain(`—— ${年}-11-09 ——\n14:03 Tom：样品几时寄\n14:04 Me：下周寄`);
    expect(r.进).not.toContain("9/11/");
    expect(r.话).toBe(`好的\n\n${存疑话}`);
  });
  it("收到日定读法：收到时还没到 11 月，读成 9 月 11 日，照样提示", async () => {
    const r = await 发([聊天(分不清)], { 发出于: new Date(`${年}-10-01T04:00:00Z`).getTime() });
    expect(r.进).toContain(`—— ${年}-09-11 ——`);
    expect(r.话).toContain(存疑话);
  });
  it("有一天大于 12：按读出来的，不提示", async () => {
    const r = await 发([聊天(分得清)]);
    expect(r.进).toContain(`—— ${年}-11-25 ——`);
    expect(r.进).toContain(`—— ${年}-11-09 ——`);
    expect(r.话).toBe("好的");
  });
  it("超过 4 万字：只看最近的，条数是真的", async () => {
    const r = await 发([聊天(长("11/25"))]);
    const 条 = r.进.split("\n").filter((l) => l.includes("message number ")).length;
    expect(条).toBeGreaterThan(100);
    expect(条).toBeLessThan(3000);
    expect(r.进).toContain("message number 2999");
    expect(r.话).toBe(`好的\n\n聊天太长，只看了最近的 ${条} 条`);
  });
  it("大于 12 的那天在被截掉的前半段：仍按它读，不误报", async () => {
    const r = await 发([聊天(`25/8/${年}, 09:00 - Tom: 最早一句\n${长("9/11")}`)]);
    expect(r.进).toContain(`—— ${年}-11-09 ——`);
    expect(r.话).toMatch(/^好的\n\n聊天太长，只看了最近的 \d+ 条$/);
  });
  it("两样都有：两句用；隔开，总字数不超", async () => {
    const r = await 发([聊天(长("9/11"))]);
    expect(r.话).toMatch(new RegExp(`^好的\\n\\n聊天太长，只看了最近的 \\d+ 条；${存疑话}$`));
    expect(r.进.length).toBeLessThan(文件字数上限 + 300);
  });
  it("一个聊天一个名单：只提示聊天那个，名单原样", async () => {
    const r = await 发([聊天(分不清), 名单]);
    expect(r.进).toContain(`<文件 名称="名单.csv">\n${名单.text}\n</文件>`);
    expect(r.话).toBe(`好的\n\n${存疑话}`);
  });
  it("两个聊天都要提示：写明是哪个文件", async () => {
    const r = await 发([聊天(分不清, "甲.txt"), 聊天(分不清, "乙.txt")]);
    expect(r.话).toBe(`好的\n\n甲.txt：${存疑话}\n乙.txt：${存疑话}`);
  });
  it.each([["普通 txt", "会议纪要\n9/11/2000 14:00 开会"], ["超长 csv", `头\n${"x,1\n".repeat(20_000)}`]])("%s：和原来逐字相同，没有提示", async (_, text) => {
    const files = [{ name: "a.txt", text }];
    const r = await 发(files);
    expect(r.进).toBe(拼文件("记一下这段聊天", 收文件(files)));
    expect(r.话).toBe("好的");
  });
  it("直接写入已经写进：提示照样在", async () => {
    台.直写 = true;
    台.回 = { text: "", proposals: [{ id: "k1", kind: "add_followup" }] };
    const r = await 发([聊天(分不清)], { 入口: "首页AI框" });
    expect(r.直写).toBe("k1");
    expect(r.话).toBe(存疑话);
  });
  it("粘了聊天想记、没认出客户：「没有写入」那句当场就在页面上", async () => {
    台.直写 = true;
    台.判 = { 直写: false };
    const r = await 发(undefined, { 入口: "首页AI框", question: `帮我记一条跟进\n${分不清}\n9/11/${年}, 14:05 - Tom: 好` });
    expect(r.话).toContain(没认出话);
  });
  it.each([
    ["没答出来", { text: "", proposals: [] }],
    ["没出卡", { text: 没出卡片, proposals: [] }],
    ["只读账号要写被拒", { text: "你的账号只能看", proposals: [], 写不了: "只读", 拒了写: true }],
  ] as [string, 回][])("%s：不冒出提示", async (_, 回) => {
    台.回 = 回;
    expect((await 发([聊天(分不清)])).话).toBe(回.text);
  });
  it("AI 出错：只有错误话", async () => {
    台.错 = true;
    const { 末 } = await 发([聊天(分不清)]);
    expect(末.error).toBe("模型没回音");
    expect(JSON.stringify(末)).not.toContain(存疑话);
  });
  it("附言写明了日期：附言在最后、文件里写明以附言为准，提示仍写", async () => {
    const r = await 发([聊天(分不清)], { question: "这是 9 月 11 日的聊天，记一下" });
    expect(r.进).toContain("以用户写的为准");
    expect(r.进.endsWith("这是 9 月 11 日的聊天，记一下")).toBe(true);
    expect(r.话).toContain(存疑话);
  });
  it("同一段隔天再发：认同一段用的仍是原文，不随日期读法变", async () => {
    await 发([聊天(分不清)], { 发出于: new Date(`${年}-10-01T04:00:00Z`).getTime() });
    await 发([聊天(分不清)], { 发出于: 发出于 + 一天 });
    expect(台.段料).toEqual(Array(2).fill(拼文件("记一下这段聊天", [聊天(分不清)])));
  });
});
