"use client";

import PageBack from "@/components/PageBack";
import { 看别人时收 } from "@/components/ViewAsContext";
import { 是同事名下的 } from "@/lib/enterprise/colleague-item";
import { useListKeep } from "@/lib/list-keep";
import { useBusinessTimeZone } from "@/lib/business-client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useFocusFlash } from "@/lib/use-focus-flash";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Segmented, Space } from "antd";
import { CheckCircleOutlined, RightOutlined } from "@/components/icons";
import { PageHead } from "@/components/ui";
import { MetricStrip, Section, TaskList, TaskRow } from "@/components/kit";
import { InfoTip } from "@/components/SchemeC";
import { businessValueOf } from "@/lib/business-clock";
import EmptyState from "@/components/EmptyState";
import { dayjs, fmtDateTime } from "@/lib/utils";
import { 每批, 组名, 写每组, 分组 } from "@/lib/plans-groups";
import type { 轻行 as 轻列表行 } from "@/lib/plans-page";
import { 类型对方式 } from "@/lib/follow-method";
import { 解轻, type 紧轻 } from "@/lib/plans-light";
import { toggleTask, completePlan, deletePlan, deleteTask } from "../../customers/[id]/actions";
import { 给人看的错 } from "@/lib/action-error";
import TaskForm from "../../customers/[id]/TaskForm";
import NewPlanButton from "./NewPlanButton";
import PlanForm from "../../customers/[id]/PlanForm";
import { type 存下一步时间 } from "@/components/NextStepTimeButton";
import { 滚法 } from "@/lib/reduced-motion";
import { showUndo } from "@/components/UndoBar";
import PlanGroup, { type 待取 } from "./PlanGroup";
import { useCustomerHref } from "./CustomerLink";
import { 合项目, type 项目轻 } from "@/lib/plans-project-light";


/** 进不了的客户 / 改不了的客户 的默认值：放外面，引用不变，useMemo 才不白跑 */
const 没有: string[] = [];

/** 只用来认「水合完了没有」（见下面的 已水合） */
const 无订阅 = () => () => {};
/** 点了删除、撤销条还没到点的那几条。放模块里：换页、关抽屉再开，它们照样不摆 */
let 待删项: ReadonlySet<string> = new Set();
const 待删听众 = new Set<() => void>();
const 订待删 = (f: () => void) => { 待删听众.add(f); return () => void 待删听众.delete(f); };
const 取待删 = () => 待删项;
function 记待删(key: string, 删: boolean) {
  const n = new Set(待删项);
  if (删) n.add(key); else n.delete(key);
  待删项 = n;
  待删听众.forEach((f) => f());
}
/** 沟通方式直出时可能是类型码（PHONE、MEETING……，AI 起草 / 老数据）：翻成中文「手机通话」等；本来就是中文的原样 */
export function 方式话(方式: string): string {
  return 类型对方式(方式) ?? 方式;
}

type Plan = {
  id: string;
  /** 选填项目的名字，看不到只写「有项目」（T-1360） */
  项目?: string;
  subject: string;
  plannedAt: string;
  plannedHasTime?: boolean | null;
  method: string;
  /** 编辑框的版本号（J-105） */
  updatedAt: string;
  customerId: string;
  customerName: string;
  /** 档案里填了 WhatsApp 号：完成小框、排下一次的方式默认 WhatsApp（2026-10-17 PR26 手测） */
  有WhatsApp?: boolean;
  ownerId: string;
  ownerName: string;
  /** E-1005：客户负责人 / 客户在公海（lib/enterprise/colleague-item.ts） */
  客户负责人id?: string | null;
  客户在公海?: boolean;
  /** 从谁手里接手带来的（原负责人姓名，E-597 四.3） */
  接手自?: string;
  /** 回访计划（E-283）核得过时：客户名点了去它的交付结清项目（服务端 带回访去处） */
  回访去?: string;
};

type Task = {
  id: string;
  /** 选填项目的名字，看不到只写「有项目」（T-1360） */
  项目?: string;
  title: string;
  dueAt: string | null;
  dueHasTime?: boolean | null;
  /** 编辑框的版本号（J-105） */
  updatedAt: string;
  customerId: string;
  customerName: string;
  ownerId: string;
  ownerName: string;
  /** E-1005：客户负责人 / 客户在公海（lib/enterprise/colleague-item.ts） */
  客户负责人id?: string | null;
  客户在公海?: boolean;
  /** 从谁手里接手带来的（原负责人姓名，E-597 四.3） */
  接手自?: string;
};

/** 旧记录未留存实际完成时间时保留 null，不拿编辑时间代替。 */
export type 已完成 = {
  key: string;
  kind: "plan" | "task";
  标题: string;
  方式?: string;
  项目?: string;
  计划时间: string | null;
  完成时间: string | null;
  customerId: string;
  customerName: string;
  ownerId: string;
  ownerName: string;
  /** E-1005：客户负责人 / 客户在公海（lib/enterprise/colleague-item.ts） */
  客户负责人id?: string | null;
  客户在公海?: boolean;
};

/** 待办和跟进计划在这一页是同一件事：「我接下来要做的」。只是完成的方式不同 */
export type 页签名 = "逾期" | "今天" | "之后";

