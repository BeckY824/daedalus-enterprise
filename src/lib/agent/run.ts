import { randomUUID } from "node:crypto";
import { 可见范围未找到, 日期对照, 有卡时的要求, 拼上下文, 系统提示, 最终要求, type HistoryTurn } from "./material";
export { 日期对照, 有卡时的要求, type HistoryTurn }; import { 记材料字数 } from "./material-len";
/**
 * agent 循环（ReAct）。
 *
 * 每一步让模型挑一个工具，执行完把结果喂回去，直到它说够了，再进最终回答。挑工具有两条路：
 *   - 默认走原生 function calling（请求带 `tools`）；中转站有时把调用写成 DSML 文本吐回来，
 *     由 lib/llm-dsml.ts 认回来（见下面「决策这一步怎么问模型」）
 *   - 对面不吃 `tools` 时退回 JSON 协议，每一步只输出
 *     {"thought": "一句话打算", "action": {"tool": "get_customer", "args": {...}}} 或 {"final": true}
 * 意图直连（intents.ts）命中的问题跳过挑工具这一步。
 * 最终回答用流式文本（Markdown），逐 token 推给浏览器；句末 [n] 引用工具读到的记录。
 *
 * 边界：工具只读，要写的只拟建议卡（proposals.ts），人点确认才落库；最多 8 步（MAX_STEPS）；
 * 每步与最终回答都有超时；用户按 Esc 时 signal 中断。
 * 过程通过 emit 推出去：每次工具调用一条 step（running → done + summary）。
 */
import { 回答上限, 回答封顶, 写满话, 留草稿 } from "./answer-cap"; import { 要写东西, 要发出去, 查询命中数, 空写作要求, 空写作正文, 要写长文, 停在半路 } from "./empty-answer";
import { 解参数 } from "./tool-args";
import { chatMessagesJSON, chatTextStream, chatTools, type ToolMessage } from "../llm";
import { TOOLS as 全部工具, TOOL_MAP as 全部工具表, query_records说明, query_records参数, 工具结果字数上限, type ToolContext } from "./tools";
import { 带号码出口 } from "./tool-context";
import { 整轮失败也记 } from "../ai-call-log";
import { 有规矩 } from "@/lib/house-rules"; import { 端口 } from "@/packs/agent-ports"; import { 视图中跳过 } from "@/lib/biz-core/view-as"; import { 视图只读话 } from "@/lib/biz-core/view-as-words"; import { 提议卡打过码 } from "@/lib/biz-core/name-mask";
import { 新功能开着 } from "@/lib/capability";
import { 按删除开关说, 项目写工具名, 原因名列多少 } from "./project-tools";
import { 能写卡点, 启用原因名们 } from "@/lib/biz-core/blocker";
import { 取没登记数, 没登记尾句 } from "./records-reply";
import { listCustomers } from "./list-customers"; import { 新引 } from "./x3-cite"; import { 去内部编号, 摘编号出口 } from "./strip-ids"; import { 收同名表, 出同名, 补序号, type 同名表 } from "@/lib/biz-core/same-name";
import { 新别线记, 记别线, 别线句, 补别线句, 补筛选句, 收名字, 是拒答 } from "./pool-line-note";
import { 换分组头句, 补本人句 } from "./follow-mine"; import { 备打法, 出处滤, 接出处 } from "./playbook-prompt"; import { 只读直答 } from "./readonly-reply"; import { 状态写错直答, 原话状态注 } from "./customer-scope";

/**
 * 企业版只用项目时没有的老表工具：线索、商机、订单都是项目的阶段了，问它们走 list_projects。
 * 合同的老入口 10-28 也关了（只用项目挡老入口），提议签约 / 查老表只会落到看不见的数据上。
 * 直连里写死的工具不在表里就跳过，交给模型选（订单页和 list_orders 10-28 已删）。
 * 商机的两个工具（list_opportunities、propose_opportunity）2026-11-11 连定义一起删了：企业版只用项目恒真，它们一直被滤掉；
 * 直连（intents.ts 的「商机清单」）直接写 list_projects（phase=商机），不再经 换成项目。
 */
export const 只用项目不给 = ["list_leads", "propose_contract", "list_contracts"];

/**
 * 这一家这一问能用的工具。
 *   项目模式开着才给 list_projects（没开时项目表是空的，给了只会让模型去查一张空表）；
 *   企业版只用项目（10-26 用户：「线索，商机，订单都放到项目里，是三大阶段」）时去掉线索表、商机表的工具，
 *   propose_lead 换个说法：确认后建的是客户 + 一个在线索阶段的项目（apply.ts 的 add_lead）。
 */
export function 这一家的工具(b: Pick<BusinessConfig, "projectMode">, 只用项目: boolean, 写不了 = false, 问教练主题 = false) {
  const TOOLS = 全部工具
    .filter((t) => t.name !== "list_coach_topics" || (问教练主题 && 有规矩("麦麦"))) // T-0888：只给网页对话，飞书代人跑的产物进多人可见的记录
    // 只读的人（只读管理员、销售教练、只看某人、没设业务角色）不给任何出卡工具：给了它照样出卡，人点确认才报错（批次 20c）
    .filter((t) => !(写不了 && t.name.startsWith("propose_")))
    // 反过来，say_read_only 只给只读的人（HC-2b）：要记 / 改 / 删时调它，回答带固定标记、界面统一说一句
    .filter((t) => 写不了 || t.name !== "say_read_only")
    .filter((t) => (t.name === "list_projects" ? b.projectMode === true : true))
    // 引导助手没开（新功能开着，没设 = 关）时工具表和 main 一致：不给 explain_system_usage（7.3）
    .filter((t) => t.name !== "explain_system_usage" || 新功能开着("guide-agent"))
    .filter((t) => !(只用项目 && 只用项目不给.includes(t.name)))
    // 项目类建议卡（推进节点、卡点、回款、验证、联系人、删客户）只在只用项目的企业版给：别处没有这些表
    .filter((t) => 只用项目 || !项目写工具名.has(t.name))
    // query_records 的说明按这一家能查的表写：只用项目时不列线索、商机、签约（批次 20b）
    .map((t) => (只用项目 && t.name === "query_records" ? { ...t, description: query_records说明(true), args: query_records参数(true) } : t))
    .map((t) =>
      只用项目 && t.name === "propose_lead"
        ? { ...t, description: "建议新建一条新线索：确认后建一位客户和一个在「线索」阶段的项目。客户名称（组织 / 公司全称）选填：不知道就空着，不要拿联系人姓名或号码顶上；只有号码、只知道名字都要提，留空的字段人会在卡片上补。人说了「分给谁」就把姓名原样放 assignTo，说了来源（平台、展会、渠道）就原样放 source——卡上认得出会预选，人确认；没说就不给，别猜。分配方式、当前进程你改不了，要人在卡上选，不要说已经填好。" + 线索号码说明 + "。" }
        : t,
    )
    .map(按删除开关说);
  return { TOOLS, TOOL_MAP: new Map(TOOLS.map((t) => [t.name, t])) as typeof 全部工具表 };
}

/**
 * 这个人能不能让 AI 出写入卡（批次 20c；P-全局-04「只读管理员能问 AI，不能让 AI 写」）。能 = null；不能 = 给人看的那句话。
 * 权限只认业务角色（11-01）：只读角色（管理员 admin、销售教练 coach，不兼总管理）、设了「只看某人」的、没设业务角色的，一律写不了——
 * 和限定层（visibility.ts）、各写入口的判法同一套。不是企业版一律能（老规矩在各 action 里）
 */
export async function AI写不了(userId: string): Promise<string | null> {
  if (!有规矩("麦麦")) return null; if (await 视图中跳过()) return 视图只读话; // 切换视图里写不了：不出卡，也不说「点确认」（T-0821）
  const org = await 权限组织();
  const me = { id: userId };
  if (没设业务角色(org, userId)) return "你还没设业务角色，不能改数据，请找总管理设置";
  if (只读角色(me, org)) return 只读话of(me, org);
  if (只看的人(org, userId)) return 只看某人话;
  return null;
}

