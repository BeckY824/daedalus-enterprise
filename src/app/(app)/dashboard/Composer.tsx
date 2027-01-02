"use client";
/**
 * 首页 / 右侧面板底下那个输入框，连同它四周的东西：斜杠命令、背调模式、粘一段聊天、询盘邮件、建议问题。
 *
 * 从 HomeChat 里拆出来（2026-10-24）：输入框里的字、命令单选到第几条这些状态，
 * 原来和整列对话放在同一个组件里，打一个字整屏都跟着重渲。现在它们只让这一块重渲。
 */
import { 页面没装 } from "@/lib/pack-keys";
import { 点快捷提问 } from "@/lib/home-suggest";
import { useFormDraft, useHeldFiles } from "@/components/FormDraft";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ModelPicker from "@/components/ModelPicker";
import { 读一个, 并进, useAskFiles } from "@/components/AskFiles";
import { 截图名, 是图片文件 } from "@/lib/card-scan/ask-image";
import { LoadingOutlined } from "@/components/icons";
import { useSystemReducedMotion } from "@/lib/reduced-motion";
import { useMotionTheme } from "@/components/MotionTheme";
import { 飞进去 } from "./home-look";
import type { ModelOption } from "@/lib/llm";
import { useBusiness } from "@/lib/business-client";
import { clearJob, setJobValue, useJob } from "@/lib/ai-jobs";
import type { StreamJob } from "@/lib/agent/ai-stream";
import type { AgentAnswer } from "@/lib/agent/thread-history";
import type { Proposal } from "@/lib/agent/proposals";
import { 记下对话截图, type 刚建的人 } from "@/lib/card-scan/originals";
import { cancelStream } from "@/lib/agent/ai-stream";
import { addTurn, clearThread, removeTurn, type Turn } from "@/lib/agent/home-thread";
import { 是刚交过来的 } from "@/lib/home-ask";
import AskBox from "@/components/AskBox";
import { 认背调意图 } from "@/lib/research/intent";
import { 认背调对象 } from "@/lib/research/target";
import { 背调价目 } from "@/actions/research-actions";
import { 排队后要发的字, 背调发送去向 } from "@/lib/research/send-gate";
import MailPaste from "@/components/research/MailPaste";
import { useResearchEntry } from "@/components/research/ResearchEntry";
import { 像邮件原文, type 邮件信号 } from "@/lib/research/verify/mail";
import { 是免费邮箱 } from "@/lib/research/verify/domain";
import { ComposerFoot, ComposerTools, ComposerTop, QueueChip, SendKey, useViewAs, 视图外部话 } from "./ComposerParts";
import ComposerPlus from "./ComposerPlus";
import { ImportDrawer, 预载导入抽屉 } from "./import-drawer-lazy";
import ReplyDraftBox from "@/components/ReplyDraftBox";
import { useNarrow } from "@/lib/roster";
import { 加引用, 引用事件 } from "./TurnMenu";
import type { Suggestion } from "@/lib/agent/suggestion";
import type { 这一屏 } from "./useHomeTurns"; import { AI用完话 } from "@/lib/disabled-why"; import { useCanImport } from "@/lib/can-import-client"; import { 真回车 } from "@/lib/enter-key";
/** 斜杠命令：像 Claude Code 那样，输入 / 弹一张单子 */
const COMMANDS: { cmd: string; hint: string; question: string }[] = [
  { cmd: "/prep", hint: "准备下次跟进：找我最该联系的那位，读完记录给建议", question: "看一下我未完成的跟进计划，挑最该准备的那位，读完记录告诉我这次该谈什么" },
  { cmd: "/recap", hint: "回顾上次沟通：上次跟的那位聊到哪了", question: "找我最近一次跟进的那位，读记录，告诉我上次聊到哪、有什么没接住" },
  { cmd: "/watch", hint: "盯盘：正在被遗忘的人，各自该从哪接上", question: "看盯盘清单，对前几位各给一句现在该从哪接上" },
  { cmd: "/model", hint: "换个模型", question: "" },
  // 左栏那一项叫「数据」，这里也叫「数据」（审查 D3）；企业版项目模式叫「复盘」，在下面换
  { cmd: "/board", hint: "打开数据", question: "" },
  { cmd: "/clear", hint: "清空这一屏", question: "" },
];

/** 只有一个模型时 /model 按下去什么也不会发生（没有选单可开），就不列出来（审查 D3） */
function 命令表(几个模型: number) {
  return 几个模型 > 1 ? COMMANDS : COMMANDS.filter((c) => c.cmd !== "/model");
}