export type 事项 = {
  key: string;
  kind: "plan" | "task";
  id: string;
  标题: string;
  时间: string | null;
  方式?: string;
  /** 打开「改」那一刻的 updatedAt，保存时当版本闸门（J-105） */
  版本: string;
  明确钟点?: boolean | null;
  customerId: string;
  customerName: string;
  有WhatsApp?: boolean;
  ownerId: string;
  ownerName: string;
  /** E-1005：客户负责人 / 客户在公海（lib/enterprise/colleague-item.ts） */
  客户负责人id?: string | null;
  客户在公海?: boolean;
  回访去?: string;
  接手自?: string;
  项目?: string;
};

/** 企业版：项目上填的下一步时间（page.tsx 只读取来；待取 = 分批时还没取详情），和计划按同一套时间分组。能改时点时刻直接改，否则纯文字 */
export type 项目下一步 = { 待取?: true; key: string; id: string; 项目名: string; 下一步: string | null; 时间: string; /** F-062：下一步有效时刻（ISO；老 00:00 = 当天 08:30），显示用；分组仍按 时间（日） */ 有效时刻?: string; /** 北京墙钟，选择器初值 */ 墙钟?: string | null; /** 服务端算好的能不能改这一格 */ 能改下一步?: boolean; ownerId: string; ownerName: string; /** 市场视角进不了这个项目详情：只写名字，不给链接 */ 进不了?: boolean; /** 客户在公海：「我的」范围不摆，团队 / 全部范围摆但已打码 */ 在公海?: boolean; /** 点项目名去哪：进得了客户详情的是客户页项目页签，别的 /projects/<id> */ 地址?: string };

/** 分组只要这三样：分批时页面手里只有「全部」的这三样，详情只有要摆出来的那些（lib/plans-page.ts） */
type 轻事项 = { key: string; 时间: string | null; ownerId: string };

const 计划成事项 = (p: Plan): 事项 => ({
  key: `plan:${p.id}`, kind: "plan", id: p.id, 标题: p.subject, 时间: p.plannedAt, 明确钟点: p.plannedHasTime, 方式: p.method, 版本: p.updatedAt,
  customerId: p.customerId, customerName: p.customerName, 有WhatsApp: p.有WhatsApp, ownerId: p.ownerId, ownerName: p.ownerName, 客户负责人id: p.客户负责人id, 客户在公海: p.客户在公海,
  ...(p.回访去 ? { 回访去: p.回访去 } : {}),
  ...(p.接手自 ? { 接手自: p.接手自 } : {}),
  ...(p.项目 ? { 项目: p.项目 } : {}),
});
const 待办成事项 = (t: Task): 事项 => ({
  key: `task:${t.id}`, kind: "task", id: t.id, 标题: t.title, 时间: t.dueAt, 明确钟点: t.dueHasTime, 版本: t.updatedAt,
  customerId: t.customerId, customerName: t.customerName, ownerId: t.ownerId, ownerName: t.ownerName, 客户负责人id: t.客户负责人id, 客户在公海: t.客户在公海,
  ...(t.接手自 ? { 接手自: t.接手自 } : {}),
  ...(t.项目 ? { 项目: t.项目 } : {}),
});

/**
 * 跟进计划。
 *
 * 原来是左右两张卡：左边「待办任务」，右边「跟进计划」。可人早上打开这一页
 * 想知道的不是「哪些是任务哪些是计划」，而是**哪些已经拖了、今天必须做哪些**——
 * 所以改成按时间分三组：逾期、今天、本周。两类事项混在一组里，各自带一个小标。
 *
 * 点完成之后那一行**留在原地 600 毫秒**再消失（划掉、压暗）。
 * 立刻抽走的话，下面的行会跳上来顶替它的位置，眼睛得重新找一遍自己看到哪儿了。
 */
