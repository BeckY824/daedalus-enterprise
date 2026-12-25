"use client";

/**
 * 渠道页的总览看板（11-03，企业版）：摆在筛选栏和列表之间，渠道们 = 列表筛出来的那一批（同一个 筛渠道()），
 * 右上角切 本月 / 本季 / 全部 / 自定义。数怎么算全在 lib/enterprise/channel-dash.ts，这里只摆。
 * 三个预设三份底数都在手上，切了不回服务端；「自定义」写地址栏 view=自定义&from=&to=（读法同数据页，lib/custom-date-range.ts），
 * 服务端按那一段多算一份。市场成员 / 市场管理多一段「进公海」（P-界面-09），只读、不跳公海。
 * 颜色都取主题变量；字一律正文色 / 次要色，不拿系列色写字。
 */
import { 待核旁注 } from "@/lib/project/amount-pending-words";
import { useListKeep } from "@/lib/list-keep";
import { Fragment, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Modal, Segmented, Tooltip } from "antd";
import { 合计文字, 合计缩写 } from "@/lib/currency";
import CustomRangePicker from "@/components/CustomRangePicker";
import { 读日期段, type 日期段 } from "@/lib/custom-date-range";
import { beijingDay } from "@/lib/business-clock";
import {
  周期们, 周期起点, 算看板, 按主渠道算看板, 漏斗柱宽类, type 看板子渠道, 判够占比, 预警线索下限, 自定义, 算进公海, 进公海明细, 原因最多, 看板时段, 榜链接, 榜最多,
  type 档, type 看板底数, type 看板渠道, type 看板公海,
} from "@/lib/enterprise/channel-dash";
import { 名单段, 总线索只计数, 总线索只计数话, 总线索三项话, 总线索悬停, 漏斗公海链接, 漏斗链接, 漏斗渠道上限 } from "@/lib/enterprise/channel-stats";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { RosterNote } from "./RosterNote";
import FunnelList, { type 取漏斗名单 } from "./FunnelList";
import type { 漏斗层, 漏斗名单参数 } from "@/lib/enterprise/channel-funnel-list";
import { useSinceLink } from "./since-ctx";
import CountUp from "@/components/CountUp";
import { useNarrow } from "@/lib/roster";
import Skeleton from "@/components/Skeleton";
import FilterSelect from "@/components/FilterSelect";
import type { 主渠道行 } from "@/lib/enterprise/channel-main-core";

/** 零值漏斗层的柱宽 0：样式表里漏斗柱没有 chan-w0 这一档（globals.css 随 UI-04 补），先用这个常量，不新增行内样式字面量 */
const 零宽 = { width: 0 } as const;

/** 列表和看板说同一段时间：本月 · 11-01 起 / 自定义 · 10-01 至 10-31 / 全部 */
export function 时段字(期: 档, 时段: { createdFrom: string; createdTo?: string } | null): string {
  if (!时段) return 期;
  return 时段.createdTo ? `${期} · ${时段.createdFrom} 至 ${时段.createdTo}` : `${期} · ${时段.createdFrom} 起`;
}

/** 一位小数的百分比；算不了是「—」 */
export function 百分(r: number | null): string {
  if (r == null) return "—";
  if (r > 0 && r < 0.001) return "<0.1%";
  return `${(Math.round(r * 1000) / 10).toLocaleString("zh-CN")}%`;
}
const 数 = (n: number) => n.toLocaleString("zh-CN");
/** ch.dash：换周期数字从旧值滚到新值（CountUp 只滚变化：第一次直接是数，不从 0 滚） */
const 滚数 = (值: number, 记号: string) => <CountUp 值={值} 记号={`ch-dash:${记号}`} 格式={(n) => 数(Math.round(n))} 只滚变化 />;
/** 上一层到这一层少了多少（比例超过 1 就是多了） */
const 差 = (r: number | null) => (r == null ? "—" : r > 1 ? `+${百分(r - 1)}` : `−${百分(1 - r)}`);

/** 环形图各段的颜色类（globals.css .chan-c0…3 = 主题变量 --brand / --cat-green / --cat-amber / --cat-violet），超出的并成「其他」用浅色 .chan-c-other */
const 环色数 = 4;
/** 「其他」「未填属性」不是真的一类：走中性灰（chan-c-other），不占彩色档（UI-04 1-二-3） */
const 中性段 = new Set(["其他", "未填属性"]);
const 环类 = (名: string, i: number) => (中性段.has(名) ? "chan-c-other" : `chan-c${i % 环色数}`);
/** KPI 标签：一行（过长省略号）；口径说明收进 ⓘ（antd Tooltip，不用原生 title）（UI-04 1-二-2） */
const 标签 = (字: string, 说?: string, 问?: string) => (
  <span className="chan-dash-kk">
    <span className="chan-dash-kk-t">{字}</span>
    {说 && (
      <Tooltip trigger={["hover", "focus"]} title={说}>
        <span className="chan-dash-q" tabIndex={0} aria-label={问}>?</span>
      </Tooltip>
    )}
  </span>
);
/** 条宽按 5% 一档给类（.chan-w0…100），不写行内样式 */
const 宽类 = (比: number) => `chan-w${Math.min(100, Math.max(比 > 0 ? 5 : 0, Math.round(比 * 20) * 5))}`;
/**
 * 金额窄格（设计语言 D39）：缩写，每个币种一段不拆行；全值用 Tooltip（悬停、触屏点按都出，规范「悬停 / 长按看全值」），
 * 不只靠 title（触屏看不到）。触发用 hover + focus，不用 click：触屏按下时 pointerenter 延时打开、抬起后的 click 又切回关（闪一下就没）；
 * 格子有 tabIndex=0，点按即聚焦、点别处失焦才收
 */