/** 斜杠命令：自己就做完的（/clear、/board、/model）和打错的返回 null；其余返回要问的那一句 */
function 跑命令(typed: string, c: { 几个模型: number; turns: Turn[]; scope: string; setQ: (v: string) => void; router: ReturnType<typeof useRouter> }) {
  const x = 命令表(c.几个模型).find((y) => y.cmd === typed.split(/\s+/)[0]);
  if (x?.cmd === "/clear") {
    c.turns.forEach((t) => clearJob(`home:${t.id}`));
    clearThread(c.scope);
    c.setQ("");
    return null;
  }
  if (x?.cmd === "/board") {
    if (!页面没装("/overview")) c.router.push("/overview");
    return null;
  }
  if (x?.cmd === "/model") {
    // 点开选单本身就是选模型，这里只负责把它亮出来
    c.setQ("");
    document.querySelector<HTMLButtonElement>(".mp-btn")?.click();
    return null;
  }
  // 打错命令：原文留着，下面那行「没有这个命令」已经说了（审查 D3）。原来整行静默清空
  return x ? x.question : null;
}

/** 对话记录那边要借输入框发一句（回答里点的追问）：走同一条路，命令、背调意图、排队都认 */
export type ComposerHandle = { 问: (q: string) => void };

/*
  ── 粘一段聊天 ────────────────────────────────────────────
  主线是「粘一段 → 客户本自己长出来」，而这条路原来藏在客户页的导入抽屉里、
  还是第二个栏位。首页是人每天看的第一屏，入口就该在这儿（2026-09-21）。

  两个入口，都**不自动跑**：
    1. 框里粘进来一段像聊天的东西 → 输入框上方出一条提示，点了才走
    2. 框内左下角一个常驻的按钮 → 空着打开那扇门

  识别只看形状不看内容：**三行以上、六十字以上**才算。一句长问题不该被拦下来问
  「这是不是聊天记录」，而真正的聊天记录几乎不可能只有两行。
*/
function usePaste(能导入: boolean) {
  const [粘贴开着, set粘贴开着] = useState(false);
  /** 抽屉打开过没有：打开过就一直挂着 */
  const [开过粘贴, set开过粘贴] = useState(false);
  /** 递给抽屉的全文。框里那份被 maxLength 截过，所以单独存一份 */
  const [粘来的, set粘来的] = useState("");
  /** 上方那条提示。人点了「当成问题问」就收起来，不再纠缠 */
  const [提示粘贴, set提示粘贴] = useState<{ 文本: string; 行数: number } | null>(null);

  function 去粘贴(文本: string) {
    set粘来的(文本);
    set提示粘贴(null);
    set粘贴开着(true);
    set开过粘贴(true);
  }
  function 关粘贴() {
    set粘贴开着(false);
    set粘来的("");
  }
  function 提示(文本: string, 行数: number) {
    if (!能导入) return; 预载导入抽屉(); // 不能导入的人不问，照普通文字发（T-0944）
    set提示粘贴({ 文本, 行数 });
  }
  return { 粘贴开着, 开过粘贴, 粘来的, 提示粘贴, set提示粘贴, 提示, 去粘贴, 关粘贴 };
}

/*
  背调模式（10-16 用户：「背调可以单独作为一个 agent……在对话那里选择这个，然后直接输入需求，就直接进入背调」）。
  和普通问答并列切换；选中以后发出去的每一句都是一次背调，直接开跑——**选模式本身就是确认**。
  扣的是背调次数（和问答次数分开），输入框底下常驻「背调 · 每次扣 1 次 · 剩 N 次」；没次数就发不出去。
*/
function useResearchMode(runningKey: string | null) {
  const [背调模式, set背调模式] = useState(false);
  /** 自部署 / 企业版网页背调走不通：不摆「背调」键，「帮我背调 X」也照常当问题问（lib/research/channel.ts 背调有入口） */
  const 入口 = useResearchEntry();
  /*
    「粘贴询盘邮件」（背调补充方案第二期）：弹窗开着没有、带上了哪封。只存认出来的几样（verify/mail.ts），
    原文在弹窗里解析完就丢了，不进 turn、不进库。发出去那一轮背调带上，带完清掉
  */
  const [邮件框, set邮件框] = useState<{ 初值?: string } | null>(null);
  const [邮件, set邮件] = useState<邮件信号 | null>(null);
  const [背调价, set背调价] = useState<Awaited<ReturnType<typeof 背调价目>> | null>(null);

  /* 进背调模式就问一次价（还剩几次背调）；有一轮跑完（runningKey 变了）再问一次——刚扣过 */
  useEffect(() => {
    if (!背调模式) return;
    let 活 = true;
    背调价目()
      .then((r) => 活 && set背调价(r))
      .catch(() => 活 && set背调价({ 可用: false, 原因: "问不到背调次数，稍后再试" }));
    return () => {
      活 = false;
    };
  }, [背调模式, runningKey]);

  /** 背调模式能不能发：这台机器能背调、背调次数还有（不限 = 测试账号 / 开发环境的模拟） */
  const 背调能发 = Boolean(背调价?.可用 && (背调价.还剩 == null || 背调价.还剩 >= 背调价.扣次));
  return { 入口, 背调模式, set背调模式, 邮件框, set邮件框, 邮件, set邮件, 背调价, 背调能发 };
}

