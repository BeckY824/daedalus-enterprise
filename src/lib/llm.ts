import { CompletionStream, 流式看门 } from "./llm-stream";
import { 已知AI用完, 记AI余额 } from "./ai-credit-cache";
/**
 * LLM 调用层 —— 任何 OpenAI 兼容接口（DeepSeek 官方、OpenAI、中转站、本地 Ollama…）。
 * 配置（Key、接口地址、模型名从哪来）在 llm-config.ts，这里原样转出，调用方只认这一个入口。
 *
 * 几条用真实回归换来的规矩：
 *   1. 显式传 max_tokens 与超时——不传时实际上限取决于网关自己的默认值，
 *      不透明也不一致，"输出被截断"和"模型没遵循格式"两种失败会混在一起
 *   2. response_format=json_object 失败时降级为普通调用（部分网关不支持该参数）
 *   3. 返回内容先剥代码围栏再解析；仍不是合法 JSON 时带着原始输出重试一次
 *
 * 只在 Server Action / 服务端调用，key 不会下发到浏览器。
 */
import { getBusiness } from "./business";
import { 记托管版一次 } from "./tenant/ai-cost";
import { 当前计量, 内容字符数, 记请求字符, 记模型用量, 截断超长输入, 标超时 } from "./enterprise/credit-meter-ctx";
import { 有DSML, 解析DSML } from "./llm-dsml";
import { 抹掉密钥 } from "./secret";
import { AI报错人话, 旧网关上游状态 } from "./llm-error-text";
import { 记调用, 记调用失败, 记输入字符, 记结束原因, 记流状态, 记流中断, 标已记 } from "./ai-call-log";
import type { AI功能 } from "./ai-features";
import { getLlmConfig, type LlmConfig } from "./llm-config";
import { 降输出上限, type 输出封顶 } from "./llm-token-cap";
import { 本地模式 } from "./desktop/cloud";
import { 视图外部拦 } from "./enterprise/view-as";
import { 换断供话, 记上游错, 记AI恢复 } from "./enterprise/ai-balance";
import { 备用给多久, 备用模型名, 到截止, 换备用的原因 } from "./llm-fallback";

export * from "./llm-config";
export { AI报错人话 };

export function stripCodeFence(text: string): string {
  let t = text.trim();
  if (t.startsWith("```")) {
    const lines = t.split("\n").slice(1);
    if (lines.length && lines[lines.length - 1].trim().startsWith("```")) lines.pop();
    t = lines.join("\n");
  }
  return t.trim();
}

/** 系统提示词：业务简介来自设置页，改一段话所有 AI 功能一起换语境 */
export function buildSystemPrompt(brief: string): string {
  return (
    "你是 CRM 系统的录入与分析助手，协助你管理客户与业务。业务简介：" + brief + "\n" +
    "严格依据用户提供的信息作答，禁止编造事实。" +
    "必须只输出用户要求的 JSON，不要输出任何 JSON 之外的文字、解释或 Markdown 代码块标记。"
  );
}

type ChatOpts = {
  /**
   * 推理模型（如 deepseek-v4-flash）的 max_tokens 会先被思维链（reasoning_content）
   * 消耗，给小了正文直接为空（finish_reason=length）——真实踩坑：给 200 时
   * 371 字符的思维链就把预算吃光了。默认给足，别按"预期输出长度"来省。
   */
  maxTokens?: number;
  temperature?: number;
  /** 默认 60 秒。CRM 的 prompt 都不大，卡住时要快速失败而不是让销售干等 */
  timeoutMs?: number;
  /** 上游取消（用户按 Esc）时中断请求 */
  signal?: AbortSignal;
  /** 这次调用改用哪个模型。必须是 resolveModel 校验过的名字 */
  model?: string;
  /**
   * 这次调用是哪个功能发起的（ask / brief / parse…），只进成本账，不影响请求。
   * 不填也能用——只是回头算「哪块烧得最凶」时这一行归不了类。
   */
  feature?: AI功能;
  /** 背调里这是 6 步的哪一步（lib/research/run.ts）。只有背调走的 gateway-model.ts 会带成 X-Research-Stage，这里的 chatRaw 不看 */
  researchStage?: string;
  /**
   * **这一次属于哪个问题。** 同一个问题的每一步（agent 决策、工具、最终回答）都带同一个，
   * 网关据此只扣一次——价格页那句「一次提问算一次」的实现就在这一对头上
   * （见 lib/tenant/credits.ts 的 按问题扣一次）。
   *
   * 不填也能用：网关认不出就退回「一次调用扣一次」的老口径。自己填 Key 的人
   * （BYOK、自部署）根本不走我们的网关，这个头对上游是个无害的多余字段。
   */
  requestId?: string;
  /**
   * false = 关掉推理模型的思维链（DeepSeek 的 thinking 参数）。
   * agent 的每步决策只是选工具、填参数，让它"想"一分钟是浪费：真实测过同一段
   * 上下文开着思维链 24~73 秒、关掉 3 秒。最终回答仍开着，质量要紧。
   * 网关不认这个参数时会 4xx，调用方降级重试时去掉它。
   */
  thinking?: false;
  /**
   * true = 只发一次：超时不重发、5xx 不重发、不降级换协议、坏 JSON 不让模型修。等不到就按 timeoutMs 失败（D2 补画像建议：
   * 浏览器在等，等多久是写死的，不能叠出 60–120 秒）
   */
  不重发?: true;
  不换备用?: true; // 设置页测试连接用：测的就是填的这个模型，备用顶上去会把坏的报成好的（T-0869）；自己的重发照旧
  /** 一个请求里连着调好几次的（粘贴分批）：到这个时刻（毫秒）为止：每趟最多等到这里，过了不再发（重发、换备用、修 JSON、降级都算），见 llm-fallback.ts 分批截止 */
  总截止?: number;
  /** 只有 chatTextStream 看：写满 max_tokens 时照样交回正文并叫一次它，由调用方告诉人没写完。不给、或一个字没写出来 = 抛 被截断 */
  写满了?: () => void;
  /** 实际发出的 max_tokens（含思考预算）最多多少；上游嫌大时降到 被拒退回 再试一次。不给 = 照旧（llm-token-cap.ts） */
  封顶?: 输出封顶;
};

