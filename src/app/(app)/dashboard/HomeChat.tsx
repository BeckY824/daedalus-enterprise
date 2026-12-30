"use client";
import dynamic from "next/dynamic";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePinCenter } from "./use-pin-center";
import { motion } from "motion/react";
import type { 页面范围 } from "@/lib/ai-context-page";
import { useModel } from "@/components/ModelPicker";
import type { ModelOption } from "@/lib/llm";
import { useBusiness } from "@/lib/business-client";
import { 首页屏, useConversationId } from "@/lib/home-thread";
import { useViewAs } from "@/components/ViewAsContext";
import { useHomeAsks } from "./use-home-asks";
import AiQuickAsks, { type 快捷项 } from "@/components/AiQuickAsks";
import type { 历史消息 } from "@/lib/thread-history";
import PaneToggle from "@/components/PaneToggle";
import StartCard from "./StartCard";
import Welcome from "./Welcome";
import TurnLog, { type 一轮的动作 } from "./TurnLog";
import Composer, { type ComposerHandle } from "./Composer";
import { useHomeTurns } from "./useHomeTurns";
import HomeTodoGroup from "./HomeTodoGroup";
import TodayRows from "./TodayRows";
import { 今天两组, type 提醒数们 } from "./home-todo-text";
import HomeSummary from "./HomeSummary";
import { getJob } from "@/lib/ai-jobs";
import type { StreamJob } from "@/lib/ai-stream";
import type { AgentAnswer } from "@/lib/thread-history";
import type { 待回复主题数 } from "@/lib/enterprise/coach-todo-type";
// 只有名下有人超上限的管理角色才画：Modal 那一串（antd）不进每个首页的首屏 JS（速度闸门 A，PR #596）
const CapOverMark = dynamic(() => import("./CapOverMark").catch(() => ({ default: () => null })));
import type { 超上限的人 } from "@/lib/enterprise/cap-over-mark";
import AssignEtaLine from "./AssignEtaLine";
import RecyclePauseLine from "./RecyclePauseLine";
import ReceiveStatusLine from "./ReceiveStatusLine";
import type { 接收状态 as 接收状态型 } from "@/lib/enterprise/receive-calendar";
import type { 回收暂停提示 } from "@/lib/enterprise/recycle-cap";
import type { 轮到 } from "@/lib/enterprise/assign-eta";
import type { 待回复客户数 } from "@/lib/enterprise/reply-notice";
import type { 待分配数 } from "@/lib/enterprise/await-assign-core";
import { 新线索来源, 新线索要下一步, 新线索企业, 新线索取数, type 新线索企业格 } from "@/components/new-lead-context";
import HomeCards from "./HomeCards";
import HomeDots from "./HomeDots";
import TodaySentence from "./TodaySentence";
import RecentCustomers from "./RecentCustomers";
import type { 搜到的一条 } from "../global-search";
import ChatHead from "./ChatHead";
import ToLatest, { useToLatestKey } from "./ToLatest";
import { 截标题 } from "./home-look";
import { 显示指标列, type 首页卡数 } from "@/lib/project/home-cards";
import type { 点阵 } from "@/lib/project/follow-dots";

/** kind "fill"：点了只把 question 填进输入框、光标放到末尾，等人自己改完按回车（企业版首页的示例问题） */
export type Suggestion = { label: string; question: string; kind?: "ask" | "prep" | "recap" | "fill"; 记?: () => void; /** 按钮名带客户名：不计常问、不存进本机 */ 不记?: true };

/**
 * 首页 = 一个对话面，交互照 Claude Code / Codex：
 *   一轮 = 右侧你的问题气泡 → 过程（工具调用一行一条，答完折成一句摘要，点开看）→ 逐字流出的回答
 *          → 涉及的客户卡片（打开 / 起草）→ 底部一排小图标（复制 / 重试 / 移除）和用时
 *   输入框：Enter 发送；正在答时 Enter 或 ⌘↵ 排队，等它答完自动发；Shift+Enter 换行；/ 出命令单
 *   打断：Esc、Ctrl+C，或点右侧的停止键；中断后留一行「已中断」，已流出的字不丢
 * 背后是一个 agent 循环：模型自己决定读谁、查什么，工具全部只读。
 *
 * 2026-10-24 拆成四块：对话本身（useHomeTurns）、欢迎屏（Welcome）、已问过的那一列（TurnLog）、
 * 输入框（Composer）。打字只重渲输入框，流式出字只重渲正在流的那一轮。
 */