const 缩写格 = (合计: { 币种: string; 合计: number }[]) => (
  <Tooltip title={合计文字(合计)} trigger={["hover", "focus"]}>
    <span className="chan-dash-kv chan-dash-kv-tip" tabIndex={0} aria-label={合计文字(合计)}>{缩写段(合计)}</span>
  </Tooltip>
);
/** 金额窄格：缩写，每个币种一段不拆行 */
const 缩写段 = (合计: { 币种: string; 合计: number }[]) =>
  合计缩写(合计).split(" · ").map((x, i, 全) => (
    // 「 ·」跟在前一段后面、段与段之间留一个能换行的空格：币种一多整段换到下一行，不再整串不折压到右边的格（12-08 3704 实操）
    <Fragment key={i}>{i ? " " : ""}<span className="chan-amt">{x}</span>{i < 全.length - 1 ? " ·" : ""}</Fragment>
  ));

const 都收着: Record<string, boolean> = {};

/** 分段名：被截断才出悬停提示（没截的名字再弹一遍同样的字是噪音）。鼠标进来时量一次，提示延时出来前就定好了 */
function SegName({ 名 }: { 名: string }) {
  const [截, set截] = useState(false);
  return (
    <Tooltip title={截 ? 名 : null}>
      <span className="chan-dash-ell" onMouseEnter={(e) => set截(e.currentTarget.scrollWidth > e.currentTarget.clientWidth + 1)}>{名}</span>
    </Tooltip>
  );
}

