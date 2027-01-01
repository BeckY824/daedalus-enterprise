/** T-1458：粘贴的聊天没写日期时，给模型的话里带收到那天的换算表；写了日期的、不是聊天的不带。替身模型，时钟固定注入 */
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";

const 问过: { question: string; 原话: string }[] = [];
vi.mock("@/lib/agent/run", async (原) => ({
  ...(await 原<object>()),
  runAgent: async (x: { question: string; 原话: string }) => { 问过.push(x); return { text: "", records: [], customers: [], proposals: [], steps: 0 }; },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ id: "u1", name: "乙" }) }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => false, 视图外部拦: async () => {} }));
vi.mock("@/lib/ai-quota-db", () => ({ consumeUserAiQuotaPersist: async () => null }));
vi.mock("@/lib/ai-usage", () => ({ recordAiUse: async () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));

import { 默认出卡 } from "@/packs/feishu/lib/feishu-direct";
import { POST } from "@/app/api/ai/stream/route";
import { resetDb } from "./reset";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import type { SessionUser } from "@/lib/auth";

const 日 = 86_400_000;
// 某个周三北京 10:00 往前两天 = 周一
const 收到 = new Date(1_949_767_200_000 - 2 * 日);
const 北京日 = (n: number) => 时刻转北京墙钟(new Date(收到.getTime() + n * 日))!.slice(0, 10);
const 我 = { id: "u1", name: "乙", email: "t", role: "SALES", title: "" } as SessionUser;
const 聊 = (头: string) => `帮我记一下和 编造公司 的微信聊天\n${头}\n设备用了一段时间，下周三我们想听听你们的回访\n我 00:12\n好的，下周三我给您打电话回访`;
const 问 = async (文: string, 额外: { 客户?: { id: string; 名: string } } = {}) => {
  问过.length = 0;
  await 默认出卡({ 文, 我, 收到, ...额外 });
  return 问过[0];
};

describe("飞书粘贴聊天按收到日换算", () => {
  it.each([{}, { 客户: { id: "c1", 名: "编造公司" } }])("只有钟点：带收到那天的换算表，原话不动 %o", async (额外) => {
    const 文 = 聊("王先生 00:10");
    const x = await 问(文, 额外);
    expect(x.question).toContain(`下周三=${北京日(9)}`);
    expect(x.question).toContain(`—— ${北京日(0)} ——\n${文}`);
    expect(x.原话).toBe(文);
  });

  it.each(["12-20 王先生", "12月20日 王先生", "昨天 21:30", "王先生 星期五 10:05", "—— 1999-01-04 ——"])("写了日期（%s）：和原来一样", async (头) => {
    const x = await 问(聊(头));
    expect(x.question).not.toContain("换算表（代码算好的");
    expect(x.question.endsWith(聊(头))).toBe(true);
  });

  it.each(["3 号机坏了", "送到 5号楼", "10日内付款", "这周三 10:00", "我们周三 10:00 见"])("话里有「%s」不算写了日期：照样带换算表", async (句) => {
    expect((await 问(`${聊("王先生 00:10")}\n${句}，记一下`)).question).toContain(`下周三=${北京日(9)}`);
  });

  it("员工自己一句话：不带", async () => {
    expect((await 问("下周三回访他")).question).not.toContain("换算表（代码算好的");
  });
});

describe("网页 X³ 粘贴聊天按发出那天换算", () => {
  beforeAll(async () => { await resetDb(); });
  afterEach(() => { vi.unstubAllEnvs(); });
  const 网页问 = async (文: string, 额外: Record<string, unknown> = { 发出于: 收到.getTime() }, 企业 = "1") => {
    vi.stubEnv("CRM_ENTERPRISE", 企业);
    问过.length = 0;
    await (await POST(new Request("http://x/api/ai/stream", { method: "POST", body: JSON.stringify({ mode: "agent", question: 文, ...额外 }) }))).text();
    return 问过[0];
  };
  const 现场 = 聊("王先生 00:10");

  it("只有钟点：按发出那天补换算表，原话不动；附件照旧接在后面", async () => {
    const x = await 网页问(现场, { 发出于: 收到.getTime(), files: [{ name: "a.txt", text: "附件里的内容" }] });
    expect(x.question).toContain(`下周三=${北京日(9)}`);
    expect(x.question).toContain(`—— ${北京日(0)} ——\n${现场}`);
    expect(x.原话).toBe(现场);
  });

  it("历史里的旧消息不重补", async () => {
    const x = (await 网页问("那下次什么时候联系", { 发出于: 收到.getTime(), history: [{ q: 现场, a: "好" }] })) as unknown as { question: string; history: { q: string }[] };
    expect(x.question).toBe("那下次什么时候联系");
    expect(x.history[0].q).toBe(现场);
  });

  it.each([
    ["写了日期", 聊("12-20 王先生"), undefined, "1"],
    ["一句话", "下周三回访他", undefined, "1"],
    ["团队版", 现场, undefined, ""],
    ["没带发出时刻", 现场, {}, "1"],
    ["发出时刻不像时间", 现场, { 发出于: 1e30 }, "1"],
    ["发出时刻顶到头", 现场, { 发出于: 8.64e15 }, "1"],
  ])("%s：不补", async (_, 文, 额外, 企业) => {
    expect((await 网页问(文, 额外 ?? undefined, 企业)).question).toBe(文);
  });
});
