"use client";

import { 是同事名下的 } from "@/lib/enterprise/colleague-item";
import { useListKeep } from "@/lib/list-keep";
import { useBusinessTimeZone } from "@/lib/business-client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Segmented, Space, Button, Tag } from "antd";
import { PlusOutlined, ArrowLeftOutlined, CheckCircleOutlined, EditOutlined, DeleteOutlined, ProjectOutlined } from "@ant-design/icons";
import { PageHead, RowLink, UserCell } from "@/components/ui";
import EmptyState from "@/components/EmptyState";
import { fmtDateTime } from "@/lib/utils";
import { 每批, 组名, 写每组, 分组 } from "@/lib/plans-groups";
import type { 轻行 as 轻列表行 } from "@/lib/plans-page";
import { 类型对方式 } from "@/lib/follow-method";
import { 解轻, type 紧轻 } from "@/lib/plans-light";
import { toggleTask, completePlan, deletePlan, deleteTask } from "../../customers/[id]/actions";
import TaskForm from "../../customers/[id]/TaskForm";
import InlineConfirm from "@/components/InlineConfirm";
import PlanForm from "../../customers/[id]/PlanForm";
import { 截止说法 } from "@/lib/deadline";
import { 下一步时刻, type 存下一步时间 } from "@/components/NextStepTimeButton";
import { 滚法 } from "@/lib/reduced-motion";
import { showUndo } from "@/components/UndoBar";


/** 无空格的长客户名（AlRashidTrading…FreeZoneAuthority）曾把后面两个标签挤出这一行、压住「逾期 N 天」，1024 宽整页横滚（10-19 排版闸门）：名字可断行 */
const 客户名样式 = { minWidth: 0, overflowWrap: "anywhere" } as const;
/** 进不了的客户 / 改不了的客户 的默认值：放外面，引用不变，useMemo 才不白跑 */
const 没有: string[] = [];

/** 只用来认「水合完了没有」（见下面的 已水合） */
const 无订阅 = () => () => {};
/** 沟通方式直出时可能是类型码（PHONE、MEETING……，AI 起草 / 老数据）：翻成中文「手机通话」等；本来就是中文的原样 */
export function 方式话(方式: string): string {
  return 类型对方式(方式) ?? 方式;
}