export default function ChannelDash({
  渠道们: 子渠道们,
  底数: 子底数,
  主渠道们,
  按主看 = false,
  段 = null,
  期: 外期,
  改期,
  改忙,
  公海 = null,
  筛了负责人,
  能录,
  看详情,
  口径,
  取名单,
}: {
  渠道们: 看板子渠道[];
  底数: 看板底数;
  /** 按主渠道看要用的主渠道清单（负责人、属性）；不给就只能按子渠道 */
  主渠道们?: readonly 主渠道行[];
  /** 总第 2 份 2-一-1：切到「按主渠道」时 KPI / TOP5 / 预警 / 环形图 / 渠道数一起按主渠道聚合；漏斗链接仍带名下全部子渠道 */
  按主看?: boolean;
  /** 地址栏带着「自定义」时服务端读好的那一段；null = 没选自定义 */
  段?: 日期段 | null;
  /** 当前档由外面管（2D：渠道列表的统计跟看板同一档）；不给就自己管（老用法、单测） */
  期?: 档;
  改期?: (v: 档) => void;
  /** 地址栏在换（自定义那一段服务端现算）时告诉外面，列表一起出骨架（2D） */
  改忙?: (忙: boolean) => void;
  /** 进公海那段（只给市场成员 / 市场管理）；null 不摆 */
  公海?: 看板公海 | null;
  筛了负责人: boolean;
  能录: boolean;
  看详情: (id: string, 录?: boolean) => void;
  /** 「按子渠道 / 按主渠道」口径切换摆进看板头（设计语言 C-A1 C-新1）；不给就不摆 */
  口径?: ReactNode;
  /** 商机 / 订单数点开取名单（服务端动作由列表页给进来）；不给就不能点 */
  取名单?: 取漏斗名单;
}) {
  // 窄屏（看板宽 ≤560）：次要卡默认收成卡头一行，把列表提上来（C-新4）；宽屏不收（钮也不出，见 globals.css）
  const [展开, set展开] = useListKeep<Record<string, boolean>>("list-keep:channels:dash-open", 都收着);
  const 收类 = (名: string) => (!展开[名] ? " is-fold" : "");
  const 收钮 = (名: string, 标: string) => (
    <button type="button" className="chan-fold" aria-expanded={!!展开[名]} aria-label={`${展开[名] ? "收起" : "展开"}${标}`} onClick={() => set展开({ ...展开, [名]: !展开[名] })}>
      {展开[名] ? "收起" : "展开"}
    </button>
  );
  const 主看 = useMemo(() => (按主看 && 主渠道们 ? 按主渠道算看板(子渠道们, 子底数, 主渠道们) : null), [按主看, 主渠道们, 子渠道们, 子底数]);
  const 渠道们 = 主看?.渠道们 ?? 子渠道们;
  const 底数 = 主看?.底数 ?? 子底数;
  // 主渠道行没有渠道抽屉可开（抽屉按子渠道）：名字不做成按钮；「去补录」落到名下第一个没录投入的子渠道
  const 看详情主 = (id: string, 录?: boolean) => 看详情(主看?.首个未录.get(id) ?? id, 录);
  const 链起算 = useSinceLink();
  const router = useRouter();
  const 路径 = usePathname();
  const 参数 = useSearchParams();
  const [换着, start] = useTransition();
  useEffect(() => { 改忙?.(换着); }, [换着, 改忙]);
  const [内期, set内期] = useState<档>(段 ? 自定义 : "全部");
  const 期 = 外期 ?? 内期;
  const set期 = 改期 ?? set内期;
  // 刚点「自定义」、那一份还在路上：先摆本月 1 号到今天（同服务端默认），数先空着、看板压暗
  const 显段 = 段 ?? 读日期段();
  const 期底 = useMemo(() => (期 === 自定义 ? 底数.自定义 ?? {} : 底数[期]), [期, 底数]);
  const 预警期底 = useMemo(() => (主看 ? (期 === 自定义 ? 主看.预警底数.自定义 ?? {} : 主看.预警底数[期]) : undefined), [主看, 期]);
  const k = useMemo(() => 算看板(渠道们, 期底, 筛了负责人, 预警期底), [渠道们, 期底, 筛了负责人, 预警期底]);
  const 起 = 期 === 自定义 ? null : 周期起点(期, new Date());
  const 等自定义 = 期 === 自定义 && 换着;
  /** 改地址栏的 view / from / to，别的参数原样留着；不滚动、不进历史 */
  const 写地址 = (改: { view?: string; from?: string; to?: string }) => {
    const q = new URLSearchParams(参数.toString());
    for (const key of ["view", "from", "to"] as const) {
      const v = 改[key];
      if (v) q.set(key, v);
      else q.delete(key);
    }
    const qs = q.toString();
    start(() => router.replace(qs ? `${路径}?${qs}` : 路径, { scroll: false }));
  };
  const 换档 = (v: 档) => {
    set期(v);
    if (v === 自定义) 写地址({ view: 自定义, from: 显段.from, to: 显段.to });
    // 预设三份本来就在手上，不用等服务端：只换地址栏（不发请求），view=本月 / 本季 写进去，返回、刷新、复制链接都停在这一档；
    // 「全部」是默认，去掉 view（连同自定义留下的 from / to）
    else 换预设地址(v);
  };
  const 换预设地址 = (v: 档) => {
    const q = new URLSearchParams(参数.toString());
    q.delete("from");
    q.delete("to");
    if (v === "全部") q.delete("view");
    else q.set("view", v);
    const qs = q.toString();
    window.history.replaceState(window.history.state, "", qs ? `${路径}?${qs}` : 路径);
  };
  const [记的创建人, set创建人] = useListKeep("list-keep:channels:pool-creator", "");
  // 记着的那位已经不在选项里（没有他建的渠道了）：当没筛，别留一个 id 在框里
  const 创建人 = 公海?.创建人们.some((u) => u.id === 记的创建人) ? 记的创建人 : "";
  const 进公海们 = useMemo(
    () => (公海 ? 算进公海(子渠道们, 期 === 自定义 ? 公海.底[自定义] : 公海.底[期], 创建人) : []),
    [公海, 子渠道们, 期, 创建人],
  );
  const 进合计 = 进公海们.reduce((s, r) => s + r.进, 0);
  // 市场判定开关开着（E-951）：销售验证的有效率改叫「SQL 有效率（销售验证）」，另有「MQL 合格率（市场判定）」；关着一个字都不变
  const 判开 = 底数.市场判定开 === true;
  const 有效率叫 = 判开 ? "SQL 有效率（销售验证）" : "有效率";
  const 转商机分母 = k.转商机.分母 === "有效线索" ? "到商机 ÷ 有效线索" : "到商机 ÷ 线索";
  const 投入空 = k.投入.length === 0;
  // 成交额两行：主币大号 + 副行「+ 外币 · 按进订单时间」；只有一种币时副行只留口径
  const 成交段 = 合计缩写(k.成交).split(" · ");
  const 成交主 = 成交段.length > 1 ? k.成交.slice(0, 1) : k.成交;
  // 「按进订单的时间」收进成交额的 ⓘ；副标题只留另几个币种，一个币种就不留这一行（不留孤儿字）
  const 成交副行 = 成交段.length > 1 ? `+ ${成交段.slice(1).join(" · ")}` : "";
  const 环合计 = k.环?.段.reduce((s, x) => s + x.数, 0) ?? 0;
  const 榜顶 = k.榜[0]?.线索 ?? 0;
  // 线索榜默认 TOP5，「展开全部」摆这一档、这批渠道（看得到的范围）里有新线索的全部渠道（员工反馈 #5）；切档不收起
  const [榜全开, set榜全开] = useState(false);
  const 榜能展开 = k.榜.length > 榜最多;
  const 榜摆 = k.榜.slice(0, 榜最多);
  const 榜行 = (x: (typeof k.榜)[number]) => {
    // 数字点进去：这个渠道 + 同一段创建时间（11-11）；项目列表里一条没有、全在公海的直接去公海页。对不上的悬停里拆开说
    // 按主渠道看：一行是名下全部子渠道，链接带这一批（多个走 channelIds / projChannel 逗号分隔，超上限不给链）
    const 子 = 主看?.子们.get(x.id);
    const 链们 = 子
      ? { 列表: 漏斗链接(子, "", 时段), 公海: 漏斗公海链接(子, 时段) }
      : { 列表: 榜链接(x.id, 时段, "列表"), 公海: 榜链接(x.id, 时段, "公海") };
    const 链 = { 列表: 链起算(链们.列表 ?? ""), 公海: 链起算(链们.公海 ?? "") };
    const 去 = x.名单 && x.名单.列表 === 0 && x.名单.公海 > 0 ? 链.公海 : 链.列表;
    const 数字 = 去 ? <Link href={去} className="chan-dash-top-n"><b>{数(x.线索)}</b><LinkPending /></Link> : <span className="chan-dash-top-n"><b>{数(x.线索)}</b></span>;
    return (
      <li key={x.id}>
        {子
          ? <Tooltip title={x.name}><span className="chan-dash-ell">{x.name}</span></Tooltip>
          : <Tooltip title={x.name}><button type="button" className="link-plain chan-dash-ell" onClick={() => 看详情(x.id)}>{x.name}</button></Tooltip>}
        {/* 条宽：按 5% 一档给类 */}
        <span className="chan-dash-top-bar"><i className={宽类(榜顶 ? x.线索 / 榜顶 : 0)} /></span>
        {名单段(x.线索, x.名单) && 去 ? <Tooltip title={<RosterNote 总数={x.线索} 名单={x.名单} channelId={x.id} 链={链} />}>{数字}</Tooltip> : 数字}
      </li>
    );
  };
  // TOP5 点进去带的创建时间段（北京日）：和这一档数线索的那一段一样
  const 时段 = 看板时段(期, new Date(), 显段);
  /** 卡片上「含公海 M 条」：带了名单才写数，没带只写口径 */
  const 含公海 = (m: number | undefined) => (m === undefined ? "含公海" : `含公海 ${数(m)} 条`);

  // 商机 / 订单的数点开是名单弹窗（T-1096）：项目列表只会按眼下的阶段、创建时间筛，凑不出这个数。名单只列看得到的，
  // 这一档里有一个列不出（名单两边都不在）数字就不做成可点，和总线索同一条「行数 = 数」
  const 窄屏 = useNarrow("(max-width: 767px)");
  const [看名单, set看名单] = useState<漏斗名单参数 | null>(null);
  const 子期底 = 期 === 自定义 ? 子底数.自定义 ?? {} : 子底数[期];
  const 能列 = (层: 漏斗层) => !!取名单 && k[层] > 0 && 子渠道们.every((c) => {
    const d = 子期底[c.id];
    return !d?.[层] || (!!d.名单 && !d.名单[`${层}看不到`]);
  });
  // 卡片 ⓘ 的指路：漏斗里那个数点得开才说
  const 名单话 = (层: 漏斗层) => (能列(层) ? "。要看名单，点下面漏斗里的数" : "");
  const 开名单 = (层: 漏斗层) => set看名单({ channelIds: 渠道ids, 层, 期, ...(期 === 自定义 ? { from: 显段.from, to: 显段.to } : {}) });
  // 主漏斗只画 总线索 → 商机 → 订单：柱宽 = 数值 ÷ 总线索（小值给最小可见宽）；MQL 是从属行，不是漏斗一层。右侧写到这一层的转化率，流失率进悬停
  const 漏斗宽 = (n: number) => 漏斗柱宽类(n, k.线索);
  // 漏斗 / 三层转化率点开（F-073）：去项目列表，带当前页筛出来的这批渠道（主渠道 / 属性 / 负责人筛完剩下的）+ 同一段创建时间；
  // 可见范围由项目列表自己按权限收，这里不放宽。有效线索按线索验证的判定数、项目列表筛不出来，不做成可点，ⓘ 里说
  const 渠道ids = 子渠道们.map((r) => r.id);
  const 超限说 = `这批渠道有 ${渠道ids.length} 个，一次最多带 ${漏斗渠道上限} 个去列表，先在上面把渠道筛窄再点`;
  const 链 = (阶段: "" | "商机" | "订单", 说: string) => {
    const href0 = 漏斗链接(渠道ids, 阶段, 时段);
    const href = href0 && 链起算(href0);
    return { href, 链说: href ? 说 : 渠道ids.length > 漏斗渠道上限 ? 超限说 : "当前没有渠道可看" };
  };
  // 三层转化率卡不做成可点：比例的分子分母是「到过该阶段」、按到达时间分档，项目列表筛不出来（F-073 审查定）
  const 列层 = (层: 漏斗层) => ({ href: null as string | null, 层: 能列(层) ? 层 : null, 链说: k[层] > 0 && !能列(层) ? "有的项目不在项目列表和公海页里，这个数不能点开" : "" });
  const 只看数 = { href: null as string | null, 链说: "只看数，明细在项目页按阶段筛" };
  // 总线索含公海（P-界面-09 口径、卡上写「含公海 M 条」），项目列表只列看得到的非公海项目（P-看-03）：带了名单就拆开说「列表 N 条 + 另 M 条在公海」，
  // 另 M 条单独能点去公海页（同一批渠道 + 同一段时间）；列表一条都没有、全在公海的，整条漏斗直接去公海页（不落在空列表里）
  const 公海数 = k.公海?.线索 ?? 0;
  const 列表数 = k.榜.reduce((s, r) => s + (r.名单?.列表 ?? 0), 0);
  const 公海href0 = 公海数 > 0 ? 漏斗公海链接(渠道ids, 时段) : null;
  const 公海href = 公海href0 && 链起算(公海href0);
  // 渠道的名单 = null 的只能数到、两边都不列：N + M 凑不满总线索时把差额说出来（总线索的链说、tooltip）
  const 只计数话 = 总线索只计数话(总线索只计数(k.线索, 列表数, 公海数));
  const 加说 = (t: string) => (只计数话 ? `${t}；${只计数话}` : t);
  const 总线索链 = 链("", 加说(公海数 > 0 ? `点开去项目列表（${数(列表数)} 条，看得到的非公海项目）；另 ${数(公海数)} 条在公海，${公海href ? `点右边「另 ${数(公海数)} 条在公海」去公海页看` : "这批渠道太多，先在上面筛窄再去公海页看"}` : "点开去项目列表，看这批渠道、这段时间新建的项目（在公海的在公海页）"));
  // 数字本身可点（1213A UI-01 / 2-一-2a）：只有「点进去的名单行数 = 这个数」才摆链接——全在项目列表（列表数 = 总线索），或全在公海（公海数 = 总线索、去公海页）；
  // 含公海 / 只能数到的对不上，数字不摆链接（名字那条链和「另 M 条在公海」照旧）。可见范围仍由项目列表 / 公海页自己收，这里不放宽
  const 总数可点 = k.线索 > 0 && (列表数 === 0 ? 公海数 === k.线索 : 列表数 === k.线索 && 公海数 === 0);
  const 漏斗 = [
    { 名: "总线索", 值: 数(k.线索), 宽: 漏斗宽(k.线索), 旁: null as string | null, 说: null as string | null, 比: null as number | null, 层: null as 漏斗层 | null, ...总线索链, ...(公海href && 列表数 === 0 ? { href: 公海href, 链说: 加说(`这批渠道的 ${数(公海数)} 条都在公海，直接去公海页看`) } : {}) },
    { 名: "商机", 值: 数(k.商机), 宽: 漏斗宽(k.商机), 旁: 差(k.转商机.比例), 说: `按 ${转商机分母} 算，只看从线索起步的（导入时就是商机、订单的不算）`, 比: k.转商机.比例, ...列层("商机") },
    { 名: "订单", 值: 数(k.订单), 宽: 漏斗宽(k.订单), 旁: 差(k.转订单), 说: "按 订单 ÷ 商机 算", 比: k.转订单, ...列层("订单") },
  ];
  /** 三层转化率卡：有链接的整张卡是链接（悬停下划线 + 手型），没有的还是一张静态卡 */
  const 层壳 = (c: { href: string | null; 链说: string }, 内容: ReactNode) => c.href
    ? <Tooltip trigger={["hover", "focus"]} title={c.链说}><Link href={c.href} className="chan-dash-tier chan-dash-tier-link">{内容}<LinkPending /></Link></Tooltip>
    : <Tooltip trigger={["hover", "focus"]} title={c.链说}><div className="chan-dash-tier">{内容}</div></Tooltip>;
  const 层链 = { 商机: 只看数, 订单: 只看数 };
  const 预警头数 = k.预警.length ? <span className="chan-count">（{k.预警.length}）</span> : null;
  const 时段钮 = (
    <>
      <Segmented value={期} onChange={(v) => 换档(v as 档)} options={[...周期们, 自定义]} aria-label="统计周期" />
      {期 === 自定义 && <CustomRangePicker 段={显段} 改={(d) => 写地址({ view: 自定义, from: d.from, to: d.to })} />}
    </>
  );
  const 说明 = (
    <span className="chan-dash-hint">
      按筛选出的 {k.渠道数} 个{主看 ? "主" : ""}渠道算{起 ? ` · ${beijingDay(起)} 起` : ""}
    </span>
  );

  return (
    <section className={`chan-dash${换着 ? " chan-dash-busy" : ""}`} aria-label="渠道总览" aria-busy={换着 || undefined}>
      {/* 小节头一行「总览 · 口径 · 时段」+ 右侧「按筛选出的 N 个渠道算」（C2，C-新1） */}
      <div className="chan-dash-bar wmod-gapbar">
        <span className="chan-dash-when">
          <h2 className="chan-dash-title">总览</h2>
          {口径}
          {时段钮}
        </span>
        {说明}
      </div>

      {/* ch.dash：自定义那一段还在路上（服务端现算）先出骨架，不拿旧数压暗了冒充；三个预设本来就在手上，切了直接滚 */}
      {等自定义 ? (
        <Skeleton 行={5} 高={16} 说法="正在算这一段" className="ch-dash-skel" />
      ) : (
      <>
      <div className="chan-dash-kpi" tabIndex={窄屏 ? 0 : undefined} role={窄屏 ? "region" : undefined} aria-label={窄屏 ? "关键数字，可左右滑动" : undefined}>
        <div className="chan-dash-k ch-kpi-cell">
          {标签("总线索")}
          <span className="chan-dash-kv">{滚数(k.线索, "线索")}</span>
          {/* 跨渠道的合计：项目列表按渠道只能单选，只带时间段的链接会混进别的渠道、没渠道的项目，所以这里不链（TOP5 每行能点） */}
          <span className="chan-dash-ks">按项目创建时间，{含公海(k.公海?.线索)}</span>
          <Tooltip trigger={["hover", "focus"]} title={总线索悬停(k.关联线索, k.已流失, k.已转, k.线索)}><span tabIndex={0} className="chan-dash-ks chan-dash-eq">{总线索三项话(k.关联线索, k.已流失, k.已转)}</span></Tooltip>
        </div>
        <div className="chan-dash-k ch-kpi-cell">
          {标签(判开 ? "SQL 有效线索（销售验证）" : "MQL 有效线索", 判开 ? "按线索验证里销售判了「有效」的数（销售验证口径）；和下面「MQL 合格率（市场判定）」各算各的" : "这段时间新建的线索里，线索验证判了「有效」的条数；「初验无效」「暂未判定」不算", "有效线索怎么数")}
          <span className="chan-dash-kv">{k.已判定 ? 滚数(k.有效, "有效") : "—"}</span>
          <span className="chan-dash-ks">{k.已判定 ? `${有效率叫} ${百分(k.有效率)} · ` : ""}已判定 {数(k.已判定)} 条</span>
          {/* 市场判定（E-951）：起算后市场判合格 ÷ 判过，未判不进分母；一条没判「—」。不是销售验证的口径，各算各的 */}
          {判开 && (
            <span className="chan-dash-ks" data-testid="chan-mql-rate" title={`起算后市场判合格 ÷ 市场判过（判过 ${数(k.市场判过)} 条，合格 ${数(k.市场合格)} 条）；未判的不算`}>
              MQL 合格率（市场判定）{k.市场判过 ? 百分(k.市场合格率) : "—"}
            </span>
          )}
        </div>
        <div className="chan-dash-k ch-kpi-cell">
          {标签("商机", `按头一回到商机（或直接到订单）的时间数，${含公海(k.公海?.商机)}${名单话("商机")}`, "商机怎么数")}
          <span className="chan-dash-kv">{滚数(k.商机, "商机")}</span>
          <span className="chan-dash-ks">线索→商机 {百分(k.转商机.比例)}</span>
        </div>
        <div className="chan-dash-k ch-kpi-cell">
          {标签("订单", `按头一回进订单的时间数，${含公海(k.公海?.订单)}${名单话("订单")}`, "订单怎么数")}
          <span className="chan-dash-kv">{滚数(k.订单, "订单")}</span>
          <span className="chan-dash-ks">商机→订单 {百分(k.转订单)}</span>
        </div>
        <div className="chan-dash-k ch-kpi-cell">
          {标签("成交额", "按进订单的时间算，每个币种分开写，不换汇", "成交额怎么数")}
          {缩写格(成交主)}
          {成交副行 && <span className="chan-dash-ks">{成交副行}</span>}
          {!!k.成交待核 && <span className="chan-dash-ks" data-testid="chan-dash-pending">{待核旁注(k.成交待核)}</span>}
        </div>
        <div className={`chan-dash-k ch-kpi-cell${投入空 ? " chan-dash-k-empty" : ""}`}>
          {标签("投入 / ROI")}
          {!投入空 ? 缩写格(k.投入) : <span className="chan-dash-kv">—</span>}
          <span className="chan-dash-ks">{投入空 ? "待录入" : k.产出比 !== null ? `ROI ${k.产出比}` : k.产出比说明}</span>
          {/* 「投入数据待录入」并进这一格（C2f），不再单占一条虚线框；「去补录 ›」只给能录的（P-渠道-16） */}
          {k.未录投入 > 0 && (
            <span className="chan-dash-ks chan-dash-todo">
              {k.未录投入} 个渠道没录
              {能录 && k.首个未录 && (
                <> · <button type="button" className="link-plain chan-todo-go" onClick={() => 看详情主(k.首个未录!, true)}>去补录 ›</button></>
              )}
            </span>
          )}
        </div>
      </div>

      <div className={`chan-dash-row2${k.环 ? "" : " chan-dash-row2-two"}`}>
        <div className="chan-dash-cell">
          <div className="chan-dash-h">转化漏斗</div>
          <ol className="chan-dash-fun">
            {漏斗.map((x, i) => (
              <li key={x.名}>
                {x.href ? (
                  <Tooltip trigger={["hover", "focus"]} title={x.链说}>
                    <Link href={x.href} className="chan-dash-fun-name chan-dash-fun-link">{x.名}<LinkPending /></Link>
                  </Tooltip>
                ) : (
                  <span className="chan-dash-fun-name">{x.名}</span>
                )}
                <span className="chan-dash-fun-track" aria-hidden>
                  <span className={`chan-dash-fun-bar chan-fun-l${i} ${x.宽}`} style={x.宽 === "chan-w0" ? 零宽 : undefined} />
                </span>
                <span className="chan-dash-fun-val">
                  {x.名 === "总线索" && 总数可点 && x.href ? (
                    <Link href={x.href} className="chan-dash-fun-link" aria-label={`总线索 ${x.值} 条，点开看名单`}><b>{x.值}</b><LinkPending /></Link>
                  ) : x.层 ? (
                    <button type="button" className="link-plain chan-dash-fun-link" aria-label={`${x.名} ${x.值} 个，点开看名单`} onClick={() => 开名单(x.层!)}><b>{x.值}</b></button>
                  ) : (
                    <b>{x.值}</b>
                  )}
                  {!x.href && x.链说 && (
                    <Tooltip trigger={["hover", "focus"]} title={x.链说}><span className="chan-dash-q" tabIndex={0} aria-label={`${x.名}为什么不能点开`}>?</span></Tooltip>
                  )}
                  {x.旁 && (
                    <Tooltip trigger={["hover", "focus"]} title={x.比 == null ? x.说 : `${x.说}；流失 ${百分(Math.max(0, 1 - x.比))}`}>
                      <span className="chan-dash-fun-side" tabIndex={0}>→ {百分(x.比)}</span>
                    </Tooltip>
                  )}
                </span>
                {x.名 === "总线索" && 公海href && 列表数 > 0 && (
                  <Tooltip trigger={["hover", "focus"]} title={加说("总线索里在公海的那部分，项目列表不列；去公海页看（同一批渠道、同一段时间）")}>
                    <Link href={公海href} className="chan-dash-fun-pool">另 {数(公海数)} 条在公海 ›<LinkPending /></Link>
                  </Tooltip>
                )}
              </li>
            ))}
          </ol>
          <FunnelList 参={看名单} 取={取名单} 关={() => set看名单(null)} />
          <p className="chan-dash-fun-sub" data-testid="chan-dash-mql">{判开 ? "SQL 有效" : "MQL 有效"} {k.已判定 ? 数(k.有效) : "—"} / 已判定 {数(k.已判定)} · {判开 ? "SQL 有效率" : "有效率"} {百分(k.有效率)}</p>
        </div>

        {k.环 && (
          <div className={`chan-dash-cell${收类("环")}`}>
            <div className="chan-dash-h">{k.环.按 === "属性" ? "按属性分布" : "按负责人分布"}{收钮("环", k.环.按 === "属性" ? "按属性分布" : "按负责人分布")}</div>
            {环合计 === 0 ? (
              <p className="chan-dash-none">这段时间没有新线索</p>
            ) : (
              <div className="chan-dash-donut">
                <svg viewBox="0 0 42 42" width="88" height="88" aria-hidden>
                  <circle cx="21" cy="21" r="15.9" fill="none" stroke="var(--line-soft)" strokeWidth="7" />
                  {(() => {
                    let 已 = 0;
                    return k.环.段.map((s, i) => {
                      const 份 = (s.数 / 环合计) * 100;
                      const el = (
                        <circle key={s.名} cx="21" cy="21" r="15.9" fill="none" pathLength={100} strokeWidth="7"
                          className={环类(s.名, i)}
                          strokeDasharray={`${份} ${100 - 份}`} strokeDashoffset={-已} transform="rotate(-90 21 21)" />
                      );
                      已 += 份;
                      return el;
                    });
                  })()}
                </svg>
                <ul className="chan-dash-legend">
                  {k.环.段.map((s, i) => (
                    <li key={s.名}>
                      <i className={环类(s.名, i)} />
                      <SegName 名={s.名} />
                      <b>{数(s.数)}</b>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="chan-dash-cell">
          <div className="chan-dash-h">
            低效渠道预警{预警头数}
            <Tooltip trigger={["hover", "focus"]} title={`线索不少于 ${预警线索下限} 条，且转商机率或有效率不到全员的一半、或转商机为 0；最多列 3 个，线索多的在前；不含历史（未分店）`}>
              <span className="chan-dash-q" tabIndex={0} aria-label="预警规则">?</span>
            </Tooltip>
          </div>
          {k.预警.length === 0 ? (
            <p className="chan-dash-none">没有低效渠道</p>
          ) : (
            <ul className="chan-dash-warn">
              {k.预警.map((w) => (
                <li key={w.id}>
                  {/* 普通卡 + 行首橙色圆点（要人处理），不再整块黄底（C-新3，P-渠道-22 门槛不变） */}
                  <i className="chan-dot is-warn" aria-hidden />
                  {主看
                    ? <Tooltip title={w.name}><span className="chan-dash-ell">{w.name}</span></Tooltip>
                    : <Tooltip title={w.name}><button type="button" className="link-plain chan-dash-ell" onClick={() => 看详情(w.id)}>{w.name}</button></Tooltip>}
                  <span className="chan-dash-warn-v">
                    {数(w.线索)} 线索 · {w.项.map((x) => `${x.指标} ${x.值}`).join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="chan-dash-row3">
        <div className={`chan-dash-cell${收类("层")}`}>
          <div className="chan-dash-h">三层转化率{收钮("层", "三层转化率")}</div>
          <div className="chan-dash-tiers">
            <Tooltip trigger={["hover", "focus"]} title="按线索验证里判的数，项目列表筛不出来，所以不能点开">
              <div className="chan-dash-tier">
                <b>{百分(k.有效率)}</b>
                <span>{判开 ? "SQL 有效率（销售验证）" : "MQL 有效率"}</span>
                <small>有效线索 ÷ 已判定 {数(k.已判定)} 条</small>
              </div>
            </Tooltip>
            {层壳(层链.商机, <>
              <b>{百分(k.转商机.比例)}</b>
              <span>线索→商机</span>
              <small>
                {转商机分母}
                {k.转商机.分母 === "总线索" ? `（已判定不到 ${Math.round(判够占比 * 100)}%）` : ""}
              </small>
            </>)}
            {层壳(层链.订单, <>
              <b>{百分(k.转订单)}</b>
              <span>商机→订单</span>
              <small>订单 ÷ 商机</small>
            </>)}
          </div>
        </div>
        <div className={`chan-dash-cell${收类("榜")}`}>
          <div className="chan-dash-h">线索 TOP5{收钮("榜", "线索 TOP5")}</div>
          {k.榜.length === 0 ? (
            <p className="chan-dash-none">这段时间没有新线索</p>
          ) : (
            <>
            <ul className="chan-dash-top" data-testid="chan-dash-top">
              {榜摆.map(榜行)}
            </ul>
            {榜能展开 && (
              <button type="button" className="link-plain chan-dash-top-more" aria-expanded={榜全开} onClick={() => set榜全开(true)} data-testid="chan-dash-top-more">
                {`查看完整排行（共 ${k.榜.length} 个渠道）`}
              </button>
            )}
            <Modal open={榜全开 && 榜能展开} onCancel={() => set榜全开(false)} footer={null} width={520} destroyOnHidden title={`线索排行（全部 ${k.榜.length} 个渠道）`}>
              <ul className="chan-dash-top chan-dash-top-all" data-testid="chan-dash-top-full">{k.榜.map(榜行)}</ul>
            </Modal>
            </>
          )}
        </div>
      </div>
      </>
      )}

      {公海 && (
        <div className={`chan-dash-cell chan-dash-pool${收类("海")}`}>
          <div className="chan-dash-h">
            进公海
            <Tooltip
              trigger={["hover", "focus"]}
              title={`数${公海.视角 === "市场管理" ? "本人和实线下属" : "自己"}创建的线索：这段时间进公海、现在还在公海的条数（一条只算一次，按最近那回的方式；被领走、分走了就不算）`
                + `÷ 同期在这个渠道新建的线索；导入时就没负责人的不算。回收站 = 删进回收站、还没恢复的；判无效 = 还在公海、被标了无效；`
                + `验证判无效 = 线索验证最终判了无效（记线索流失，不进公海）。被退回、判无效、验证判无效各列最多 ${原因最多} 个原因。只看数，不进公海`}
            >
              <span className="chan-dash-q" tabIndex={0} aria-label="进公海怎么算">?</span>
            </Tooltip>
            {进合计 > 0 && <span className="chan-count">（{数(进合计)}）</span>}
            {公海.视角 === "市场管理" && (
              // D37：显示选中值「全部创建人」（墨色），不靠占位字
              <FilterSelect
                size="small"
                className="chan-dash-pool-who"
                aria-label="创建人"
                value={创建人}
                onChange={(v: string) => set创建人(v ?? "")}
                options={[{ value: "", label: "全部创建人" }, ...公海.创建人们.map((u) => ({ value: u.id, label: u.name }))]}
                popupMatchSelectWidth={false}
              />
            )}
            {收钮("海", "进公海")}
          </div>
          {进公海们.length === 0 ? (
            <p className="chan-dash-none">这段时间没有进公海的线索</p>
          ) : (
            <ul className="chan-dash-pool-list">
              <li className="chan-dash-pool-head" aria-hidden><span>渠道</span><span>进公海数</span><span>占比</span><span>主要退回原因</span></li>
              {进公海们.map((r) => {
                const 明细 = 进公海明细(r);
                return (
                  <li key={r.id}>
                    <span className="chan-dash-ell">{r.name}</span>
                    <b title={`${r.name}：同期新建 ${数(r.线索)} 条线索，进公海 ${数(r.进)} 条`}>{数(r.进)}</b>
                    <span className="chan-pool-pct" title={`占同期新建线索 ${百分(r.占)}`}>{百分(r.占)}</span>
                    <span className="chan-dash-ell chan-dash-pool-d" title={明细 || undefined}>{明细 || "—"}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

    </section>
  );
}