const DEFAULT_MAX_TOKENS = 4000;
/** 模型修过一次还是没回合法 JSON 时给人看的话。不带模型原文（10-24） */
export const JSON格式不对 = "AI 返回格式不对，请重试";

/**
 * 下面两张表记的都是「试探出来的模型行为」。
 *
 * **键是「接口地址 + 模型名」，不是光模型名。**
 * 这两张表是进程级的，而托管版一个进程伺候所有工作区。只按模型名记的话，
 * A 工作区对着自己的中转站试出来的结论，会套到 B 工作区头上——而同一个
 * 「deepseek-chat」在两家中转站上的行为完全可能不一样（一家能关思维链、
 * 一家不能）。那样 B 要么白发一个会被 400 的参数，要么被多扣 2500 的预算。
 *
 * 反过来，**同一个接口地址 + 同一个模型就该共享**：那本来就是同一个上游，
 * 试探一次的结论对谁都成立，这正是这层缓存存在的理由。所以不按工作区分，
 * 按上游分——这才是这件事真正的归属。
 */
function 上游键(cfg: LlmConfig, model: string): string {
  return `${cfg.baseUrl}|${model}`;
}

/**
 * 记住哪些模型不认 thinking 参数。
 *
 * 中转站上的推理模型分两类：一类可以 {"type":"disabled"} 关掉思维链，另一类
 * 「始终思考」，带上这个参数直接 400。光靠调用方 catch 后重试是不够的——
 *   1. agent 循环最多 6 步，每步都要先失败一次再重试，一个问题白跑 6 个往返
 *   2. 更糟的是 chatMessagesJSON 里「模型没输出合法 JSON」那条恢复路径，
 *      它用的还是原始 opts，等于把刚刚失败的参数又加回去，于是 400 冒到界面上
 * 所以把结论记在这里：某个上游的某个模型拒绝过一次，之后就不再给它带这个参数。
 * 进程内缓存，重启后重新试探一次，代价是一个请求。
 */
const 不认thinking = new Set<string>();
/** 中转站不认 stream_options.include_usage 的上游键：400/422 报错后记下，后面不再带（只在计量模式才会带这个参数） */
const 不认用量 = new Set<string>();

/**
 * 见过思维链的模型。
 *
 * max_tokens 是「思考 + 正文」共用的预算，不是正文的预算。实测一个只要求输出
 * {"ok":true} 的请求就烧掉 92 个 reasoning token——给 100 的额度时
 * finish_reason 直接是 length，正文被截断，JSON.parse 失败，
 * 界面上显示「AI 返回内容不是合法 JSON：」后面空空如也，查不出原因。
 *
 * 所以对这类模型额外加一笔思考预算。调用方给的 maxTokens 是它对**正文**的预期，
 * 这个语义不该因为换了个会思考的模型就变味。
 */
const 思考模型 = new Set<string>();
const 思考预算 = 2500;

/** 测试用：把试探出来的结论清掉，让下一次重新试 */
export function 重置模型探测() {
  不认thinking.clear();
  不认用量.clear();
  思考模型.clear();
}

