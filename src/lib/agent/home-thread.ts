"use client";

/**
 * 对话线程：一串「问题 → 回答任务 key」。
 * 放在模块级而不是组件 state：切去别的页面再回来，对话还在，正在转的还在转。
 * 回答本身存在 ai-jobs 里（key = home:<id>），这里只记顺序。
 *
 * 2026-09-18 之前整页刷新就全没了。现在答完的每一轮会落库
 * （actions/chat-threads.ts），刷新或换台机器都还在；
 * 这里仍然只管**内存里这一屏**：哪条对话、有哪几轮、正在跑的是哪一轮。
 * 库 → 内存由页面在挂载时调 `载入对话()` 完成。
 *
 * ---
 *
 * **按「屏」分开存，不是一份全局。** 2026-09-19 报上来的：在线索页问一句，
 * 换到客户页、回到首页，那一问那一答跟着到处走——因为这里原来就是一份
 * `let turns`，而全局 AI 面板在**每一页**都渲染同一个 HomeChat，读的是同一份。
 * 更糟的是 `对话id` 也是全局的：线索页问完再去客户页问，两问会落进库里**同一条对话**。
 *
 * 现在每个 scope 一份独立的 { turns, 对话id }：
 *   "home"     首页那一整屏
 *   "/leads"   线索页面板里的那一屏，以此类推（scope 就是 pathname）
 * 各问各的、各落各的库。落库仍然走同一张 AiConversation 表，所以
 * **首页那条列表照样看得到每一页问过什么**（这是要的：独立的是上下文，不是存档）。
 */
import { useSyncExternalStore } from "react";
import { 清附件 } from "@/lib/composer-files";
import type { 邮件信号 } from "@/lib/research/verify/mail";
import type { 候选公司, 出现 } from "@/lib/research/person";
import type { 搜索结果 } from "@/lib/research/types";
import type { Proposal } from "@/lib/agent/proposals";

export type Turn = {
  id: string;
  question: string;
  kind: "ask" | "prep" | "recap" | "research";
  at: number;
  /** kind=research：要背调的公司（从这一句里摘出来的，lib/research/intent.ts / target.ts）。还没认准时为空，见 待选 */
  公司?: string;
  /** kind=research：从背调模式发出来的——选模式本身就是确认，直接开跑，不再出确认卡 */
  直接?: boolean;
  /** kind=research：背调模式里那句原话（「帮我查 Rexel 适不适合我们」），带给模型 */
  需求?: string;
  /** kind=research：认不准是哪家（多家 / 太短 / 认不出），先让人点选或补一句，不扣次数（lib/research/target.ts） */
  待选?: { 种类: "候选" | "要补充" | "认不出"; 候选?: string[]; 公司?: string; 原因?: string };
  /** kind=research：只有人名 + 电话、没有公司（lib/research/person.ts）：先找公司，找到了让人点选 */
  人?: { 名?: string; 电话: string };
  /**
   * kind=research：找公司时点选了一家，接着背调它——同一个 runId，服务器认得、不另扣。
   * 证据 = 认出它的那几条搜索结果（带进背调的材料）。重新背调时去掉（那是新的一次，照常扣）
   */
  接着?: { runId: string; 人: { 名?: string; 电话: string }; 候选: 候选公司; 出现: 出现; 证据: 搜索结果[] };
  /** kind=research：「粘贴询盘邮件」认出来的几样（发件人、发件 IP、认证结论…）。原文不在这里，只在浏览器里解析过一次 */
  邮件?: 邮件信号;
  /** 上一问还在跑时发的：排队，等它答完再起 */
  queued?: boolean;
  /**
   * 这一问带的文件（在浏览器里读成的文本）。**只在内存里**，也不落库——
   * 问答本身 2026-09-18 起会存进 AiMessage，但附件原文不存：
   * 一旦入库，人粘进去的聊天记录就进了备份。见 components/AskFiles.tsx。
   */
  files?: { name: string; text: string }[];
  /**
   * 企业版认名片认出来的那张新线索卡（2026-10-28）：随这一问发给 Agent，服务端换成固定提示词、固定先查重，
   * 回答里还是这张卡（id 不变，名片原图按 id 认）。见 lib/card-scan/agent-prompt.ts
   */
  名片?: Proposal;
  /** 2026-11-01 起一次几张图认出几个人：几张卡一起发（老对话里还是上面那一张）；话 = 销售发图时打的那句话 */
  名片们?: Proposal[];
  话?: string;
  /**
   * 单发的客户照片（2026-11-01）：图里没认出人，问存不存到这页刚建的那位名下。不发给模型，答案是本地摆的一句话 + PhotoSaveCard；
   * 图按 卡id 记在内存里（lib/card-scan/originals.ts），刷新就没了
   */
  存照片?: { 卡id: string; 张数: number; 名: string; 去处: { contactId: string } | { leadId: string } };
  /**
   * 从库里翻出来的历史轮次（lib/agent/thread-history.ts 历史成屏），不是这一屏刚答的。回答里客户名的小卡这时只给名字和「打开」：
   * 负责人 / 状态 / 上次跟进是回答那一刻的，隔几天早变了（#441 审查 3）。重新回答就去掉
   */
  历史?: boolean;
  /** 这一轮以「停下」落过库（save-turns，T-1219）：行 = 库里那条回答；重新回答答完顶掉它，完 = 已顶掉 */
  停存?: { 行?: string; 完?: boolean };
};

