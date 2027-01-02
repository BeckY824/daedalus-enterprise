/** T-1535：首页把 WhatsApp 聊天粘进输入框，日期读法和提示跟传文件一样；传文件的几处小毛病。真接口、替身模型、时钟固定注入，内容全是编造的 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";

type 回 = { text: string; proposals: unknown[]; 写不了?: string; 拒了写?: true };
const 台 = vi.hoisted(() => ({ 问过: [] as string[], 回: {} as Record<string, unknown>, 错: false, 段错: false, 原话: [] as unknown[], 段料: [] as unknown[], 直写: false, 判: null as null | object }));
vi.mock("@/lib/agent/run", async (原) => ({
  ...(await 原<object>()),
  runAgent: async (x: { question: string; 原话?: string }, ev: { onToken?: (t: string) => void }) => {
    台.问过.push(x.question);
    台.原话.push(x.原话);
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
vi.mock("@/lib/enterprise/chat-segment", async (原) => ({ ...(await 原<object>()), 带段号: async (卡们: unknown[], _u: string, 料: unknown) => {
  台.段料.push(料);
  if (台.段错) throw new Error("查库出错");
  return 卡们;
} }));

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

const 发 = async (files: unknown, 额外: Record<string, unknown> = {}, 现在 = 发出于) => {
  vi.setSystemTime(现在);
  const 全 = await (await POST(new Request("http://x/api/ai/stream", { method: "POST", body: JSON.stringify({ mode: "agent", question: "记一下这段聊天", 发出于, files, ...额外 }) }))).text();
  const 行 = 全.split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)) as { type: string; text?: string; answer?: { text: string; 直写?: string }; error?: string });
  const 末 = 行.findLast((x) => x.type === "result")!;
  /** 页面答完当场显示的字：逐字推来的拼起来，遇 reset 清空（lib/agent/ai-stream.ts）。每条用例都核它和存进历史的一样 */
  const 屏 = 行.reduce((字, x) => (x.type === "reset" ? "" : x.type === "token" ? 字 + x.text : 字), "");
  if (末.answer) expect(屏).toBe(末.answer.text);
  return { 屏, 进: 台.问过.at(-1)!, 话: 末.answer?.text, 直写: 末.answer?.直写, 末 };
};
const 聊天 = (text: string, name = "WhatsApp Chat.txt") => ({ name, text });