/** 本月签约按币种分开（2026-10-03，不换汇）；空数组 = 这个月还没签 */
export type 首页信号 = {
  逾期: number; 高意向: number; 本月签约: { 币种: string; 合计: number }[]; 高意向标签: string;
};

export default function HomeChat({ 空屏快捷, 会话, userName, suggestions, context, models, 空库, 信号, 模式 = "宽", 上下文提示, 上下文范围, scope = 首页屏, 标题前缀, 自己服务器 = false, 去导入 = false, 只看挡话, 企业版 = false, 能新建 = true, 待分配 = null, 待回复主题 = null, 待回复客户 = null, 轮到 = null, 待复核, 放弃条, 待补条, 提醒数, 没读出, 超上限们, 回收暂停 = null, 接收状态 = null, 提醒话们, 待办数 = 0, 待办到期, 渠道名们, 要下一步 = false, 新线索企业: 企业格, 新线索取数话 = null, 产品名, 指标卡, 点阵取, 最近客户, 用户id }: {
  /** 地址上 ?c= 指的那条对话，服务端读好传进来。null = 一屏新对话 */
  会话: { id: string; title: string; messages: 历史消息[] } | null;
  userName: string;
  suggestions: Suggestion[];
  context: string;
  models: ModelOption[];
  /** 一条业务数据都没有：换成一张「开始」卡 */
  空库: boolean;
  信号?: 首页信号;
  /**
   * 宽 = 首页，对话就是整页，带问候、信号、建议问题。
   * 窄 = 右侧全局面板（AiDock），只有对话本身——380 宽塞不下那些，
   * 而且人是在**别的页面上**顺手问一句，不需要再被问候一次。
   */
  模式?: "宽" | "窄";
  /** 窄模式空屏的快捷项（AI 浮窗在客户页：总结这位客户 / 起草跟进话术 / 现在卡在哪），「问」的那几项走 Composer 的 问() 直接发出去 */
  空屏快捷?: readonly 快捷项[];
  /** 窄模式下带的当前页上下文（见 lib/ai-context-page.ts）。宽模式没有这回事 */
  上下文提示?: string;
  /** 同一份上下文的结构化那半：这一页是哪张表、上面列着谁。给服务端的意图直连用 */
  上下文范围?: 页面范围;
  /**
   * 这一屏归哪儿。首页是 `首页屏`，全局面板按 pathname 一页一屏——
   * **不给就会和首页共用一屏**，那正是 2026-09-19 报上来的「在线索页问一句，
   * 所有页面都有记录」。见 lib/home-thread.ts 的说明。
   */
  scope?: string;
  /**
   * 落库时给对话标题加的前缀（「线索 · 」）。首页不加。
   * 每一页各问各的之后，首页那条列表里会并排躺着好几条对话，
   * 光看问题本身认不出是在哪一页问的。
   */
  标题前缀?: string;
  /** 空库那张「开始」卡用：跑在客户自己部署的服务器上（见 StartCard） */
  自己服务器?: boolean;
  /** 空库那张「开始」卡用：企业版管理员，主按钮去企业版导入（见 StartCard） */
  去导入?: boolean;
  /** 空库「开始」卡用：本人设了「只看某人」（见 StartCard） */
  只看挡话?: string;
  /** 空库「开始」卡摆不摆新建按钮（服务端 能新建，1212A-71） */
  能新建?: boolean;
  /** 企业版：空库那张「开始」卡换成项目那条线的引导（见 StartCard）；回答里提到的客户不摆「起草转介绍邀请」（TurnView） */
  企业版?: boolean;
  /** 企业版首页待办「待分配新线索 N 条」（11-21，替原来的黄色大卡）：能分配的人、按能分的业务线现数；没有 = null（lib/project/list.ts 数待分配） */
  待分配?: 待分配数 | null;
  /** 企业版首页待办「待回复主题」（11-17，教练主题）：项目负责人看到；没有 = null */
  待回复主题?: 待回复主题数 | null;
  /** 企业版首页待办「待回复客户」（11-17，指定回复时间）：客户要求的联系时间快到了、还没记沟通的；没有 = null */
  待回复客户?: 待回复客户数 | null;
  /** 企业版首页一行「自动分配：前面约 N 条轮到你」（11-18，assign-eta.ts）：只有参加自动分配的销售有；别的 = null 不画 */
  轮到?: 轮到 | null;
  /** 企业版首页待办「待我复核」（审核 11-18 节点 P2-3）：线索验证轮到我拍板的；页面画好 <VerifyInbox> 递进来（这里不引 projects/actions）；没有 = 不画 */
  待复核?: ReactNode;
  /** 企业版首页置顶「新分到你的线索，可以放弃（豁免）」（11-21，GiveUpHomeTodo）：页面画好递进来；没有 = 不画。排在所有待办最前 */
  放弃条?: ReactNode;
  /** 首页一行「名下 N 人超持有上限」（客户 11-29，CapOverMark）：管理角色才有数据；空 = 不画 */
  超上限们?: readonly 超上限的人[];
  /** 「客户名称待补」那一行：和放弃条分开递，问过话后抽屉里它归「要办的」 */
  待补条?: ReactNode;
  /** 首页这次没读出来的几种待办：抽屉里各写一行 */
  没读出?: string[];
  /** 抽屉「今天」两组的件数（home-todo-text.ts 今天两组） */
  提醒数?: 提醒数们;
  /** 首页顶部提示「本月被系统收回 N 次，已暂停…」（E-926）：只给被暂停本人；null 不画 */
  回收暂停?: 回收暂停提示 | null;
  /** 首页接收状态小框（T-0423）：按人停表总开关开着才有；别的 = null 不画 */
  接收状态?: 接收状态型 | null;
  /** 提醒摘要条的各段话（T-1092，home-todo-text.ts 提醒话们） */
  提醒话们?: readonly string[];
  /** 本人没做完的待办 + 计划几条：问过之后「待办 N」算上它 */
  待办数?: number;
  待办到期?: { 逾期: number; 今天: number };
  /** 首页才给：企业版只用项目时启用中的渠道名。给了就摆「名片」键，新建线索卡的来源从这里选 */
  渠道名们?: string[];
  /** 企业版开了超时回收：新线索卡的下一步时间必填 */
  要下一步?: boolean;
  /** 企业版新线索卡：分配方式、项目负责人候选（和新建项目同一份，dashboard/page.tsx 取） */
  新线索企业?: 新线索企业格;
  /** 右侧面板：几格还没取到 / 没取到时的一句话，新线索卡不让确认 */
  新线索取数话?: string | null;
  /** 空库时「开始」卡欢迎语里的产品名（企业版 CRM_PRODUCT_NAME，page.tsx 传）；不给 = StartCard 自己的默认名 */
  产品名?: string;
  /**
   * 首页才给：企业版项目模式的四张指标卡（10-29 首页改版 #9–#12）。给了首页就是「驾驶舱」：
   * 对话一列居中，四个数横排在输入框上方（12-25），欢迎屏只留问候和今天要处理的那一句；
   * 10-31 起左边对话套一个外框（.cli-frame），示例从输入框底下搬到欢迎语下面，输入框在框底
   */
  指标卡?: 首页卡数;
  /** 指标卡底下的跟进点阵（T-1093）：进了视口才调 */
  点阵取?: () => Promise<点阵 | null>;
  /** 欢迎态「最近看过」（T-0907）：和 ⌘K 空态同一个服务端动作；用户id 用来分键读浏览器里记的 id。不给 = 不画 */
  最近客户?: (ids: string[]) => Promise<搜到的一条[]>;
  用户id?: string;
}) {
  const b = useBusiness();
  const model = useModel(models);
  const 快问 = useHomeAsks(用户id, suggestions);
  /**
   * 刚发出去的那一问。只有它会在挂载时把自己滚到视口顶部，翻历史不该乱跳。
   * 排队的那一问不算（#441 审查 1）：它先不画，「刚发的」要是换成它，正在答的那一轮就丢了 cli-turn-new、
   * 下面那一框高的留白答到一半被收掉，滚动位置一跳。轮到它出队开跑时（useHomeTurns 的 on出队）才记成刚发的
   */
  const [刚发的, set刚发的] = useState<string | null>(null);
  const 屏 = useHomeTurns({ 会话, scope, model, 模式, 上下文提示, 上下文范围, 标题前缀, on出队: set刚发的 });
  const { turns } = 屏;
  const composerRef = useRef<ComposerHandle>(null);

  /*
    给 TurnLog 的那份动作只造一次，调用时再去取最新的 start / running：
    每次渲染都新造的话，memo 过的 TurnLog 会因为 props 变了跟着重渲，拆开就白拆了
  */
  const 最新 = useRef({ start: 屏.start, running: 屏.running });
  useLayoutEffect(() => {
    最新.current = { start: 屏.start, running: 屏.running };
  });
  const [动作] = useState<一轮的动作>(() => ({
    start: (t) => 最新.current.start(t),
    在跑: () => 最新.current.running != null,
    问: (q) => composerRef.current?.问(q),
    刚发: (id) => set刚发的(id),
  }));

  const empty = turns.length === 0;
  const 窄 = 模式 === "窄";
  const 驾驶舱 = !!指标卡 && !窄;
  /*
    驾驶舱左边那一列套一个外框（10-31 首页改版）：框里左上问候、「欢迎使用 {产品名}」、三条示例各占一行，框底是输入框；
    问过之后右边卡收起、框铺满这一格；原 HC-5「格宽 ≥1340 卡不收」12-07 作废（用户：开始聊天后右侧四张卡不显示）——指标列有没有看 显示指标列（12-07 起问过之后不再按宽度保留），globals.css 的 .cli:not(.cli-empty) 规则是同一口径的兜底。
    空库的「开始」卡自己就是一张卡，那一屏不再套框
  */
  const 外框 = 驾驶舱 && !(empty && 空库);
  const 网格 = useRef<HTMLDivElement>(null);
  usePinCenter(网格, 驾驶舱 && empty);
  /*
    设计语言 HC-1（用户 11-22 选 C0-A / C1-A / C2-A / C3-A / C12-A / C13-A）：首页驾驶舱、问过之后，
    对话框是「一张纸」——页面不滚、四边一律 24，框顶一行标题（ChatHead）、中间对话在框里滚、框底输入框；
    对话一条 760 宽的列在框里居中；顶部待办收成标题行右边「待办 N」。右侧 AI 面板（窄）照旧
  */
  const 一张纸 = 驾驶舱 && !empty;
  const 对话id = useConversationId(scope) ?? 会话?.id ?? null;
  const 刚发在屏 = turns.some((t) => t.id === 刚发的);
  /*
    换对话（落底键变了；认领不换键、不算）就把「刚发的」清掉（#420 审查挡合 1）：老对话里点「重新回答」，刚发的 = 库里那一轮的 id，
    换到别的再切回来，载入对话装回同一个 id，它又「在屏」——ToLatest 不贴底、TurnView 又把它顶到框顶，最后一轮下面空出一框高
  */
  const 落底键 = useToLatestKey(对话id, 刚发在屏, () => {
    if (刚发的 !== null) set刚发的(null);
  });
  const 视图中 = useViewAs();
  const 标题 = (会话 && 会话.id === 对话id ? 会话.title : null) ?? 截标题(turns[0]?.question ?? "");
  // 还没问时页面上收成摘要条（唯一能操作的那份），状态胶囊留在条外；问过之后这份进抽屉「今天」、分两组，页面上就没有了
  const 组件条 = <HomeTodoGroup 待分配={待分配} 待回复主题={待回复主题} 待回复客户={待回复客户} 汇总={!一张纸} />;
  const 超上限条 = 超上限们?.length ? <CapOverMark 们={超上限们} /> : null;
  const 待办 = !窄 && !一张纸 && (
    <>
      <HomeSummary 话们={提醒话们}>
        {放弃条}
        {待补条}
        {组件条}
        {待复核}
        {超上限条}
      </HomeSummary>
      <RecyclePauseLine 提示={回收暂停} /><AssignEtaLine 轮到={轮到} />{!驾驶舱 && <ReceiveStatusLine 状态={接收状态} />}
    </>
  );
  const 两组 = 今天两组(提醒数);
  const 件数 = { 定数: 两组.定.reduce((n, x) => n + x.数, 0), 办数: 两组.办.reduce((n, x) => n + x.数, 0) };
  // 欢迎态只列「种类 · 几件」；问过话后放能操作的提醒行（这时页面上只有这一份）
  // 代判还有没列出的、复核却是 0 件：放在不计数那块，免得「要定的」数是 0、整组没题
  const 不计数复核 = 提醒数?.复核 ? null : 待复核;
  const 抽屉 = 一张纸
    ? { ...件数, 没读出, 定: <>{放弃条}{不计数复核 ? null : 待复核}</>, 办: <>{组件条}{待补条}</>, 另: (轮到 || 超上限条 || 不计数复核) ? <><AssignEtaLine 轮到={轮到} />{超上限条}{不计数复核}</> : undefined }
    : { ...件数, 没读出, 定: <TodayRows 项们={两组.定} />, 办: <TodayRows 项们={两组.办} /> };
  const 指标条 = 指标卡 && 显示指标列({ 驾驶舱, 消息数: turns.length }) ? <HomeCards 数={指标卡} /> : null;
  const 相关客户 = () => turns.flatMap((t) => getJob<StreamJob<AgentAnswer>>(`home:${t.id}`)?.value?.answer?.customers?.filter((c) => !c.无权限).map((c) => c.id) ?? []);

  const 对话列 = (
    <div className={`cli-col${外框 ? " cli-frame" : ""}`}>
      {一张纸 ? (
        <>
          <ChatHead 标题={标题} 对话id={对话id} 能改={!视图中} 待办数={待办数} 待办到期={待办到期} 相关客户={相关客户} 抽屉={抽屉} />
          {/* 暂停提示走自己的位置（标题下一行、占位不浮在消息上），不进「待办 N」浮层，点待办不再弹它 */}
          <RecyclePauseLine 提示={回收暂停} />
        </>
      ) : 待办}
      {empty && 窄 ? (
        /*
          窄模式（右侧面板）的空屏：380 宽塞不下问候、信号、建议问题那一套，
          而且人是在**别的页面上**顺手问一句，不需要再被问候一次。
          只留一句说明——它还要告诉人「这儿带着当前页」。
        */
        <>
          <div className="cli-narrow-hint">
            问一句关于这一页的，或者任何{b.customer}、任何数。
            <br />
            输入 <kbd>/</kbd> 看命令。
          </div>
          {空屏快捷 && !视图中 && <AiQuickAsks 项={空屏快捷} 问={(q) => composerRef.current?.问(q)} />}
        </>
      ) : empty && 空库 ? (
        /* 一条业务数据都没有：不摆信号、不摆建议问题，只有一张「开始」卡 */
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          <StartCard 自己服务器={自己服务器} 去导入={去导入} 只看挡话={只看挡话} 企业版={企业版} 产品名={产品名} 能新建={能新建} />
        </motion.div>
      ) : empty ? (
        <Welcome userName={userName} 信号={信号} context={context} 欢迎={驾驶舱 ? <TodaySentence 待办数={待办数} 到期={待办到期} 卡={指标卡} 抽屉={抽屉} /> : undefined} />
      ) : (
        <TurnLog turns={turns} 刚发的={刚发的} scope={scope} 动作={动作} userName={userName} />
      )}
      {/*
        换对话按这一屏装着的对话 id 重挂（不按地址上的 会话：地址先变、库里那段要等 useHomeTurns 的效果装进来，
        按地址换会在旧内容上挂上、「刚发」也拿旧那几轮算）。挂上后内容再长高 ToLatest 自己跟着落底（3703 实操 #410）。
        新对话第一问答完认领上 id 那一下不算换对话、不重挂，「↓」和蓝点原样留着（useToLatestKey）
      */}
      {一张纸 && <ToLatest key={落底键} 刚发={刚发在屏} />}

      <Composer
        ref={composerRef}
        屏={屏}
        scope={scope}
        models={models}
        model={model}
        模式={模式}
        suggestions={快问}
        空库={空库}
        渠道名们={渠道名们}
        框内={外框}
        on发出={set刚发的}
        企业版={企业版}
      />
      {/* 切换视图时不读：记的是本人看过的，不是对方的（同 ⌘K） */}
      {empty && 外框 && 最近客户 && 用户id && !视图中 && <RecentCustomers 取={最近客户} 用户id={用户id} />}
      {/* 四个数放最下面（12-25 用户选甲）：问过之后不摆 */}
      {empty && 指标条}
    </div>
  );

  return (
    <新线索来源.Provider value={渠道名们 ?? null}>
    <新线索要下一步.Provider value={要下一步}>
    <新线索企业.Provider value={企业格 ?? null}>
    <新线索取数.Provider value={新线索取数话}>
      <div className={`cli${empty ? " cli-empty" : ""}${窄 ? " cli-narrow" : ""}${一张纸 ? " cli-paper" : ""}`}>
        {/* 首页对话列表收起了（或窗口太窄成了抽屉）：问答区左上角一颗侧栏图标把它叫回来，和列表页头上那颗是同一个。右侧 AI 面板（窄）里不摆 */}
        {!窄 && !一张纸 && <PaneToggle 栏="chat" 位置="主区" className="pane-toggle-float" />}
        {驾驶舱 ? (
          /* 容器查询量的是这一格（去掉左栏、对话列表之后剩的宽），不是整个窗口；PaneToggle 是 fixed，得留在它外面 */
          <div className="cli-ck">
            {/* 欢迎态顶栏：左边接收状态、右边 28 天小点（问过之后照旧收起） */}
            {empty && (
              <div className="home-top">
                <ReceiveStatusLine 状态={接收状态} />
                {点阵取 && <HomeDots 取={点阵取} />}
              </div>
            )}
            <div className="cli-ck-g" ref={网格}>
              {对话列}
            </div>
          </div>
        ) : (
          对话列
        )}
      </div>
    </新线索取数.Provider>
    </新线索企业.Provider>
    </新线索要下一步.Provider>
    </新线索来源.Provider>
  );
}

