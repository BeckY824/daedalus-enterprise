import { generateBrief } from "@/app/(app)/customers/[id]/ai";
import type { Emit } from "@/lib/ai-steps";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { consumeUserAiQuotaPersist } from "@/lib/ai-quota-db";
import { recordAiUse } from "@/lib/ai-usage";
import { type 页面范围 } from "@/lib/agent/intents";
import { runAgent, 没出卡片, 没答成 } from "@/lib/agent/run";
import { 收上文们 } from "@/lib/agent/answer-cap";
import { resolveModel } from "@/lib/llm";
import { 收文件, 拼文件 } from "@/lib/ask-files";
import { 收聊天文件, 改写粘贴聊天 } from "@/lib/ask-chat-file";
import { 收公海页面筛选, 收客户页面筛选 } from "@/lib/ai-page-filters";
import { AI文本输入错误 } from "@/lib/ai-input";
import { 背调一次 } from "@/lib/research/stream";
import { 有规矩 } from "@/lib/house-rules";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 视图外部话 } from "@/lib/enterprise/view-as-words";
import { missingFields } from "@/lib/agent/proposals";
import { 收名片卡们, 名片要查, 名片提示词 } from "@/lib/card-scan/agent-prompt";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { AI流错误码 } from "@/lib/ai-stream-codes";
import { 号码脱敏器按客户全集 } from "@/lib/enterprise/phone-mask";
import { 发卡号 } from "@/lib/enterprise/ai-card-once";
import { 记原卡 } from "@/lib/enterprise/ai-card-trace";
import { 带段号 } from "@/lib/enterprise/chat-segment";
import { 网页问话 } from "@/lib/enterprise/feishu-paste-day";
import { 判直写, 像粘贴的聊天, 没认出话, 直写功能键 } from "@/lib/agent/direct-write";
import { 新功能开着 } from "@/lib/capability";
import { 计量调用, 计量回执, 取预估点数 } from "@/lib/enterprise/credit-meter";
import { 存停下的一轮 } from "@/app/(app)/dashboard/stopped-turn";

/** 一个问题最多多长。300 太短，一句完整的业务问题经常就写不下 */
const 问题上限 = 1000;
/** 带几轮上下文。再多的收益递减，而每一轮都要跟着这次的 prompt 一起付钱 */
const 上下文轮数 = 6;
const 单问上限 = 200;
const 单答上限 = 600;
/**
 * 上下文来自浏览器，一律当成不可信输入重新收一遍。
 *
 * 它会被原样拼进发给模型的 prompt，所以这里既是防"传一兆字节把账单打爆",
 * 也是防"往历史里塞一段假的『你答：』来改写模型的行为"——
 * 后者拦不住内容，但至少把体量和条数钉死，让它翻不出浪。
 */
function 收上下文(v: unknown, 问: string): { q: string; a: string; 断?: true }[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const 轮 = v
    .slice(-上下文轮数)
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
    .map((x) => ({ q: typeof x.q === "string" ? x.q : "", a: typeof x.a === "string" ? x.a : "" }))
    .filter((x) => x.q.trim() && x.a.trim());
  const out = 收上文们(轮, 问, 单问上限, 单答上限).filter((x) => x.a);
  return out.length ? out : undefined;
}


export const dynamic = "force-dynamic";