export default 看别人时收(function PlansView({
  plans,
  tasks,
  项目下一步: 项目头 = [], 项目轻, 项目下一步总数,
  done,
  meId,
  我是系统管理员 = false,
  只能看 = false, 新建挡话,
  公海事项锁 = false,
  预选客户,
  直接新建,
  全员 = false,
  只看我的 = false,
  轻,
  负责人,
  紧,
  每组,
  补详情,
  进不了的客户 = 没有,
  改不了的客户 = 没有,
  我负责项目的客户 = 没有,
  存下一步,
  嵌入 = false,
  刷新,
  直达,
  页签: 外页签,
  set页签,
}: {
  plans: Plan[];
  tasks: Task[];
  项目下一步?: 项目下一步[];
  项目轻?: 项目轻; // T-1071：分批时全部行的清单，项目下一步 只带头一批详情
  项目下一步总数?: number; // 超出服务端每段上限时的总数（T-0615），没超出不给
  done: 已完成[];
  meId: string;
  /** 系统管理员不受「同事名下的只能看」限制（colleague-item.ts） */
  我是系统管理员?: boolean;
  /** 只读管理员 / 纯销售教练（服务端写全拦，同 permissions.ts 只读角色）：不摆「新建计划」 */
  只能看?: boolean;
  /** 设了「只看某人」（T-0920）：「新建计划」灰着、写原因；自己名下的照旧能勾，所以不并进 只能看 */
  新建挡话?: string;
  /** 企业版才开：公海客户上的事项先领取再改（团队版服务端不挡，这里也不锁） */
  公海事项锁?: boolean;
  /** 从某位客户带过来的（?customer=）：「新建计划」预填这一位 */
  预选客户: { id: string; name: string } | null;
  /** ?new=1：进来就把新建框打开 */
  直接新建: boolean;
  /**
   * ?scope=all：从数据页那几张全团队口径的卡点进来，先看「全部成员」。
   * 原来写死「我的」：卡上写团队逾期 12，点进来「逾期 3」，对不上（2026-10-01 排查 C2）
   */
  全员?: boolean;
  /** ?scope=mine：从客户页头「跟进计划」进来，强制「我的」，只管这一次进入（盖掉 list-keep:plans:scope 的记忆） */
  只看我的?: boolean;
  /**
   * 分批（2026-10-24 企业版压测，lib/plans-page.ts）：事项太多时 plans / tasks 只有每组前 N 条的详情，
   * 轻 是全部未完成事项的 [key, 时间, 负责人下标]，组头条数、「我的 / 全部成员」都在它上面算。
   * 全取回来了的时候（个人版几乎都是）这四样都不带，页面和原来一模一样。
   */
  轻?: 轻列表行[];
  负责人?: string[];
  /** 同一份轻列表的紧凑写法（lib/plans-light.ts），页面用的是它；给了它就不看 轻 / 负责人 */
  紧?: 紧轻;
  /** 每组摆几条（逾期、今天、本周、以后），「再看 50 条」加一批 */
  每组?: number[];
  /** 要摆、手里却没详情的那几条去取（plan-rows.ts）：刚新建的、浏览器和服务器时区不同分组差了的 */
  补详情?: (keys: string[]) => Promise<{ plans: Plan[]; tasks: Task[]; 项目下一步?: 项目下一步[] }>;
  /** 企业版：我名下事项里客户详情开不了的客户（follow-perm.ts 名下事项够不着）：客户名不给链接，计划点完成不弹小框（记不了沟通） */
  进不了的客户?: string[];
  /** 企业版：上面那些里连改删都不行的（本人名下的只能勾完成，别人名下的勾也不行）：不给改、删 */
  改不了的客户?: string[];
  /** E-1011：我名下有项目的客户（只是项目负责人也只能动自己名下的，follow-perm.ts 我负责项目的客户们） */
  我负责项目的客户?: string[];
  /** F-062：能改时把「来自项目」这一格存回去。不传 = 纯文字 */
  存下一步?: 存下一步时间;
  /** 客户页右侧抽屉里摆：不要页头 / 整页宽度壳，「新建计划」自己带一颗；每组加批时不改地址栏（走 刷新 带 n） */
  嵌入?: boolean;
  /** 嵌入时用：重新取抽屉数据；「再看 N 条」带上新的每组写法 n */
  刷新?: (n?: string) => void;
  /** 整页 ?when=：从抽屉「看全部计划」带着页签过来，只管这一次进入 */
  直达?: "逾期" | "今天";
  /** 抽屉里的页签（逾期 / 今天 / 之后）：抽屉壳拿着，底部链接和开回原样都要用 */
  页签?: 页签名;
  set页签?: (v: 页签名) => void;
}) {
  const 客户地址 = useCustomerHref();
  const 进不了 = useMemo(() => new Set(进不了的客户), [进不了的客户]);
  const 改不了 = useMemo(() => new Set(改不了的客户), [改不了的客户]);
  const 我的项目客户 = useMemo(() => new Set(我负责项目的客户), [我负责项目的客户]);
  const timeZone = useBusinessTimeZone();
  const 项目下一步 = useMemo<项目下一步[]>(() => 合项目(项目头, 项目轻), [项目头, 项目轻]);
  const router = useRouter();
  /** 嵌入（客户页右侧抽屉）时刷新 = 重新取抽屉那份数据，不动底下客户页；整页照旧 router.refresh */
  const 刷新页 = () => { if (刷新) 刷新(); else router.refresh(); };
  /*
    「我的 / 全部成员」「待办 / 已完成」记在这个标签页里（29R 推广，11-20「之前筛选栏的保持，对其他页面也一样」）：
    点进客户详情再回来、刷新都还在。从数据页带 ?scope=all 进来的另记一份，默认「全部成员」，不被平常那份盖掉
  */
  const [记的scope, 记scope] = useListKeep<string | number>(全员 ? "list-keep:plans:scope-all" : "list-keep:plans:scope", 全员 ? "全部成员" : "我的");
  // ?scope=mine 只管这一次进入：用户自己点了「我的 / 全部成员」就交还给记忆那份
  const [强制我的, set强制我的] = useState(只看我的 && !全员);
  // 抽屉里只看我的（全部成员、已完成在整页看）
  const [强制全部, set强制全部] = useState(false); // 从通知点来看下属那条：这一次按「全部成员」摆
  const scope = 嵌入 || 强制我的 ? "我的" : 强制全部 ? "全部成员" : 记的scope;
  const setScope = (v: string | number) => { 换掉入口参数(); set强制我的(false); set强制全部(false); 记scope(v); };
  /**
   * 看待办还是看做完的。
   *
   * 点完成之后那条计划原来就从界面上彻底消失了——「我上周排的那次回访到底做没做」
   * 没有任何地方答得上来（2026-09-18 问到的）。默认仍然是「待办」：
   * 这一页首先是今天要干什么，回顾是第二位的。
   */
  const [记的看, set看] = useListKeep<string | number>("list-keep:plans:view", "待办");
  /** 数字条筛哪一段；从客户页头 / 抽屉进来（?scope=mine、?when=）这一次先按带来的，点了才交还给记忆 */
  const [记的when, 记when] = useListKeep<string>("list-keep:plans:when", "全部");
  const [带来when, set带来when] = useState<string | null>(直达 ?? (只看我的 ? "全部" : null));
  const when = 带来when ?? 记的when;
  /** 带着筛选进来的是来看待办的：记着「已完成」这一次也先按「待办」，自己点了切换才交还给记忆 */
  const [带来看, set带来看] = useState(带来when !== null);
  const 看 = 嵌入 || 带来看 ? "待办" : 记的看;
  const 切看 = (v: string | number) => { 换掉入口参数(); set带来看(false); set看(v); };
  const setWhen = (v: string) => { 换掉入口参数(); set带来when(null); 记when(v); 切看("待办"); };
  /**
   * 用户自己切换了：把地址里入口带来的 scope=mine、when 换掉（不新增历史），点进客户再返回不会又按入口的来；
   * 眼下按入口摆着的那两样记下来，返回看到的和刚才一样。走 router.replace：Next 缓存里那一页的参数要一起换
   */
  function 换掉入口参数() {
    if (嵌入) return;
    const p = new URLSearchParams(window.location.search);
    if (p.get("scope") !== "mine" && !p.has("when")) return;
    if (p.get("scope") === "mine") p.delete("scope");
    p.delete("when");
    if (强制我的) 记scope("我的");
    if (带来when !== null) 记when(带来when);
    router.replace(`${window.location.pathname}${p.size ? `?${p}` : ""}`, { scroll: false });
  }
  /** 刚点过完成、还留在原地的那几条 */
  const [刚完成, set刚完成] = useState<string[]>([]);
  /** 「排下一次」给哪一位排：完成一条计划之后撤销条上点进来（审查 M10；默认 3 天后，P-界面-34） */
  const [排给, set排给] = useState<{ customerId: string; 有WhatsApp?: boolean } | null>(null);
  /** 正在改的那一条（计划或待办） */
  const [在改, set在改] = useState<事项 | null>(null);
  // 表单的 record 要稳定：它是 useEffect 的依赖，每次渲染新建一个对象会让表单边输入边被重置
  const 改计划 = useMemo(
    () => (在改?.kind === "plan" ? { id: 在改.id, subject: 在改.标题, plannedAt: 在改.时间 ?? new Date().toISOString(), plannedHasTime: 在改.明确钟点, method: 在改.方式 ?? "电话沟通", updatedAt: 在改.版本 } : null),
    [在改],
  );
  const 改待办 = useMemo(() => (在改?.kind === "task" ? { id: 在改.id, title: 在改.标题, dueAt: 在改.时间, dueHasTime: 在改.明确钟点, updatedAt: 在改.版本 } : null), [在改]);

  /** 完成了、正在收起的那几条 */
  const [收起, set收起] = useState<string[]>([]);
  /** 点了撤销的那几条（540ms 收起计时到点前撤了的，不再收） */
  const 撤了 = useRef(new Set<string>());
  /** 行内提示：没删掉 / 没完成成的原因就写在那一行上，不弹顶部提示（g.save） */
  const [行错, set行错] = useState<Record<string, string>>({});
  const 记错 = (key: string, 话: string | null) => set行错((v) => { const n = { ...v }; if (话) n[key] = 话; else delete n[key]; return n; });
  const 待删 = useSyncExternalStore(订待删, 取待删, 取待删);
  /** 不弹确认：行和数先拿掉，撤销条到点了才真删；撤销 = 不删了 */
  function 删掉(x: 事项) {
    记错(x.key, null);
    记待删(x.key, true);
    showUndo({
      话: `已删除「${x.标题}」`,
      撤销: () => 记待删(x.key, false),
      到点: async () => {
        const r = await (x.kind === "plan" ? deletePlan(x.id) : deleteTask(x.id)).catch(() => ({ ok: false as const })); // 断网也把那行放回来
        if (!r.ok) {
          const 话 = "error" in r && r.error ? r.error : "没删掉，请重试";
          记待删(x.key, false);
          记错(x.key, 话);
          return { ok: false, error: 话 };
        }
        // Dock 上的数、到点提醒要马上跟上
        void window.desktopReminders?.刷新();
        刷新页();
      },
    });
  }
  /** 手里有详情的事项：服务端给的，加上分批时页面后来补取的（换了一版 plans / tasks 就作废，新的一版里有） */
  const 带来的 = useMemo(() => new Map([...plans.map(计划成事项), ...tasks.map(待办成事项)].map((x) => [x.key, x])), [plans, tasks]);
  const [补到, set补到] = useState<{ 源: Map<string, 事项>; 行: Map<string, 事项>; 没了: Set<string> }>(() => ({ 源: 带来的, 行: new Map(), 没了: new Set() }));
  const 补 = 补到.源 === 带来的 ? 补到 : null;
  const 详 = useMemo(() => (补?.行.size ? new Map([...带来的, ...补.行]) : 带来的), [带来的, 补]);
  /** 全部未完成的事项（分批时只有 key、时间、负责人）：条数、分组都在它上面算 */
  const 全部: readonly 轻事项[] = useMemo(
    () => (紧 ? 解轻(紧) : 轻 && 负责人 ? 轻.map(([key, 时间, i]) => ({ key, 时间, ownerId: 负责人[i] })) : [...带来的.values()]),
    [紧, 轻, 负责人, 带来的],
  );

  /**
   * 「新建计划」就地弹框（2026-09-29）。原来它跳去客户列表，让人自己挑一位再进记录页排——
   * 按钮写着「新建」却把人带走了，被当成 bug 报上来。现在框里第一格挑人，
   * 挑中后给一行「上次谈到哪儿」（CustomerPick），保存后人还在这一页，新的那行亮一下
   */
  const [新建开着, set新建开着] = useState(直接新建);
  /**
   * ?new=1 只在首次渲染读一次：人已经在本页时，再带 ?new=1 进来（同页跳转，组件不重挂）不会开。
   * 比上一次的 直接新建 由假变真时补开一次（手机底栏最早的「速记」就是这样指过来的，点了没反应）
   */
  const [上次直接新建, set上次直接新建] = useState(直接新建);
  if (直接新建 !== 上次直接新建) {
    set上次直接新建(直接新建);
    if (直接新建) set新建开着(true);
  }
  /** ?new=1 进来就开：等水合完再开。服务端先画一个开着的弹窗，会和客户端那一版对不上 */
  const 已水合 = useSyncExternalStore(无订阅, () => true, () => false);
  /** 刚建的那条计划：等它出现在列表里亮两秒（和 DataList 的 row-fresh 同一个样子） */
  const [刚建, set刚建] = useState<string | null>(null);
  const 根 = useRef<HTMLDivElement>(null);
  /** 这一页上新建过的：分批时排在第 N 条之后也一直摆着，不然亮完两秒就从眼前没了 */
  const [新建过, set新建过] = useState<string[]>([]);
  /** 从到期提醒点来的那条（?focus=plan:…，T-1117）：这一次按「待办 · 全部」摆、分批时也留着它，记着的筛选不动 */
  const [点名, set点名] = useState<string | null>(null);
  useEffect(() => {
    const 值 = 嵌入 ? null : new URLSearchParams(window.location.search).get("focus");
    const 要 = 值?.startsWith("plan:") ? 值 : null;
    if (要 === 点名) return;
    set点名(要);
    if (!要) return;
    set新建过((v) => [...v, 要]);
    set带来when("全部");
    set带来看(true);
    if (全部.some((x) => x.key === 要 && x.ownerId !== meId)) { set强制我的(false); set强制全部(true); }
  });
  useFocusFlash((v) => (!嵌入 && v === 点名 && 详.has(v) ? `[data-testid="${CSS.escape(v)}"]` : null));
  const 刚建到了 = 刚建 !== null && 详.has(刚建);
  useEffect(() => {
    if (!刚建到了) return;
    // 排在下面几组的时候人看不见它：滚到眼前。减弱动态时直接跳过去，不滑
    根.current?.querySelector(`[data-testid="${刚建}"]`)?.scrollIntoView({ block: "nearest", behavior: 滚法() });
    const t = setTimeout(() => set刚建(null), 2000);
    return () => clearTimeout(t);
  }, [刚建到了]);
  /**
   * 这一页上的事全是我的（一个人的库就是这样）：「我的 / 全部成员」这一层不摆（审查 D2）——
   * 两边永远一样，摆着只是让人多想一下「全部成员」里会不会还有别的
   */
  const 只有我 = 全部.every((x) => x.ownerId === meId) && done.every((d) => d.ownerId === meId) && 项目下一步.every((x) => x.ownerId === meId);

  const 我的 = useMemo(() => 全部.filter((x) => !待删.has(x.key) && (scope === "我的" ? x.ownerId === meId : true)), [全部, 待删, scope, meId]);

  /**
   * 分组。没定时间的算「以后」而不是塞进本周——它不是这周要做的，
   * 只是还没排期；混进来会让「本周」这个数变得不可信。
   * 「逾期」和首页信号、数据页那张卡同一个判断（lib/overdue.ts），数才对得上。
   * 和服务端挑前 N 条用的是同一个 分组（2026-10-25 企业版压测：原来这里排序时每比一次新建两个 dayjs、
   * 每条重算一遍今天零点，几千条时服务端渲染这一页要多花上百毫秒）
   */
  const 组 = useMemo(() => 分组(我的), [我的]);
  const 项目组 = useMemo(() => 分组(项目下一步.filter((x) => (scope === "我的" ? x.ownerId === meId && !x.在公海 : true))), [项目下一步, scope, meId]);

  /** 每组摆出来的：前 N 条（分批时），加上这一页新建过的；没详情的先占一行「正在取」 */
  const 摆 = useMemo(() => {
    const 留 = new Set(新建过);
    return Object.fromEntries(组名.map((g, i) => {
      const n = 每组?.[i] ?? Infinity;
      const 这些 = 组[g].filter((x, j) => (j < n || 留.has(x.key)) && !补?.没了.has(x.key));
      return [g, { 行: 这些.map((x) => 详.get(x.key) ?? { key: x.key, 待取: true as const }), 还有: Math.max(0, 组[g].length - n) }];
    })) as Record<(typeof 组名)[number], { 行: (事项 | 待取)[]; 还有: number }>;
  }, [组, 每组, 新建过, 详, 补]);
  const 缺 = 组名.flatMap((g) => 摆[g].行.filter((x) => "待取" in x).map((x) => x.key)).slice(0, 500).join(",");
  /** 补详情失败时缺的那一串：那几行不再转「正在取」，写「没取到」给重试（不然断网一下就一直转） */
  const [补失败, set补失败] = useState<string | null>(null);
  const [补第几次, set补第几次] = useState(0);
  const 没取到 = 补失败 !== null && 补失败 === 缺;
  const 重取 = () => { set补失败(null); set补第几次((n) => n + 1); };
  useEffect(() => {
    if (!缺 || !补详情) return;
    let 停 = false;
    const keys = 缺.split(",");
    补详情(keys).then((r) => {
      if (停) return;
      set补到((v) => {
        const 行 = new Map(v.源 === 带来的 ? v.行 : []);
        for (const x of [...r.plans.map(计划成事项), ...r.tasks.map(待办成事项)]) 行.set(x.key, x);
        // 取了却没有：刚被别人做完、删掉了。不摆，也不再去取
        const 没了 = new Set(v.源 === 带来的 ? v.没了 : []);
        for (const k of keys) if (!行.has(k)) 没了.add(k);
        return { 源: 带来的, 行, 没了 };
      });
    }).catch(() => { if (!停) set补失败(缺); });
    return () => { 停 = true; };
  }, [缺, 补详情, 带来的, 补第几次]);

  /** 换 URL 参数重新取（每组几条 n），页面不跳回顶上；和商机看板同一个做法 */
  const [翻着, 开始翻] = useTransition();
  const 再看 = (i: number) => {
    const p = new URLSearchParams(嵌入 ? "" : window.location.search);
    p.set("n", 写每组(组名.map((_, j) => (每组?.[j] ?? 每批) + (j === i ? 每批 : 0))));
    if (嵌入) { 刷新?.(p.get("n") ?? undefined); return; }
    开始翻(() => router.replace(`${window.location.pathname}?${p}`, { scroll: false }));
  };

  /** 点了 ✓：直接完成（原型 ls.pl.done「点 ✓ 直接完成：画勾、划线、收起，可撤销」），不再先弹小框 */
  function 点完成(x: 事项) {
    void 完成(x);
  }

  async function 完成(x: 事项) {
    记错(x.key, null);
    set刚完成((v) => [...v, x.key]);
    const r = await (x.kind === "plan" ? completePlan(x.id) : toggleTask(x.id, true)).catch((e) => ({ ok: false as const, error: 给人看的错(e, "没完成成，请再试一次") })); // 断网：勾退回、行上说是网络
    if (!r.ok) {
      // 被挡：勾退回去，原因写在这一行上，不提示成功
      set刚完成((v) => v.filter((k) => k !== x.key));
      记错(x.key, r.error || "没完成成，请再试一次");
      return;
    }
    // 顶部撤销条：撤销 = 反着做（改回未完成）。全站一条，换页它还在
    showUndo({
      话: `已完成「${x.标题}」`,
      // 计划做完顺手排下一次（客户改不了的不给）；点了 = 完成就这么定了，撤销条收掉
      ...(x.kind === "plan" && !改不了.has(x.customerId)
        ? { 另一个动作: { 话: "排下一次", 做: () => set排给({ customerId: x.customerId, 有WhatsApp: x.有WhatsApp }) } }
        : {}),
      撤销: async () => {
        const u = x.kind === "plan" ? await completePlan(x.id, false) : await toggleTask(x.id, false);
        if (u.ok) {
          // 行回到未完成：从「收起」里去掉，不然带着 ls-row-gone 继续藏到刷新页面；540ms 的收起计时还没到就撤了，也别再收
          撤了.current.add(x.key);
          set收起((v) => v.filter((k) => k !== x.key));
          void window.desktopReminders?.刷新(); 刷新页();
        }
        return u;
      },
    });
    // 桌面端：Dock 上那个数马上跟着少一个，不等壳下一分钟再问（网页版没有这个口子）
    void window.desktopReminders?.刷新();
    // 画勾、划线那一下放完（约 600ms）再收起、刷新：立刻抽走，下面的行会跳上来顶替位置
    撤了.current.delete(x.key);
    setTimeout(() => { if (!撤了.current.has(x.key)) set收起((v) => [...v, x.key]); }, 540);
    setTimeout(() => {
      set刚完成((v) => v.filter((k) => k !== x.key));
      刷新页();
    }, 800);
  }

  const 我的已完成 = useMemo(
    () => done.filter((x) => (scope === "我的" ? x.ownerId === meId : true)).slice(0, 200),
    [done, scope, meId],
  );

  // 待办空、但做完的有一堆时，不该说「还没有排任何跟进」——那是句不对的话
  const 空了 = 全部.length === 0 && done.length === 0 && 项目下一步.length === 0;

  // 明天只在页面上从「本周 / 以后」里拆出来，服务端的四组和分批不动
  const 明天末 = dayjs().add(1, "day").endOf("day").valueOf();
  const 是明天 = (时间: string | null | undefined) => !!时间 && businessValueOf(时间) < 明天末;
  const 行时间 = new Map(全部.map((x) => [x.key, x.时间]));
  const 拆 = (g: (typeof 组名)[number]) => {
    const 晚 = g === "本周" || g === "以后";
    const 条 = 组[g], 项 = 项目组[g];
    const 明 = (时间: string | null | undefined) => 晚 && 是明天(时间);
    return {
      行: 摆[g].行.filter((x) => !明(行时间.get(x.key))), 明行: 摆[g].行.filter((x) => 明(行时间.get(x.key))),
      项目: 项.filter((x) => !明(x.有效时刻 ?? x.时间)), 明项目: 项.filter((x) => 明(x.有效时刻 ?? x.时间)),
      共: 条.filter((x) => !明(x.时间)).length, 明共: 条.filter((x) => 明(x.时间)).length,
    };
  };
  const 拆好 = { 逾期: 拆("逾期"), 今天: 拆("今天"), 本周: 拆("本周"), 以后: 拆("以后") };
  const 件数 = (g: (typeof 组名)[number]) => 组[g].length + 项目组[g].length;
  const 页签: 页签名 = 外页签 ?? (件数("逾期") ? "逾期" : 件数("今天") ? "今天" : 件数("本周") + 件数("以后") ? "之后" : "逾期");
  /** 这一屏摆哪几个原组 */
  const 要: readonly string[] = 嵌入
    ? (页签 === "之后" ? ["本周", "以后"] : [页签])
    : (when === "全部" ? 组名 : [when]);
  const 明源 = (["本周", "以后"] as const).filter((g) => 要.includes(g));
  const 明 = {
    行: 明源.flatMap((g) => 拆好[g].明行), 项目: 明源.flatMap((g) => 拆好[g].明项目), 共: 明源.reduce((n, g) => n + 拆好[g].明共, 0),
  };
  const 有 = (x: { 行: unknown[]; 项目: unknown[]; 共: number }) => x.共 + x.项目.length + x.行.length > 0;
  /** 「再看」挂在原组靠后的那一节上；那一节一条都不摆时挂「明天」 */
  const 再看项 = (g: (typeof 组名)[number]) => ({ key: g, 还有: 摆[g].还有, 做: () => 再看(组名.indexOf(g)) });
  const 节 = [
    ...(要.includes("逾期") ? [{ 名: "逾期", 说明: `${scope === "我的" ? "我名下" : "全部成员"}，计划时间已经过去了，先处理这些`, 空话: "没有逾期的，都跟上了", ...拆好.逾期, 更多: [再看项("逾期")] }] : []),
    ...(要.includes("今天") ? [{ 名: "今天", 说明: "今天之内要做的", 空话: "今天没有排计划", ...拆好.今天, 更多: [再看项("今天")] }] : []),
    ...(有(明) ? [{ 名: "明天", 说明: "明天要做的", 空话: "", ...明, 更多: 明源.filter((g) => !有(拆好[g])).map(再看项) }] : []),
    ...(要.includes("本周") && (有(拆好.本周) || !拆好.本周.明共 && !拆好.本周.明项目.length) ? [{ 名: "本周", 说明: "这周剩下的几天", 空话: "这周剩下的几天还没排", ...拆好.本周, 更多: [再看项("本周")] }] : []),
    ...(要.includes("以后") && 有(拆好.以后) ? [{ 名: "以后", 说明: "更远的，和还没定时间的", 空话: "没有更远的", ...拆好.以后, 更多: [再看项("以后")] }] : []),
  ];
  /** 只筛一段而这一段什么都没有：给一句话和「看全部」 */
  const 筛空 = !嵌入 && when !== "全部" && !节.some(有);

  const 清单 = String(看).startsWith("已完成") ? (
    <Section testid="plans-done" 标题={<>做完的<InfoTip text="按实际完成时间倒序，最多 200 条；旧时间未知的排后" /></>} 数={我的已完成.length}>
      {我的已完成.length === 0 ? (
        <div className="plan-empty">{scope === "我的" ? "你还没完成过计划或待办" : "还没有完成过的"}</div>
      ) : (
        <div className="plans-list">
          <TaskList label="做完的">
            {我的已完成.map((x) => (
              <TaskRow
                key={x.key}
                testid={x.key}
                标题={x.标题}
                图标={<CheckCircleOutlined className="plans-done-ic" />}
                客户={进不了.has(x.customerId) ? undefined : { href: `/customers/${x.customerId}`, 名: x.customerName }}
                方式={<>{[
                  ...(进不了.has(x.customerId) ? [x.customerName] : []),
                  x.方式 ? 方式话(x.方式) : x.kind === "plan" ? "跟进计划" : "待办",
                  ...(!只有我 && scope === "全部成员" ? [x.ownerName] : []),
                  // 原定什么时候做，和实际什么时候做完，是两件事——两个都留着
                  ...(x.计划时间 ? [`原定 ${fmtDateTime(x.计划时间)}`] : []),
                ].join(" · ")}{x.项目 && <> · <span className="kit-row-proj" title={x.项目}>{x.项目}</span></>}</>}
                时间={{ 短: x.完成时间 ? `${fmtDateTime(x.完成时间)} 完成` : "已完成 · 完成时间未记录" }}
              />
            ))}
          </TaskList>
        </div>
      )}
    </Section>
  ) : (
    <>
      {节.map((s) => (
        <PlanGroup
          key={s.名} 名={s.名} 说明={s.说明} 空话={s.空话} 行={s.行} 项目={s.项目} 共={s.共} 更多={s.更多}
          带标题={!嵌入 || 页签 === "之后"}
          meId={meId} 管理员={我是系统管理员} 公海事项锁={公海事项锁} 进不了={进不了} 改不了={改不了} 我的项目客户={我的项目客户} 客户地址={客户地址}
          存下一步={只能看 ? undefined : 存下一步} 补详情={补详情} 翻着={翻着} 没取到={没取到 ? 重取 : undefined}
          完成={点完成} 刚完成={刚完成} 刚建={刚建} scope={scope} 只有我={只有我} 只能看={只能看} 改={set在改} 删={删掉} 收起={收起} 行错={行错}
        />
      ))}
      {筛空 && <button type="button" className="plan-switch" onClick={() => setWhen("全部")}>看全部 <RightOutlined aria-hidden /></button>}
    </>
  );

  const 项目总数话 = 项目下一步总数 !== undefined && scope !== "我的" && <div className="plans-embed-sub" data-testid="plans-project-total">{`项目下一步共 ${项目下一步总数} 个，这里列最近的 ${项目下一步.length} 个`}</div>;
  const 空屏 = (
    <EmptyState
      title="还没有排任何跟进"
      hint="排好之后，到时间了这一页会把它顶到最前面"
      primary={只能看 || 新建挡话 ? undefined : { label: "排第一条计划", onClick: () => set新建开着(true) }}
    />
  );

  return (
    <div ref={根} className={嵌入 ? "plans-embed" : "plans-page wmod-page"}>
      {嵌入 ? (
        <>
          <div className="plans-embed-bar">
            <Segmented
              value={页签} onChange={(v) => set页签?.(v as 页签名)}
              options={(["逾期", "今天", "之后"] as const).map((t) => {
                const n = t === "之后" ? 件数("本周") + 件数("以后") : 件数(t);
                return { value: t, label: n ? `${t} ${n}` : t };
              })}
            />
            {!只能看 && <NewPlanButton 小 挡话={新建挡话} onClick={() => set新建开着(true)} />}
          </div>
          {空了 ? 空屏 : 节.some(有) ? 清单 : <div className="plan-empty">{页签 === "逾期" ? "没有逾期的，都跟上了" : 页签 === "今天" ? "今天没有排计划" : "之后还没排"}</div>}
        </>
      ) : (
        <>
          <PageHead
            返回={<PageBack href="/customers" 文字="返回客户列表" testid="back-to-list" />}
            title="跟进计划"
            subtitle={`逾期、今天、本周要联系的人 · ${timeZone ? "北京时间（UTC+8）" : "本机时区"}`}
            extra={只能看 ? undefined : <NewPlanButton 挡话={新建挡话} onClick={() => set新建开着(true)} />}
          />
          {项目总数话}
          {空了 ? <div className="wmod wmod-pad">{空屏}</div> : (
            <div className="wmod-stack">
              <div className="wmod wmod-bar">
                <MetricStrip
                  label="按时间筛"
                  项={(["逾期", "今天", "本周", "全部"] as const).map((k) => {
                    const 项 = k === "全部" ? 组名.reduce((n, g) => n + 项目组[g].length, 0) : 项目组[k].length;
                    return {
                      key: k, testid: `plans-m-${k}`, 标签: k, 数: k === "全部" ? 我的.length : 组[k].length, 注: 项 > 0 ? `项目下一步 ${项}` : undefined,
                      语气: k === "逾期" ? ("逾期" as const) : undefined, 选中: when === k && !String(看).startsWith("已完成"),
                      点: () => setWhen(when === k && !String(看).startsWith("已完成") ? "全部" : k),
                    };
                  })}
                />
              </div>
              <div className="wmod wmod-pad">
              <Space wrap className="plans-bar">
                {/* 值固定「待办 / 已完成」、字上带数：记下来的值不跟着条数变（29R 推广） */}
                <Segmented value={String(看).startsWith("已完成") ? "已完成" : "待办"} onChange={切看} options={[{ value: "待办", label: "待办" }, { value: "已完成", label: `已完成${我的已完成.length ? ` ${我的已完成.length}` : ""}` }]} />
                {!只有我 && <Segmented value={scope} onChange={setScope} options={["我的", "全部成员"]} />}
                {/* 自己名下空、团队里却有一堆的时候要说一声，不然人会以为整个团队都没排 */}
                {看 === "待办" && scope === "我的" && 我的.length === 0 && 全部.length > 0 && (
                  <button type="button" className="plan-switch" onClick={() => setScope("全部成员")}>
                    你名下没有；全部成员还有 {全部.length} 条 <RightOutlined aria-hidden />
                  </button>
                )}
              </Space>
              {清单}
              </div>
            </div>
          )}
        </>
      )}

      {排给 && (
        <PlanForm open onClose={() => set排给(null)} onSaved={() => { set排给(null); 刷新页(); }} customerId={排给.customerId} 有WhatsApp={排给.有WhatsApp} record={null} />
      )}
      {在改?.kind === "plan" && (
        <PlanForm
          open
          onClose={() => set在改(null)}
          onSaved={() => { set在改(null); void window.desktopReminders?.刷新(); 刷新页(); }}
          customerId={在改.customerId}
          record={改计划}
        />
      )}
      {在改?.kind === "task" && (
        <TaskForm
          open
          onClose={() => set在改(null)}
          onSaved={() => { set在改(null); 刷新页(); }}
          customerId={在改.customerId}
          record={改待办}
        />
      )}
      <PlanForm
        open={新建开着 && 已水合 && !新建挡话 && !只能看}
        onClose={() => set新建开着(false)}
        onSaved={(id) => {
          set新建开着(false);
          // 新的一条在「待办」里；人正看着「已完成」的话切回来，不然亮的那行看不见
          切看("待办");
          if (id) { set刚建(`plan:${id}`); set新建过((v) => [...v, `plan:${id}`]); }
          刷新页();
        }}
        预选客户={预选客户}
        record={null}
      />
    </div>
  );
}, { 只能看: true, 存下一步: undefined, 直接新建: false });
