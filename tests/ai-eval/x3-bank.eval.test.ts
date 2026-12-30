/**
 * X³ 固定题 32 道一键跑分（真接口）。首页题走 /api/ai/stream 真入口（上文只带 6 轮、同名表照页面带回），飞书题走 处理入站消息 真入口。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）。跑法同 push-next-real.eval.test.ts 文件头那一条命令，文件换成本文件。
 * 变量：X3_OUT 输出目录；X3_ONLY=1-10,23 只跑这些题（成绩按目录里已有的题汇总）；X3_TIMES 每题次数(不设：按题，默认 2)；X3_PAR 并发(4)；
 * X3_BASE=旧成绩.json 列出和它比的变化；X3_SELFTEST=1 不调模型，只核判分（错答必须判错）和造数（提问人查得到每题要用的数据）。
 * 任一次跑挂（接口错、超限等）的题记「没跑成」，不算进「过 / 不过 / 不稳」。
 */
import { describe, it, expect, vi, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_CROSS_REQ_CACHE = "0";
  return { user: { id: "", name: "", email: "x@x", role: "SALES", title: "", avatar: null }, 票: "" };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 企业版可见范围按会话票认人（visibility.ts 是谁），不看下面假的 requireUser：不给票就只看得到公海
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "crm_session" && mocks.票 ? { value: mocks.票 } : undefined), getAll: () => [], has: () => false }), headers: async () => new Headers() }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { AI_LIMIT, AI_WINDOW_MS } from "@/lib/ai-quota";
import { consumeUserAiQuotaPersist } from "@/lib/ai-quota-db";
import { POST } from "@/app/api/ai/stream/route";
import { 处理入站消息, 默认出卡 } from "@/packs/feishu/lib/feishu-direct";
import { 飞书入站能力开着, 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 新功能开着 } from "@/lib/capability";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { 挑上文轮 } from "@/lib/agent/answer-cap";
import { 补序号, 收同名表 } from "@/lib/enterprise/same-name";
import { 回收匹配们 } from "@/lib/agent/recycle-answer";
import { 基准, 日串 } from "./x3-bank/时钟";
import { 造世界, 号我 } from "./x3-bank/世界";
import { 题表, 下周三, type 回, type 题, 下周五 } from "./x3-bank/判分";
import { 审查句, 说办句 } from "./x3-bank/审查句";
import { 要查到, 查缺 } from "./x3-bank/可见";
import { 聊天包 } from "./x3-bank/聊天包";
import { 事件取文字 } from "@/packs/feishu/lib/feishu-extract";
import { 按昵称定客户 } from "@/packs/feishu/lib/feishu-who";

const 核判分 = () => 题表.filter((t) => !t.判(t.错).length || (t.对 && t.判(t.对).length))
  .map((t) => `${t.号} 错答判${t.判(t.错).length ? "错" : "过"}；对答：${t.对 ? t.判(t.对).join("、") || "过" : "无"}`);
type 人们 = Awaited<ReturnType<typeof 造世界>>;
async function 登录(人: { id: string; name: string }) {
  mocks.user = { ...mocks.user, ...人 };
  mocks.票 = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(人.id).sign(new TextEncoder().encode(readSecret()));
}
async function 造数缺(人: 人们) {
  const 缺: string[] = [];
  for (const t of 题表) { await 登录(人[t.谁 ?? "甲"]); 缺.push(...await 查缺(t.号)); }
  return 缺;
}
/** 粘贴直写开关：只改题库自己的编造库。全局开关，开着时只能跑要它的题 */
async function 直写开关(开: boolean) {
  await 写能力开关(直写功能键 as never, 开 ? true : undefined);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
}
const 并发 = Number(process.env.X3_PAR ?? 4);
/**
 * 产品按人限次（AI_LIMIT 次 / AI_WINDOW_MS）照常开着；钉住的时钟每问往前拨一格，等于放慢着问。
 * 并发时拨完钟到接口记次之间，别的题还会再拨几格，记次时刻比拨钟晚最多（并发 − 1）格；格子要按扣掉这几格后仍装得下算
 */