beforeAll(async () => { await resetDb(); });
beforeEach(() => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  台.问过.length = 0;
  台.段料.length = 0;
  台.错 = false;
  台.段错 = false;
  台.原话.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  台.直写 = false;
  台.判 = null;
  台.回 = { text: "好的", proposals: [] } satisfies 回;
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

const 粘 = (question: string, 额外: Record<string, unknown> = {}) => 发(undefined, { question, ...额外 });
const 日志 = Array.from({ length: 4 }, (_, i) => `${年}-01-02 10:00:0${i} - INFO: started`).join("\n");

describe("粘进输入框的 WhatsApp 聊天", () => {
  it("每行都能两读：写明年月日进模型，末尾请核对一次；原话仍是原文", async () => {
    const r = await 粘(分不清);
    expect(r.进).toContain(`${年}-11-09 14:03 - Tom: 样品几时寄\n${年}-11-09 14:04 - Me: 下周寄`);
    expect(r.进).not.toContain("9/11/");
    expect(r.话).toBe(`好的\n\n${存疑话}`);
    expect(台.原话.at(-1)).toBe(分不清);
    expect(台.段料.at(-1)).toBe(分不清);
  });
  it("有一天大于 12：按读出来的，不提示", async () => {
    const r = await 粘(分得清);
    expect(r.进).toContain(`${年}-11-25 14:03 - Tom: 样品几时寄`);
    expect(r.话).toBe("好的");
  });
  it("夹在中间的本人话、系统提示行、带时刻的笔记、多行消息：一个字不丢、不并进别人的消息", async () => {
    const 头 = `9/11/${年}`, 新头 = `${年}-11-09`;
    const r = await 粘([`${头}, 10:00 - 我去拜访了编造公司`, `${头}, 14:03 - Tom: 第一行`, "第二行", `${头}, 14:04 - Tom left`, "", "上面记到编造公司甲，下面记到编造公司乙", "", `[${头}, 3:05:10 PM] Ann: 要报价`, `${头}, 15:06 - +1 202 555 0143: 好`].join("\n"));
    expect(r.进.endsWith([`${新头} 10:00 - 我去拜访了编造公司`, `${新头} 14:03 - Tom: 第一行`, "第二行", `${新头} 14:04 - Tom left`, "", "上面记到编造公司甲，下面记到编造公司乙", "", `${新头} 15:05 - Ann: 要报价`, `${新头} 15:06 - +1 202 555 0143: 好`].join("\n"))).toBe(true);
  });
  it("本人先写的话、后面跟的话原样留着", async () => {
    const r = await 粘(`帮我记一下\n${分不清}\n\n以上是今天的`);
    expect(r.进.startsWith("帮我记一下\n")).toBe(true);
    expect(r.进).toContain("14:04 - Me: 下周寄");
    expect(r.进.endsWith("\n\n以上是今天的")).toBe(true);
    expect(r.进).not.toContain("9/11/");
  });
  it.each([
    ["普通话", "帮我看看这周要跟谁"],
    ["微信聊天", "张三 10:03\n样品几时寄\n李四 10:04\n下周寄"],
    ["只有一行像聊天", `记一下\n9/11/${年}, 14:03 - Tom: 样品几时寄`],
    ["程序日志", `看下这段\n${日志}`],
  ])("%s：逐字相同，不提示", async (_, q) => {
    const r = await 粘(q);
    expect(r.进).toBe(q);
    expect(r.话).toBe("好的");
  });
  it("粘贴和文件两边都存疑：核对那句只写一次", async () => {
    const r = await 发([聊天(分不清)], { question: 分不清 });
    expect(r.话).toBe(`好的\n\n${存疑话}`);
  });
  it("粘贴存疑、文件只是太长：两句都在", async () => {
    const r = await 发([聊天(长("11/25"))], { question: 分不清 });
    expect(r.话).toMatch(new RegExp(`^好的\\n\\n聊天太长，只看了最近的 \\d+ 条\\n${存疑话}$`));
  });
  it("没认出客户：只出「没有写入」那句", async () => {
    台.直写 = true;
    台.判 = { 直写: false };
    const r = await 粘(`帮我记一条跟进\n${分不清}`, { 入口: "首页AI框" });
    expect(r.话).toContain(没认出话);
    expect(r.话).not.toContain(存疑话);
  });
  it("带段号查库出错：屏上没有提示", async () => {
    台.段错 = true;
    const r = await 粘(分不清);
    expect(r.末.error).toBeTruthy();
    expect(r.屏).not.toContain(存疑话);
  });
});

describe("传文件的几处", () => {
  const 满 = { name: "大.csv", text: "x".repeat(文件字数上限 - 100) };
  it.each([["聊天", 聊天(分不清 + "\n" + 长("11/25"), "后.txt")], ["普通文件", { name: "后.txt", text: "y".repeat(500) }]])("后一个%s余额不足 200 字：整个不带并写明", async (_, 后) => {
    const r = await 发([满, 后]);
    expect(r.进).not.toContain('名称="后.txt"');
    expect(r.话).toBe("好的\n\n后.txt没看：前面的文件太长");
  });
  it("前一个正好用完：后一个同样写明", async () => {
    const r = await 发([{ name: "大.csv", text: "x".repeat(文件字数上限) }, 名单]);
    expect(r.话).toBe("好的\n\n名单.csv没看：前面的文件太长");
  });
  it("长程序日志和普通日志文件不当聊天", async () => {
    const files = [{ name: "a.txt", text: 日志 }];
    const r = await 发(files);
    expect(r.进).toBe(拼文件("记一下这段聊天", 收文件(files)));
    expect(r.话).toBe("好的");
  });
  it("发出于是一年前：按业务钟读", async () => {
    const r = await 发([聊天(分不清)], { 发出于: 发出于 - 365 * 一天 });
    expect(r.进).toContain(`—— ${年}-11-09 ——`);
  });
  it("发出于差 7 天以内：仍按发出于", async () => {
    const r = await 发([聊天(分不清)], { 发出于: new Date(`${年}-11-08T04:00:00Z`).getTime() }, new Date(`${年}-11-10T04:00:00Z`).getTime());
    expect(r.进).toContain(`—— ${年}-09-11 ——`);
  });
});

describe("粘贴的聊天没写日期（T-1899）", () => {
  const 没日期 = "Tom 14:03\n样品几时寄过来，我们这边生产线等着用，麻烦给个准话\nMe 14:04\n下周寄，寄出后把单号发给你，收到了再约时间聊一下参数和价格";
  const 有日期 = `25/11/${年}, 14:03 - Tom: 样品几时寄\n25/11/${年}, 14:04 - Me: 下周寄`;
  const 卡 = { text: "好的", proposals: [{ id: "k1", kind: "add_followup", customerId: "c1" }] };
  it("一个日期都没有：提示按今天记", async () => {
    台.回 = 卡;
    expect((await 发(undefined, { question: 没日期 })).话).toContain("聊天没写日期，按今天记，请核对");
  });
  it("聊天里有日期、或没出记沟通卡：不提示", async () => {
    台.回 = 卡;
    expect((await 发(undefined, { question: 有日期 })).话).not.toContain("聊天没写日期");
    台.回 = { text: "好的", proposals: [] };
    expect((await 发(undefined, { question: 没日期 })).话).not.toContain("聊天没写日期");
  });
});