/** 首页那一屏的 scope。别的页面用自己的 pathname */
export const 首页屏 = "home";

/**
 * 一轮该落进哪条对话。和「屏」分开：屏换走了，还在答的那一轮仍然认得自己的对话
 * （新对话的首轮落库后 id 回填到这里，同一屏后面几轮跟着进同一条）
 */
export type 归属 = {
  /** null = 还没落过库的新对话（问第一句时才会建出来） */
  id: string | null;
  /** 那条对话被删了：还没落的不再落（落了会另起一条） */
  删了?: boolean;
  /** 同一条对话的几次落库排队做 */
  链?: Promise<unknown>;
};

export type 落库参数 = { model: string; 标题前缀?: string };

/** 屏换走时还没落库的那一轮 */
type 离屏轮 = { scope: string; turn: Turn; 归: 归属; 参?: 落库参数 };

type 屏 = {
  turns: Turn[];
  归: 归属;
  /** 这一屏的第一问刚落库认领上的那条对话 id；列表里还没有它的真行时，中栏继续占着那一行（见 useJustClaimed）。载入 / 新起 / 删掉时清 */
  刚认领?: string | null;
  /** 点了「新建对话」、还没落库：对话列表顶上占一行（不写库）。载入 / 认领 / 删掉 / 清屏换对话时清 */
  新建中?: boolean;
  /**
   * 已经落过库的那几轮。**必须和 turns 放在一起（模块级），不能放组件的 ref 里**——
   * 见 认落() 的说明。
   */
  已落: Set<string>;
};