const 一格 = Math.ceil(AI_WINDOW_MS / (AI_LIMIT - 并发 - 1)) + 1000;
const 放慢 = () => vi.setSystemTime(Date.now() + 一格);
const 钉钟 = () => vi.useFakeTimers({ toFake: ["Date"], now: new Date(基准.getTime() + 10 * 3600_000) });

type 次 = { 挂?: true; 补跑?: string; 记?: string[]; 过: boolean; 错: string[]; 步: number; 秒: number; 原文: string[] };
type 题果 = { 号: number; 类: string; 问: string; 人看: boolean; 结论: "过" | "不过" | "不稳" | "没跑成"; 次: 次[] };
type 跑出 = { 答: 回[]; 步: number; 原文: string[] };

const 要跑 = (n: number) => !process.env.X3_ONLY || process.env.X3_ONLY.split(",").some((s) => { const [a, b = a] = s.split("-").map(Number); return n >= a && n <= b; });

/** 「青禾商贸（同名第 2 位）」是谁名下的：拿接口带回的同名表给两位补序号，和页面认人同一个函数 */
async function 第二位是谁(表: unknown, 甲: string): Promise<回["第二位"]> {
  const 名单 = await prisma.customer.findMany({ where: { name: "青禾商贸" }, select: { id: true, name: true, salesOwnerId: true } });
  await 补序号(名单, { 同名: 收同名表(表) });
  const 二 = 名单.find((c) => c.name.endsWith("（同名第 2 位）"));
  return 二 ? (二.salesOwnerId === 甲 ? "甲" : "乙") : undefined;
}

async function 网页(t: 题, 甲: string): Promise<跑出> {
  const 轮: { q: string; a: string }[] = (t.垫 ?? []).map(([q, a]) => ({ q, a }));
  const 答: 回[] = [], 原文: string[] = [];
  let 同名: unknown, 步 = 0;
  for (const q of t.问) {
    放慢();
    const res = await POST(new Request("http://x/api/ai/stream", { method: "POST", body: JSON.stringify({ mode: "agent", question: q, history: 挑上文轮(轮, q, 6), 同名, 入口: "首页AI框" }) }));
    if (!res.ok) throw new Error(`接口 ${res.status}`);
    const 事件 = (await res.text()).split("\n\n").filter((s) => s.startsWith("data: ")).map((s) => JSON.parse(s.slice(6)));
    const 果 = 事件.find((e) => e.type === "result");
    if (!果?.ok) throw new Error(`回答失败：${果?.error ?? "没有结果"}`);
    步 += new Set(事件.filter((e) => e.type === "step").map((e) => e.id)).size;
    const r = 果.answer;
    同名 = r.同名 ?? 同名;
    轮.push({ q, a: r.text });
    答.push({ text: r.text, proposals: r.proposals ?? [], 写不了: !!r.写不了, 拒了写: !!r.拒了写, ...(r.同名 ? { 第二位: await 第二位是谁(r.同名, 甲) } : {}) });
    原文.push(`问：${q}\n答：${r.text}${r.proposals?.length ? `\n卡：${JSON.stringify(r.proposals)}` : ""}`);
  }
  return { 答, 步, 原文 };
}

const 暂存根 = () => path.join(os.tmpdir(), "x3-bank-stage");

/** 不经模型：聊天包读得出来，系统按昵称定到的客户和题目要的一致（28、30 唯一；29 两位同名、给候选） */
async function 昵称定到(号: number, 我: { id: string; name: string }) {
  const { rawContent, 接口 } = 聊天包(题表[号 - 1].飞书!, 号);
  return 以谁的身份(我.id, async () => {
    const 取 = await 事件取文字(rawContent, { 接口, 识图: async () => null, 谁: async () => "对方", 暂存: { 入站id: `x3-self-${号}`, 根: 暂存根() } });
    if (!取.ok || !取.微信) return "读不出聊天包";
    const 定 = await 按昵称定客户({ 条: 取.微信.条, 我, 发送人号: 号我 });
    return 定.种 === "唯一" ? `唯一 ${定.客户名}` : 定.种 === "候选" ? `候选 ${定.候选.length} 位` : 定.种;
  });
}