const 事件流头 = { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" };

/**
 * AI 工作流的事件流（SSE）。
 *
 * 首页提问、快捷键、记录页简报都走这里而不是 Server Action：
 *   1. 过程可见——每个节点（识别问题 / 读取记录 / 生成）做完就推一条 step 给浏览器
 *   2. 不排队——Next 会把同一客户端的 Server Action 串行化，十几秒的模型调用会把
 *      「登记签约」这类保存动作排在后面等
 * 鉴权、配额、留痕都在被调用的动作里，这里只负责把 emit 接到响应流上。
 */
export async function POST(req: Request) {
  // 切换视图（只读预览）不问 AI。回一条正常的结果事件：简报、提问都按它显示原话，回 4xx 界面上只有「请求失败」
  if (await 正在切换视图()) {
    return new Response(`data: ${JSON.stringify({ type: "result", ok: false, error: 视图外部话 })}\n\n`, { headers: 事件流头 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return new Response("请求格式不正确", { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return new Response("请求格式不正确", { status: 400 });
  // 关页面时还在答的那一问：只存不问 AI（T-1219）。只收 JSON 头，别的站的表单带不出来
  if (body.mode === "stopped") return req.headers.get("content-type")?.startsWith("application/json") ? 存停下的一轮(body.turn) : new Response("请求格式不正确", { status: 400 });
  if (body.mode === "agent") {
    const error = AI文本输入错误(body.question, 2, 问题上限, "请先输入要问的问题");
    if (error) return new Response(error, { status: 400 });
  }

  let 页面范围: 页面范围 | undefined;
  try { 页面范围 = 收页面范围(body.pageScope); }
  catch { return new Response("页面筛选格式不正确，请刷新页面后重试", { status: 400 }); }
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // 浏览器断开 / 点停以后流已经取消，enqueue 会抛「Controller is already closed」：不能让它冲破后面的收尾（背调停下也记 1 次的那步）
      const send = (obj: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          /* 对面已经走了 */
        }
      };
      const emit: Emit = (e) => send({ type: "step", at: Date.now(), ...e });
      try {
        let res: { ok: true; answer: unknown } | { ok: false; error: string; code?: string };
        if (body.mode === "agent" && typeof body.question === "string") {
          const question = body.question;
<<<<<<< HEAD
          res = await 带额度(
            "ask",
            async () => {
              const history = 收上下文(body.history, question);
              // agent：模型自己决定读谁、查什么，每次工具调用推一条 step，最终回答逐 token 推
              const user = await requireUser();
              /*
                AI 点数计量（P2-L1h）：每问只冻一次，整轮多步工具调用 + 最终回答的用量累计到这一次里统一结算。
                没有授权文件（c2 现状）时 计量调用 直接 return fn()，下面的行为和流格式与以前完全一样。
                请求号：浏览器可带 questionId（同一问重发时同号）；没带就每问新生成。命中「已冻结（重复）」说明这一问还在处理，不再调模型。
                点数不足 / 请求号错转成 { ok:false, error }，走下面正常的 result 事件，流正常结束，不抛 500。
              */
              // 频控放在计量之前：被挡下的请求不冻结、不退回，余额为 0 时也提示「太频繁」
              const wait = await consumeUserAiQuotaPersist(user);
              if (wait !== null) return { ok: false as const, error: `AI 调用太频繁，请 ${wait} 秒后再试` };
              const 问题号 = typeof body.questionId === "string" && /^[\w-]{8,64}$/.test(body.questionId) ? body.questionId : globalThis.crypto.randomUUID();
              // E-771：名片识别（带了认得出的名片卡）免费，不进点数计量；判定和下面主体里的 卡们 同一个条件
              // 到进了计量模式（授权有效）才算：c2 没授权时不读设置、不扫名片卡
              const 名片免费 = async () => {
                const 名片业务 = await getBusiness();
                return 有规矩("麦麦") && 名片业务.projectMode === true && (Array.isArray(body.cards) ? 收名片卡们(body.cards, 名片业务) : 收名片卡们([body.card], 名片业务)).length > 0;
              };
              return 计量回执(
                计量调用(
                  { 入口: "ai-ask", 免费: 名片免费, 用户: user.id, 预估点数: () => 取预估点数("ai-ask"), 请求号: `ask-${问题号}`, 重复时: () => ({ ok: false as const, error: "这个问题正在处理，请稍等" }) },
                  async () => {
              const b = await getBusiness();
              const abort = new AbortController();
              req.signal.addEventListener("abort", () => abort.abort());
              // 浏览器报上来的模型名不可信，按设置页的白名单收一遍
              const model = await resolveModel(typeof body.model === "string" ? body.model : undefined);
              /*
                企业版名片识别（2026-10-28）：认出来的卡连着发过来，问题换成固定提示词、固定先查公司和联系人，
                回答里只放这一张卡——人核对、补齐、点确认才写库。不带上文和页面，免得别的话题混进来。
                只认企业版只用项目的家：别的版本带了 card 也照普通问题走。
                2026-11-01：一次几张图（名片、微信截图）认出几个人 → cards 带几张；words 是销售发图时打的那句话，当数据进提示词
              */
              const 企 = 有规矩("麦麦"), 卡们 = !企 || b.projectMode !== true ? [] : Array.isArray(body.cards) ? 收名片卡们(body.cards, b) : 收名片卡们([body.card], b);
              const 话 = typeof body.words === "string" ? body.words.trim().slice(0, 300) : "";
              const 名片 = 卡们.length ? 卡们 : null;
              const files = 名片 ? undefined : 收文件(body.files);
              const 聊 = 名片 ? null : 收聊天文件(body.files, body.发出于);
              const 原话 = question.trim().slice(0, 问题上限);
              const 粘 = 名片 || !企 ? null : 改写粘贴聊天(原话, body.发出于);
              const 问 = 名片
                ? await (async () => {
                    const 要下一步 = (await 生效组织规则()).超时回收.开;
                    return 名片提示词(名片, 名片.map((p) => missingFields(p, b, { 只用项目: true, 要下一步 })), 话);
                  })()
                : 拼文件(粘 ? 网页问话(粘.问, body.发出于) : 原话, 聊?.files);
              // 当前页的上下文。浏览器来的，收一道长度；空串当没给。
              // 上限从 300 放到 1200：现在还带着这一页上列着的名字（最多 50 个）
              const 页面 = !名片 && typeof body.pageContext === "string" ? body.pageContext.trim().slice(0, 1200) : "";
              const 范围 = 名片 ? undefined : 页面范围;
              const r = await runAgent(
                { question: 问, 原话: 名片 ? undefined : question.trim().slice(0, 问题上限), user: { id: user.id, name: user.name }, b, history: 名片 ? undefined : history, 页面上下文: 页面 || undefined, 页面范围: 范围, 指定调用: 名片 ? 名片要查(名片) : undefined, 同名: body.同名, 问教练主题: true },
                { emit, model, onToken: (t) => send({ type: "token", text: t }), onReset: () => send({ type: "reset" }), signal: abort.signal },
              );
              // 日志只记问题和文件**名**，不记文件内容——那张表全员可读
              await recordAiUse(
                user,
                "ask",
                `AI 对话：「${question.trim().slice(0, 60)}」（${r.steps} 次工具调用${model ? `，${model}` : ""}${files ? `，带了 ${files.map((f) => f.name).join("、")}` : ""}）`,
              );
              // 只读的人（批次 20c）：名片识别的卡也不摆——摆出来点确认只会报错
              /*
                只读（HC-2b）：写不了 = 这个账号只读（界面据此不给写的追问）；拒了写 = 这一轮要 AI 记 / 改 / 删被拒了（界面出一行带锁的说明）。
                两个都是服务端定的固定标记，不靠模型那段原话
              */
              /*
                首页粘贴直写：功能开关开、确认开关关、认出唯一客户才带「直写」（卡片自己点确认，写入走原有 applyProposal）；
                粘了一大段聊天却没出卡 / 没认出时补一句固定的「没有写入」，不让人以为写进去了
              */
              const 直 = 名片 || body.入口 !== "首页AI框" || r.写不了 || !新功能开着(直写功能键) ? null : await 号码脱敏器按客户全集().then((按) => 判直写({ 原话, 卡们: r.proposals, 我: user.id, 号: 按(null), 按客户: 按, 名片: false }));
              // 一张卡都没出时（含写前确认开着），且看得出是想记跟进（话里说要记 / 回答提到卡片或说写了）时补；单纯粘一段聊天问问题不补
              const 想记跟进 = /(记|写|录|存|登记|保存|添加).{0,6}(跟进|沟通|记录)|跟进.{0,4}(记|写|录|存)/.test(原话) || /卡片|建议卡|已(经)?.{0,6}(记|写|保存|录)/.test(r.text);
              const 补话 = 直 && !直.直写 && 像粘贴的聊天(原话) && 想记跟进 && r.proposals.length === 0 ? `\n\n${没认出话}` : "";
              // 聊天文件和粘贴的提示（T-1534、T-1535）：同样的话只写一次，跟着正常的回话或卡片走；没答成、没出卡、只读被拒、没认出客户时不单独冒出来
              const 两处提示 = [聊?.提示 ?? "", 粘?.提示 && !聊?.提示.includes(粘.提示) ? 粘.提示 : ""].filter(Boolean).join("\n");
              const 提示 = 两处提示 && !补话 && !r.拒了写 && (r.text.trim() || r.proposals.length) && !r.text.includes(没出卡片) && !r.text.includes(没答成) ? 两处提示 : "";
              // 页面当场显示的是逐字推来的正文，不是下面的 answer.text：接在末尾的话也要推一遍，不然翻历史才看得到
              const 尾 = 提示 ? `${r.text.trim() ? "\n\n" : ""}${提示}` : 补话;
              // 提示推送放在认段之后：那一步查库出错时屏上只留错误话
              const proposals = r.写不了 ? [] : (await 带段号(名片 ?? r.proposals, user.id, 名片 ? undefined : 拼文件(question, files))).map(发卡号);
              if (body.入口 === "首页AI框") await 记原卡(user, proposals);
              if (尾) send({ type: "token", text: 尾 });
              return {
                ok: true as const,
                answer: { text: r.text + 尾, ...(直?.直写 ? { 直写: 直.卡id } : {}), records: r.records, customers: r.customers, ...(r.同名 ? { 同名: r.同名 } : {}), proposals, ...(r.写不了 ? { 写不了: r.写不了 } : {}), ...(r.拒了写 ? { 拒了写: true } : {}) },
              };
                  },
                ),
              );
            },
            { 中断: req.signal },
          );
=======
          res = await (async () => {
            const history = 收上下文(body.history, question);
            // agent：模型自己决定读谁、查什么，每次工具调用推一条 step，最终回答逐 token 推
            const user = await requireUser();
            /*
              AI 点数计量（P2-L1h）：每问只冻一次，整轮多步工具调用 + 最终回答的用量累计到这一次里统一结算。
              没有授权文件（c2 现状）时 计量调用 直接 return fn()，下面的行为和流格式与以前完全一样。
              请求号：浏览器可带 questionId（同一问重发时同号）；没带就每问新生成。命中「已冻结（重复）」说明这一问还在处理，不再调模型。
              点数不足 / 请求号错转成 { ok:false, error }，走下面正常的 result 事件，流正常结束，不抛 500。
            */
            // 频控放在计量之前：被挡下的请求不冻结、不退回，余额为 0 时也提示「太频繁」
            const wait = await consumeUserAiQuotaPersist(user);
            if (wait !== null) return { ok: false as const, error: `AI 调用太频繁，请 ${wait} 秒后再试` };
            const 问题号 = typeof body.questionId === "string" && /^[\w-]{8,64}$/.test(body.questionId) ? body.questionId : globalThis.crypto.randomUUID();
            // E-771：名片识别（带了认得出的名片卡）免费，不进点数计量；判定和下面主体里的 卡们 同一个条件
            // 到进了计量模式（授权有效）才算：c2 没授权时不读设置、不扫名片卡
            const 名片免费 = async () => {
              const 名片业务 = await getBusiness();
              return 有规矩("麦麦") && 名片业务.projectMode === true && (Array.isArray(body.cards) ? 收名片卡们(body.cards, 名片业务) : 收名片卡们([body.card], 名片业务)).length > 0;
            };
            return 计量回执(
              计量调用(
                { 入口: "ai-ask", 免费: 名片免费, 用户: user.id, 预估点数: () => 取预估点数("ai-ask"), 请求号: `ask-${问题号}`, 重复时: () => ({ ok: false as const, error: "这个问题正在处理，请稍等" }) },
                async () => {
            const b = await getBusiness();
            const abort = new AbortController();
            req.signal.addEventListener("abort", () => abort.abort());
            // 浏览器报上来的模型名不可信，按设置页的白名单收一遍
            const model = await resolveModel(typeof body.model === "string" ? body.model : undefined);
            /*
              企业版名片识别（2026-10-28）：认出来的卡连着发过来，问题换成固定提示词、固定先查公司和联系人，
              回答里只放这一张卡——人核对、补齐、点确认才写库。不带上文和页面，免得别的话题混进来。
              只认企业版只用项目的家：别的版本带了 card 也照普通问题走。
              2026-11-01：一次几张图（名片、微信截图）认出几个人 → cards 带几张；words 是销售发图时打的那句话，当数据进提示词
            */
            const 企 = 有规矩("麦麦"), 卡们 = !企 || b.projectMode !== true ? [] : Array.isArray(body.cards) ? 收名片卡们(body.cards, b) : 收名片卡们([body.card], b);
            const 话 = typeof body.words === "string" ? body.words.trim().slice(0, 300) : "";
            const 名片 = 卡们.length ? 卡们 : null;
            const files = 名片 ? undefined : 收文件(body.files);
            const 聊 = 名片 ? null : 收聊天文件(body.files, body.发出于);
            const 原话 = question.trim().slice(0, 问题上限);
            const 粘 = 名片 || !企 ? null : 改写粘贴聊天(原话, body.发出于);
            const 问 = 名片
              ? await (async () => {
                  const 要下一步 = (await 生效组织规则()).超时回收.开;
                  return 名片提示词(名片, 名片.map((p) => missingFields(p, b, { 只用项目: true, 要下一步 })), 话);
                })()
              : 拼文件(粘 ? 网页问话(粘.问, body.发出于) : 原话, 聊?.files);
            // 当前页的上下文。浏览器来的，收一道长度；空串当没给。
            // 上限从 300 放到 1200：现在还带着这一页上列着的名字（最多 50 个）
            const 页面 = !名片 && typeof body.pageContext === "string" ? body.pageContext.trim().slice(0, 1200) : "";
            const 范围 = 名片 ? undefined : 页面范围;
            const r = await runAgent(
              { question: 问, 原话: 名片 ? undefined : question.trim().slice(0, 问题上限), user: { id: user.id, name: user.name }, b, history: 名片 ? undefined : history, 页面上下文: 页面 || undefined, 页面范围: 范围, 指定调用: 名片 ? 名片要查(名片) : undefined, 同名: body.同名, 问教练主题: true },
              { emit, model, onToken: (t) => send({ type: "token", text: t }), onReset: () => send({ type: "reset" }), signal: abort.signal },
            );
            // 日志只记问题和文件**名**，不记文件内容——那张表全员可读
            await recordAiUse(
              user,
              "ask",
              `AI 对话：「${question.trim().slice(0, 60)}」（${r.steps} 次工具调用${model ? `，${model}` : ""}${files ? `，带了 ${files.map((f) => f.name).join("、")}` : ""}）`,
            );
            // 只读的人（批次 20c）：名片识别的卡也不摆——摆出来点确认只会报错
            /*
              只读（HC-2b）：写不了 = 这个账号只读（界面据此不给写的追问）；拒了写 = 这一轮要 AI 记 / 改 / 删被拒了（界面出一行带锁的说明）。
              两个都是服务端定的固定标记，不靠模型那段原话
            */
            /*
              首页粘贴直写：功能开关开、确认开关关、认出唯一客户才带「直写」（卡片自己点确认，写入走原有 applyProposal）；
              粘了一大段聊天却没出卡 / 没认出时补一句固定的「没有写入」，不让人以为写进去了
            */
            const 直 = 名片 || body.入口 !== "首页AI框" || r.写不了 || !新功能开着(直写功能键) ? null : await 号码脱敏器按客户全集().then((按) => 判直写({ 原话, 卡们: r.proposals, 我: user.id, 号: 按(null), 按客户: 按, 名片: false }));
            // 一张卡都没出时（含写前确认开着），且看得出是想记跟进（话里说要记 / 回答提到卡片或说写了）时补；单纯粘一段聊天问问题不补
            const 想记跟进 = /(记|写|录|存|登记|保存|添加).{0,6}(跟进|沟通|记录)|跟进.{0,4}(记|写|录|存)/.test(原话) || /卡片|建议卡|已(经)?.{0,6}(记|写|保存|录)/.test(r.text);
            const 补话 = 直 && !直.直写 && 像粘贴的聊天(原话) && 想记跟进 && r.proposals.length === 0 ? `\n\n${没认出话}` : "";
            // 聊天文件和粘贴的提示（T-1534、T-1535）：同样的话只写一次，跟着正常的回话或卡片走；没答成、没出卡、只读被拒、没认出客户时不单独冒出来
            const 两处提示 = [聊?.提示 ?? "", 粘?.提示 && !聊?.提示.includes(粘.提示) ? 粘.提示 : ""].filter(Boolean).join("\n");
            const 提示 = 两处提示 && !补话 && !r.拒了写 && (r.text.trim() || r.proposals.length) && !r.text.includes(没出卡片) && !r.text.includes(没答成) ? 两处提示 : "";
            // 页面当场显示的是逐字推来的正文，不是下面的 answer.text：接在末尾的话也要推一遍，不然翻历史才看得到
            const 尾 = 提示 ? `${r.text.trim() ? "\n\n" : ""}${提示}` : 补话;
            // 提示推送放在认段之后：那一步查库出错时屏上只留错误话
            const proposals = r.写不了 ? [] : (await 带段号(名片 ?? r.proposals, user.id, 名片 ? undefined : 拼文件(question, files))).map(发卡号);
            if (尾) send({ type: "token", text: 尾 });
            return {
              ok: true as const,
              answer: { text: r.text + 尾, ...(直?.直写 ? { 直写: 直.卡id } : {}), records: r.records, customers: r.customers, ...(r.同名 ? { 同名: r.同名 } : {}), proposals, ...(r.写不了 ? { 写不了: r.写不了 } : {}), ...(r.拒了写 ? { 拒了写: true } : {}) },
            };
                },
              ),
            );
          })();
>>>>>>> dd412845aeed3d4283251c3855aab771101a5254
        } else if (body.mode === "research") {
          /*
            背调：它的次数在我们服务器上一次扣齐（/api/gateway/v1/research/start，扣 6 次），
            托管版网页端根本走不到这里（lib/research/channel.ts 选通道：只认桌面端登录的云端账号和开发环境的模拟）。
            用户中途停了：已经查到的照样出一份「不完整」的报告，见 lib/research/run.ts
          */
          const abort = new AbortController();
          req.signal.addEventListener("abort", () => abort.abort());
          res = await 背调一次({ company: body.company, customerId: body.customerId, need: body.need, mail: body.mail, person: body.person, runId: body.runId, pick: body.pick }, send, abort.signal);
        } else if (body.mode === "brief" && typeof body.customerId === "string") {
          const r = await generateBrief({ customerId: body.customerId, question: typeof body.question === "string" ? body.question : undefined }, emit);
          res = r.ok ? { ok: true, answer: { brief: r.brief, records: r.records } } : r;
        } else {
          res = { ok: false, error: "不认识的请求" };
        }
        send(res.ok ? { type: "result", ok: true, answer: res.answer } : { type: "result", ok: false, error: res.error, ...("code" in res && res.code ? { code: res.code } : {}) });
      } catch (e) {
        // 这里只管把错误说成人话
        // requireUser 未登录时会 redirect()，在路由里表现为抛错
        /**
         * 超时另带一个 code（设计语言 HC-2b）：界面写「等了 N 秒没回来」只认它，不再看这句话里有没有「超时」——
         * 文案哪天改了，界面照样认得出
         */
        const 超时 = e instanceof Error && e.name === "TimeoutError";
        const msg =
          e instanceof Error && /NEXT_REDIRECT/.test(e.message)
            ? "登录已失效，请刷新页面"
            : 超时
              ? // 原来摆的是英文「The operation was aborted due to timeout」（2026-10-02）
                "AI 这次超时没回音，稍后再问一次试试"
              : e instanceof Error && e.name === "AbortError"
                ? "已停止"
                : e instanceof Error
                  ? e.message
                  : "生成失败";
        send({ type: "result", ok: false, error: msg, ...(超时 ? { code: AI流错误码.超时 } : {}) });
      } finally {
        try {
          controller.close();
        } catch {
          /* 已经取消 */
        }
      }
    },
  });

  return new Response(stream, { headers: 事件流头 });
}


/**
 * 浏览器报上来的页面范围，逐个字段收一道。形状不对就当没给——
 * 它只影响意图直连走不走，给错了顶多退回模型那条路，不会出错答案。
 */
function 收页面范围(v: unknown): 页面范围 | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const 串 = (x: unknown, n: number) => (typeof x === "string" ? x.trim().slice(0, n) : "");
  const 表 = 串(o.表, 20), 工具 = 串(o.工具, 40), 参数 = 串(o.参数, 40);
  if (!表 || !/^[a-z_]+$/.test(工具) || !/^[a-zA-Z_]+$/.test(参数)) return undefined;
  const 名字 = Array.isArray(o.名字) ? o.名字.map((x) => 串(x, 40)).filter(Boolean).slice(0, 50) : [];
  let 筛选: 页面范围["筛选"];
  if (o.筛选 !== undefined) {
    const result = 收客户页面筛选(o.筛选);
    if (!result || 表 !== "客户" || 工具 !== "search_customers") throw new Error("页面筛选格式不正确");
    筛选 = result;
  }
  const 公海筛选 = 表 === "公海" && o.公海筛选 !== undefined ? 收公海页面筛选(o.公海筛选) : undefined;
  if (公海筛选 === null) throw new Error("页面筛选格式不正确");
  return { 表, 工具, 参数, 名字, ...(筛选 ? { 筛选 } : {}), ...(o.未带上 === true && 表 === "客户" ? { 未带上: true } : {}), ...(公海筛选 ? { 公海筛选 } : {}) };
}