type Plan = {
  id: string;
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
type 事项 = {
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
};

/** 企业版：项目上填的下一步时间（page.tsx 只读取来），和计划按同一套时间分组。能改时点时刻直接改，否则纯文字 */
export type 项目下一步 = { key: string; id: string; 项目名: string; 下一步: string | null; 时间: string; /** F-062：下一步有效时刻（ISO；老 00:00 = 当天 08:30），显示用；分组仍按 时间（日） */ 有效时刻?: string; /** 北京墙钟，选择器初值 */ 墙钟?: string | null; /** 服务端算好的能不能改这一格 */ 能改下一步?: boolean; ownerId: string; ownerName: string; /** 市场视角进不了这个项目详情：只写名字，不给链接 */ 进不了?: boolean; /** 客户在公海：「我的」范围不摆，团队 / 全部范围摆但已打码 */ 在公海?: boolean; /** 点项目名去哪：进得了客户详情的是客户页项目页签，别的 /projects/<id> */ 地址?: string };

/** 分组只要这三样：分批时页面手里只有「全部」的这三样，详情只有要摆出来的那些（lib/plans-page.ts） */
type 轻事项 = { key: string; 时间: string | null; ownerId: string };

const 计划成事项 = (p: Plan): 事项 => ({
  key: `plan:${p.id}`, kind: "plan", id: p.id, 标题: p.subject, 时间: p.plannedAt, 明确钟点: p.plannedHasTime, 方式: p.method, 版本: p.updatedAt,
  customerId: p.customerId, customerName: p.customerName, 有WhatsApp: p.有WhatsApp, ownerId: p.ownerId, ownerName: p.ownerName, 客户负责人id: p.客户负责人id, 客户在公海: p.客户在公海,
  ...(p.回访去 ? { 回访去: p.回访去 } : {}),
  ...(p.接手自 ? { 接手自: p.接手自 } : {}),
});
const 待办成事项 = (t: Task): 事项 => ({
  key: `task:${t.id}`, kind: "task", id: t.id, 标题: t.title, 时间: t.dueAt, 明确钟点: t.dueHasTime, 版本: t.updatedAt,
  customerId: t.customerId, customerName: t.customerName, ownerId: t.ownerId, ownerName: t.ownerName, 客户负责人id: t.客户负责人id, 客户在公海: t.客户在公海,
  ...(t.接手自 ? { 接手自: t.接手自 } : {}),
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
export default function PlansView({
  plans,
  tasks,
  项目下一步 = [], 项目下一步总数,
  done,
  meId,
  我是系统管理员 = false,
  只能看 = false,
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
}: {
  plans: Plan[];
  tasks: Task[];
  项目下一步?: 项目下一步[];
  项目下一步总数?: number; // 超出服务端每段上限时的总数（T-0615），没超出不给
  done: 已完成[];
  meId: string;
  /** 系统管理员不受「同事名下的只能看」限制（colleague-item.ts） */
  我是系统管理员?: boolean;
  /** 只读管理员 / 纯销售教练（服务端写全拦，同 permissions.ts 只读角色）：不摆「新建计划」 */
  只能看?: boolean;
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
  补详情?: (keys: string[]) => Promise<{ plans: Plan[]; tasks: Task[] }>;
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
}) {
  const 进不了 = useMemo(() => new Set(进不了的客户), [进不了的客户]);
  const 改不了 = useMemo(() => new Set(改不了的客户), [改不了的客户]);
  const 我的项目客户 = useMemo(() => new Set(我负责项目的客户), [我负责项目的客户]);
  const timeZone = useBusinessTimeZone();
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
  const scope = 强制我的 ? "我的" : 记的scope;
  const setScope = (v: string | number) => { set强制我的(false); 记scope(v); };
  /**
   * 看待办还是看做完的。
   *
   * 点完成之后那条计划原来就从界面上彻底消失了——「我上周排的那次回访到底做没做」
   * 没有任何地方答得上来（2026-09-18 问到的）。默认仍然是「待办」：
   * 这一页首先是今天要干什么，回顾是第二位的。
   */
  const [看, set看] = useListKeep<string | number>("list-keep:plans:view", "待办");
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

  /** 删掉了的那几条：行先收起（ls.pl.del「删后行收起，不弹提示」），再刷新 */
  const [收起, set收起] = useState<string[]>([]);
  /** 点了撤销的那几条（540ms 收起计时到点前撤了的，不再收） */
  const 撤了 = useRef(new Set<string>());
  /** 行内提示：没删掉 / 没完成成的原因就写在那一行上，不弹顶部提示（g.save） */
  const [行错, set行错] = useState<Record<string, string>>({});
  const 记错 = (key: string, 话: string | null) => set行错((v) => { const n = { ...v }; if (话) n[key] = 话; else delete n[key]; return n; });
  async function 删掉(x: 事项) {
    const r = x.kind === "plan" ? await deletePlan(x.id) : await deleteTask(x.id);
    if (!r.ok) {
      const 话 = "error" in r && r.error ? r.error : "没删掉，请重试";
      记错(x.key, 话);
      // 回给就地确认：问句留着，可以再点或取消
      return { ok: false as const, error: 话 };
    }
    记错(x.key, null);
    set收起((v) => [...v, x.key]);
    // Dock 上的数、到点提醒要马上跟上
    void window.desktopReminders?.刷新();
    setTimeout(() => 刷新页(), 240);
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
  const 刚建那行 = useRef<HTMLDivElement | null>(null);
  /** 这一页上新建过的：分批时排在第 N 条之后也一直摆着，不然亮完两秒就从眼前没了 */
  const [新建过, set新建过] = useState<string[]>([]);
  const 刚建到了 = 刚建 !== null && 详.has(刚建);
  useEffect(() => {
    if (!刚建到了) return;
    // 排在下面几组的时候人看不见它：滚到眼前。减弱动态时直接跳过去，不滑
    刚建那行.current?.scrollIntoView({ block: "nearest", behavior: 滚法() });
    const t = setTimeout(() => set刚建(null), 2000);
    return () => clearTimeout(t);
  }, [刚建到了]);
  /**
   * 这一页上的事全是我的（一个人的库就是这样）：「我的 / 全部成员」这一层不摆（审查 D2）——
   * 两边永远一样，摆着只是让人多想一下「全部成员」里会不会还有别的
   */
  const 只有我 = 全部.every((x) => x.ownerId === meId) && done.every((d) => d.ownerId === meId) && 项目下一步.every((x) => x.ownerId === meId);

  const 我的 = useMemo(() => 全部.filter((x) => (scope === "我的" ? x.ownerId === meId : true)), [全部, scope, meId]);

  /**
   * 分组。没定时间的算「以后」而不是塞进本周——它不是这周要做的，
   * 只是还没排期；混进来会让「本周」这个数变得不可信。
   * 「逾期」和首页信号、数据页那张卡同一个判断（lib/overdue.ts），数才对得上。
   * 和服务端挑前 N 条用的是同一个 分组（2026-10-25 企业版压测：原来这里排序时每比一次新建两个 dayjs、
   * 每条重算一遍今天零点，几千条时服务端渲染这一页要多花上百毫秒）
   */
  const 组 = useMemo(() => 分组(我的), [我的]);
  const [项目显示, set项目显示] = useState(100); const 加项目 = () => set项目显示((n) => n + 100);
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
    const r = x.kind === "plan" ? await completePlan(x.id) : await toggleTask(x.id, true);
    if (!r.ok) {
      // 被挡：勾退回去，原因写在这一行上，不提示成功
      set刚完成((v) => v.filter((k) => k !== x.key));
      记错(x.key, r.error || "没完成成，刷新看看");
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

  return (
    <div className={嵌入 ? "plans-embed" : "plans-page"}>
      {/* 「沟通记录」主页 11-15 删了（沟通在客户档案里看）：页头只剩「新建计划」。
          「新建计划」就地弹框、第一格挑人；「上次谈到哪儿」跟着挑中的人进框里。
          UI-1208e B1 方案 C：整页限定居中阅读宽 + 「返回客户列表」；嵌入抽屉时没有页头，新建钮在正文顶 */}
      {嵌入 ? (
        <div className="plans-embed-bar">
          <span className="plans-embed-sub">{`逾期、今天、本周要联系的人 · ${timeZone ? "北京时间（UTC+8）" : "本机时区"}`}</span>
          {!只能看 && <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => set新建开着(true)}>新建计划</Button>}
        </div>
      ) : (
        <>
          <Link href="/customers" className="plans-back"><ArrowLeftOutlined />返回客户列表</Link>
          <PageHead
            title="跟进计划"
            subtitle={`逾期、今天、本周要联系的人 · ${timeZone ? "北京时间（UTC+8）" : "本机时区"}`}
            extra={
              只能看 ? undefined : (
                <Space>
                  <Button type="primary" icon={<PlusOutlined />} onClick={() => set新建开着(true)}>
                    新建计划
                  </Button>
                </Space>
              )
            }
          />
        </>
      )}

      {项目下一步总数 !== undefined && scope !== "我的" && <div className="plans-embed-sub" data-testid="plans-project-total">{`项目下一步共 ${项目下一步总数} 个，这里列最近的 ${项目下一步.length} 个`}</div>}
      {空了 ? (
        <div className="card-soft">
          <EmptyState
            title="还没有排任何跟进"
            hint={`跟进计划是「下次什么时候、找谁、谈什么」。排好之后，到时间了这一页会把它顶到最前面。`}
            primary={只能看 ? undefined : { label: "排第一条计划", onClick: () => set新建开着(true) }}
          />
        </div>
      ) : (
        <>
          <Space wrap style={{ marginBottom: 16 }}>
            {/* 值固定「待办 / 已完成」、字上带数：记下来的值不跟着条数变（29R 推广） */}
            <Segmented value={String(看).startsWith("已完成") ? "已完成" : "待办"} onChange={set看} options={[{ value: "待办", label: "待办" }, { value: "已完成", label: `已完成${我的已完成.length ? ` ${我的已完成.length}` : ""}` }]} />
            {!只有我 && <Segmented value={scope} onChange={setScope} options={["我的", "全部成员"]} />}
            {/* 自己名下空、团队里却有一堆的时候要说一声。
                三组全写着「这一组是空的」，人会以为整个团队都没排 */}
            {看 === "待办" && scope === "我的" && 我的.length === 0 && 全部.length > 0 && (
              <button type="button" className="plan-switch" onClick={() => setScope("全部成员")}>
                你名下没有；全部成员还有 {全部.length} 条 ›
              </button>
            )}
          </Space>

          {String(看).startsWith("已完成") ? (
            <div className="plans">
              <section className="plan-g">
                <div className="plan-g-h">
                  <b>做完的</b>
                  <span className="plan-g-n">{我的已完成.length}</span>
                  <span className="plan-g-s">按实际完成时间倒序，最多 200 条；旧时间未知的排后</span>
                </div>
                {我的已完成.length === 0 ? (
                  <div className="plan-empty">{scope === "我的" ? "你还没完成过计划或待办" : "还没有完成过的"}</div>
                ) : (
                  我的已完成.map((x) => (
                    <div key={x.key} className="plan-row plan-row-was">
                      <CheckCircleOutlined style={{ color: "var(--success)" }} />
                      <span className="plan-row-m">
                        <span className="plan-row-t">{x.标题}</span>
                        <span className="plan-row-s">
                          {进不了.has(x.customerId) ? <span style={客户名样式}>{x.customerName}</span> : <RowLink href={`/customers/${x.customerId}`} style={客户名样式}>{x.customerName}</RowLink>}
                          {x.方式 && <Tag style={{ margin: 0 }}>{方式话(x.方式)}</Tag>}
                          <Tag style={{ margin: 0 }}>{x.kind === "plan" ? "跟进计划" : "待办"}</Tag>
                          {/* 原定什么时候做，和实际什么时候做完，是两件事——两个都留着 */}
                          {x.计划时间 && <span className="plan-row-was-p">原定 {fmtDateTime(x.计划时间)}</span>}
                        </span>
                      </span>
                      {!只有我 && scope === "全部成员" && <UserCell name={x.ownerName} size={22} />}
                      <span className="plan-row-d">{x.完成时间 ? `${fmtDateTime(x.完成时间)} 完成` : "已完成 · 完成时间未记录"}</span>
                    </div>
                  ))
                )}
              </section>
            </div>
          ) : (
          <div className="plans">
            {/* 三组的空文案各不相同：全写「这一组是空的」，人分不出
                「今天没排」和「已经全做完了」——那是两件完全不同的事 */}
            <组块 meId={meId} 管理员={我是系统管理员} 公海事项锁={公海事项锁} 名="逾期" 进不了={进不了} 改不了={改不了} 我的项目客户={我的项目客户} 说明={`${scope === "我的" ? "我名下" : "全部成员"}，计划时间已经过去了，先处理这些`} 空话="没有逾期的，都跟上了" 行={摆.逾期.行} 项目={项目组.逾期} 项目显示={项目显示} 加项目={加项目} 存下一步={存下一步} 共={组.逾期.length} 还有={摆.逾期.还有} 再看={() => 再看(0)} 翻着={翻着} 没取到={没取到 ? 重取 : undefined} 危险 完成={点完成} 刚完成={刚完成} 刚建={刚建} 刚建那行={刚建那行} scope={scope} 只有我={只有我} 只能看={只能看} 改={set在改} 删={删掉} 收起={收起} 行错={行错} />
            <组块 meId={meId} 管理员={我是系统管理员} 公海事项锁={公海事项锁} 名="今天" 进不了={进不了} 改不了={改不了} 我的项目客户={我的项目客户} 说明="今天之内要做的" 空话="今天没有排计划" 行={摆.今天.行} 项目={项目组.今天} 项目显示={项目显示} 加项目={加项目} 存下一步={存下一步} 共={组.今天.length} 还有={摆.今天.还有} 再看={() => 再看(1)} 翻着={翻着} 没取到={没取到 ? 重取 : undefined} 完成={点完成} 刚完成={刚完成} 刚建={刚建} 刚建那行={刚建那行} scope={scope} 只有我={只有我} 只能看={只能看} 改={set在改} 删={删掉} 收起={收起} 行错={行错} />
            <组块 meId={meId} 管理员={我是系统管理员} 公海事项锁={公海事项锁} 名="本周" 进不了={进不了} 改不了={改不了} 我的项目客户={我的项目客户} 说明="这周剩下的几天" 空话="这周剩下的几天还没排" 行={摆.本周.行} 项目={项目组.本周} 项目显示={项目显示} 加项目={加项目} 存下一步={存下一步} 共={组.本周.length} 还有={摆.本周.还有} 再看={() => 再看(2)} 翻着={翻着} 没取到={没取到 ? 重取 : undefined} 完成={点完成} 刚完成={刚完成} 刚建={刚建} 刚建那行={刚建那行} scope={scope} 只有我={只有我} 只能看={只能看} 改={set在改} 删={删掉} 收起={收起} 行错={行错} />
            {组.以后.length + 项目组.以后.length > 0 && (
              <组块 meId={meId} 管理员={我是系统管理员} 公海事项锁={公海事项锁} 名="以后" 进不了={进不了} 改不了={改不了} 我的项目客户={我的项目客户} 说明="更远的，和还没定时间的" 空话="没有更远的" 行={摆.以后.行} 项目={项目组.以后} 项目显示={项目显示} 加项目={加项目} 存下一步={存下一步} 共={组.以后.length} 还有={摆.以后.还有} 再看={() => 再看(3)} 翻着={翻着} 没取到={没取到 ? 重取 : undefined} 完成={点完成} 刚完成={刚完成} 刚建={刚建} 刚建那行={刚建那行} scope={scope} 只有我={只有我} 只能看={只能看} 改={set在改} 删={删掉} 收起={收起} 行错={行错} />
            )}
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
        open={新建开着 && 已水合}
        onClose={() => set新建开着(false)}
        onSaved={(id) => {
          set新建开着(false);
          // 新的一条在「待办」里；人正看着「已完成」的话切回来，不然亮的那行看不见
          set看("待办");
          if (id) { set刚建(`plan:${id}`); set新建过((v) => [...v, `plan:${id}`]); }
          刷新页();
        }}
        预选客户={预选客户}
        record={null}
      />
    </div>
  );
}

/** 分批时要摆、详情还在路上的那一行 */
type 待取 = { key: string; 待取: true };

function 组块({
  meId, 管理员, 公海事项锁, 进不了, 改不了, 我的项目客户, 名, 说明, 空话, 行, 项目, 项目显示, 加项目, 存下一步, 共, 还有, 再看, 翻着, 没取到, 危险, 完成, 刚完成, 刚建, 刚建那行, scope, 只有我, 改, 删, 收起, 行错, 只能看 = false,
}: {
  /** 改这一条：计划开计划表单，待办开待办表单（2026-10-02 排查 3-4：原来计划页上只能「完成」） */
  改: (x: 事项) => void;
  删: (x: 事项) => Promise<{ ok: false; error: string } | void>;
  名: string;
  说明: string; 只能看?: boolean; // 只读角色：行上完成 / 改 / 删不摆
  /** 客户详情开不了的客户：客户名不给链接 */
  进不了: ReadonlySet<string>;
  /** 当前登录人：本人名下的事项才能在 改不了 的客户上勾完成 */
  meId: string;
  管理员: boolean;
  公海事项锁: boolean;
  我的项目客户: ReadonlySet<string>;
  /** 不让改删的客户：不给改、删；✓ 只留给本人名下的事项 */
  改不了: ReadonlySet<string>;
  /** 这一组空着时说的那句话。每组都不一样 */
  空话: string;
  /** 摆出来的那些（不分批时就是这一组全部） */
  行: (事项 | 待取)[];
  /** 企业版：项目上填的下一步时间落在这一组的，摆在计划后面。能改且传入存法时这一格是按钮，否则纯文字 */
  项目: 项目下一步[]; 项目显示: number; 加项目: () => void; // 一组先摆前几行（T-0615：管理员全部范围可上千行），点「再看」加一批
  存下一步?: 存下一步时间;
  /** 这一组一共多少条计划和待办（不含 项目）：组头上的数是两样加起来 */
  共: number;
  /** 还没摆出来的条数：大于 0 时底下给「再看 50 条」 */
  还有: number;
  再看: () => void;
  翻着: boolean;
  /** 待取的详情没取到时给的重试；不传就是还在取 */
  没取到?: () => void;
  危险?: boolean;
  完成: (x: 事项) => void;
  刚完成: string[];
  /** 删掉 / 完成了、正在收起的那几条 */
  收起: string[];
  /** 行内提示：没删掉 / 没完成成的原因 */
  行错: Record<string, string>;
  /** 刚在这一页新建的那条的 key：亮两秒 */
  刚建: string | null;
  刚建那行: React.RefObject<HTMLDivElement | null>;
  scope: string | number;
  只有我: boolean;
}) {
  return (
    <section className={`plan-g${危险 ? " plan-g-warn" : ""}${共 + 项目.length === 0 ? " plan-g-none" : ""}`}>
      <div className="plan-g-h">
        <b>{名}</b>
        {/* F-056：两类分开数。「计划和待办」= 页头「跟进计划 N」；左栏红点 = 计划和待办 + 「我的」范围的项目下一步（逾期 + 今天），项目下一步是项目上填的下一步时间，另列，为 0 不写。
            一行放不下截断，悬停看全文（全站一行 + 省略号） */}
        {共 + 项目.length > 0 && <span className="plan-g-c" title={`${名}${共 > 0 ? ` · 计划和待办 ${共}` : ""}${项目.length > 0 ? ` · 项目下一步 ${项目.length}` : ""}`}>
          {共 > 0 && <><span className="plan-g-d">·</span>计划和待办 <span className="plan-g-n">{共}</span></>}
          {项目.length > 0 && <><span className="plan-g-d">·</span>项目下一步 <span className="plan-g-n plan-g-p">{项目.length}</span></>}
        </span>}
        {/* 空分组压成一行（T-0261）：没有内容就不另起一行摆空话，空话放进表头右边，说明留在悬停里 */}
        <span className="plan-g-s" title={说明}>{共 + 项目.length === 0 ? 空话 : 说明}</span>
      </div>
      {共 + 项目.length === 0 ? null : (
        行.map((x) => {
          if ("待取" in x) {
            return (
              <div key={x.key} className="plan-row plan-row-wait" aria-busy={!没取到}>
                <span className="plan-row-m">
                  <span className="plan-row-t">{没取到 ? "没取到" : "正在取…"}</span>
                  <span className="plan-row-s">&nbsp;</span>
                </span>
                {没取到 && <Button type="link" size="small" onClick={没取到}>重试</Button>}
              </div>
            );
          }
          const 完了 = 刚完成.includes(x.key);
          const 错 = 行错[x.key];
          /* E-1005：客户负责人看到同事名下的行只能看，勾、改、删都不给（服务端也拒，两边同一句 colleague-item.ts） */
          const 公海行 = 公海事项锁 && !!x.客户在公海; // 公海客户上的事项，不管谁名下、什么角色，服务端一律「先领取再改」：勾、改、删都不给
          const 同事的 = 只能看 || 公海行 || 是同事名下的({ 我id: meId, 事项负责人id: x.ownerId, 客户负责人id: x.客户负责人id, 客户在公海: !!x.客户在公海, 我是系统管理员: 管理员, 我是项目负责人: 我的项目客户.has(x.customerId) });
          return (
            <div
              key={x.key}
              ref={x.key === 刚建 ? 刚建那行 : undefined}
              className={`plan-row${完了 ? " plan-row-done" : ""}${收起.includes(x.key) ? " ls-row-gone" : ""}${x.key === 刚建 ? " row-fresh" : ""}`}
            >
              {/* 改不了的客户上，本人名下的事项还能勾（服务端 本人勾完成挡，P-转-10）；别人的（下属留下、我没在上面负责项目）点了只报错，不摆 ✓，留个空位让标题对齐 */}
              {(改不了.has(x.customerId) && x.ownerId !== meId) || 同事的 ? (
                <span aria-hidden style={{ flex: "none", width: 24 }} />
              ) : (
                <Button
                  type="text"
                  size="small"
                  aria-label={`完成 ${x.标题}`}
                  icon={<CheckCircleOutlined style={{ color: 完了 ? "var(--success)" : undefined }} />}
                  disabled={完了}
                  onClick={() => 完成(x)}
                />
              )}
              <span className="plan-row-m">
                <span className="plan-row-t">{x.标题}</span>
                <span className="plan-row-s">
                  {/* 回访计划（E-283）：去它的交付结清项目（客户页项目页签），那里有「记售后回访」 */}
                  {x.回访去 ? <RowLink href={x.回访去} style={客户名样式}>{x.customerName}</RowLink>
                    : 进不了.has(x.customerId) ? <span style={客户名样式}>{x.customerName}</span> : <RowLink href={`/customers/${x.customerId}`} style={客户名样式}>{x.customerName}</RowLink>}
                  {x.方式 && <Tag style={{ margin: 0 }}>{方式话(x.方式)}</Tag>}
                  <Tag style={{ margin: 0 }}>{x.kind === "plan" ? "跟进计划" : "待办"}</Tag>
                  {/* 搬过来的（转让、分配、超时转、交接）：新负责人别当成自己答应的（E-597 四.3）；一行省略、悬停看全 */}
                  {x.接手自 && <Tag className="plan-row-carry" title={`从 ${x.接手自} 接手带来`}>从 {x.接手自} 接手带来</Tag>}
                </span>
                {/* 没删掉 / 没完成成的原因：标题下面单独一行，不挤进行里把标题压成竖排 */}
                {错 && <span className="ls-row-err plan-row-err" role="alert" title={错}>{错}</span>}
              </span>
              {!只有我 && scope === "全部成员" && <UserCell name={x.ownerName} size={22} />}
              {/* 截止时间一种说法：逾期 N 天 / 今天 / 明天 / M 月 D 日（审查 D1，lib/deadline.ts） */}
              <span className="plan-row-d" title={x.时间 ? fmtDateTime(x.时间) : undefined}>{截止说法(x.时间)}</span>
              {!完了 && !改不了.has(x.customerId) && !同事的 && (
                <span className="plan-row-act">
                  <Button type="text" size="small" icon={<EditOutlined />} aria-label={`改 ${x.标题}`} onClick={() => 改(x)} />
                  <InlineConfirm 问="删除这条？" 做={() => 删(x)}>
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`删除 ${x.标题}`} />
                  </InlineConfirm>
                </span>
              )}
            </div>
          );
        })
      )}
      {项目.slice(0, 项目显示).map((x) => (
        <div key={x.key} className="plan-row">
          <ProjectOutlined aria-hidden style={{ width: 24, display: "inline-flex", justifyContent: "center", color: "var(--text-muted)" }} />
          <span className="plan-row-m">
            <span className="plan-row-t">{x.下一步 || "下一步"}</span>
            <span className="plan-row-s">
              {x.进不了 ? <span style={客户名样式}>{x.项目名}</span> : <RowLink href={x.地址 ?? `/projects/${x.id}`} style={客户名样式}>{x.项目名}</RowLink>}
              <Tag style={{ margin: 0 }}>来自项目</Tag>
            </span>
          </span>
          {!只有我 && scope === "全部成员" && <UserCell name={x.ownerName} size={22} />}
          {x.能改下一步 && 存下一步
            ? <下一步时刻 projectId={x.id} 墙钟={x.墙钟 ?? null} 能改 存={存下一步} className="plan-row-d" />
            : <span className="plan-row-d" title={x.有效时刻 ? fmtDateTime(x.有效时刻) : undefined}>{截止说法(x.有效时刻 ?? x.时间)}</span>}
        </div>
      ))}
      {项目.length > 项目显示 && <Button block type="text" size="small" className="pipe-more" onClick={加项目}>再看 {Math.min(100, 项目.length - 项目显示)} 个项目下一步<span className="pipe-n">还有 {项目.length - 项目显示}</span></Button>}
      {还有 > 0 && (
        <Button block type="text" size="small" className="pipe-more" loading={翻着} onClick={再看}>
          {还有 > 每批 ? `再看 ${每批} 条` : `再看剩下 ${还有} 条`}
          {还有 > 每批 && <span className="pipe-n">还有 {还有}</span>}
        </Button>
      )}
    </section>
  );
}