/** 直连和页面范围里写死的老表工具，在只用项目的企业版换成按阶段查项目 */
export function 换成项目(c: { name: string; args: Record<string, unknown> }): { name: string; args: Record<string, unknown> } {
  const 词 = (v: unknown) => (typeof v === "string" && v.trim() ? { keyword: v.trim() } : {});
  if (c.name === "list_leads") return { name: "list_projects", args: { phase: "线索", ...词(c.args.keyword) } };
  return c;
}

/** 页面上下文那段话里指路的老表工具，同样换成按阶段查项目（新线索页指的还是 list_leads） */
export function 页面说法换成项目(s: string): string {
  return s.replace(/list_leads/g, "list_projects（phase=线索）");
}
import { SCHEMAS } from "./schemas"; import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import { 有DSML, 解析DSML } from "@/lib/llm-dsml";
import { 说的是上一张卡 } from "./card-state-note"; import { 认意图, 直达落空, type 命中结果, type 页面范围 } from "./intents"; import { 代词拦 } from "./pronoun"; import { 本页参数 } from "./page-args";
import { 线索号码说明, type Proposal } from "./proposals";
import type { Emit } from "../ai-steps";
import type { BriefRecord } from "../ai-draft";
import type { BusinessConfig } from "../business-config";
import { 权限组织 } from "@/lib/biz-core/org";
import { AI范围注, 补范围注, 本轮范围注 } from "@/lib/biz-core/coach-scope";
import { 只读角色, 只读话of, 只看的人, 只看某人话, 没设业务角色 } from "@/lib/biz-core/permissions";

export type AgentEvents = {
  emit?: Emit;
  /** 用哪个模型。上游已按白名单校验过 */
  model?: string;
  onToken?: (text: string) => void;
  /** 把已经推出去的正文抹掉（重答之前叫一次）。见 lib/agent/ai-stream.ts 里的 reset */
  onReset?: () => void;
  signal?: AbortSignal;
};

/**
 * 回答里提到的客户，前端据此给「打开记录页 / 起草话术」动作。
 * 负责人、上次跟进（HC-2b）：回答里的名字悬停出小卡用。只取工具这一轮已经查回来的（按可见范围过滤过），不为它另查库；没有就不给
 */
export type 提到的客户 = { id: string; name: string; followStatus: string; owner?: string; lastFollowAt?: string; /** 翻历史时现在看不到了（转走 / 回公海回避 / 删了，actions/chat-threads.ts 读对话 重算）：只剩 id，界面写「已无权限查看」 */ 无权限?: boolean };

export type AgentResult = {
  text: string;
  records: BriefRecord[];
  customers: 提到的客户[];
  /** 写入提议：渲染成卡片，人点确认才落库 */
  proposals: Proposal[];
  steps: number;
  /** 同名客户序号表（enterprise/same-name.ts）：随这段对话存着，下一问带回来 */
  同名?: 同名表;
  /** 这个人写不了时那句话（批次 20c）：调用方据此不摆别的来路的卡（名片识别的卡）；界面据此不给写的追问（HC-2b） */
  写不了?: string;
  /** 只读的人这一轮要 AI 记 / 改 / 删、被拒了（模型调了 say_read_only，HC-2b）：界面出一行带锁的说明。固定标记，不靠模型的原话 */
  拒了写?: boolean;
};

const MAX_STEPS = 8;

/**
 * 「关于数据有没有」的论断。只在**一次工具都没调**时用来拦回答——
 * 那时模型手上一条数据都没有，说这种话必然是编的。
 * 查过工具的回答不走这里：那时「没有匹配的」是如实回答，正是我们要它说的。
 */
export function 凭空断言(text: string): boolean {
  return /(还?没有(任何|登记|录入|建立|添加)|一个都没有|一条都没有|一位都没有|都还没有|尚未(登记|录入|建立|添加)|(系统|库|里面)里?(还)?(没有|是空的)|暂无[^，。]{0,6}(数据|记录|渠道|客户|线索|商机)|目前(还)?没有)/.test(text);
}

/**
 * 这段「回答」根本不是给人看的答案。
 *
 * 三种形态，都是 bakeoff 2.0 真跑出来的，**都流到了用户屏幕上**：
 *   `<｜｜DSML｜｜ calls><｜｜DSML｜｜ invoke name="get_watchlist">…`
 *        —— deepseek-v4.1-flash 把工具调用的协议标记当正文吐了出来
 *   `get_my_plans`
 *        —— glm-5.3-flash 光秃秃回了一个工具名
 *   `我来查一下各跟进状态的学员数量。`
 *        —— 说了要查，然后什么都没查，话说完就结束了
 *
 * **和「凭空断言」是两回事，不能共用那道闸。** 那道闸问的是「它有没有编造数据」，
 * 而且只在零工具时才开；这三条里有一条调了两个工具，闸根本不会开。
 * 这里问的是另一个问题：**它到底答没答**。所以判据独立、不看工具调了几个。
 *
 * `开头清洗器` 也兜不住：它只认开头的 `{"final":true}` 那种 JSON 信令。
 */
/**
 * 回答里说有卡片，可这一轮一张卡片都没生成。
 *
 * 2026-09-28 桌面端：它回「这条就挂在李文龙名下……你在卡片上确认一下」，屏幕上什么都没有——
 * 那一轮的工具调用被中转站当正文吐了回来，一个 propose_ 都没跑成（见 lib/llm-dsml.ts）。
 * 用户照着去找卡片，找不到。说「卡片上确认」而没有卡片，和编数据是一类错：说了一件没发生的事。
 * 「卡片 / 建议卡」这两个词，这一轮没有卡片时回答里就不该出现；「拟好了」「点确认」说的也是有卡在等人，一样算。
 * 例外：操作步骤里「告诉我内容…你点确认才写入」「→ 点确认」和讲财务点确认是教人怎么做（howto.ts）；「话术拟好了」拟的是文字。
 */
export const 声称有卡片 = (text: string) => /卡片|建议卡/.test(text)
  || text.split(/[。！？!?\n]/).some((句) => (/拟好了/.test(句) && !拟的是文字.test(句)) || (/点确认/.test(句) && !/告诉我|发给我|发我|→/.test(句) && !(/财务[^，,]{0,30}点确认/.test(句) && !/你[^。]{0,4}点确认/.test(句))));
const 文字类 = "话术|消息|邮件|文案|短信|开场白|草稿";
const 拟的是文字 = new RegExp(`(${文字类})[^，,：:]{0,6}拟好了|拟好了[^，,：:]{0,6}(${文字类})`);

/**
 * 这一轮出了建议卡，回答却说「已经改好了」——卡还没点确认，库里一条都没动（J-173）。
 *
 * 提示词里早就叫它别这么说（有卡时的要求），DeepSeek 照样会说；人信了就走，实际一条没写进去。
 * 按分句看：带「确认 / 还没 / 才 / 待 / 会」的那句是在讲以后的事（「你确认后才写入」），不算。
 * 「已签约」「已流失」这类状态名不会误中：「已」后面得紧跟一个写入动作。
 */
const 写入动作 = "改好|改成|改为|改了|改完|修改|更新|写入|写进|写好|保存|存好|存进|记上|记好|记下|记进|标成|标为|标记|建好|新建|创建|排好|排上|安排好|设成|设为|设置好|调成|录入|处理好|搞定";
const 已写入 = new RegExp(`已经.{0,12}?(${写入动作})|已(帮你|给你|为你)?(${写入动作})|(都|全部|全都|统统)(改好|改完|搞定|处理好)了?|(帮你|给你|为你)(${写入动作})了`);
const 讲以后 = /确认|还没|没有|未|才|待|会|之后|以后|要不要|需要/;
const 分句 = (text: string) => text.split(/(?<=[，。,.!！?？；;\n])/);
export const 声称已写入 = (text: string) => 分句(text).some((句) => !讲以后.test(句) && 已写入.test(句));
/** 有卡时开头那句：写死，不靠模型 */
export const 点确认才会改 = (卡片数: number) => `拟好了 ${卡片数} 张建议卡，在下面逐张点确认才会改；没点之前，库里一条都没动。`;
/** 重答还在说「已改好」时：把说漏的那几句摘掉，开头换成写死的那句实话 */
export function 摘掉已写入(text: string, 卡片数: number): string {
  const 剩下 = 分句(text).filter((句) => 讲以后.test(句) || !已写入.test(句)).join("").replace(/^[，,；;\s]+/, "").trim();
  return 剩下 ? `${点确认才会改(卡片数)}\n\n${剩下}` : 点确认才会改(卡片数);
}