/**
 * 把输入框实测高度写进 --cli-composer-h，供 scroll-margin 和「贴着底部」判断用。
 * 它会随输入的文字长高（上限见 globals.css 里 .cli-input textarea 的 max-height），写死一个常数迟早对不上。
 */
function useComposerHeight(composerRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const 量 = () => document.documentElement.style.setProperty("--cli-composer-h", `${Math.round(el.getBoundingClientRect().height)}px`);
    量();
    const ro = new ResizeObserver(量);
    ro.observe(el);
    return () => ro.disconnect();
  }, [composerRef]);
}

export default function Composer({ ref, 屏, scope, models, model, 模式, suggestions, 空库, 渠道名们, 框内 = false, on发出, 企业版 = false }: {
  ref?: React.Ref<ComposerHandle>;
  屏: 这一屏;
  scope: string;
  models: ModelOption[];
  model: string;
  模式: "宽" | "窄";
  suggestions: Suggestion[];
  空库: boolean;
  /** 企业版只用项目的首页才给（启用中的渠道名）：摆「名片」键，认完摆一张新建线索卡 */
  渠道名们?: readonly string[];
  /** 企业版首页的外框里：命令单浮着、欢迎态往下开 */
  框内?: boolean;
  /** 刚发出去的那一问。只有它会在挂载时把自己滚到视口顶部，翻历史不该乱跳 */
  on发出: (id: string) => void;
  /** 企业版（服务端给的）：粘一段切人导入走企业版字段表（客户全称选填、联系人列进联系人），见 ImportDrawer */
  企业版?: boolean;
}) {
  const { turns, running, runningKey, start, AI已用完 } = 屏;
  const 视图中 = useViewAs(); // 看别人视角：不调 AI（llm.ts 出口也拦），框和发送灰着、下面写原因；草稿不读不写（FormDraft）
  const b = useBusiness();
  const router = useRouter();
  const 地址栏 = useSearchParams();
  /** 这一问要带的文件。发出去就清空——它属于那一问，不属于这个输入框 */
  const [files, setFiles] = useAskFiles(scope);
  useHeldFiles(files.length);
  const 能导入 = useCanImport(), 粘 = usePaste(能导入);
  const 调 = useResearchMode(runningKey);
  const { 背调模式, 邮件 } = 调;
  /*
    初值就是地址上的 q（2026-10-04，J-158）：外面来的 /dashboard?q=… 只把问题填进来等回车；
    是本应用 ⌘K 交过来的，下面那个 effect 会直接发出去（submit 会把框清空）
  */
  /** 背调价目还没回来时按了发送：排着的那一句（价目回来后自动发） */
  const [待背调, set待背调] = useState(false);
  const [q, setQ] = useState(() => 地址栏.get("q") ?? "");
  /*
    打了没发的问题留草稿（11-17，components/FormDraft.tsx）：刷新、发版后回到首页接着问；发出去（框清空）草稿跟着删。
    地址上带着问题进来的不带回（那是外面交过来的一问）；带的文件存不进来，提示里说一句
  */
  const [外面带了问题] = useState(() => !!地址栏.get("q"));
  const 稿 = useFormDraft({
    键: 外面带了问题 ? null : `首页问答:${scope}`,
    值: { q },
    带回: (v) => {
      if (typeof v.q === "string") setQ(v.q);
    },
    附件数: files.length,
    紧凑: true,
  });
  const [cmdIdx, setCmdIdx] = useState(0);
  /** 输入框空着时，↑↓ 在下面那排建议问题里选，回车就发。-1 = 没选 */
  const [suggIdx, setSuggIdx] = useState(-1);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  /** 拖进来的文件读不了的原因：写在输入框下面，不弹顶部提示 */
  const [拖错, set拖错] = useState("");
  /** 拖进来 / 粘进来的图正在认字：进度话写在同一处（role=status），认完收 */
  const [认图, set认图] = useState<string | null>(null);
  /** 认成了但要说一句的（长图只认了前一部分）：写在输入框下面，下一次带文件时收 */
  const [认图提示, set认图提示] = useState("");
  const 动效 = useMotionTheme();
  const 少动 = useSystemReducedMotion();
  useComposerHeight(composerRef);
  /*
    设计语言 HC-2a（C8-A）：回答 ⋯ 里的「引用到新问题」。TurnView 从那一轮冒一个事件上来，
    在这段对话的根（.cli，首页和全局浮窗各一个）上接住：引用填到输入框最前面、光标放到末尾，等人接着打字。
  */
  useEffect(() => {
    const 根 = composerRef.current?.closest(".cli");
    if (!根) return;
    const 接 = (e: Event) => {
      const 片段 = (e as CustomEvent<string>).detail;
      if (!片段) return;
      setQ((v) => 加引用(v, 片段));
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      });
    };
    根.addEventListener(引用事件, 接);
    return () => 根.removeEventListener(引用事件, 接);
  }, []);

  function 认一下粘的是什么(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const 全文 = e.clipboardData?.getData("text") ?? "";
    // 背调模式里粘进来一封邮件原文：不往框里塞（几百行邮件头），直接打开「粘贴询盘邮件」，在本机解析
    if (背调模式 && 像邮件原文(全文)) {
      e.preventDefault();
      调.set邮件框({ 初值: 全文 });
      return;
    }
    const 行数 = 全文.split(/\r?\n/).filter((l) => l.trim()).length;
    if (行数 >= 3 && 全文.trim().length >= 60) 粘.提示(全文, 行数);
  }

  /**
   * 发出去以后输入框这边要清的。排队的那一问不报「刚发」（#441 审查 1）：它先不画，
   * 报了正在答的那一轮就丢了 cli-turn-new；等它出队开跑时 useHomeTurns 再报
   */
  function 发完(id: string, 排队 = false) {
    if (!排队) on发出(id);
    setQ("");
    setFiles([]);
  }

  function submit(raw: string, opts: { queue?: boolean } = {}) {
    const typed = raw.trim();
    if (!typed || 视图中) return;
    /*
      背调模式：这一句就是要背调的对象（可以是公司名、官网、或一句需求）。认得出是哪家就直接开跑；
      认不准（好几家 / 太短 / 认不出）先摆一张点选卡，不扣次数（lib/research/target.ts）。
      问答次数用完了不挡——背调次数是另一本账
    */
    if (背调模式) {
      const 去向 = 背调发送去向(调.背调价);
      if (去向 === "等价目") {
        // 价目还在取：只记「有待发」；价目回来后由下面那个 effect 发框里当时的字；钮转圈，字留在框里，不静默
        set待背调(true);
        return;
      }
      if (去向 === "不发") return;
      const 对象 = 认背调对象(typed);
      const turn = addTurn(scope, {
        question: typed,
        kind: "research",
        直接: true,
        需求: typed,
        ...(对象.种类 === "公司" ? { 公司: 对象.公司 } : 对象.种类 === "人" ? { 人: { 名: 对象.名, 电话: 对象.电话 } } : { 待选: 对象 }),
        ...(邮件 ? { 邮件 } : {}),
      });
      调.set邮件(null);
      发完(turn.id);
      return;
    }
    const question = typed.startsWith("/") ? 跑命令(typed, { 几个模型: models.length, turns, scope, setQ, router }) : typed;
    if (question == null || question.length < 2 || AI已用完) return;
    /*
      「帮我背调 XX」：不走 agent（那条路没有联网搜索，还会白扣一次），直接摆一张背调确认卡。
      不排队——确认卡本身不调模型，人点了「开始」才跑
    */
    const 背调公司 = !调.入口 || typed.startsWith("/") ? null : 认背调意图(question);
    if (背调公司) {
      发完(addTurn(scope, { question, kind: "research", 公司: 背调公司 }).id);
      return;
    }
    // 正在答的时候再发：排队，不并发打模型
    const shouldQueue = opts.queue || Boolean(running);
    const turn = addTurn(scope, {
      question,
      kind: "ask",
      queued: shouldQueue,
      files: files.length ? files.map((f) => ({ name: f.name, text: f.text })) : undefined,
    });
    // 带的截图原件按这一问记在内存里（不发给模型）：出了新线索卡，卡上可以勾选存成这条线索的附件（11-18）
    记下对话截图(turn.id, files.flatMap((f) => (f.原件 ? [f.原件] : [])));
    if (!shouldQueue) start(turn);
    发完(turn.id, shouldQueue);
  }
  /**
   * 认好一张名片：新开一轮，连卡交给 Agent（2026-10-28 用户：「名片识别也要走agent，以及固定的提示词。」）——
   * 服务端换成固定提示词、先查公司和联系人撞没撞库，说清还差哪几格；回答下面还是这张卡，人补齐点确认才写库。
   * 算一次提问。次数用完了就照旧直接摆卡（不调模型）。
   * 2026-11-01 起一次几张图认出几个人就几张卡；框里打的那句话（「广交会的客户」）补来源、国家，连话一起发给 Agent，发完清框
   */
  async function 出名片卡(ps: Proposal[], 摘要: string) {
    const 话 = q.trim().slice(0, 300);
    if (话) setQ("");
    // lead-card 认图时已经拿过（CardScanKey），这里不再等网络；不放顶上 import，免得进每页首屏（11-01 速度闸门）
    const { 用话补卡 } = await import("@/lib/card-scan/lead-card");
    const 卡们 = 话 ? ps.map((p) => (p.kind === "add_lead" ? 用话补卡(p, 话, 渠道名们 ?? []) : p)) : ps;
    const 问 = 话 ? `${话}（认图：${摘要}）` : `认图建线索：${摘要}`;
    if (AI已用完) {
      const turn = addTurn(scope, { question: 问, kind: "ask" });
      const 答: StreamJob<AgentAnswer> = {
        steps: [],
        answer: { text: `从图里认出：${摘要}。核对一下，标「待确认」的点掉或改好，来源选好渠道再点确认。`, records: [], customers: [], proposals: 卡们.map((p) => ({ ...p, 卡号: globalThis.crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}` })) }, // 服务端没经手，这里发卡号（T-1370）
      };
      setJobValue(`home:${turn.id}`, 答);
      on发出(turn.id);
      return;
    }
    const 排队 = Boolean(running);
    const turn = addTurn(scope, { question: 问, kind: "ask", 名片们: 卡们, 话: 话 || undefined, queued: 排队 });
    if (排队) return;
    start(turn);
    on发出(turn.id);
  }
  /**
   * 单发的客户照片（2026-11-01，旧系统样例「这个是客户的照片，帮我一起录入到系统」）：图里没认出人、这页刚建过一位，
   * 新开一轮问存不存到他名下（TurnView 摆 PhotoSaveCard），不调模型、不扣次数。框里打的话当这一问，发完清框
   */
  function 问存照片(卡id: string, 张数: number, 给: 刚建的人) {
    const 话 = q.trim().slice(0, 300);
    if (话) setQ("");
    const turn = addTurn(scope, { question: 话 || `客户照片 ${张数} 张`, kind: "ask", 存照片: { 卡id, 张数, 名: 给.名, 去处: 给.去处 } });
    const 答: StreamJob<AgentAnswer> = {
      steps: [],
      answer: { text: `图里没认出名片或微信资料。要把这 ${张数} 张存成「${给.名}」的附件吗？`, records: [], customers: [], proposals: [] },
    };
    setJobValue(`home:${turn.id}`, 答);
    on发出(turn.id);
  }
  useImperativeHandle(ref, () => ({ 问: (x: string) => submit(x) }));
  // 放在 submit 定义之后：effect 里提前用到后面才声明的函数，React 编译器的检查不认
  useAddressAsk(submit);

  function stop() {
    if (running) cancelStream(`home:${running.id}`);
    taRef.current?.focus();
  }

  const empty = turns.length === 0;
  /* 有客户上下文（上一轮回答提到了客户）：占位改成「继续追问 某客户，或问其他客户…」（12-07 首页定稿） */
  const 末轮 = turns.filter((t) => !t.queued).at(-1);
  const 末轮job = useJob<StreamJob<AgentAnswer>>(末轮 ? `home:${末轮.id}` : null);
  const 上下文客户 = 末轮job?.status === "done" ? 末轮job.value?.answer?.customers?.[0]?.name : undefined;
  const showCmds = q.startsWith("/") && !q.includes(" ");
  // 企业版项目模式左栏那一项叫「复盘」（P15 改叫法），/board 的说明跟着叫
  const cmdMatches = showCmds
    ? 命令表(models.length).filter((c) => c.cmd.startsWith(q.trim())).map((c) => (c.cmd === "/board" && b.projectMode ? { ...c, hint: "打开复盘" } : c))
    : [];
  /** 打了一个斜杠开头、却一条命令都对不上：就地说一句，不再回车后整行静默清空 */
  const 没这个命令 = showCmds && q.trim().length > 1 && cmdMatches.length === 0;
  const 等价目 = 背调模式 && 调.背调价 == null;
  const canSend = !视图中 && q.trim().length > 0 && (背调模式 ? 等价目 || 调.背调能发 : !AI已用完);
  /** 价目回来了：排着的那一句可用就照常发；不可用就不发（原因在输入框下面那句），退出背调模式也丢掉 */
  const 价目 = 调.背调价;
  useEffect(() => {
    if (!待背调) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 「有待发」标志要驱动发送钮的读屏文字，退出背调模式 / 价目回来时在这里清掉，条件收敛不会连环渲染
    if (!背调模式) { set待背调(false); return; }
    if (价目 == null) return;
    set待背调(false);
    // 排队后又改了字就发改后的；清空了就不发
    const 要发 = 排队后要发的字(q, 价目);
    if (要发 != null) submit(要发);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在价目回来 / 退出背调模式时接着发；submit 每次渲染都是新的
  }, [价目, 背调模式, 待背调]);
  /** 输入框底下摆不摆那排建议问题：只在还没问过、且库里有东西的时候 */
  const 摆建议 = !视图中 && empty && !空库 && suggestions.length > 0 && 模式 === "宽";
  const 问这条 = async (x: Suggestion, 从?: HTMLElement) => {
    x.记?.();
    if (x.kind === "fill" && 点快捷提问(x.question, running != null) !== "填") {
      // T-0282：句子完整、没有待填的空，点了直接发；正在回答时点了不重复发（要排队请在输入框里回车）
      if (点快捷提问(x.question, running != null) === "发") submit(x.question);
      return;
    }
    if (x.kind === "fill") {
      // home.hero：点的是一颗示例，先让它飞进框里再填字（减弱动态 / 量不到 = 直接填）
      if (从 && taRef.current) await 飞进去(从, taRef.current, 动效, 少动);
      setQ(x.question);
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(x.question.length, x.question.length);
        // 设计语言 HC-1（C5-A）：框亮一下，人知道填到哪了（globals.css .cli-input.is-filled）
        const 框 = ta.closest(".cli-input");
        if (框) {
          框.classList.remove("is-filled");
          void (框 as HTMLElement).offsetWidth;
          框.classList.add("is-filled");
        }
      });
      return;
    }
    submit(x.kind === "prep" ? "/prep" : x.kind === "recap" ? "/recap" : x.question);
  };
  const 宽 = 模式 === "宽";
  /** 手机宽度（和 globals.css 的手机断点同一条线）：企业版项目模式的「附件」在这里改成调相机 */
  const 手机 = useNarrow("(max-width: 767px)");
  /** 拖文件进框（home.ask）：只在这一刻摆着加文件键的时候收——背调模式没有附件，手机上企业版的「附件」换成了拍照 */
  const 收附件 = !视图中 && !背调模式 && !(渠道名们 && 手机) && running == null;
  const 拖进来 = async (f: File, 名?: string) => {
    if (认图 != null) return;
    set拖错("");
    set认图提示("");
    if (是图片文件(f)) set认图("正在认图里的字…");
    try {
      // 认图要几秒：这期间又带了别的文件，并进当时的那份，别把它冲掉
      const r = await 读一个(f, { 名, 进: set认图 });
      // 读不了的文件：原因就地写在输入框下面（原型 g.notice：不弹顶部提示），下一次拖成了就收
      if ("错" in r) set拖错(r.错);
      else {
        setFiles((cur) => 并进(cur, r.附件));
        if (r.提示) set认图提示(r.提示);
      }
    } finally {
      set认图(null);
    }
  };

  // 框上那一块（命令表、询盘邮件、粘贴提示）。欢迎态向下弹的命令表锚在提示行下面，不压「Enter 发送」那一行（T-1092）
  const 命令表垫后 = 框内 && empty && showCmds;
  const 框上块 = (
    <ComposerTop
      客户={b.customer} 背调模式={背调模式} 邮件={邮件}
      on去掉邮件={() => 调.set邮件(null)}
      提示粘贴={粘.提示粘贴}
      on切={粘.去粘贴} on不切={() => 粘.set提示粘贴(null)}
      没这个命令={没这个命令} q={q} cmdMatches={cmdMatches} cmdIdx={cmdIdx}
      on选命令={(c) => submit(c)}
      // 设计语言 H-A（11-21）：命令表浮出、悬停跟着挪选中（H-新3 / H-新4）
      浮={框内}
      向下={框内 && empty}
      on指命令={setCmdIdx}
    />
  );

  return (
    <>
      <div ref={composerRef} className={`cli-composer${empty ? "" : " cli-composer-sticky"}`}>
        {稿.提示}
        {/* 设计语言 HC-3（C9-A）：排队的问题挪到框上方（TurnView 不再在对话流里画排队那一轮） */}
        <QueueChip 排队={turns.filter((t) => t.queued)} on取消={(id) => removeTurn(scope, id)} />
        <AskBox
          引用={taRef} disabled={视图中} value={q}
          onChange={(v) => {
            setQ(v);
            setCmdIdx(0);
          }}
          onSubmit={() => submit(cmdMatches.length ? cmdMatches[cmdIdx].cmd : q)}
          onPaste={认一下粘的是什么}
          on拖文件={收附件 ? (f) => 拖进来(f) : undefined}
          on粘图={收附件 ? (f) => 拖进来(f, 截图名()) : undefined}
          placeholder={
            背调模式
              ? "输入公司名、官网或一句需求，比如：帮我查 Rexel 适不适合我们"
              : running
                ? "可以接着打字，回车后排在这一条后面"
                : 上下文客户
                  ? `继续追问 ${上下文客户}，或问其他${b.customer}…`
                  : `问一位${b.customer}，或问一个数`
          }
          栏左={
            <>
              {/* 企业版项目模式（只有它传 渠道名们）：附件、名片、查重、背调收进一颗「+」（P15；粘一段聊天 10-29 拿掉了，粘贴时的提示还在）；
                  背调模式下照原样摆退出背调和粘询盘邮件两颗。别的版本照旧并排 */}
              {渠道名们 && !背调模式 ? (
                <ComposerPlus
                  宽={宽}
                  拍照={手机}
                  在跑={running != null || 视图中}
                  files={files}
                  setFiles={setFiles}
                  摆背调键={调.入口}
                  on切背调={() => {
                    调.set背调模式((v) => !v);
                    taRef.current?.focus();
                  }}
                  渠道名们={渠道名们}
                  on出卡={出名片卡}
                  on存照片={问存照片}
                  on命令={!q.trim() ? () => { setQ("/"); taRef.current?.focus(); } : undefined}
                />
              ) : (
                <ComposerTools
                  宽={宽}
                  摆背调键={调.入口}
                  背调模式={背调模式}
                  on切背调={() => {
                    调.set背调模式((v) => !v);
                    taRef.current?.focus();
                  }}
                  files={files}
                  setFiles={setFiles}
                  在跑={running != null || 视图中}
                  邮件={邮件}
                  on开邮件={() => 调.set邮件框({})}
                  摆粘贴键={能导入 /* 这颗只通向导入向导，不能导入的不摆（T-0951） */ && !背调模式 && !(empty && 空库 && 宽)}
                  on粘贴={() => 粘.去粘贴("")}
                  on预载={预载导入抽屉}
                  附件字={渠道名们 ? "附件" : undefined}
                  摆附件键={!(渠道名们 && 手机)}
                />
              )}
            </>
          }
          栏右={<ModelPicker options={models} value={model} />}
          上方放下面={框内 && empty}
          上方={命令表垫后 ? undefined : 框上块}
          发送={<SendKey 在跑={running != null} onStop={stop} canSend={canSend} 灰因={视图中 ? 视图外部话 : !q.trim() ? "先写要问的，才能发" : 背调模式 ? "背调这会儿发不了，看输入框下面那行说明" : AI用完话} 等价目={等价目} 已排队={待背调 && q.trim().length > 0} on发={(排队) => submit(q, { queue: 排队 })} />}
          onKeyDown={(e) =>
            按键(e, { q, setQ, cmdMatches, cmdIdx, setCmdIdx, showCmds, 摆建议, suggestions, suggIdx, setSuggIdx, 提示粘贴: 粘.提示粘贴, 收起提示: () => 粘.set提示粘贴(null), 在跑: running != null, stop, 问这条, submit })
          }
        />
        {视图中 && <div className="cli-file-note" role="note">{视图外部话}</div>}
        {认图 != null && (
          <div className="cli-file-note" role="status">
            <LoadingOutlined aria-hidden />
            {认图}
          </div>
        )}
        {认图提示 && !认图 && (
          <div className="cli-file-note" role="note">
            {认图提示}
          </div>
        )}
        {拖错 && (
          <div className="cli-file-err" role="alert">
            {拖错}
          </div>
        )}
        <ComposerFoot 摆建议={摆建议} suggestions={suggestions} suggIdx={suggIdx} 空={empty} 背调模式={背调模式} 背调价={调.背调价} AI已用完={AI已用完} on问={问这条} 只留额度={宽 && !empty} />
        {命令表垫后 && 框上块}
      </div>

      <ComposerDoors 粘={粘} 调={调} aiEnabled={models.length > 0} q={q} setQ={setQ} taRef={taRef} 企业版={企业版} />
    </>
  );
}

/**
 * ⌘K 里直接问的那一句会带在地址上（/dashboard?q=…）。
 * 到了这儿就发出去，然后把 q 从地址里抹掉——留着的话刷新一次会再问一遍。
 *
 * **只有本应用 ⌘K 刚交过来的才自动发**（2026-10-04，J-158）：别人发来的链接、收藏夹里的地址点开，
 * 只把问题填进输入框、光标放进去，等人自己按回车——不然点一下链接就白扣一次次数。见 lib/home-ask.ts
 *
 * 那个 ref 不是多余的：开发模式下 StrictMode 会把 effect 跑两遍（挂载 → 清理 → 再挂载），
 * 而 router.replace 生效没那么快，结果就是同一句话问了两遍、扣两次额度。
 */
function useAddressAsk(submit: (q: string) => void) {
  const router = useRouter();
  const 地址栏 = useSearchParams();
  const 已消化地址问句 = useRef(false);
  useEffect(() => {
    const q0 = 地址栏.get("q");
    if (!q0 || 已消化地址问句.current) return;
    已消化地址问句.current = true;
    router.replace("/dashboard");
    // 放进微任务里发：submit 会改输入框等状态，effect 体里同步 setState 会连着多渲染一轮（react-hooks/set-state-in-effect）
    if (是刚交过来的(q0)) queueMicrotask(() => submit(q0));
    // 只认挂载时地址上的那一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** 输入框打开的两扇门：粘一段聊天的导入抽屉、粘贴询盘邮件的框 */
function ComposerDoors({ 粘, 调, aiEnabled, q, setQ, taRef, 企业版 }: {
  粘: ReturnType<typeof usePaste>;
  调: ReturnType<typeof useResearchMode>;
  aiEnabled: boolean;
  q: string;
  setQ: (v: string) => void;
  taRef: React.RefObject<HTMLTextAreaElement | null>;
  企业版: boolean;
}) {
  const b = useBusiness();
  const router = useRouter();
  return (
    <>
      {/*
        「粘一段聊天」那扇门。复用客户页那个导入抽屉——切分、两条核对（抓编造、抓漏人）、
        整批可撤销全在里面，主线入口不该另起一套规矩。
        aiEnabled 按「有没有模型可选」判：和右边那个模型选单同一个依据。
      */}
      {粘.开过粘贴 && (
        <ImportDrawer
          open={粘.粘贴开着}
          b={b}
          aiEnabled={aiEnabled}
          初始来路="文本"
          初始文本={粘.粘来的}
          贴聊天底={(原文) => aiEnabled && <ReplyDraftBox 聊天={原文} />}
          企业={企业版}
          onClose={粘.关粘贴}
          onDone={() => router.refresh()}
        />
      )}
      <MailPaste
        open={调.邮件框 != null}
        初值={调.邮件框?.初值}
        onCancel={() => 调.set邮件框(null)}
        onOk={(x) => {
          调.set邮件(x);
          调.set邮件框(null);
          // 框里还空着：用发件人的域名先填上（企业邮箱的域名多半就是官网），人可以改成公司名
          if (!q.trim() && x.发件人 && !是免费邮箱(x.发件人)) setQ(x.发件人.split("@")[1]);
          taRef.current?.focus();
        }}
      />
    </>
  );
}

/** 输入框里的按键：建议问题和命令单里走、Esc 收起上面那一层、Tab 补全命令、Ctrl+C 打断、回车发送 / ⌘↵ 排队 */
function 按键(
  e: React.KeyboardEvent<HTMLTextAreaElement>,
  c: {
    q: string;
    setQ: (v: string) => void;
    cmdMatches: { cmd: string }[];
    cmdIdx: number;
    setCmdIdx: React.Dispatch<React.SetStateAction<number>>;
    showCmds: boolean;
    摆建议: boolean;
    suggestions: Suggestion[];
    suggIdx: number;
    setSuggIdx: React.Dispatch<React.SetStateAction<number>>;
    提示粘贴: unknown;
    收起提示: () => void;
    在跑: boolean;
    stop: () => void;
    问这条: (x: Suggestion) => void;
    submit: (raw: string, opts?: { queue?: boolean }) => void;
  },
) {
  const { q, cmdMatches, cmdIdx, suggestions, suggIdx } = c;
  // 输入框空着、下面摆着建议问题时，↑↓ 在建议里走，回车发选中的那条
  if (!cmdMatches.length && !q && c.摆建议 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    c.setSuggIdx((i) => {
      const n = suggestions.length;
      if (e.key === "ArrowDown") return i + 1 >= n ? 0 : i + 1;
      return i <= 0 ? n - 1 : i - 1;
    });
    return;
  }
  if (cmdMatches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    c.setCmdIdx((i) => (i + (e.key === "ArrowDown" ? 1 : cmdMatches.length - 1)) % cmdMatches.length);
    return;
  }
  // Esc 先关斜杠菜单 / 「没有这个命令」 / 粘贴提示这一层，不往下传去打断回答
  if (e.key === "Escape" && !e.nativeEvent.isComposing && (c.showCmds || c.提示粘贴)) {
    e.preventDefault();
    if (c.提示粘贴) c.收起提示();
    else c.setQ("");
    return;
  }
  if (cmdMatches.length && e.key === "Tab") {
    e.preventDefault();
    c.setQ(cmdMatches[cmdIdx].cmd + " ");
    return;
  }
  // Ctrl+C（Codex 的习惯）：没选中文字时当打断用
  if (e.ctrlKey && e.key === "c" && c.在跑 && e.currentTarget.selectionStart === e.currentTarget.selectionEnd) {
    e.preventDefault();
    c.stop();
    return;
  }
  if (真回车(e) && !e.shiftKey) {
    e.preventDefault();
    if (!cmdMatches.length && !q && suggIdx >= 0 && suggestions[suggIdx]) {
      c.问这条(suggestions[suggIdx]);
      c.setSuggIdx(-1);
      return;
    }
    c.submit(cmdMatches.length ? cmdMatches[cmdIdx].cmd : q, { queue: e.metaKey || e.ctrlKey });
  }
}