/** 这个错是不是「模型回答被 max_tokens 截断」（finish_reason=length）：调用方可换更大的预算再来一次 */
export function 是被截断(e: unknown): boolean {
  return !!e && typeof e === "object" && (e as { 被截断?: boolean }).被截断 === true;
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/**
 * 原生 function calling 用的消息。比 ChatMessage 多两种形状：
 *   assistant 带 tool_calls —— 模型说「我要调这几个工具」
 *   role: "tool"           —— 我们把那次调用的结果交回去（靠 tool_call_id 对上）
 */
export type ToolMessage =
  | ChatMessage
  | { role: "assistant"; content: string | null; tool_calls: 工具调用[] }
  | { role: "tool"; content: string; tool_call_id: string };

export type 工具调用 = { id: string; type: "function"; function: { name: string; arguments: string } };
export type 工具声明 = { type: "function"; function: { name: string; description: string; parameters: unknown } };

/**
 * 第一次等多久就重发（见 chatRaw）。导出给测试改小。
 * 实测（2026-10-02）：「AI 解析」同一份请求跑 6 次，正常 9–14 秒，3 次卡了 140–235 秒；agent 决策正常 2–3 秒。
 * 非流式要等整段写完才回：短的（≤2000，agent 决策）15 秒，中等（≤4000，解析 / 简报）45 秒；流式收到响应头就算回音，20 秒（正文见 llm-stream.ts 流式看门）。
 * 短输出 25 → 15 秒（2026-10-06 G.3 实测）：同一份决策请求直打 5 次，4 次 2–4 秒回、1 次 60 秒没回音，等 25 秒才重发常常白等
 */
export const 首字等待毫秒 = { 流式: 20_000, 短输出: 15_000, 中输出: 45_000 };
/** 重发时「至少给多久」（见 chatRaw主 的 还剩；换备用按输出长度另给，见 llm-fallback.ts 备用给多久）。导出给测试改小 */
export const 重发时限 = { 保底: 15_000 };

/** 按 Response 记「这次实际发给了哪个模型」：换了备用，用量 / 思考能力 / 明细都要记在备用头上（并发互不串） */
const 实际模型表 = new WeakMap<object, string>();
function 实际模型(res: object, 默认: string): string {
  return 实际模型表.get(res) ?? 默认;
}

/** 流式那一趟的时限挂在 Response 上，读正文的（chatTextStream）接着用、读完收掉 */
const 看门表 = new WeakMap<object, 流式看门>();

/** 一次 chatRaw 里主 / 备两趟共用的计时与换备用状态（总超时只算一份，从 起 起算） */
type 换备状态 = { 起: number; 备: string | null; 已换: boolean; 主错?: unknown };

export class AI连不上 extends Error {} // 请求没拿到任何回包（断网、地址不通）：按类型认，别比文字
/**
 * 所有对话请求的出口。主模型超时 / 5xx 重发仍失败 / 429，且设了 LLM_FALLBACK_MODEL 时，换备用模型只发一次（llm-fallback.ts）；
 * 备用也失败就抛主模型那次的原错误（话术不变），人点停则照抛。不设变量时这里什么都不多做。
 * 总等待不翻倍：主、备共用一份总超时，超时路径里主模型最后一趟重发直接改发备用。备用拿「还剩」，不够写完的按输出长度补到够（T-0869，备用给多久）。
 */
async function chatRaw(cfg: LlmConfig, messages: ToolMessage[], opts: ChatOpts, useJsonFormat: boolean, stream: boolean, tools?: 工具声明[]): Promise<Response> {
  if (到截止(opts)) throw Object.assign(new Error("AI 响应超时，请稍后重试"), { name: "TimeoutError" });
  const 备 = opts.不换备用 ? null : 备用模型名();
  const 状态: 换备状态 = { 起: Date.now(), 备: 备 && !opts.不重发 && 备 !== (opts.model ?? cfg.model) ? 备 : null, 已换: false };
  try {
    return await chatRaw主(cfg, messages, opts, useJsonFormat, stream, tools, 状态);
  } catch (e) {
    // 超时路径已在 chatRaw主 里把最后一趟改发了备用：备用也没成，抛主模型那次的原错误，人点停照抛
    if (状态.已换) throw e instanceof Error && e.name === "AbortError" ? e : await 换断供话(cfg, 状态.主错 ?? e, e);
    const 因 = 备 ? 换备用的原因(e, opts) : null;
    if (!备 || !因 || 备 === (opts.model ?? cfg.model)) throw await 换断供话(cfg, e);
    console.warn(`[llm] 换备用模型 ${备}：${因}`);
    try {
      return await chatRaw主(cfg, messages, { ...opts, model: 备, 不重发: true }, useJsonFormat, stream, tools, { 起: 状态.起, 备: null, 已换: true });
    } catch (e2) {
      throw e2 instanceof Error && e2.name === "AbortError" ? e2 : await 换断供话(cfg, e, e2);
    }
  }
}

async function chatRaw主(cfg: LlmConfig, messages: ToolMessage[], opts: ChatOpts, useJsonFormat: boolean, stream: boolean, tools?: 工具声明[], 状态: 换备状态 = { 起: Date.now(), 备: null, 已换: false }): Promise<Response> {
  await 视图外部拦(); // 切换视图（只读预览）不调模型：入口各自拦了，这里是所有对话请求的出口，兜底
  // 超长输入截断（P2-L1j）：只有计量模式（有计量上下文）才截；没有上下文这一行什么都不做，请求体一字不差
  if (当前计量()) messages = 截断超长输入(messages, tools?.length ? JSON.stringify(tools).length : 0);
  const 云端网关 = /\/api\/gateway\/v1\/?$/.test(cfg.baseUrl);
  if (云端网关 && 已知AI用完(cfg, opts.requestId)) throw Object.assign(new Error("AI 次数用完了，可在设置刷新余额或填自己的模型 API Key"), { status: 402 });
  let 模型 = opts.model ?? cfg.model;
  /*
    直连 OpenAI 官方接口（设置里选了「OpenAI（GPT）」）：它的 gpt-5 系列不认 max_tokens（要 max_completion_tokens，
    同样是「思考 + 正文」共用，所以一开始就加思考预算，不等 usage 里看见 reasoning_tokens 再补）、
    temperature 只认默认值、不认 thinking 字段。不避开的话「测试连接」第一下就是 400。
    只认官方这一个地址：中转站上同名的 gpt-5.5 照旧走老路，那边认 max_tokens
  */
  const 官方 = /^https:\/\/api\.openai\.com\/v1\/?$/i.test(cfg.baseUrl.trim());
  // 请求体按模型造：超时路径换备用时要整份重造（思考预算、不认 thinking、不认用量都按「上游 + 模型」各记各的）
  const 造体 = (m: string): { 键: string; body: Record<string, unknown> } => {
    const k = 上游键(cfg, m);
    const 预算 = Math.min((opts.maxTokens ?? DEFAULT_MAX_TOKENS) + (官方 || 思考模型.has(k) ? 思考预算 : 0), opts.封顶?.最多 ?? Infinity);
    const b: Record<string, unknown> = 官方
      ? { model: m, messages, max_completion_tokens: 预算 }
      : { model: m, messages, temperature: opts.temperature ?? 0.3, max_tokens: 预算 };
    if (tools?.length) {
      b.tools = tools;
      b.tool_choice = "auto";
    }
    // 带着 tools 时不能再要 json_object：两个一起发，多数网关会二选一地忽略掉其中一个
    if (useJsonFormat && !tools?.length) b.response_format = { type: "json_object" };
    if (opts.thinking === false && !官方 && !不认thinking.has(k)) b.thinking = { type: "disabled" };
    if (stream) b.stream = true;
    // 流式要 usage 才能按实耗结算：只有计量模式（有授权文件）才带，没授权时请求体和以前一字不差
    if (stream && 当前计量() && !不认用量.has(k)) b.stream_options = { include_usage: true };
    return { 键: k, body: b };
  };
  let { 键, body } = 造体(模型);
  /*
    两个只有我们自己的网关会看的头。对别家上游（DeepSeek 直连、第三方中转）是多余字段，
    HTTP 的规矩是不认识的头忽略掉，所以无条件带上比「判断是不是我们的网关」更稳——
    后者要拿 baseUrl 做字符串匹配，而那个地址是用户在设置里填的。
      X-Question-Id —— 这一次属于哪个问题（不用 X-Request-Id：那个名字网关和 CDN 自己会注入），网关据此一个问题只扣一次
      X-Feature    —— 哪个功能发起的，只进成本账。名字要和网关那份白名单对得上
  */
  const 额外头: Record<string, string> = {};
  if (opts.requestId) 额外头["X-Question-Id"] = opts.requestId;
  if (opts.feature) 额外头["X-Feature"] = opts.feature;
  /*
    等不到就快点重发一次（2026-10-02 实测）：中转站偶尔对同一份请求卡 30–200 秒才回第一个字，
    原样重发通常 3 秒内就回来了。原来干等满 60 / 120 秒，用户对着「在想」等两分钟。
    只对「本该很快回来」的请求这么做：流式（fetch 在收到响应头时就返回）和输出不超过 4000 的非流式；
    要长篇输出的（粘贴整理 8000 token）照旧等满。重发带着同一个问题编号，网关不会多扣次数。
  */
  const 总超时 = Math.min(opts.timeoutMs ?? 60_000, (opts.总截止 ?? Infinity) - Date.now());
  // 按调用方要的输出长度判（body.max_tokens 里可能叠了思考预算）：粘贴大名单那种 8000 的照旧等满
  const 该快 = stream || (opts.maxTokens ?? DEFAULT_MAX_TOKENS) <= 4_000;
  // agent 每一步决策（1500）正常 2–3 秒，25 秒就算卡住；解析 / 简报（默认 4000）正常 9–14 秒，给 45 秒
  const 要多长 = opts.maxTokens ?? DEFAULT_MAX_TOKENS;
  const 首轮 = opts.不重发 ? 总超时 : 该快 ? Math.min(总超时, stream ? 首字等待毫秒.流式 : 要多长 <= 2_000 ? 首字等待毫秒.短输出 : 首字等待毫秒.中输出) : 总超时;
  const 发 = async (给: number) => {
    const 等 = Math.min(给, (opts.总截止 ?? Infinity) - Date.now());
    const 门 = stream ? new 流式看门(等) : null; // 流式：等 只管到响应头，正文另算（T-0891）；非流式照旧一个时限管到读完
    const 时限 = 门?.signal ?? AbortSignal.timeout(等);
    const 到 = Math.max(状态.起 + 总超时, Date.now() + 等);
    try {
      const r = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}`, ...额外头 },
        body: JSON.stringify(body),
        signal: opts.signal ? AbortSignal.any([opts.signal, 时限]) : 时限,
      });
      if (门 && r.ok) { 门.收到响应头(到 - Date.now()); 看门表.set(r, 门); }
      return r;
    } catch (e) { 门?.收工(); throw e; }
  };
  let res: Response;
  const 起 = 状态.起;
  /** 重发给多久：总共还剩多少就给多少，至少 15 秒（原来写成 总超时 − 首轮，502 秒回时长输出的重发只剩 15 秒，第四轮 B1） */
  const 还剩 = () => (状态.已换 ? 备用给多久(要多长, 总超时 - (Date.now() - 起), 重发时限.保底) : Math.max(重发时限.保底, 总超时 - (Date.now() - 起)));
  /*
    5xx 重发只在一次都没重发过时做（第三轮 B5：原来超时重发和 5xx 重发叠起来）。
    超时重发（2026-10-06 G.3）：中转站约五分之一的请求会卡住，只重发一次的话连卡两次（约 4%）就是「超时没回音」，
    还白扣了次数。**短请求**（agent 每一步决策、流式回答，正常几秒回）最多重发两次：第二次照首轮的快等，第三次给剩下的全部时间。
    中等长度的（AI 解析、简报，正常 9–14 秒、首等 45 秒）照旧最多两趟——再多一趟人要等两分钟（J-139）。
    几次都带同一个问题编号，网关只扣一次
  */
  const 最多 = opts.不重发 ? 1 : stream || 要多长 <= 2_000 ? 3 : 2;
  let 重发过 = false;
  /** 没拿到回包：记一行失败（T-0651），回该抛的错 */
  const 没发成 = (e: unknown): unknown => {
    记调用失败(e, 模型, opts.feature, 起);
    // 超时、人点了停：原样抛，调用方按 name 认（TimeoutError / AbortError）
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return e;
    // 断网时 fetch 抛的是一句英文「fetch failed」，原来直接摆到界面上（2026-10-02 排查 AI B1）
    return 标已记(new AI连不上("连不上 AI 服务，检查一下网络再试"));
  };
  try {
    for (let 第 = 1; ; 第++) {
      try {
        res = await 发(第 === 最多 ? 还剩() : 首轮);
        break;
      } catch (e) {
        const 人停的 = opts.signal?.aborted;
        if (!(e instanceof Error && e.name === "TimeoutError") || 人停的 || 首轮 >= 总超时 || 第 === 最多 || Date.now() - 起 >= 总超时) throw e;
        重发过 = true;
        if (状态.备 && 第 + 1 === 最多 && 模型 !== 状态.备) {
          // 主模型已经把它的时间用在前面几趟了：最后一趟不再赌主模型，直接改发备用，只用「还剩」
          console.warn(`[llm] 换备用模型 ${状态.备}：超时`);
          状态.主错 = e;
          状态.已换 = true;
          模型 = 状态.备;
          ({ 键, body } = 造体(模型));
        } else {
          console.warn(`[llm] ${Math.round(首轮 / 1000)} 秒没等到回音，重发一次（第 ${第 + 1} 次）`);
        }
      }
    }
  } catch (e) {
    throw 没发成(e);
  }
  /*
    502 / 503 / 504：中转站或网关临时出错，原样重发一次（第二轮 AI）。原来 agent 碰到它会退回 JSON 协议「碰巧」救回来，
    现在 agent 不再为 5xx 换协议（换了只是多等），这一跳改在这里做。网关对失败的那次已经退了，重发不会多扣
  */
  if ([502, 503, 504].includes(res.status) && !opts.signal?.aborted && !重发过 && !opts.不重发 && !到截止(opts)) {
    console.warn(`[llm] 上游 ${res.status}，重发一次`);
    await res.body?.cancel().catch(() => {});
    res = await 发(还剩()).catch((e: unknown) => { throw 没发成(e); });
  }
  // 改一下请求体就能过的 4xx，改完重发一次：不认 stream_options（记下、去掉，用量由 记模型用量 按字符兜底）；嫌 max_tokens 大（只管给了 封顶 的）
  while ([400, 422].includes(res.status) && (body.stream_options || opts.封顶) && !opts.signal?.aborted) {
    const 原文 = await res.clone().text().catch(() => "");
    if (body.stream_options && /stream_options|include_usage/i.test(原文)) {
      不认用量.add(键);
      delete body.stream_options;
    } else if (!降输出上限(body, res.status, 原文, opts.封顶)) break;
    await res.body?.cancel().catch(() => {});
    res = await 发(还剩()).catch((e: unknown) => { throw 没发成(e); });
  }
  const 错误正文 = !res.ok ? 抹掉密钥(await res.text(), cfg.apiKey).slice(0, 300) : "";
  if (云端网关) {
    const remaining = res.headers.get("X-Credits-Remaining");
    if (remaining !== null) 记AI余额(cfg, Number(remaining), res.ok ? opts.requestId : undefined);
    // 历史网关会把上游余额不足也透传为402；那不是用户的赠送次数。
    if (res.status === 402 && !旧网关上游状态(错误正文)) 记AI余额(cfg, 0);
  }
  if (!res.ok) {
    const errText = 错误正文;
    // 只有明确指向thinking本身的不支持才缓存，普通参数或tools组合错误不能推断模型能力。
    const thinking不支持 = /thinking|思考|推理/i.test(errText) &&
      /not.support|unsupported|unknown|unrecognized|not.allowed|不支持|不认|不允许/i.test(errText) &&
      !/\btools?\b|function.call/i.test(errText);
    if (body.thinking && (res.status === 400 || res.status === 422) && thinking不支持) {
      不认thinking.add(键);
      console.warn(`[llm] 模型 ${模型} 在 ${cfg.baseUrl} 上不支持关闭思考，后续不再发送该参数`);
    }
    /*
      走我们网关的（桌面端）说人话；自己填 Key 的（自部署、网页设置里测连接）照旧给原文——
      那些人要靠这串原文去查自己的接口哪里不对（Key 已抹掉）。只给设置页测试连接（不换备用），别处抛的只带状态码、类型（T-1061）
    */
    // 认的是「这次打的是不是我们的网关」，不是「是不是桌面端」：桌面端也能自己填 Key（复查 R：原来 Key 填错了被叫去退出重登我们的账号）
    const 网关的 = /\/api\/gateway\/v1\/?$/.test(cfg.baseUrl) || /"type"\s*:\s*"gateway_error"/.test(errText);
    const 简 = `接口返回 ${res.status}（${errText.match(/"type"\s*:\s*"([\w.-]{1,40})"/)?.[1] ?? "没给类型"}）`; if (!网关的) console.warn(`[llm] ${简}`);
    记调用失败({ status: res.status }, 模型, opts.feature, 起);
    const 错 = Object.assign(new Error(网关的 ? AI报错人话(res.status, errText) : opts.不换备用 ? `接口返回 ${res.status}：${errText}` : 简), { status: res.status });
    throw opts.不换备用 ? 错 : 记上游错(错, res.status, errText); // 余额不足等整次没成再认（chatRaw）；测试连接照给原文、不发通知（T-0925）
  }
  if (!opts.不换备用) await 记AI恢复(cfg, 起);
  // 点数计量（P2-L1e）：只有入口外层开了计量上下文才记；没开（c2 现在所有调用）这一行什么都不做。
  // 这里只记「这次请求发了多少字符」，回包要读完才有 usage，由调用方读完后调 记模型用量
  const 请求字符 = messages.reduce((n, m) => n + 内容字符数(m.content), 0) + (tools?.length ? JSON.stringify(tools).length : 0);
  if (当前计量()) 记请求字符(res, 请求字符);
  // AI 调用明细（1214A-09）：只记下请求字符数，回包读完由调用方调 记调用（有 usage 记实数，没有按字符估）
  记输入字符(res, 请求字符, 起, 模型); // 起点和实际用的模型也挂在 res 上，记账（记调用）按 res 取（T-0651）
  实际模型表.set(res, 模型);
  return res;
}

async function chatOnce(cfg: LlmConfig, system: string, prompt: string, opts: ChatOpts, useJsonFormat: boolean): Promise<string> {
  return chatMessagesOnce(cfg, [{ role: "system", content: system }, { role: "user", content: prompt }], opts, useJsonFormat);
}

/**
 * 读回模型接口的 JSON。读不出来的（酒店 / 公司网的登录页、反代回的 HTML）说人话，不摆英文的 SyntaxError（第二轮 AI）
 */
async function 读回JSON<T>(res: Response): Promise<T> {
  const text = await res.text().catch((e) => {
    // 超时、人点了停：原样抛，调用方按 name 认；其余是正文收到一半断了，不把英文原话给人看
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw e;
    throw new Error("AI 服务回到一半断开了，再试一次");
  });
  try {
    const j = JSON.parse(text) as T;
    记结束原因(res, j);
    return j;
  } catch {
    console.warn(`[llm] 回来的不是 JSON（${res.status}，${text.length} 字）`); // 控制台不带上游正文（T-1061）：里面可能原样带着送去的客户内容
    throw Object.assign(new Error("AI 服务回来的东西看不懂（可能网络被拦了，比如要先登录的 Wi-Fi），换个网络或稍后再试"), { 格式不对: true });
  }
}

async function chatMessagesOnce(cfg: LlmConfig, messages: ToolMessage[], opts: ChatOpts, useJsonFormat: boolean): Promise<string> {
  const res = await chatRaw(cfg, messages, opts, useJsonFormat, false);
  const data = await 读回JSON<{
    choices?: { message?: { content?: string }; finish_reason?: string }[];
    usage?: { completion_tokens_details?: { reasoning_tokens?: number } };
  }>(res);
  const model = 实际模型(res, opts.model ?? cfg.model); // 换了备用就是备用：思考能力、用量、明细都记它头上
  const 键 = 上游键(cfg, model);

  // 这个上游的这个模型会思考：记下来，之后给它的预算都加上思考那一笔
  if ((data.usage?.completion_tokens_details?.reasoning_tokens ?? 0) > 0 && !思考模型.has(键)) {
    思考模型.add(键);
    console.warn(`[llm] 模型 ${model} 在 ${cfg.baseUrl} 上会输出思维链，后续 max_tokens 额外加 ${思考预算}`);
  }

  // 成本账。fire-and-forget，不 await、不判断成败——记不上不该影响这次回答
  await 记托管版一次(data, model, opts.feature);
  记模型用量(res, (data as { usage?: unknown }).usage, (data.choices?.[0]?.message?.content ?? "").length, model);
  记调用(res, (data as { usage?: unknown }).usage, (data.choices?.[0]?.message?.content ?? "").length, model, opts.feature);

  const choice = data.choices?.[0];
  const content = (choice?.message?.content ?? "").trim();
  // 200 但什么都没回（choices 空）：原来往下走成「不是合法 JSON：」后面空着
  if (!choice) throw new Error("AI 这次什么都没回，再试一次");

  /**
   * 被 max_tokens 截断。必须在这里就炸出来，不能把半截内容交给 JSON.parse：
   * 那样报的是「返回内容不是合法 JSON」，把「额度不够」说成「模型不听话」，
   * 方向完全错，线上排查会绕很久。调用方接住之后重试，那时预算已经加上去了。
   */
  if (choice?.finish_reason === "length") {
    // 话不再叫人「缩短内容」（T-0693：录音转写没法缩，教练看到只能干瞪眼）；被截断 的标记给调用方认，好换更大预算再来一次
    throw 标已记(Object.assign(new Error(`AI 这次回答没写完就被截断了（模型 ${model}），请再试一次`), { 被截断: true })); // 上面 记调用 已记过「截断」，整轮别再补一行
  }
  return content;
}

/**
 * 多轮对话版的 JSON 调用：给 agent 循环用（system + 历史 + 工具结果）。
 * 同样带「不支持 json_object 就降级」和「坏 JSON 重试一次」两道保险。
 */
/** 降级（去掉 response_format / thinking 再来一次）只救得了「请求体不被认」的 4xx；这几种换了也一样 */
function 换协议也没用(e: unknown): boolean {
  const { status: st = 0, 不降级 = false } = e as { status?: number; 不降级?: boolean }; // 不降级：AI 账户余额不足（ai-balance.ts）
  return 不降级 || st >= 500 || st === 429 || st === 401 || st === 402 || st === 403;
}
/** 修 JSON 那一步的降级：再加上超时和人点了停 */
function 不该降级(e: unknown): boolean {
  return 换协议也没用(e) || (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError"));
}

/** 超时换成人话再抛（首发、降级、修 JSON 都走这句，T-0894：原来修 JSON 那次把接口库的英文原话摆到界面上）；别的错原样 */
const 超时说人话 = (e: unknown): unknown => (e instanceof Error && e.name === "TimeoutError" ? 标超时(Object.assign(new Error("AI 响应超时，请稍后重试"), { name: "TimeoutError" })) : e);

export async function chatMessagesJSON(messages: ToolMessage[], opts: ChatOpts = {}): Promise<unknown> {
  const cfg = await getLlmConfig();
  if (!cfg) throw new Error(AI未启用说法());
  let content: string;
  try {
    content = await chatMessagesOnce(cfg, messages, opts, true);
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw 超时说人话(e);
    // 换个请求体也救不回来的（5xx 已在 chatRaw 重发过、限流、令牌 / 权限）：直接抛，别给出错的上游再加一轮（第三轮 B5）
    if (换协议也没用(e)) throw e;
    // 网关不认 response_format / thinking 时是 4xx：两个都去掉再试一次
    console.warn(`[llm] JSON 调用失败，降级重试：${(e as { status?: number } | null)?.status ?? "无状态码"} ${e instanceof Error ? e.name : typeof e}`);
    content = await chatMessagesOnce(cfg, messages, { ...opts, thinking: undefined }, false).catch((e2) => { throw 超时说人话(e2); });
  }
  try {
    return JSON.parse(stripCodeFence(content));
  } catch {
    const retry = await chatMessagesOnce(cfg, [...messages, { role: "assistant", content }, { role: "user", content: "你上一次的输出不是合法 JSON，请只输出严格合法的 JSON。" }], opts, true).catch((e) => {
      // 降级只救「请求体不被认」；超时、人点停、5xx / 429 / 令牌这些换协议也没用，直接抛（第四轮 B2）
      if (不该降级(e)) throw e;
      return chatMessagesOnce(cfg, messages, opts, false);
    }).catch((e) => { throw 超时说人话(e); });
    try {
      return JSON.parse(stripCodeFence(retry));
    } catch {
      // 模型原文不进错误信息：它会经 /api/ai/stream 原样摆到界面上，还可能带客户内容。日志只记字数（10-24 质量 #146 审查）
      console.warn(`[llm] JSON 修过一次仍解析不了（${retry.length} 字）`);
      throw Object.assign(new Error(JSON格式不对), { 格式不对: true });
    }
  }
}

/**
 * 一轮**原生 function calling**。
 *
 * 和 chatMessagesJSON 的区别：那边是我们规定一套 JSON 格式、求模型照着填；
 * 这边把工具表按 OpenAI 的 `tools` 字段发过去，模型走的是它自己训练过的那条路。
 * 小模型在这件事上的差距很大——JSON 协议下它要同时记住「格式」和「选哪个工具」，
 * 原生这条只剩后者。
 *
 * 网关或模型不支持时抛错，由调用方退回 JSON 协议那条路（run.ts 里做的）。
 */
export async function chatTools(
  messages: ToolMessage[],
  tools: 工具声明[],
  opts: ChatOpts = {},
): Promise<{ toolCalls: 工具调用[]; text: string }> {
  const cfg = await getLlmConfig();
  if (!cfg) throw new Error(AI未启用说法());
  const res = await chatRaw(cfg, messages, opts, false, false, tools);
  const data = await 读回JSON<{
    choices?: { message?: { content?: string | null; tool_calls?: 工具调用[] }; finish_reason?: string }[];
  }>(res);
  const 模型 = 实际模型(res, opts.model ?? cfg.model);
  await 记托管版一次(data, 模型, opts.feature);
  const m = data.choices?.[0]?.message;
  记模型用量(res, (data as { usage?: unknown }).usage, (m?.content ?? "").length + (当前计量() && m?.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 模型);
  记调用(res, (data as { usage?: unknown }).usage, (m?.content ?? "").length + (m?.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 模型, opts.feature);
  const toolCalls = m?.tool_calls ?? [];
  const text = (m?.content ?? "").trim();
  /*
    中转站没把 DeepSeek 的原生标记转成 tool_calls、原样塞在正文里交回来（2026-09-28 桌面端真碰到的）。
    不认回来的话，这一步就被当成「没调工具」：工具没跑、建议卡没出，回答时它还以为出了。见 llm-dsml.ts
  */
  if (有DSML(text)) {
    const 认 = 解析DSML(text, tools.map((t) => t.function.name));
    // 原生调用存在时以其ID和参数为准，正文中的镜像调用只过滤展示，避免执行两遍。
    if (!toolCalls.length && 认.调用.length) {
      console.warn(`[llm] 工具调用被当正文吐回（DSML），已认回：${认.调用.map((c) => c.function.name).join(",")}`);
    }
    return { toolCalls: toolCalls.length ? toolCalls : 认.调用, text: 认.余下 };
  }
  return { toolCalls, text };
}

/** 流式那条写满 max_tokens 时的收尾：账照记（明细记「截断」），调用方说了写满也要才交回正文，否则抛 被截断 */
function 收写满(res: Response, usage: unknown, text: string, 模型: string, opts: ChatOpts): string {
  if (text) 记模型用量(res, usage, text.length, 模型); // 一个字没写出来的不算点数，和原来一样
  记调用(res, usage, text.length, 模型, opts.feature);
  if (text && opts.写满了) { opts.写满了(); return text; }
  throw 标已记(Object.assign(new Error(text ? `AI 这次回答没写完就被截断了（模型 ${模型}），请再试一次` : "AI 这次想得太久，还没写出回答就到了长度上限，再问一次试试"), { 被截断: true }));
}

/**
 * 流式文本：逐 token 回调，给最终回答用——人看到字一个个出来，而不是等十几秒砸出一整块。
 * 网关不支持 stream 时（响应不是事件流）退化为一次性返回。
 */
export async function chatTextStream(messages: ToolMessage[], opts: ChatOpts, onToken: (text: string) => void): Promise<string> {
  const cfg = await getLlmConfig();
  if (!cfg) throw new Error(AI未启用说法());
  const res = await chatRaw(cfg, messages, opts, false, true);
  const 模型 = 实际模型(res, opts.model ?? cfg.model);
  const 门 = 看门表.get(res);
  const ctype = res.headers.get("content-type") ?? "";
  if (!ctype.includes("text/event-stream") || !res.body) {
    const data = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: unknown } | null;
    门?.收工();
    const text = (data?.choices?.[0]?.message?.content ?? "").trim();
    记结束原因(res, data);
    if (text) onToken(text);
    if (data?.choices?.[0]?.finish_reason === "length") return 收写满(res, data.usage, text, 模型, opts);
    记模型用量(res, data?.usage, text.length, 模型);
    记调用(res, data?.usage, text.length, 模型, opts.feature);
    return text;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const state = new CompletionStream(onToken);
  记流状态(res, state);
  try {
    门?.重计无新字();
    while (!state.done) {
      const { value, done } = await reader.read();
      if (done) { state.push(decoder.decode()); state.finish(); break; }
      const 前 = state.新字数;
      state.push(decoder.decode(value, { stream: true }));
      if (state.新字数 > 前) 门?.重计无新字();
    }
    if (state.写满) return 收写满(res, (state.usage as { usage?: unknown } | undefined)?.usage, state.text.trim(), 模型, opts);
    if (!state.complete) throw new Error("Incomplete stream");
    // 计量模式流式请求带了 stream_options.include_usage；中转站不认或没回 usage 时按字符估（见 credit-meter-ctx）
    记模型用量(res, (state.usage as { usage?: unknown } | undefined)?.usage, state.text.length, 模型);
    记调用(res, (state.usage as { usage?: unknown } | undefined)?.usage, state.text.length, 模型, opts.feature);
    return state.text.trim();
  } catch (e) {
    if (是被截断(e)) throw e; // 收写满 已记过账、话也对
    // 已经说写满了，只是连接没收干净（报错、不发 [DONE] 也不关）：照写满收，不说网络不稳；人点停的除外
    if (state.写满 && !opts.signal?.aborted) return 收写满(res, (state.usage as { usage?: unknown } | undefined)?.usage, state.text.trim(), 模型, opts);
    记流中断(res, e, state.text.length, opts.feature); // 超时 / 截断 / 中断记一行；人点停且没写出字不记（T-0651）
    // 读流时撞上总超时（E-771 第 2 条）：这一次不扣点——不记用量，打超时记号，计量外壳整笔退回
    if (e instanceof Error && e.name === "TimeoutError") throw 标超时(new Error(state.text ? "回答写到一半断了（网络不稳），上面是已经写出来的部分，可以再问一次" : "回答还没开始就断了（网络不稳），再问一次试试"));
    // 已经收到的字也是花了钱的：断开前按已写出的字符记一笔用量（计量时外层按累计结算，不退回）
    if (state.text) {
      记模型用量(res, undefined, state.text.length, 模型);
      记调用(res, undefined, state.text.length, 模型, opts.feature);
    }
    if (e instanceof Error && e.name === "AbortError") throw e;
    throw 标已记(new Error(state.text ? "回答写到一半断了（网络不稳），上面是已经写出来的部分，可以再问一次" : "回答还没开始就断了（网络不稳），再问一次试试"));
  } finally { 门?.收工(); await reader.cancel().catch(() => {}); reader.releaseLock(); }

}

/**
 * 测试连接：发一次最小请求，回显耗时与模型原话。填错地址、key、模型名当场就知道。
 */
export async function testLlm(cfg: LlmConfig): Promise<{ ok: true; ms: number; reply: string } | { ok: false; error: string }> {
  const t0 = Date.now();
  try {
    const reply = await chatOnce(
      cfg,
      "你是连通性测试的应答方。",
      "请只回复两个字：连接正常",
      { maxTokens: 200, timeoutMs: 20_000, 不换备用: true },
      false,
    );
    return { ok: true, ms: Date.now() - t0, reply: reply.slice(0, 100) || "（空回复）" };
  } catch (e) {
    const 话 = e instanceof Error && e.name === "TimeoutError" ? "20 秒内没有响应：检查接口地址是否可达" : e instanceof Error ? e.message : String(e);
    return { ok: false, error: 备用模型名() ? `主模型 ${cfg.model} 没通：${话}` : 话 }; // 设了备用时点名是主模型：平时 AI 还能用是备用在顶
  }
}

/**
 * 调用模型并要求返回 JSON，返回已 parse 的对象。
 * 抛出的 Error 带中文信息，可直接展示给使用者。
 */
export async function chatJSON(prompt: string, opts: ChatOpts = {}): Promise<unknown> {
  const cfg = await getLlmConfig();
  if (!cfg) {
    throw new Error(AI未启用说法());
  }
  const system = buildSystemPrompt((await getBusiness()).brief);
  /*
    这一次 chatJSON 里的几道重试（降级、修 JSON）共用一个问题编号：桌面端走我们的网关，
    网关按编号一个问题只扣一次。原来不带编号，按钮标「1 次」，模型回了坏 JSON 或中转站不认 response_format 时
    实际扣 2–4 次，而且不退（2026-10-02 排查 AI A2）。调用方自己给了编号（同一个问题的多步）就用它的。
  */
  opts = { ...opts, requestId: opts.requestId ?? globalThis.crypto.randomUUID() };

  let content: string;
  try {
    content = await chatOnce(cfg, system, prompt, opts, true);
  } catch (e) {
    // 网关不支持 response_format 时表现为 4xx，降级为普通调用再试一次；
    // 网络/超时类错误也顺带走这条兜底（多花一次调用，换少一类需要人排查的失败）
    if (opts.不重发 || (e instanceof Error && e.name === "TimeoutError")) throw 超时说人话(e);
    // 5xx 在 chatRaw 里已经原样重发过一次了：再降级重试只是给正在出错的上游多加一倍请求
    if (换协议也没用(e)) throw e;
    content = await chatOnce(cfg, system, prompt, opts, false).catch((e2) => { throw 超时说人话(e2); });
  }

  const cleaned = stripCodeFence(content);
  try {
    return JSON.parse(cleaned);
  } catch {
    if (opts.不重发) throw new Error(JSON格式不对);
    // 带着上次的坏输出重试一次，让模型自己修
    const repairPrompt =
      `${prompt}\n\n【注意】你上一次的输出不是合法 JSON：\n${content.slice(0, 500)}\n` +
      "请只输出严格合法的 JSON，不要输出任何其他文字。";
    const retried = stripCodeFence(
      await chatOnce(cfg, system, repairPrompt, opts, true).catch((e) => {
        if (不该降级(e)) throw e;
        return chatOnce(cfg, system, repairPrompt, opts, false);
      }).catch((e) => { throw 超时说人话(e); }),
    );
    try {
      return JSON.parse(retried);
    } catch {
      console.warn(`[llm] JSON 修过一次仍解析不了（${retried.length} 字）`);
      throw new Error(JSON格式不对);
    }
  }
}

/** 没有可用的 AI 配置时那句话。桌面端没有「管理员」也没有「设置管理」：那里是没登录、或登录信息坏了（第二轮 AI） */
function AI未启用说法(): string {
  return 本地模式()
    ? "AI 要先登录云端账号：在设置里退出登录，再登录一次"
    : "AI 功能未启用：请管理员到「设置 → AI 接入」填写接口地址与 API Key";
}