/** 重答之后还是不行时给人看的话：宁可说没做成，也不把协议标记或一句假话留在屏幕上 */
export const 没答成 = "这一步没有顺利完成——模型把要查的东西当成回答吐了出来，没能整理成人话。请再发一次，或者换个说法。";
export const 没出卡片 = "这一轮没有生成卡片，刚才那句「卡片上确认」不对。请把要记的内容再说一次（哪位客户、什么事、什么时间），我重新生成一张让你确认。";

export function 不是答案(text: string, 工具名: string[]): boolean {
  const t = text.trim();
  if (!t) return true;
  // 工具调用协议的残片。DSML 是 deepseek 的，后面几个是别家的常见写法
  if (/DSML|<\s*\/?\s*(tool_call|function_call|invoke|antml|tool▁)/i.test(t)) return true;
  // 整段就是一个工具名（可能带个句号）
  if (工具名.includes(t.replace(/[。.\s]+$/, ""))) return true;
  /*
    只承诺不执行。收得很紧：必须够短、且一个数字都没有——
    「我来算一下：本月 12 笔」这种是正常开场白，不能误伤。
  */
  if (t.length <= 40 && /^(我)?(这就|来|将|先|现在)?(帮你)?(查|看|检索|搜索|统计|算)一?下/.test(t) && !/\d/.test(t)) return true;
  return false;
}

/**
 * 最终回答的开头清洗器。
 *
 * 决策步和回答步共用一段对话，而那段对话里每一条 assistant 消息都是 JSON。
 * 模型被这个格式带着走，有一定概率在正文前先吐一行控制信令
 * （实测线上出现过 `{"final":true}` 原样流到用户屏幕上），
 * 提示词里写「不要再输出 JSON」并不能根除。
 *
 * 所以在流式出口再兜一道：开头的内容先攒着，确认不是 JSON 再放行。
 *   - 开头不是 `{` → 立刻放行，之后一路直通，正文里的花括号不受影响
 *   - 开头是 `{` → 等它闭合，整段丢掉，只放行后面的正文
 *   - 万一那段 JSON 把答案包在字段里 → 取出最长的那个字符串字段当正文
 *   - 攒满 400 字还没闭合 → 判定为误判，原样放行，宁可漏一次也不吞正文
 */
/**
 * 试着从「已经收到的开头」里剥掉控制信令。
 * 每次收到新 token 都整段重跑一遍——开头只有几十个字符，重解析的代价可以忽略，
 * 换来的是不必维护「围栏读到一半」「JSON 读到一半」这些跨 token 的中间状态。
 */