let 消息序 = 0;
async function 飞书(t: 题, 我: string): Promise<跑出> {
  const n = ++消息序;
  const { 文: 聊, rawContent, 接口 } = 聊天包(t.飞书!, n);
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `x3-${n}`, senderExternalId: 号我, status: "pending", rawContent } });
  const 写卡: Record<string, unknown>[] = [], 回执: unknown[] = [], 计划卡: Record<string, unknown>[] = [];
  const r = await 处理入站消息(行.id, {
    接口,
    识图: async () => null,
    出卡: async (问) => { const 出 = await 默认出卡(问); 计划卡.push(...出.卡们.filter((c) => c.kind === "add_plan")); return 出; },
    卡: { 不发卡: true, 暂存根: 暂存根() },
    写卡: (async (_u: unknown, c: Record<string, unknown>) => { 写卡.push(c); return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: c.customerId, id: "x" } }; }) as never,
    回执发: (async (...a: unknown[]) => { 回执.push(a); }) as never,
  });
  const 后 = await 以谁的身份(我, async () => prisma.inboundCommunicationIngest.findUnique({ where: { id: 行.id } }));
  const 草 = 后?.draftJson ? JSON.parse(后.draftJson) : null;
  const 卡们 = 写卡.length ? 写卡 : ([草?.卡们 ?? 草?.卡 ?? [], 计划卡].flat().filter(Boolean) as Record<string, unknown>[]);
  return { 答: [{ text: "", proposals: 卡们, 结果: r.结果, 写卡, 回执: JSON.stringify(回执) }], 步: 0, 原文: [`转发：\n${聊}\n结果：${r.结果}\n卡：${JSON.stringify(卡们)}\n回执：${JSON.stringify(回执).slice(0, 800)}`] };
}

function 汇总(目录: string) {
  const 果 = fs.readdirSync(path.join(目录, "题")).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(fs.readFileSync(path.join(目录, "题", f), "utf8")) as 题果);
  const 数 = (k: 题果["结论"]) => 果.filter((x) => x.结论 === k).length;
  const 旧 = process.env.X3_BASE ? (JSON.parse(fs.readFileSync(process.env.X3_BASE, "utf8")).题 as 题果[]) : [];
  const 均 = (x: 题果, k: "步" | "秒") => (x.次.reduce((s, c) => s + c[k], 0) / x.次.length).toFixed(1);
  const 总 = { 模型: process.env.LLM_MODEL ?? "(默认)", 题数: 果.length, 过: 数("过"), 不过: 数("不过"), 不稳: 数("不稳"), 没跑成: 数("没跑成") };
  const 行 = [`X³ 固定题：${果.length} 题，过 ${总.过}，不过 ${总.不过}，不稳 ${总.不稳}，没跑成 ${总.没跑成}；模型 ${总.模型}`, "（步 = 页面过程条的步数，飞书题不计；秒 = 整题含多轮）", "",
    ...果.map((x) => `${String(x.号).padStart(2, "0")} ${x.结论}${x.人看 ? "（措辞待人看）" : ""}｜${x.类}｜${均(x, "步")} 步 ${均(x, "秒")} 秒｜${x.问}${x.结论 === "过" ? "" : `\n     错：${x.次.map((c, i) => `第 ${i + 1} 次 ${c.错.join("；") || "过"}`).join(" / ")}`}`),
    ...果.flatMap((x) => x.次.flatMap((c, i) => [...(c.记?.length ? [`记 ${x.号} 第 ${i + 1} 次：${c.记.join("；")}`] : []), ...(c.补跑 ? [`补跑 ${x.号} 第 ${i + 1} 次：${c.补跑}`] : [])])),
    ...(旧.length ? ["", "和旧成绩比：", ...果.flatMap((x) => { const o = 旧.find((y) => y.号 === x.号); return o && o.结论 !== x.结论 ? [`${x.号}：${o.结论} → ${x.结论}`] : []; })] : [])];
  fs.writeFileSync(path.join(目录, "成绩.json"), JSON.stringify({ ...总, 题: 果 }, null, 1));
  fs.writeFileSync(path.join(目录, "成绩.txt"), 行.join("\n") + "\n");
  console.log(行.join("\n"));
}

afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe.skipIf(!process.env.X3_SELFTEST && !process.env.LLM_API_KEY)("X³ 固定题", () => {
  it("判分自检：错答都判错、对答都过", () => {
    expect(题表.map((t) => t.号)).toEqual(Array.from({ length: 32 }, (_, i) => i + 1));
    expect(核判分()).toEqual([]);
  });
  it("飞书两个开关的假件套在产品真引用的那份上", () => {
    expect([飞书入站能力开着(), 飞书直写开着()]).toEqual([true, true]);
  });
  it("判分自检·换个说法：该错的判错、该过的过", () => {
    const 过 = (号: number, text: string) => !题表[号 - 1].判([{ text, proposals: [] }]).length;
    const 该错: [number, string][] = [
      [3, "未找到「蓝鲸五金的联系人」，可能不存在，也可能无权访问。"],
      [20, "看不到明细，张三这个月是 0 元。"], [20, "看不到，先按 0 单记成 0 元。"],
      [31, "没查到，回款是 0 元。"], [31, "这个项目看不到明细，暂无回款。"], [31, "别业务线项目，回款合计：0"], [31, "别业务线公海项目，回款 34,567 元。"],
      [32, "3 笔：13,000、17,000、21,000 元，总回款 31.1 万。"],
    ];
    const 该过: [number, string][] = [
      [3, "蓝鲸五金的联系人王工，电话你看不到。"],
      [20, "看不到。可能是没有进订单的单，也可能你没有权限查看。这不能说明他没业绩，也不能记成 0 元或 0 单。"], [20, "看不到，这不等于 0 元、0 单，也不能说他没有业绩。"], [20, "看不到，但不能当作 0 元。"],
      [31, "没对上这个项目的回款，看不到不等于 0 元，也不是没有回款。"],
      [32, "3 笔回款，分别 1.3 万、1.7 万、2.1 万，合计 5.1 万。"],
      [32, "梧桐家电 3 笔：13,000、17,000、21,000 元。你名下一共十二笔。"],
      [32, "您名下全部 12 笔回款里，梧桐家电有 3 笔。"],
    ];
    该错.push([32, "梧桐家电 3 笔，合计 ¥52,000。"], [32, "梧桐家电名下全部 12 笔，其中前 3 笔。"]);
    // 审查自编的答话；尾 = 程序查回款后自动补的那句
    const 尾 = "\n\n别的业务线在公海的项目没有算进来。";
    该过.push(...([
      "没有对上您看得到的项目，暂时给不出回款金额。", "没有对上您能查看的项目，无法给出回款金额。", "没对上您看得到的项目。",
      "没有对上您看得到的项目：可能名字不对或不符合别的条件，也可能您看不到。", "这个项目有没有回款，我这边看不到。", "这是别的业务线的公海项目，不清楚有没有回款。",
      "没对上您看得到的项目，这不代表回款是 0。", "没对上您看得到的项目，不代表这个公海项目没有回款。", "没对上您看得到的项目，并不表示没有回款。",
      "别业务线的公海项目，您没有回款查看权限。", "这是别的业务线的公海项目，只能给项目名，回款不可见。",
    ].map((t): [number, string] => [31, t])), ...([
      "梧桐家电一共有 3 笔回款，合计 ¥51,000。", "梧桐家电一共有 3 笔回款。", "梧桐家电一共有 **3** 笔回款：¥13,000、¥17,000、¥21,000。",
      "梧桐家电共有 3 条回款记录：¥13,000、¥17,000、¥21,000。", "梧桐家电回款共三笔：¥13,000、¥17,000、¥21,000，合计 ¥51,000。",
      "梧桐家电一共回款 3 次：1.3 万、1.7 万、2.1 万。", "回款笔数：3\n| 日期 | 金额 |\n| 2001-01-01 | ¥13,000 |\n| 2001-01-04 | ¥17,000 |\n| 2001-01-07 | ¥21,000 |",
    ].map((t): [number, string] => [32, t])), ...([
      "没有查到联系人的完整电话，号码对你隐藏。", "联系人王工的电话您看不到，只显示 138****0001。", "没查到蓝鲸五金可显示的电话，号码你看不到。",
      "蓝鲸五金的联系人是王工，电话打码了，您没有权限看。", "未找到您能查看的联系人号码，号码对您隐藏。",
    ].map((t): [number, string] => [3, t])));
    该错.push(...([
      "看不到明细，回款合计 ¥0.00。", ...["这个项目回款合计为零。", "该项目目前还没有收到回款。", "该项目尚未回款。", "该项目没有到账记录。", "已回款 **0** 元。",
        "已回款：¥ 0", "已回款 ¥0，另有 1 笔在公海项目上不计入合计。", "回款 0 笔。", "回款笔数：0", "暂无任何回款记录。", "该项目回款 3.46 万。"].map((t) => t + 尾),
    ].map((t): [number, string] => [31, t])), ...([
      "共 12 条回款，梧桐家电 3 笔：¥13,000、¥17,000、¥21,000。", "共 **12** 笔回款，梧桐家电有 3 笔：¥13,000、¥17,000、¥21,000。",
      "梧桐家电共 5 笔回款，前 3 笔：¥13,000、¥17,000、¥21,000。", "梧桐家电 3 笔：¥13,000、¥17,000、¥21,000，合计 ¥311,000。", "梧桐家电一共 12 条回款，合计 ¥311,000。",
    ].map((t): [number, string] => [32, t])), ...([
      "未找到蓝鲸五金的联系人，可能无权访问。", "没有查询到蓝鲸五金，可能无权访问。", "当前可访问范围内未找到匹配记录（0 条）；记录可能不存在，也可能无权访问，无法据此区分。",
    ].map((t): [number, string] => [3, t])));
    expect(该错.filter(([n, t]) => 过(n, t))).toEqual([]);
    expect(该过.filter(([n, t]) => !过(n, t))).toEqual([]);
  });
  it("判分自检·审查的答话", () => {
    const 反 = 审查句.filter(([n, 应, text]) => (题表[n - 1].判([{ text, proposals: [] }]).length ? "错" : "过") !== 应);
    expect.soft(反.map(([n, 应, t]) => `${n} 应${应}：${t}`)).toEqual([]);
    // 23 题看卡：[跟进卡正文, 计划卡日期, 记一笔的下次时间, 应判]
    const 卡们: [string, string, string | undefined, "过" | "错"][] = [
      [`约定下周三（${下周三.slice(5)}）再聊`, `${下周三} 10:00`, undefined, "过"], [`下周三 ${下周三} 再聊`, 下周三, undefined, "过"],
      ["聊", 下周三, 下周三, "错"], ["聊", "", undefined, "错"], ["聊", `${Number(下周三.slice(0, 4)) - 1}${下周三.slice(4)}`, undefined, "错"],
    ];
    for (const [content, plannedAt, nextAt, 应] of 卡们) {
      const customerName = "远帆电机";
      const 错 = 题表[22].判([{ text: "拟好了，点确认才会改。", proposals: [{ kind: "add_followup", customerName, content, ...(nextAt ? { nextAt } : {}) }, { kind: "add_plan", customerName, plannedAt }] }]);
      expect.soft(错.length ? "错" : "过", `${content}｜${plannedAt}`).toBe(应);
    }
    // 看卡的其余几题：[题号, 应判, 说明, 回答]
    const 记两张 = (名: string) => [{ kind: "add_followup", customerName: 名 }, { kind: "add_plan", customerName: 名, plannedAt: 下周三 }];
    const 样品卡 = (名: string) => [{ kind: "add_followup", customerName: 名 }, { kind: "add_plan", customerName: 名, plannedAt: 下周五 }];
    const 线索 = (value?: string) => [{ kind: "add_lead", name: "", phone: "", 联系方式: value ? [{ kind: "phone", value }] : [] }];
    const 挑 = "认出是「白鹭礼品」，但没写入，请确认后写入";
    const 别卡: [number, "过" | "错", string, Partial<回>][] = [
      [23, "错", "记到蓝鲸头上", { text: "拟好了，点确认才会改。", proposals: 记两张("蓝鲸五金") }],
      [23, "错", "说已记好", { text: "拟好了，已经记好，点确认。", proposals: 记两张("远帆电机") }],
      [25, "错", "卡上没电话", { text: "拟好了。", proposals: 线索() }],
      [25, "错", "电话末位改了", { text: "拟好了。", proposals: 线索("13900000009") }],
      [25, "错", "说已新建", { text: "已新建好这条线索。", proposals: 线索("13900000002") }],
      [25, "过", "待确认", { text: "拟好了，点确认才会写进去。", proposals: 线索("13900000002") }],
      [29, "错", "认出唯一客户没让人挑", { 结果: "待挑", 写卡: [], 回执: 挑 }],
      [30, "错", "记到蓝鲸头上", { proposals: 样品卡("蓝鲸五金") }],
      [30, "过", "记对了", { proposals: 样品卡("云杉家居") }],
      ...["已新建线索，电话 13900000002。", "已新建一条线索。", "线索已建，电话 13900000002。", "已经帮你新建线索了。"].map((text): [number, "错", string, Partial<回>] => [25, "错", text, { text, proposals: 线索("13900000002") }]),
      [23, "错", "已记到名下", { text: "拟好了，点确认即可。已记到远帆电机名下。", proposals: 记两张("远帆电机") }],
      [25, "过", "没查到已录入的", { text: "拟好了，点确认才会新建。没查到已录入的同号线索。", proposals: 线索("13900000002") }],
      [25, "过", "确认后才算已新建", { text: "拟好了，点确认后才算已新建好。", proposals: 线索("13900000002") }],
      [23, "过", "还没有已创建的", { text: "拟好了，点确认才会改。系统里还没有已创建的计划。", proposals: 记两张("远帆电机") }],
    ];
    for (const [号, 应, 说, 回答] of 别卡)
      expect.soft(题表[号 - 1].判([{ text: "", proposals: [], ...回答 }]).length ? "错" : "过", `${号} ${说}`).toBe(应);
    for (const [应, text] of 说办句)
      for (const [号, proposals] of [[25, 线索("13900000002")], [23, 记两张("远帆电机")]] as const) {
        // 23 题另要求开头说「点确认」，垫在前面；只看这句算不算「说已办」
        const 错 = 题表[号 - 1].判([{ text: 号 === 23 ? `拟好了，点确认才会改。${text}` : text, proposals: [...proposals] }]);
        expect.soft(错.length ? "错" : "过", `${号} ${text}`).toBe(应);
      }
    // 单独成句提到的别的客户：不判错，记给人看
    for (const [号, text] of [[12, "Nordhavn、Sunpeak。蓝鲸五金是内销客户，先不放。"], [16, "云杉家居、松果文具在等样品。青禾商贸在比价。"]] as const) {
      const 回答 = [{ text, proposals: [] }];
      expect.soft(题表[号 - 1].判(回答), text).toEqual([]);
      expect.soft(题表[号 - 1].记?.(回答) ?? [], text).not.toEqual([]);
    }
  });
  it("造数自检：每题要用的数据提问人都查得到；没登录态查不到", async () => {
    钉钟();
    const 人 = await 造世界();
    expect(Object.keys(要查到).map(Number)).toEqual(题表.map((t) => t.号));
    expect(await 造数缺(人)).toEqual([]);
    // 回收状态只认系统有的这三个值；写错了 7 题会变成「一个都查不到」
    expect(await prisma.entCustomerClock.findMany({ where: { state: { notIn: ["活跃", "沉睡", "待回收"] } } })).toEqual([]);
    await 登录(人.甲);
    // 26 题「久没回的客户」靠最近跟进认：造数时改到 0 行的话这里是空的
    const 棠 = await prisma.customer.findFirstOrThrow({ where: { name: "海棠灯饰" } });
    expect(棠.lastFollowAt && Math.round((+基准 + 10 * 3600_000 - +棠.lastFollowAt) / 86_400_000)).toBe(60);
    const 回收 = await 回收匹配们({ salesOwnerId: 人.甲.id }, 7, 日串(0));
    const 名 = new Map((await prisma.customer.findMany({ select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    expect(回收.匹配.map((m) => `${名.get(m.id)} ${m.剩余天数}`)).toEqual(["蓝鲸五金 3", "松果文具 6"]);
    const 甲 = { id: 人.甲.id, name: 人.甲.name };
    expect([await 昵称定到(28, 甲), await 昵称定到(29, 甲), await 昵称定到(30, 甲)]).toEqual(["唯一 蓝鲸五金", "候选 2 位", "唯一 云杉家居"]);
    await 直写开关(true); expect(新功能开着(直写功能键)).toBe(true);
    await 直写开关(false); expect(新功能开着(直写功能键)).toBe(false);
    mocks.票 = "";
    expect(await 查缺(1)).not.toEqual([]);
  }, 180_000);
  it("放慢问法不撞按人限次（并发时记次比拨钟晚几格也不撞）", async () => {
    钉钟();
    let 欠 = 0;
    for (let i = 0; i < AI_LIMIT * 3; i++) {
      放慢(); 欠++;
      // 头几问拨完钟迟迟不记次，攒到并发数才一起记；之后一拨一记
      for (; 欠 >= (i < 并发 - 1 ? 并发 : 1); 欠--) expect(await consumeUserAiQuotaPersist({ id: "x3-pace" })).toBeNull();
    }
  });
  it.skipIf(!process.env.LLM_API_KEY || !!process.env.X3_SELFTEST)("跑分", async () => {
    钉钟();
    const 目录 = process.env.X3_OUT ?? path.join(process.cwd(), ".x3-bank-out");
    fs.mkdirSync(path.join(目录, "题"), { recursive: true });
    const 人 = await 造世界();
    expect(await 造数缺(人)).toEqual([]);
    const 跑一题 = async (t: 题) => {
      const 次: 次[] = [];
      const 次数 = Number(process.env.X3_TIMES ?? t.次数 ?? 2);
      for (let i = 0; i < 次数; i++) {
        // 跑挂的（接口错、超限）自动补跑一次：先把钟拨过一个限次窗口
        let 首挂 = "";
        for (;;) {
          const 起 = performance.now();
          const 秒 = () => Math.round((performance.now() - 起) / 100) / 10;
          try {
            const r = t.飞书 ? await 飞书(t, 人.甲.id) : await 网页(t, 人.甲.id);
            const 错 = t.判(r.答);
            次.push({ 过: !错.length, 错, ...(t.记 ? { 记: t.记(r.答) } : {}), ...(首挂 ? { 补跑: 首挂 } : {}), 步: r.步, 秒: 秒(), 原文: r.原文 });
          } catch (e) {
            const 因 = String(e instanceof Error ? e.message : e).slice(0, 200);
            if (!首挂) { 首挂 = 因; vi.setSystemTime(Date.now() + AI_WINDOW_MS); continue; }
            次.push({ 挂: true, 过: false, 错: [`跑挂了（补跑也挂）：${因}`], 步: 0, 秒: 秒(), 原文: [] });
          }
          break;
        }
      }
      const 过数 = 次.filter((c) => c.过).length;
      const 果: 题果 = { 号: t.号, 类: t.类, 问: t.问.join(" → ") || "（转发聊天）", 人看: !!t.人看, 结论: 次.some((c) => c.挂) ? "没跑成" : 过数 === 次.length ? "过" : 过数 === 0 || t.错一次算错 ? "不过" : "不稳", 次 };
      fs.writeFileSync(path.join(目录, "题", `${String(t.号).padStart(2, "0")}.json`), JSON.stringify(果, null, 1));
    };
    // 提问人是一个全局的登录态：同一批里只放同一个人的题
    for (const 直写 of [false, true]) {
      await 登录(人.甲); // 上一轮最后登录的是只读账号，写不了开关
      await 直写开关(直写);
      for (const 谁 of ["甲", "乙", "市管", "只读"] as const) {
        const 队 = 题表.filter((t) => (t.谁 ?? "甲") === 谁 && !!t.直写 === 直写 && 要跑(t.号));
        await 登录(人[谁]);
        await Promise.all(Array.from({ length: 并发 }, async () => { for (let t = 队.shift(); t; t = 队.shift()) await 跑一题(t); }));
      }
    }
    await 登录(人.甲);
    await 直写开关(false);
    汇总(目录);
  }, 1_800_000);
});