const 屏们 = new Map<string, 屏>();
let 离屏: 离屏轮[] = [];
const 参数们 = new Map<string, 落库参数>();
const EMPTY: Turn[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/**
 * 取一屏，没有就开一份。
 * **只有写操作能调它**——读路径（getSnapshot）里新建对象会每次返回一个新数组，
 * useSyncExternalStore 立刻判定「变了」，渲染就停不下来了。读走 EMPTY。
 */
function 取(scope: string): 屏 {
  let s = 屏们.get(scope);
  if (!s) {
    s = { turns: [], 归: { id: null }, 已落: new Set() };
    屏们.set(scope, s);
  }
  return s;
}

/** 屏要换内容了：发出去、还没落库的几轮挪到离屏，照样答完存回原来那条。排队没发出去的不带走 */
function 带走(scope: string, s: 屏) {
  for (const turn of s.turns) {
    if (!turn.queued && !s.已落.has(turn.id)) 离屏.push({ scope, turn, 归: s.归, 参: 参数们.get(scope) });
  }
}

/**
 * 把库里读回来的一条对话装进这一屏。
 *
 * 幂等：同一条对话重复调不重置——从别的页面切回首页会重新渲染一次，
 * 那时候不能把正在流的那一轮冲掉。换了一条对话（或者新建）才真的换内容。
 */
export function 载入对话(scope: string, id: string | null, 历史: Turn[]): boolean {
  const s = 取(scope);
  if (id !== null && id === s.归.id) return false;
  带走(scope, s);
  if (id !== s.归.id) 清附件(scope); // 换了一段对话，没发的附件不带过去
  // 这条对话还有没落库的轮次（切走时正在答）：接回屏上，归属沿用原来那份
  const 回来 = id === null ? [] : 离屏.filter((x) => x.scope === scope && x.归.id === id);
  离屏 = 离屏.filter((x) => !回来.includes(x));
  s.归 = 回来[0]?.归 ?? { id };
  s.刚认领 = null;
  s.新建中 = false;
  s.turns = [...历史, ...回来.map((x) => x.turn)];
  // 从库里读回来的本来就在库里，认掉，别再落一遍
  s.已落 = new Set(历史.map((t) => t.id));
  notify();
  return true;
}

/**
 * 认领「这一轮由我来落库」。第一次调返回 true，之后都是 false。
 *
 * **为什么在这儿而不是在组件里。** 2026-09-19 报上来的「一个问题两条一模一样的回答、
 * 连用时都一样」：原来这道闸是 HomeChat 里的一个 `useRef(new Set())`——
 * 跟着组件实例走。而 turns 和答案（ai-jobs）都在模块级，活得比组件久。
 * 于是把面板关掉再打开（或者切去别的页面再回来）就是一次重挂载：
 * 新实例的那个 Set 是空的，看见任务还是 done，就把同一轮又落了一遍。
 * 两条的 ms 完全相同，因为那是同一次调用的用时——模型只跑了一次，
 * 多花的不是钱，是历史里凭空多出来的一轮。
 *
 * 闸和它守的东西必须活得一样久，所以挪到这里，一屏一份。
 */
export function 认落(scope: string, id: string): boolean {
  const s = 取(scope);
  if (s.已落.has(id)) return false;
  s.已落.add(id);
  return true;
}

export function 撤认(scope: string, id: string) {
  屏们.get(scope)?.已落.delete(id);
}

/** 第一问落库之后回填：这一屏从此属于那条对话 */
export function 认领对话(scope: string, id: string) {
  const s = 取(scope);
  if (s.归.id === id) return;
  s.归.id = id;
  s.刚认领 = id;
  s.新建中 = false;
  notify();
}

/** 这一屏刚认领上的对话 id（只有第一问落库那一下会有）；没有 = null */
export function useJustClaimed(scope: string): string | null {
  return useSyncExternalStore(subscribe, () => 屏们.get(scope)?.刚认领 ?? null, () => null);
}

/** 真行到了：认领只管「真行到之前」那一段，用完清掉，之后再没有这条也不能把占位变回来 */
export function 清刚认领(scope: string) {
  const s = 屏们.get(scope);
  if (!s || !s.刚认领) return;
  s.刚认领 = null;
  notify();
}

export function 当前对话(scope: string): string | null {
  return 屏们.get(scope)?.归.id ?? null;
}

export function useConversationId(scope: string): string | null {
  return useSyncExternalStore(subscribe, () => 屏们.get(scope)?.归.id ?? null, () => null);
}

export function addTurn(scope: string, t: Omit<Turn, "id" | "at">): Turn {
  const s = 取(scope);
  const turn: Turn = { ...t, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now() };
  s.turns = [...s.turns, turn];
  notify();
  return turn;
}

/** 改一轮的几个字段（背调那一轮：人点选了是哪家公司以后，填上 公司、去掉 待选） */
export function updateTurn(scope: string, id: string, patch: Partial<Omit<Turn, "id" | "at">>) {
  const s = 取(scope);
  s.turns = s.turns.map((t) => (t.id === id ? { ...t, ...patch } : t));
  notify();
}

/** 排队的那条轮到它了：去掉排队标记（真正开跑由页面调 runStream） */
export function dequeueTurn(scope: string, id: string) {
  const s = 取(scope);
  s.turns = s.turns.map((t) => (t.id === id ? { ...t, queued: false } : t));
  notify();
}

export function removeTurn(scope: string, id: string) {
  const s = 取(scope);
  s.turns = s.turns.filter((t) => t.id !== id);
  notify();
}

/** 清屏。`/clear` 命令用它——只清这一屏，不动库里那条对话 */
export function clearThread(scope: string) {
  const s = 取(scope);
  s.turns = [];
  s.已落.clear();
  清附件(scope);
  notify();
}

/** 新建对话：这一屏空掉，且不再属于任何一条已落库的对话 */
export function 新起一屏(scope: string, 占位 = false) {
  const s = 取(scope);
  带走(scope, s);
  s.turns = [];
  s.归 = { id: null };
  s.刚认领 = null;
  s.新建中 = 占位;
  s.已落.clear();
  清附件(scope);
  notify();
}

/** 人点了别的对话：空的那条占位不留 */
export function 收起新对话(scope: string) {
  const s = 屏们.get(scope);
  if (!s?.新建中) return;
  s.新建中 = false;
  notify();
}

export function useNewChat(scope: string): boolean {
  return useSyncExternalStore(subscribe, () => !!屏们.get(scope)?.新建中, () => false);
}

/**
 * 那条对话被删了：**每一个正挂在它名下的屏都得空掉**，不只是首页那一屏。
 *
 * 2026-09-19 报上来的：在首页那条列表里把对话全删了，回到数据页、线索页，
 * 面板里那几句问过的话还在——因为屏是按页各存一份的（见文件开头），
 * 而删除那边只处理了「删的正好是首页开着的那条」。人以为删干净了，其实没有：
 * 那几句话还杵在面板里，而它们指向的那条对话在库里已经没了。
 *
 * 返回被清掉的那几轮的 id，调用方据此把对应的任务也清了（`home:<id>`）——
 * 答案是从任务里读的，屏空了任务还留着只是白占内存。
 * 这里不直接调 ai-jobs：那是「答案怎么存」的事，这个模块只管「哪一屏有哪几轮」。
 */
export function 删掉对话的屏(id: string): string[] {
  const 清掉: string[] = [];
  let 动过 = false;
  for (const [scope, s] of 屏们) {
    if (s.归.id !== id) continue;
    动过 = true;
    清附件(scope);
    清掉.push(...s.turns.map((t) => t.id));
    s.归.删了 = true;
    s.turns = [];
    s.归 = { id: null };
    s.刚认领 = null;
    s.新建中 = false;
    s.已落.clear();
  }
  // 切走了还在答的那几轮也算它名下的
  离屏 = 离屏.filter((x) => {
    if (x.归.id !== id) return true;
    x.归.删了 = true;
    清掉.push(x.turn.id);
    return false;
  });
  // 一屏都没动就别通知：白走一圈渲染
  if (动过) notify();
  return 清掉;
}

/** 只给测试用：把所有屏抹掉，用例之间不互相串 */
export function 清空所有屏() {
  屏们.clear();
  离屏 = [];
  参数们.clear();
  清附件();
  notify();
}

/**
 * 这一屏现在有哪几轮。**读路径不建屏**：没问过的屏返回同一个 EMPTY，
 * 否则 useSyncExternalStore 每次拿到新数组，渲染就停不下来了。
 */
export function 读屏(scope: string): Turn[] {
  return 屏们.get(scope)?.turns ?? EMPTY;
}

export function 设落库参数(scope: string, 参: 落库参数) {
  参数们.set(scope, 参);
}

/** 现在所有可能要落库的轮次：各屏上的 + 离屏的。给 save-turns 用 */
export function 待落轮次(): (离屏轮 & { 在屏: boolean })[] {
  const 屏上 = [...屏们].flatMap(([scope, s]) => s.turns.map((turn) => ({ scope, turn, 归: s.归, 参: 参数们.get(scope), 在屏: true })));
  return [...屏上, ...离屏.map((x) => ({ ...x, 在屏: false }))];
}

export function 丢掉离屏(turnId: string) {
  离屏 = 离屏.filter((x) => x.turn.id !== turnId);
}

export function 当前归属(scope: string): 归属 | undefined {
  return 屏们.get(scope)?.归;
}

export const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useThread(scope: string): Turn[] {
  return useSyncExternalStore(subscribe, () => 读屏(scope), () => EMPTY);
}