function 尝试剥离(raw: string): { 完成: false } | { 完成: true; 正文: string; 剥掉的: string } {
  let s = raw.replace(/^\s+/, "");
  if (!s) return { 完成: false }; // 还全是空白
  let 有围栏 = false;

  // 开头的代码围栏：等这一行收完，别把 ```jso 这种半截当正文放走
  if (s.startsWith("`")) {
    const nl = s.indexOf("\n");
    if (nl === -1) return { 完成: false };
    if (!/^`{3,}\s*(json)?$/i.test(s.slice(0, nl).trim())) return { 完成: true, 正文: raw, 剥掉的: "" };
    有围栏 = true;
    s = s.slice(nl + 1).replace(/^\s+/, "");
    if (!s) return { 完成: false };
  }

  if (s[0] !== "{") return { 完成: true, 正文: raw, 剥掉的: "" }; // 不是 JSON，原样放行
  const end = s.indexOf("}");
  if (end === -1) return { 完成: false };
  const 信令 = s.slice(0, end + 1);
  s = s.slice(end + 1).replace(/^\s+/, "");

  // 闭合围栏同样可能只到一半；开头有围栏就必须等到它，否则 ``` 会漏到正文里
  if (s.startsWith("`")) {
    const nl = s.indexOf("\n");
    if (nl === -1) return { 完成: false };
    s = s.slice(nl + 1).replace(/^\s+/, "");
  } else if (有围栏 && !s) {
    return { 完成: false };
  }
  return { 完成: true, 正文: s, 剥掉的: 信令 };
}

/**
 * 最终回答的开头清洗器。
 *
 * 决策步和回答步共用一段对话，而那段对话里每一条 assistant 消息都是 JSON。
 * 模型被这个格式带着走，有一定概率在正文前先吐一行控制信令
 * （线上真实出现过 `{"final":true}` 原样流到用户屏幕上），
 * 提示词里写「不要再输出 JSON」并不能根除，所以在流式出口再兜一道。
 *
 * 判断只做一次：开头不是 JSON 就立刻直通，正文里的花括号、代码块都不受影响。
 * 攒够 400 字还没闭合就判定为误判，原样放行——宁可漏剥一次，也不能吞正文。
 */
export function 开头清洗器(emit: (s: string) => void) {
  let buf = "";
  let 已放行 = false;
  let 待去前导空白 = false;
  let out = "";

  function 放行(s: string) {
    已放行 = true;
    buf = "";
    if (!s) return;
    out += s;
    emit(s);
  }

  return {
    推入(tok: string) {
      if (已放行) {
        // 信令与正文之间的空行可能跨 token 才到，放行后还要再吃掉一次
        let s = tok;
        if (待去前导空白) {
          s = s.replace(/^\s+/, "");
          if (!s) return;
          待去前导空白 = false;
        }
        out += s;
        emit(s);
        return;
      }

      buf += tok;
      const r = 尝试剥离(buf);
      if (!r.完成) {
        if (buf.length > 400) 放行(buf); // 判定为误判，原样吐出去
        return;
      }
      let 正文 = r.正文;
      if (r.剥掉的 && !正文) {
        // 整段就是一个信令：答案可能被包在某个字段里，取最长的字符串值
        try {
          const o = JSON.parse(r.剥掉的) as Record<string, unknown>;
          正文 = Object.values(o).filter((v): v is string => typeof v === "string").sort((a, b) => b.length - a.length)[0] ?? "";
        } catch { /* 不是合法 JSON 就当它没说话 */ }
        待去前导空白 = !正文; // 正文还在后面的 token 里，接住时再去一次空白
      }
      放行(正文);
    },
    /** 流结束时叫一次：把还攒在手里、始终没等到结论的开头吐出去，一个字都不能留在缓冲里 */
    收尾() {
      if (已放行 || !buf) return;
      const r = 尝试剥离(buf);
      放行(r.完成 ? r.正文 : buf);
    },
    文本: () => out,
  };
}

async function runAgent内(
  input: {
    question: string; user: { id: string; name: string }; b: BusinessConfig; history?: HistoryTurn[]; 页面上下文?: string; 页面范围?: 页面范围;
    /** 调用方已经定好要跑哪几个工具（名片识别先查公司和联系人，card-scan/agent-prompt.ts）：不再认意图，跑完只让模型说话 */
    指定调用?: 命中结果;
    /**
     * 人这一轮打的原话（不拼附件全文、不含前几轮）：question 在 route 里已经拼了附件，
     * 项目类写工具判断「人点没点名是哪个项目」只能看原话（ToolContext.问题）。不给 = 当没点名
     */
    原话?: string;
    /** 这段对话上一问带回来的同名序号表（浏览器来的，收同名表 过形状） */
    同名?: unknown; /** 网页对话才给 true（T-0888） */ 问教练主题?: boolean;
  },
  ev: AgentEvents = {},
): Promise<AgentResult> {
  const { question, user, b, history, 页面范围 } = input;
  /**
   * **这一个问题的编号。** 下面每一次模型调用（每步决策、工具那一轮、最终回答、
   * 以及「吐的不是答案」的重答）都带着它，网关据此**一个问题只扣一次**——
   * 价格页写的就是「一次提问算一次」，而在这之前是每步扣一次：
   * 2026-09-21 实测 6 个提问吃掉 39 次额度。见 lib/tenant/credits.ts 的 按问题扣一次。
   *
   * 生成在这里而不是调用方：它要覆盖这一次回答的全部调用，而「一次回答」的边界
   * 正好就是这个函数。调用方给不给都不影响——这个函数每跑一次就是一个问题。
   */
  const 问题id = randomUUID();
  const 只用项目 = 有规矩("麦麦") && b.projectMode === true;
  const 写不了 = await AI写不了(user.id); const 拒话 = 写不了 && !input.指定调用 ? 只读直答(input.原话 ?? input.question, 写不了) : null; if (拒话) { ev.onToken?.(拒话); return { text: 拒话, records: [], customers: [], proposals: [], steps: 0, 写不了: 写不了!, 拒了写: true }; }
  const 回款 = 只用项目 && !input.指定调用 && (input.原话 === undefined || input.原话.trim() === question.trim()) ? await 端口.回款直答({ 问: question, user, b }) : null; if (回款) { ev.onToken?.(回款.text); return { text: 回款.text, records: [], customers: 回款.customers, proposals: [], steps: 0, ...(写不了 ? { 写不了 } : {}) }; }
  const 错状态话 = 有规矩("麦麦") && !input.指定调用 && (input.原话 === undefined || input.原话.trim() === question.trim()) ? 状态写错直答(question, b) : null; if (错状态话) { ev.onToken?.(错状态话); return { text: 错状态话, records: [], customers: [], proposals: [], steps: 0, ...(写不了 ? { 写不了 } : {}) }; }
  // 设了「带哪些人」的销售教练（6.3）：所有查询已被限定层收窄到名单里的人；汇总类回答也只算这个范围，回答里要注明
  const 范围注 = 有规矩("麦麦") ? AI范围注(await 权限组织(), user.id) : null;
  const { TOOLS, TOOL_MAP } = 这一家的工具(b, 只用项目, !!写不了, input.问教练主题 === true); const 打法 = await 备打法(端口.取打法, user.id, input.原话 ?? question); // T-1642：问怎么回才取
  // 加卡点要填阻碍原因（11-19 必填）：这个人能写卡点（业务角色开着、不是只读）才把启用的原因名告诉模型，尽量从里面选；
  // 只读轻量查询（不补种子、不数引用），读不到就不列（工具返回里还会再说一遍）
  const 原因名们 = 只用项目 && !写不了 && (await 能写卡点(user.id).catch(() => false))
    ? (await 启用原因名们().catch(() => [] as string[])).slice(0, 原因名列多少) : []; const 冷却天 = 只用项目 ? await 读冷却天数() : null;
  const 页面上下文 = 只用项目 && input.页面上下文 ? 页面说法换成项目(input.页面上下文) : input.页面上下文;

  const 原生模式 = process.env.AGENT_TOOLCALLS !== "0";
  const 料 = { b, user, 页面范围, TOOLS, 写不了, 范围注, 只用项目, 冷却天, 原因名们, 页面上下文, MAX_STEPS, 打法段: 打法.段 };

  const messages: ToolMessage[] = [
    { role: "system", content: 系统提示(料, 原生模式) },
    { role: "user", content: 拼上下文(history, question, 页面上下文) },
  ];

  /**
   * 决策这一步怎么问模型。
   *
   * **默认走原生 function calling**：把工具表按 `tools` 字段发过去，模型走它自己
   * 训练过的那条路。2026-09-18 实测，同一个 flash 模型在「我目前有哪些渠道」这种
   * 问题上，JSON 协议那条路想了 70 多秒还选错工具，原生这条 226 个 prompt token
   * 就选对了——小模型要同时记住「输出格式」和「选哪个工具」，前者是白白占用的。
   *
   * 网关或模型不吃 `tools` 时（老的自部署、某些兼容层）第一次就会 4xx，
   * 那之后这一整轮退回原来的 JSON 协议。两条路都留着，因为用户填的是**他自己的**
   * 接口地址，我们没法假设对面支持什么。`AGENT_TOOLCALLS=0` 可以直接关掉原生。
   */
  const 工具表 = TOOLS.filter((t) => SCHEMAS[t.name]).map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: SCHEMAS[t.name] },
  }));
  let 用原生 = 原生模式 && 工具表.length > 0;

  /**
   * **意图直连**：固定的问题不问模型。
   *
   * 「有哪些渠道」「这个月谁签得最多」「今天该跟谁」的答案是一条确定的查询——
   * 业务逻辑和字段是固定的，不该每次让模型重新推理一遍。命中就直接跑工具，
   * 省掉一次决策往返（十几秒），也不留抖动的余地：同一句话永远走同一条路。
   * 模型只负责最后把数据说成人话，那一步它很稳。
   *
   * 没命中的照常走下面的循环——那条路要处理的是真正开放的问题。
   * 没命中只记「没命中」，**不记问句本身**（2026-10-20）：问句里是客户名字、电话、金额，
   * 团队版的服务端日志会把它们留在云上。加规则要的真实问句去对话存档里看。
   * `AGENT_INTENTS=0` 关掉（对照实验用）。
   */
  const 认到 = input.指定调用 ?? (process.env.AGENT_INTENTS === "0" ? null : 认意图(question, Boolean(history?.length), 页面范围));
  const 直连 = 认到 && 只用项目 ? { ...认到, 调用: 认到.调用.map(换成项目) } : 认到;
  if (直连) console.info(`[intent] 命中「${直连.名}」：${直连.调用.map((c) => c.name).join(" → ")}`);
  else console.info("[intent] 没命中");
  /*
    号码脱敏器一并交给工具（2026-09-19 补的洞）。共享工作区里表格显示 `139****1111`，
    而 AI 工具原来是**没人接上的第四个出口**——问一句就能拿到完整号码，
    还会原样写进回答和对话存档。见 lib/shared-ws/current.ts。
  */
  const ctx: ToolContext = await 带号码出口({ userId: user.id, userName: user.name, 问题: input.原话, 前问: history?.slice(-3).map((h) => h.q), b, 网页: input.问教练主题 === true, recordOffset: 0, proposals: [], 同名: 收同名表(input.同名), 页面筛选: 页面范围?.表 === "客户" ? 页面范围.筛选 : undefined, 页面未带上: 页面范围?.表 === "客户" ? 页面范围.未带上 : undefined, 公海筛选: 页面范围?.表 === "公海" ? 页面范围.公海筛选 : undefined, 页面: 页面范围?.表, 带页面: !!页面上下文 });
  const records: BriefRecord[] = [];
  const customers = new Map<string, 提到的客户>();
  const mentioned = new Map<string, 提到的客户>(), 引 = 新引();
  let steps = 0;

  /** 直连命中时先跑掉的那几个工具；循环里按下标认，跑完就轮到模型组织回答 */
  const 待跑 = 直连 ? [...直连.调用] : [];
  /** 已经真正跑过几个工具。为 0 时模型要作答，说明它手上一条数据都没有 */
  let 查过的工具 = 0;
  const 查询命中们: (number | null)[] = []; let 点了名 = false; // 点了名：这一轮按名字查过谁
  /** find_person 搜空时它写好的那段话（查过哪些、下一步怎么确认）。全搜空时用它替掉通用那句（批次 20a） */
  const 空查询话们: string[] = [];
  /** 工具结果里带的「已排除历史导入 N 个项目」（E-822）：0 条时固定提示不能把它吞掉，接在后面 */
  const 排除历史话们: string[] = []; let 没登记数: number | undefined; // 没登记数：最近一次查询带的「没登记签订日期 N 笔」，服务端数好只搬不算
  /** 别线公海没算 / 按名字没查到：答案末尾由程序补一句（T-0827、T-1153，pool-line-note.ts） */
  const 别线 = 新别线记(), 结果里的名 = new Set<string>();
  /** 空手作答只顶一次，免得来回拉锯 */
  let 顶过 = false;
  /** 这一轮调过哪些「工具 + 参数」，值是当时的结果摘要。用来拦原地打转 */
  const 调过的 = new Map<string, string>();
  /**
   * 只读被拒的兜底（HC-2b，11-22 定）：say_read_only 靠模型自己调。只读的人这一轮模型想调写类工具
   * （propose_*，只读的人本来就没有，会被当成「没有这个工具」拒掉）也算要写被拒，照样带 拒了写，界面出那一行
   */
  const 认拒写 = (名: string) => {
    if (写不了 && 名.startsWith("propose_")) ctx.拒了写 = true;
  };

  /** 真正跑一个工具：记步数、画过程条、收集记录和提到的人。循环里和「回答里吐了调用」那条路共用 */
  const 执行 = async (tool: NonNullable<ReturnType<typeof TOOL_MAP.get>>, 原参: Record<string, unknown>, 原想: string, stepId: string) => {
    const thought = 引.抠(原想); let args = 引.去(原参);
    steps += 1; args = 本页参数(input.原话 ?? input.question, 页面范围, tool.name, args);
    const argText = Object.values(args).filter((v) => typeof v === "string" && v).join(", ");
    ev.emit?.({ id: stepId, label: `${tool.name}(${argText.slice(0, 40)})`, status: "running", thought: thought || undefined });
    let result;
    try {
      const 拦 = 代词拦(tool.name, args); result = 拦 ?? await tool.run(args, ctx); const 状态注 = 有规矩("麦麦") && ["search_customers", "query_records"].includes(tool.name) ? 原话状态注(input.原话 ?? input.question, args, b) : null; if (状态注 && !(result.data as { error?: unknown } | null)?.error) result = { ...result, data: { ...(result.data as object), 原话状态: 状态注 } };
      if (!拦 && !(result.data as { 没给数?: unknown } | null)?.没给数) { 查过的工具 += 1; 点了名 ||= !!String(args.query ?? args.name ?? "").trim(); } // 被拦的一次库都没查，「没查过不许说没有」照旧管着
      记别线(别线, tool.name, result); 收名字(result.data, 结果里的名);
      if (!tool.name.startsWith("propose_")) {
        const 命中 = 查询命中数(tool.name, result.data), 附 = result.data as { 本人已固定提成?: unknown; 提成没算出来的项目?: unknown }, n = 命中 === 0 && (附.本人已固定提成 || 附.提成没算出来的项目) ? null : 命中; // 查到 0 行但另挂着本人固定提成 / 没算出来的项目，不算空查询（T-1415）
        if (n !== undefined) 查询命中们.push(n); 没登记数 = 取没登记数(result.data) ?? 没登记数;
        const 话 = n !== 0 ? undefined : (result.data as { 没有到账?: unknown }).没有到账 ?? (tool.name === "find_person" ? (result.data as { 结论?: unknown }).结论 : (result.data as { 本人零位?: unknown }).本人零位);
        if (typeof 话 === "string" && !空查询话们.includes(话)) 空查询话们.push(话);
        const 排 = (result.data as { 已排除历史导入?: unknown } | null | undefined)?.已排除历史导入;
        if (typeof 排 === "string" && 排 && !排除历史话们.includes(排)) 排除历史话们.push(排);
      }
    } catch (e) {
      查询命中们.push(null);
      result = { summary: "工具出错", data: { error: e instanceof Error ? e.message : "工具执行失败" } };
    }
    if (result.records?.length) {
      records.push(...result.records);
      ctx.recordOffset += result.records.length;
    }
    // 记小卡只是附带的，出错只记类型、不许拖垮整轮（T-0695：别线公海客户 get_customer 只回名字没 profile，原来 d.profile.match 抛错，整轮「没答上来」、建议卡出不来）
    try {
      if (tool.name === "get_customer" && result.data && typeof result.data === "object" && "id" in result.data) {
        const d = result.data as { id: string; name: string; profile?: unknown }, p = typeof d.profile === "string" ? d.profile : null; // 只给名字的：没档案，不出小卡、不当提到的人
        // 负责人在 profile 那句话里（tools.ts get_customer）；上次跟进 = 跟进记录按时间倒序的第一条，带年的完整日期（#441 审查 3），小卡按今年与否再定写法
        const m = p?.match(/跟进状态「([^」]+)」/), 负责人 = p?.match(/负责人 ([^；]+)/)?.[1]?.trim(), 上次 = result.上次跟进;
        if (p !== null) customers.set(d.id, { id: d.id, name: d.name, followStatus: m?.[1] ?? "", ...(负责人 ? { owner: 负责人 } : {}), ...(上次 ? { lastFollowAt: 上次 } : {}) });
      } else for (const r of listCustomers(result.data)) mentioned.set(r.id, r); // 搜索 / 盯盘 / 计划里出现过的人先记着，回答里提到了才给动作
    } catch (e) {
      console.warn(`[agent] 记小卡出错（${tool.name}）：${e instanceof Error ? e.name : "未知"}`);
    }
    ev.emit?.({ id: stepId, label: `${tool.name}(${argText.slice(0, 40)})`, status: "done", detail: result.summary, thought: thought || undefined });
    return result;
  };

  for (let i = 0; i < MAX_STEPS; i++) {
    if (ev.signal?.aborted) throw new Error("已取消");
    // 决策步：关思维链、温度 0——只是选工具填参数，要快、要稳
    const t0 = Date.now();
    /** 这一步选了哪个工具、参数是什么、心里怎么想的；四条路（直连 / 原生 / JSON / 出错）都归到这个形 */
    let 选择: { tool: string; args: Record<string, unknown>; thought: string; 回执: ToolMessage[] } | null = null;

    /* 直连的工具还没跑完：直接取下一个，这一步完全不问模型 */
    if (待跑.length) {
      const c = 待跑.shift()!;
      if (TOOL_MAP.get(c.name)) {
        选择 = {
          tool: c.name,
          args: c.args,
          thought: 直连 ? `按「${直连.名}」直接查` : "同一步里一起要的",
          // 直连没有模型的那轮对话，用一问一答两条消息把结果塞回上下文，供最后组织回答用
          回执: [
            { role: "assistant", content: `调用 ${c.name}` },
            { role: "user", content: "" },
          ],
        };
      }
    }

    if (!选择 && 用原生) {
      try {
        const r = await chatTools(messages, 工具表, { maxTokens: 1500, timeoutMs: 60_000, temperature: 0, thinking: false, model: ev.model, signal: ev.signal, requestId: 问题id, feature: "ask" });
        console.info(`[agent] 第 ${i + 1} 步决策（原生）${Date.now() - t0}ms：${r.toolCalls.map((c) => c.function.name).join(",") || "没调工具"}`);
        /*
          没调工具 = 它认为够了，可以去组织回答。

          **但第一步就没调是另一回事**：那时上下文里一条数据都没有，
          而最终提示词写着「只基于工具结果」——手上没有工具结果，它就自己编。
          2026-09-18 线上真出过：问「我现在有什么渠道」，一个工具没调，
          直接答「还没有登记任何渠道」，而库里有一个。凭空断言用户的数据
          比答不上来严重得多——用户没法分辨哪句是查过的、哪句是编的。

          所以第一步空手时顶回去一次。再空手就放它走：确实有不用查库的问题
          （「你能做什么」「刚才那条帮我改改措辞」），顶两次纯属浪费时间。
        */
        if (!r.toolCalls.length) {
          if (查过的工具 === 0 && !顶过) {
            顶过 = true;
            messages.push(
              { role: "assistant", content: 留草稿(r.text, history?.at(-1)?.断) ?? "（直接作答）" }, // 长草稿没给人看过，留着会让正式回答从它后面接着写，中间漏一截
              {
                role: "user",
                content:
                  "你还没有查任何数据就要作答。凡是涉及这个 CRM 里的人、数字、记录的问题，" +
                  "都必须先调工具查过再回答——不许凭印象断言「没有」「一个都没登记」这类结论。" +
                  "如果这句话确实不需要查库（闲聊、改措辞、问你会什么），就直接回答。",
              },
            );
            continue;
          }
          break;
        }
        const c = r.toolCalls[0];
        let args: Record<string, unknown> = {};
        try {
          args = 解参数(c.function.arguments);
        } catch {
          // 参数不是合法 JSON：交回去让它重来，比我们猜一个强
          messages.push(
            { role: "assistant", content: null, tool_calls: [c] },
            { role: "tool", tool_call_id: c.id, content: `参数不是合法 JSON：${c.function.arguments.slice(0, 200)}` },
          );
          continue;
        }
        /*
          一步里要了好几个（「记一条跟进 + 排一次计划」常常一起要）：原来只认第一个，后面的悄悄丢了——
          2026-09-28 真模型复现：propose_followup,propose_plan 一起来，只出了跟进那张卡，
          它以为两张都提了，下一步就「没调工具」去作答。剩下的排进 待跑，接下来几步不问模型、按顺序跑掉。
        */
        for (const 余 of r.toolCalls.slice(1)) {
          try {
            待跑.push({ name: 余.function.name, args: 解参数(余.function.arguments) });
          } catch {
            /* 参数不是合法 JSON 的那个丢掉：它要的话下一步会再要 */
          }
        }
        选择 = {
          tool: c.function.name,
          args,
          thought: r.text.slice(0, 80),
          回执: [{ role: "assistant", content: 留草稿(r.text, history?.at(-1)?.断), tool_calls: [c] }],
        };
        if (!TOOL_MAP.get(c.function.name)) {
          认拒写(c.function.name);
          messages.push(...选择.回执, { role: "tool", tool_call_id: c.id, content: `没有叫「${c.function.name}」的工具。可用：${工具表.map((t) => t.function.name).join(", ")}` });
          continue;
        }
        // 结果要按 tool_call_id 回去，记下来给下面用
        选择.回执.push({ role: "tool", tool_call_id: c.id, content: "" });
      } catch (e) {
        /*
          超时、5xx、429、次数用完、令牌失效、人点了停：原样抛出去，这一问说清楚失败了——
          原来一律退回 JSON 协议再等 90 秒，用户对着「在想」干等两三分钟（2026-10-02 实测：
          中转站偶尔一次卡 30–200 秒，换协议也救不回来，只是多等）。其余（对面不吃 tools 的 4xx、
          回来的东西解析不了）照旧退回 JSON 协议
        */
        const { status: 状态, 不降级 } = e as { status?: number; 不降级?: boolean };
        const 名 = e instanceof Error ? e.name : "";
        const 换协议也没用 = 不降级 || 名 === "TimeoutError" || 名 === "AbortError" || (状态 !== undefined && ([401, 402, 403, 429].includes(状态) || 状态 >= 500));
        if (换协议也没用) throw e;
        用原生 = false;
        messages[0] = { role: "system", content: 系统提示(料, false) };
        console.warn(`[agent] 原生 function calling 不可用，退回 JSON 协议`, (e as { status?: number } | null)?.status ?? "", (e as Error | null)?.name ?? "未知错误");
      }
    }

    if (!选择) {
      const raw = (await chatMessagesJSON(messages, { maxTokens: 1500, timeoutMs: 90_000, temperature: 0, thinking: false, model: ev.model, signal: ev.signal, requestId: 问题id, feature: "ask" })) as Record<string, unknown>;
      // 模型常把 final 塞进 action 里（{"action":{"final":true}}），或把 tool 直接放顶层：都认
      const action = ((raw?.action && typeof raw.action === "object" ? raw.action : raw) ?? {}) as { tool?: unknown; args?: unknown; final?: unknown };
      // 只记选了哪个工具，不记参数和 thought：里面是客户名字、电话（2026-10-22）
      const 选的 = raw?.final || action.final ? "作答" : typeof action.tool !== "string" ? "没给工具" : TOOL_MAP.has(action.tool) ? action.tool : "不认识的工具";
      console.info(`[agent] 第 ${i + 1} 步决策 ${Date.now() - t0}ms：${选的}`);
      if (raw?.final || action.final || typeof action.tool !== "string") break;
      if (!TOOL_MAP.get(action.tool)) {
        认拒写(action.tool);
        messages.push({ role: "assistant", content: JSON.stringify(raw) }, { role: "user", content: `没有叫「${String(action.tool)}」的工具。可用：${TOOLS.map((t) => t.name).join(", ")}` });
        continue;
      }
      选择 = {
        tool: action.tool,
        args: (action.args && typeof action.args === "object" ? action.args : {}) as Record<string, unknown>,
        thought: typeof raw.thought === "string" ? raw.thought.slice(0, 80) : "",
        回执: [{ role: "assistant", content: JSON.stringify(raw) }, { role: "user", content: "" }],
      };
    }

    const tool = TOOL_MAP.get(选择.tool)!;
    const thought = 选择.thought;
    const args = 选择.args;

    /*
      **同一个工具、同一套参数，第二次就别再跑了。**

      2026-09-19 报上来的：在线索页问「Steven 是哪家公司的？」，过程条上
      `search_customers() → 没给条件` 连着四行，一条数据都没查着。
      Steven 是那条线索的联系人，在 Lead 表里——search_customers 翻的是 Customer 表，
      给什么参数都查不到他。而工具原样把同一句「没给条件」退回去，
      模型读到的等于「再试一次」，于是原地打转到步数用完。

      这里不重复执行，直接把「换个工具」这件事说给它听，并且**把候选列出来**：
      提示词里那句「不要重复调用同一个工具」它已经看过了，没用——
      空泛的禁止改不了它的选择，给出下一步该做什么才行。
    */
    const 签名 = `${tool.name}:${JSON.stringify(args)}`;
    if (调过的.has(签名)) {
      const 劝 =
        `你刚才已经用完全相同的参数调过 ${tool.name} 了，结果还是那一个：${调过的.get(签名)}。` +
        `再调一次不会有不同的结果。要么换一套参数，要么换一个工具——可用的：` +
        `${TOOLS.filter((t) => SCHEMAS[t.name] && t.name !== tool.name).map((t) => t.name).join("、")}。` +
        (只用项目
          ? `项目（list_projects，线索 / 商机 / 订单是它的三个阶段）、渠道（list_channels）和客户（search_customers）是**不同的表**，`
          : `线索（list_leads）、渠道（list_channels）和客户（search_customers）是**不同的表**，`) +
        `在一张表里查不到的东西要换一张表查。都查不到就直接作答，如实说没找到。`;
      // 回执的最后一条是留给结果的占位：原生那条按 tool_call_id 对上，JSON 协议那条是 user
      const 回执 = 选择.回执;
      (回执[回执.length - 1] as { content: string }).content = 劝;
      messages.push(...回执);
      console.warn(`[agent] 原地打转，拦下第二次 ${tool.name}`);
      continue;
    }

    const result = await 执行(tool, args, thought, `tool-${i}`);
    if (!("待重调" in result && result.待重调)) 调过的.set(签名, result.summary); // 「先核对再调一次」的参数可能原样重来（T-1373）
    // 直连摘出的名字查空了就交回模型。结果交回去：原生按 tool_call_id 对上，JSON 协议还是一条 user 消息
    const 交回 = Boolean(直连) && !待跑.length && 直达落空(直连!, result.data);
    const 结果文本 = `工具 ${tool.name} 的结果：\n${JSON.stringify(引.标(result.data, tool.name, args, 工具结果字数上限)).slice(0, 工具结果字数上限)}`;
    const 回执 = 选择.回执;
    const 末 = 回执[回执.length - 1] as { role: string; content: string };
    末.content = 末.role === "tool" ? JSON.stringify(引.标(result.data, tool.name, args, 工具结果字数上限)).slice(0, 工具结果字数上限) : 结果文本;
    messages.push(...回执);

    /*
      直连的工具跑完就直接去组织回答。**不 break 的话它会白问一次模型**
      （下一轮 待跑 空了，就落进决策分支，模型答「不用再调工具了」）——
      那正是直连想省掉的那次往返，第一版就漏在这儿：对照里 C 反而比 A 慢，
      量了才发现决策步中位 7.4 秒一分没省。
    */
    if (直连 && !待跑.length && !交回) break;
  }

  // 最终回答：流式 Markdown
  ev.emit?.({ id: "answer", label: "组织回答", status: "running" });
  const 本问 = input.原话 ?? input.question, 长文 = 要写长文(本问) ? 本问 : history?.at(-1)?.断 && history.at(-1)!.长;
  const finalPrompt = 最终要求(长文);
  let 写满 = false as boolean; // 最近一次回答是不是写满了上限
  let 出处行 = ""; // 最近一次回答里核过的打法出处，最后接上
  /** 跑一次最终回答。静默时只把文本拿回来，不往界面推 token */
  const 组织回答 = async (提示: string, 静默: boolean) => {
    写满 = false;
    const 记 = 引.滤((t) => { if (!静默) 推回答(t); }), 滤 = 出处滤(打法.名单, 记.推入), 清洗 = 开头清洗器(滤.推入);
    await chatTextStream([...messages, { role: "user", content: 提示 + 有卡时的要求(ctx.proposals.length) }], { maxTokens: 回答上限, 封顶: 回答封顶, 写满了: () => { 写满 = true; }, timeoutMs: 120_000, model: ev.model, signal: ev.signal, requestId: 问题id, feature: "ask" }, (t) => 清洗.推入(t));
    清洗.收尾();
    const 核过 = 滤.收尾(清洗.文本()); 出处行 = 核过.尾;
    return 记.收尾(核过.正文);
  };

  /*
    **一次工具都没调，还敢下「没有」这种结论的，拦下来重答。**

    循环里那道闸（第一步空手就顶回去）只顶一次——顶完它还是不查，就放它来组织回答了。
    到这儿手上依然一条数据都没有，而它会照样写出「查了一下，系统里还没有登记任何渠道」。
    2026-09-18 线上就是这么发生的，库里明明有一个。

    用户分辨不出哪句是查过的、哪句是编的，所以这类断言一个都不能放过去。
    这里只拦**最伤的那一种**：零工具 + 关于数据有没有的论断。别的照放——
    「你能做什么」「帮我改改措辞」本来就不需要查库。

    代价是零工具那次要先攒完再推（多等一个回答的时间），不流式。
    但零工具本来就该是极少数，而让用户眼睁睁看着一句编的话逐字蹦出来更糟。

    重答时不再试图逼它查——上面已经逼过一次了。这一轮只要求它**说实话**：
    拿不到数据就说拿不到。答不上来是可以接受的，编是不可以的。
  */
  const 零工具 = 查过的工具 === 0;
  const 工具名单 = TOOLS.map((t) => t.name);
  /*
    **两种坏情况，两种处理，理由不一样。**

    零工具那次仍然**先攒完再推**（`静默 = 零工具`）：那时要防的是「凭空断言用户的数据」，
    而仓库当初就为这件事定过调子——「让用户眼睁睁看着一句编的话逐字蹦出来更糟」。
    编的那句话一个字都不该出现在屏幕上。零工具本来就极少，代价只在那一次。

    「吐的不是答案」**照常流式，坏了抹掉重来**：它可能发生在调过工具之后
    （`<｜｜DSML｜｜ calls>` 那次调了两个），要靠攒的话等于所有回答都不流式了。
    而它是一串没人看得懂的标记，不是一句像模像样的假话——一闪而过再被替换，
    比全体回答失去流式划算。抹掉靠流协议的 `reset`（lib/agent/ai-stream.ts）。
  */
  /*
    调用方指定了要查什么（名片查重，card-scan/agent-prompt.ts）时不套：「没查到同名的」本身就是要告诉人的结论，
    后面还得说缺哪几格、要不要补联系方式；换成固定那句，这些全没了（2026-10-28 3702 实测，新公司名片只回一句「未找到」）。
    那边的提示词自己管住口径——只说「你看得到的范围里没查到」，不许说库里没有
  */
  const 全搜空 = () => !input.指定调用 && ctx.proposals.length === 0 && 查询命中们.length > 0 && 查询命中们.every(n => n === 0);
  const 写东西 = 要写东西(input.原话 ?? input.question), 只有空查询 = () => 全搜空() && !写东西, 空着写 = () => 全搜空() && 写东西; // 要写东西的不走固定话：正文攒着，模型没提没查到的在最后补一行再推（T-0939、T-1233）
  /** 换了分组口径的那句放在最前（T-0840）：推第一个字之前先推它，抹掉重答时重来；没答成、出了卡、要写被拒的不说 */
  let 头句: string | null = null;
  const 重来 = () => { 头句 = null; ev.onReset?.(); };
  const 推回答 = (value: string) => {
    if (!value || 只有空查询()) return;
    if (头句 === null) { 头句 = value === 没答成 || value === 没出卡片 || ctx.proposals.length || ctx.拒了写 ? "" : 换分组头句(ctx); if (头句) ev.onToken?.(头句); }
    ev.onToken?.(value);
  };
  // 空查询时先缓冲，不能把“不是权限问题、客户不存在”等无依据断言流到用户面前。
  let text = await 组织回答(finalPrompt + (空着写() ? 空写作要求 : ""), 零工具 || 全搜空());
  /** 末尾由程序补的几句：别线公海没算（没答成、出了卡、要写被拒时不说），再是教练的「仅限你负责范围内」（E-1220 三）。流式的界面追推补出来的那段 */
  const 补尾 = (原: string, 注: string | null, 固定话 = 只有空查询()) => {
    const 答了 = 原 !== 没答成 && 原 !== 没出卡片 && !ctx.proposals.length && !ctx.拒了写;
    const 句 = 补别线句(补筛选句(答了 && (固定话 || !是拒答(原, 结果里的名)) ? 补本人句(原, ctx) : 原, 答了 ? ctx.没算进来的筛选 : undefined), 答了 ? 别线句(别线, !固定话 && 是拒答(原, 结果里的名), 要发出去(input.原话 ?? input.question)) : null);
    const 全 = 补范围注(句, 注);
    if (全 !== 原) ev.onToken?.(全.slice(原.length));
    return 全;
  };
  const 空查询话 = () => (空查询话们.length ? 空查询话们.join("\n\n") : 可见范围未找到) + 没登记尾句(没登记数) + (排除历史话们.length ? `\n\n${排除历史话们.join("；")}。` : "");
  if (只有空查询() && !有DSML(text) && !不是答案(text, 工具名单)) {
    ev.onToken?.(空查询话());
    const 空尾 = 去内部编号(补尾(空查询话(), 范围注));
    ev.emit?.({ id: "answer", label: "组织回答", status: "done" }); 记材料字数(messages, 料, history, question);
    return { text: 空尾, records, customers: [...customers.values()], proposals: await 提议卡打过码(ctx.proposals), steps, ...出同名(ctx), ...(写不了 ? { 写不了 } : {}), ...(ctx.拒了写 ? { 拒了写: true } : {}) };
  }
  /*
    **回答里吐的是一个认得出来的工具调用**：它还想查（或者想提一张卡），只是这一步手上没有工具，
    只好写成 DSML 标记。2026-09-28 桌面端：决策几步都「没调工具」，到回答这步才想起要 find_person 李文龙，
    结果标记上了屏，卡片也从没出过。真模型复现：同一句话三次里两次这样。

    这时叫它「别调了直接说」只会逼它编、或者再吐一遍。也不能拿标记里的参数直接跑——回答这步没有工具定义，
    参数名是它猜的（复现里一次漏了 reason、一次 id 给错了键，两次都没出卡）。
    所以**回一次炉**：带着工具定义再问一步决策，告诉它刚才想调什么、现在正式调；它还是不调，才退回标记里认出来的那几个。
    跑完拿结果再答一次。只回这一次，最多跑三个。
  */
  const 回答里的调用 = 有DSML(text) ? 解析DSML(text, 工具名单).调用 : [];
  if (回答里的调用.length) {
    console.warn(`[agent] 回答里吐了工具调用，回炉正式调一次：${回答里的调用.map((c) => c.function.name).join(",")}`);
    if (!零工具) 重来();
    let 调用们 = 回答里的调用;
    let 说明: string | null = null;
    if (用原生) {
      messages.push({
        role: "user",
        content:
          `你刚才在回答里想调 ${回答里的调用.map((c) => c.function.name).join("、")}，但回答那一步不能调工具，写出来的标记人看不懂。` +
          `现在用工具调用正式调一次：参数按工具定义填全（propose_ 系列的 reason 必填，id 用查到的客户 id）。`,
      });
      try {
        const r = await chatTools(messages, 工具表, { maxTokens: 1500, timeoutMs: 60_000, temperature: 0, thinking: false, model: ev.model, signal: ev.signal, requestId: 问题id, feature: "ask" });
        if (r.toolCalls.length) 调用们 = r.toolCalls;
        说明 = 留草稿(r.text, history?.at(-1)?.断);
      } catch (e) {
        console.warn(`[agent] 回炉那一步失败，退回标记里认出来的`, (e as { status?: number } | null)?.status ?? "", (e as Error | null)?.name ?? "未知错误");
      }
    }
    for (const c of 调用们) if (!TOOL_MAP.get(c.function.name)) 认拒写(c.function.name);
    调用们 = 调用们.filter((c) => TOOL_MAP.get(c.function.name)).slice(0, 3);
    const 回执: ToolMessage[] = [{ role: "assistant", content: 说明, tool_calls: 调用们 }];
    let n = 0;
    for (const c of 调用们) {
      const tool = TOOL_MAP.get(c.function.name)!;
      let args: Record<string, unknown> = {};
      try {
        args = 解参数(c.function.arguments);
      } catch {
        回执.push({ role: "tool", tool_call_id: c.id, content: `参数不是合法 JSON：${c.function.arguments.slice(0, 200)}` });
        continue;
      }
      const 签名 = `${tool.name}:${JSON.stringify(args)}`;
      const 结果 = 调过的.has(签名) ? { summary: 调过的.get(签名)!, data: "（这个刚才已经查过，结果见上文）" } : await 执行(tool, args, "", `tool-late-${n++}`);
      if (!("待重调" in 结果 && 结果.待重调)) 调过的.set(签名, 结果.summary);
      回执.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(引.标(结果.data, tool.name, args, 工具结果字数上限)).slice(0, 工具结果字数上限) });
    }
    if (调用们.length) messages.push(...回执);
    text = await 组织回答(
      finalPrompt + `\n\n你刚才想调的已经调过了，结果在上面。直接用中文作答，不要再输出任何工具调用、标记或 JSON。${空着写() ? 空写作要求 : ""}`,
      零工具 || 空着写(),
    );
  }
  /*
    两种重答都**攒着、验过再推**，还是工具标记 / 半句话就换成 没答成。原来重答是直接流出去的、也不再验——
    2026-09-28 桌面端连着四次重答还是吐标记，那串 DSML 就这么留在了屏幕上（T-1232 零工具那路也收进来）。
    重答本来就少，多等一个回答的时间换不上屏乱码，划算
  */
  const 重答并验 = async (要求: string) => {
    const 新 = await 组织回答(finalPrompt + `\n\n**重要**：${要求}`, true);
    if (!不是答案(新, 工具名单)) return 新;
    console.warn(`[agent] 重答还是不是答案，不上屏（${新.length} 字）`); return 没答成;
  };
  if (不是答案(text, 工具名单)) {
    // 下面这几道闸的日志只记字数，不记回答原文：回答里是查出来的客户名字、电话、金额（2026-10-22）
    console.warn(`[agent] 吐的不是答案，重答一次（${text.length} 字）`);
    // 零工具那次是攒着的、没推出去，不用抹
    if (!零工具) 重来();
    text = await 重答并验(
      `你刚才那一轮输出的不是给人看的答案（是工具调用的标记、一个工具名，` +
      `或者只说了「我来查一下」就结束了）。现在**直接用中文把结论说出来**：` +
      `不要再输出任何工具调用、标记或 JSON，也不要说你打算去查什么——` +
      `手上有什么就答什么，确实没有就如实说没查到。`,
    );
    推回答(text);
  } else if (零工具 && 凭空断言(text)) {
    // 攒着的那份从没推出去过，所以这儿不用 reset——编的那句话一个字都没上过屏
    console.warn(`[agent] 零工具却断言了数据，重答一次（${text.length} 字）`);
    text = await 重答并验(
      `你这一轮一次数据都没查过，所以你不知道库里有什么。` +
      `绝对不许出现「没有」「还没有登记」「一个都没有」「系统里是空的」这类关于数据的结论——那是编的。` +
      `如实说你需要先查一下，或者只回答不依赖库里数据的那部分。`,
    );
    推回答(text);
  } else if (零工具 || 空着写()) {
    if (空着写()) text = 空写作正文(text, 点了名) ?? 空查询话();
    推回答(text); // 攒着的那份验过了，原样推出去
  }
  /*
    **说有卡片、其实没有**：抹掉重答一次（这次攒着验过再推），还说有就换成一句实话。
    放在最后：前面几道闸换过的答案同样可能提卡片；已经是 没答成 的就不用再看了
  */
  if (text !== 没答成 && ctx.proposals.length === 0 && 声称有卡片(text) && !说的是上一张卡(history?.at(-1)?.a, 本问, text)) {
    console.warn(`[agent] 说有卡片但这一轮没生成卡片，重答一次（${text.length} 字）`);
    重来();
    text = await 组织回答(
      finalPrompt +
        `\n\n**重要**：这一轮你**没有生成任何卡片**（建议卡只有真的提了才会出现），屏幕上什么卡片都没有。` +
        `回答里不许出现「卡片」「建议卡」「在卡片上确认」「拟好了」「点确认」这类话。` +
        `如果人是要记一条跟进或排一次计划，就说清楚还差哪些信息，请他补上或者再说一遍。`,
      true,
    );
    if (不是答案(text, 工具名单) || 声称有卡片(text)) text = 没出卡片;
    推回答(text);
  }
  /*
    **出了卡、却说已经改好了**（J-173）：同一个思路——抹掉，攒着重答一次；还这么说，就把那几句摘掉，开头写死一句实话。
    零工具那次不会有卡（卡只能由工具提），所以这里一定是流式推过的，要 reset
  */
  if (text !== 没答成 && ctx.proposals.length > 0 && 声称已写入(text)) {
    console.warn(`[agent] 有 ${ctx.proposals.length} 张卡没确认，回答却说已经改好，重答一次（${text.length} 字）`);
    重来();
    text = await 组织回答(
      finalPrompt +
        `\n\n**重要**：你刚才说「已经改好 / 已经记上」，这是假的——这一轮的 ${ctx.proposals.length} 张建议卡**还没有人点确认**，库里一条都没动。` +
        `重新回答：要明说「拟好了，你点确认才会改」，不许出现「已经改好」「已经记上」「已保存」「已更新」这类话。`,
      true,
    );
    if (不是答案(text, 工具名单)) text = 点确认才会改(ctx.proposals.length);
    else if (声称已写入(text)) text = 摘掉已写入(text, ctx.proposals.length);
    if (text === 点确认才会改(ctx.proposals.length)) 出处行 = ""; // 整段换成固定话了，不接上一版的出处
    推回答(text);
  }
  if (只有空查询()) { text = 空查询话(); ev.onToken?.(text); }
  // 只读被拒的兜底（HC-2b）：只读的人这一轮，回答里却说「已记下 / 已改好」——库里什么都没动，照样带 拒了写，界面那一行把话说清。放在 补尾 前：被拒的不补
  if (写不了 && 声称已写入(text)) ctx.拒了写 = true;
  // 换成固定话的（没答成、没出卡片、空查询）不是没写完，不补写满那句
  const 要说写满 = (写满 || (长文 && 停在半路(text, 长文))) && ![没答成, 没出卡片, 点确认才会改(ctx.proposals.length), 空查询话()].includes(text);
  text = 去内部编号((头句 ?? "") + 补尾(text, 本轮范围注(范围注, 查过的工具)));
  if (要说写满) { const 尾 = `\n\n${写满话}`; ev.onToken?.(尾); text += 尾; }
  ev.emit?.({ id: "answer", label: "组织回答", status: "done" }); 记材料字数(messages, 料, history, question);
  if ([没答成, 没出卡片, 空查询话()].some((t) => text.startsWith(t))) 引.清();
  await 补序号([...customers.values(), ...mentioned.values(), ...引.用到()], ctx);
  引.收(customers, mentioned, text); text = 接出处(text, 出处行, [没答成, 没出卡片, 空查询话()], ev.onToken);
  return { text, records, customers: [...customers.values()], proposals: await 提议卡打过码(ctx.proposals), steps, ...出同名(ctx), ...(写不了 ? { 写不了 } : {}), ...(ctx.拒了写 ? { 拒了写: true } : {}) };
}

export const runAgent = 整轮失败也记(摘编号出口(runAgent内)); // 整轮抛错补记一条「本地出错」，原样重抛（T-0651）
