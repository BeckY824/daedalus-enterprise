"use client";
import { 真回车 } from "@/lib/enter-key";
import { dayjs } from "@/lib/utils";
import Shortcut from "./Shortcut";

import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useNavGo } from "@/lib/nav-pending";
import { useFreshRoster } from "@/lib/roster-refresh";
import { Tag, Drawer } from "antd";
import { CloseOutlined, SearchOutlined, TableOutlined, DownOutlined, RightOutlined } from "@/components/icons";
import { FOLLOW_STATUS_COLOR } from "@/lib/constants";
import { 名单分组, 客户状态分组, 未填写组, 跟进组们, type 跟进组 } from "@/lib/biz-core/roster-groups";
import { 客户状态色 } from "@/lib/enterprise/cust-status-color";
import { avatarColor, initial, smartTime, AVATAR_TEXT } from "@/lib/utils";
import { useBusiness } from "@/lib/business-client";
import { statusLabel } from "@/lib/business-config";
import { 开名单, 关名单, 登记换一位, useNarrow, DockOpenContext, DOCK_W } from "@/lib/roster";
import { 名单回车去处 } from "@/lib/cmdk";
import { useMiddlePane, usePaneShortcut } from "@/lib/middle-pane";
import PaneToggle from "@/components/PaneToggle";
import { useLocalPref } from "@/lib/local-pref";
import { 名单底句 } from "@/lib/enterprise/customer-scope";
import { RowLink } from "@/components/ui";
import { 名单可到, 名单宽变量, 名单默认宽, 名单最窄, 夹名单宽, 存名单宽, 读名单宽 } from "@/lib/roster-width";
import SegTabs from "@/components/SegTabs";
import LevelLetter from "@/components/LevelLetter";
import { 合并本周候选, 本周说明 } from "@/lib/roster-week";
import { useWeekFetch, 本周空态文案 } from "@/lib/roster-week-fetch";

export type CustomerRosterData = {
  total: number;
  rows: {
    id: string;
    name: string;
    followStatus: string;
    /** 企业版客户状态（字典 custStatus）；别的版本不给 */
    custStatus?: string | null;
    /** 企业版客户级别：名字前的级别章 */
    level?: string | null;
    lastFollowAt: string | null;
    ownerName: string;
    lastNote: string | null;
    /** 我名下的（「我的」页签） */
    mine?: boolean;
    /** 卡片第一行：桌面端是从哪儿来（渠道 / 转介绍 / 最近一次怎么联系的）；企业版是客户所在国家地区（11-04），见 @pane/panes.tsx */
    source?: string | null;
    /** 最近一条还没做的计划：「本周要跟」和右下角圆点看它 */
    nextPlanAt?: string | null;
    /** 企业版：这位归哪一组（lib/biz-core/roster-groups.ts 归组） */
    组?: 跟进组;
  }[];
  /** 企业版：「全部」「我的」两份各组的名单和全量数（@pane/roster-group.ts）；给了就按它分组，不按客户状态 */
  分组?: Record<"全部" | "我的", { s: 跟进组; n: number; rows: CustomerRosterData["rows"] }[]>;
  /** 企业版「本周要跟」那一份各组几位（点开本周时随 weekRows 一起回） */
  周组数?: Partial<Record<跟进组, number>>;
  /**
   * 「我的」页签：自己负责的最近 50 位，另取（不是从 rows 那 50 位里再筛，11-11 实点：「全部」都是别人的时「我的」成了空的）。
   * 不给就照旧从 rows 里筛 mine
   */
  mineRows?: CustomerRosterData["rows"];
  /** 没有「我可见的」、名下也一位没有：底句指向「我参与的」 */
  默认参与?: true;
  /** 「我的」一共几位（= 客户页「范围：我负责的」那个数，企业版给）：停在「我的」时底下那句写它、链到 /customers?scope=mine */
  mineTotal?: number;
  /** 企业版：「本周」页签点开时再向 /api/roster/customers?week=1 拉本周要跟（F-085），有这个标记才拉 */
  weekEnabled?: true;
  /**
   * 企业版：客户状态（10-29）。顺序 = 字典里启用的几项按字典排，颜色按字典项给（lib/enterprise/cust-status-color.ts）；
   * 搜索时行上的状态标签用。别的版本不给
   */
  客户状态?: { 顺序: string[]; 颜色: Record<string, string> } | null;
};

/** 名单里搜：不分大小写，英文名搜「john」也得找到「John」（第六轮疑似） */
function 搜名单(xs: CustomerRosterData["rows"], q: string) {
  const k = q.trim().toLowerCase();
  return xs.filter((r) => !k || r.name.toLowerCase().includes(k) || (r.lastNote ?? "").toLowerCase().includes(k));
}

/** rows 后面接上各组里摆着、rows 里没有的人 */
function 连组里的(rows: CustomerRosterData["rows"], 组们?: { rows: CustomerRosterData["rows"] }[]) {
  if (!组们) return rows;
  return [...new Map([...rows, ...组们.flatMap((g) => g.rows)].map((r) => [r.id, r])).values()];
}

/**
 * 记录页左边的窄名单：最近跟进过的 50 位，点一行就换人看。
 *
 * **它只在记录页出现，列表页没有**（批 2）。列表页已经是一张全宽的表，
 * 旁边再挂一条同样内容的名单，是把同一件事画两遍；而记录页缺的恰恰是
 * 「换一个人」这条路——原来从林夏切到陈航要退回列表再进去。
 *
 * 窄到放不下（或人自己点了收起）时它收成抽屉，由记录页页头最左边那颗侧栏图标开（见 lib/middle-pane.ts）：
 * 名单 220 + 档案 264 + 时间线 + AI 340 在 164 的左栏旁边，1440 是下限。
 *
 * 不分组时只装最近 50 位；企业版按组另摆各组的人。搜索在名单上摆着的所有人里做，要翻全量按回车去表格。
 */
/**
 * 默认页签：企业版里销售（没有管理范围）默认「我的」，和客户页「范围」默认「我负责的」对齐（客户 11-18 第 12 题）；不给 = 「全部」
 */
export default function CustomerRoster({ data: 服务端给的, 默认页签 = "全部" }: { data: CustomerRosterData; 默认页签?: "全部" | "我的" }) {
  const b = useBusiness();
  /** 去别的页 / 详情：等新页时顶上的条亮（lib/nav-pending.ts） */
  const 去页 = useNavGo();
  const pathname = usePathname();
  const [q, setQ] = useState("");
  // 窗口太窄、或者人自己点了收起：名单收成抽屉（lib/middle-pane.ts）
  const 中栏 = useMiddlePane("roster");
  const 抽屉里 = !中栏.露着;
  const 抽屉开着 = 中栏.抽屉开着;
  /* 设计语言 D2 · M2-c（K8）：手机（≤767，AppShell 小屏）上名单从底部弹出（底部抽屉），顶上一道把手、右上 ×，往下一拉就关 */
  const 手机 = useNarrow("(max-width: 767px)");
  const 底部抽屉 = 抽屉里 && 手机;
  const 拉 = useRef<number | null>(null);
  usePaneShortcut(中栏.切换);
  const 搜索框 = useRef<HTMLInputElement>(null);
  const activeId = pathname.startsWith("/customers/") ? pathname.split("/")[2] : "";
  // 名单在 layout 里、换人不重查：切回标签页、隔了 60 秒以上又换了一位时后台换新（lib/roster-refresh.ts）
  const data = useFreshRoster(服务端给的, "/api/roster/customers", activeId);

  // 搜的时候把各组里摆着的人也算上（按 id 去重）：名单上看得见的都要搜得到。没在搜时不掺进来，页签和本周的数照旧
  const 搜着 = Boolean(q.trim());
  const rows = useMemo(() => 搜名单(搜着 ? 连组里的(data.rows, data.分组?.全部) : data.rows, q), [data.rows, data.分组, 搜着, q]);
  const 我的rows = useMemo(
    () => (data.mineRows ? 搜名单(搜着 ? 连组里的(data.mineRows, data.分组?.我的) : data.mineRows, q) : null),
    [data.mineRows, data.分组, 搜着, q],
  );

  /*
    按跟进状态分组、组可以折叠（2026-10-02，学 MonoCode 的会话列表）：50 位挤成一列时，
    「哪些人在谈、哪些人睡着了」得一位位看标签才分得出；分了组，组头带人数，不想看的那组一收。
    只在没搜、没筛的时候分组——搜和筛本身就是在挑人，再分组是叠床架屋。折叠记在这台电脑上。
  */
  const [收起的, set收起的] = useLocalPref<string[]>("roster.collapsed", []);
  /*
    页签（照毛玻璃原型）：全部 / 我的 / 本周要跟。「我的」只在名单里真有别人的客户时才出现——
    桌面端就你一个人，「全部」和「我的」是同一张单子，摆两个一样的页签是让人找不同。
    「本周要跟」= 计划排在七天之内的，已经过期没做的也算（那更该跟）。
  */
  const [页签, set页签] = useState<"全部" | "我的" | "本周">(默认页签);
  const 有别人的 = data.rows.some((r) => r.mine === false);
  const 七天后 = dayjs().add(7, "day").endOf("day");
  const 当前页签 = 页签 === "我的" && !有别人的 ? "全部" : 页签;
  // 「本周要跟」：点开「本周」页签时才拉服务端另取的那份（最多 200 位 + 总数）；候选 = 全部 + 我的 + 它，按 id 去重（审查必改 2、3）
  const { 周, 状态: 周状态, 重试: 重拉本周 } = useWeekFetch<CustomerRosterData["rows"][number]>(当前页签 === "本周" && Boolean(data.weekEnabled), data);
  const 本周候选 = useMemo(() => 合并本周候选(rows, 我的rows, 周 ? 搜名单(周.weekRows, q) : null), [rows, 我的rows, 周, q]);
  const 页签里 = useMemo(
    () =>
      当前页签 === "我的" && 我的rows
        ? 我的rows
        : (当前页签 === "本周" ? 本周候选 : rows).filter((r) =>
            当前页签 === "我的" ? r.mine !== false : 当前页签 === "本周" ? Boolean(r.nextPlanAt && dayjs(r.nextPlanAt).isBefore(七天后)) : true,
          ),
    // 七天后 每次渲染都新算，按天变就够了，不进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, 我的rows, 本周候选, 当前页签],
  );
  /* 设计语言 D2 · M2-a / 规范 M2-7：「这里只有最近 50 位…」只在「全部」「我的」写（我的那句是 11-18 第 12 题对齐的数）；
     「本周要跟」是在这 50 位里再筛，写「本周要跟就这 N 位」。名单没摆全（客户多于 50 位）时如实说是「最近 50 位里」的 */
  const 本周句 =
    当前页签 === "本周" && !q.trim() && !(data.weekEnabled && 周状态 !== "好了") // 没拉到之前不下「就这 N 位」的结论
      ? 本周说明({ 条数: 页签里.length, 周总数: 周?.weekTotal, 周条数: 周?.weekRows.length, 总数: data.total, 全部条数: data.rows.length, 有周数据: 周状态 === "好了" })
      : null;
  const 底句 = 当前页签 === "本周" ? null : 名单底句({ 页签: 当前页签, 默认页签, 全部总数: data.total, 全部条数: data.rows.length, 我负责总数: data.mineTotal, 我的条数: data.mineRows?.length, 默认参与: data.默认参与 });
  const 分组 = !q.trim();
  // 分组规则在 lib/biz-core/roster-groups.ts：预设外的单独成组、空串归「未填写」，一个人都不能消失（2026-10-04 L-072）
  const 按客户状态 = data.客户状态 ?? null;
  const 组们 = useMemo((): { s: string; rows: CustomerRosterData["rows"]; n?: number }[] => {
    if (data.分组 && 当前页签 !== "本周") return data.分组[当前页签];
    if (data.分组) return 跟进组们.flatMap((s) => {
      const xs = 页签里.filter((r) => r.组 === s);
      return xs.length ? [{ s, rows: xs, n: Math.max(xs.length, 周?.周组数?.[s] ?? 0) }] : [];
    });
    return 按客户状态 ? 客户状态分组(页签里, 按客户状态.顺序) : 名单分组(页签里);
  }, [data.分组, 当前页签, 页签里, 按客户状态, 周]);
  /** 行上标签、组头说的那个状态：企业版是客户状态，别的版本是跟进状态（按业务叫法） */
  const 状态名 = (s: string) => (按客户状态 ? s : statusLabel(b, s));
  const 状态色 = (s: string) =>
    按客户状态 ? (按客户状态.颜色[s] ?? (s === 未填写组 ? "default" : 客户状态色({ name: s }))) : (FOLLOW_STATUS_COLOR[s] ?? "default");
  const 切组 = (s: string) => set收起的(收起的.includes(s) ? 收起的.filter((x) => x !== s) : [...收起的, s]);


  /**
   * ⌘K：光标进搜索框（窄屏时先把抽屉打开）。记录页上「换一个人」是最常用的动作，值得一个快捷键。
   * 键本身由 CommandBar 听，这里只登记「⌘K 在这一页是什么意思」（lib/roster.ts 的 登记换一位，审查 M8）
   */
  useEffect(
    () =>
      登记换一位(() => {
        if (抽屉里) return 开名单();
        搜索框.current?.focus();
        搜索框.current?.select();
      }),
    [抽屉里],
  );

  // 抽屉一打开就把光标放进搜索框——打开它就是为了找人。手机底部抽屉不抢：一聚焦键盘弹起来，半张名单被盖住
  useEffect(() => {
    if (抽屉开着 && !手机) setTimeout(() => 搜索框.current?.focus(), 80);
  }, [抽屉开着, 手机]);

  /**
   * 一行三层（照毛玻璃原型）：从哪儿来 · 时间 / 名字 / 最近一句 · 圆点。
   * 圆点只有三种：橙 = 计划到期了（今天或更早），灰 = 一个月没动静，绿 = 正常。
   * 按状态分组时状态已经写在组头上，行里不再挂标签；搜索时没有组头、按跟进组分时组头不是状态（12-25 总控定），标签补回来。
   */
  const 今天末 = dayjs().endOf("day");
  const 点 = (r: CustomerRosterData["rows"][number]) =>
    r.nextPlanAt && dayjs(r.nextPlanAt).isBefore(今天末)
      ? { cls: "due", 说: "跟进到期了" }
      : !r.lastFollowAt || dayjs().diff(dayjs(r.lastFollowAt), "day") >= 30
        ? { cls: "cold", 说: "一个月没跟进了" }
        : { cls: "ok", 说: "最近跟进过" };
  const 行状态 = (r: CustomerRosterData["rows"][number]) => (按客户状态 ? r.custStatus : r.followStatus)?.trim() || 未填写组;
  const 一行 = (r: CustomerRosterData["rows"][number], 带状态: boolean) => {
    const d = 点(r);
    return (
      <RowLink
        key={r.id}
        href={`/customers/${r.id}`}
        className={`roster-row${activeId === r.id ? " on" : ""}`}
        onClick={() => 抽屉开着 && 关名单()}
      >
        <span className="roster-av" style={{ background: avatarColor(r.name), color: AVATAR_TEXT }}>
          {initial(r.name)}
        </span>
        <span className="roster-m">
          {/* 设计语言 D2 · M2-a：没有来源（也不挂状态标签）时第一行是空的，时间并到名字那一行，不留一条空行 */}
          {带状态 || r.source ? (
            <>
              <span className="roster-l0">
                <span className="roster-src" title={r.source ?? undefined}>
                  {带状态 && (
                    <Tag color={状态色(行状态(r))} style={{ margin: "0 6px 0 0", fontSize: 12, lineHeight: "var(--lh)", padding: "0 5px" }}>
                      {状态名(行状态(r))}
                    </Tag>
                  )}
                  {r.source ?? ""}
                </span>
                <span className="roster-t">{r.lastFollowAt ? smartTime(r.lastFollowAt) : ""}</span>
              </span>
              <span className="roster-n"><LevelLetter level={r.level} />{r.name}</span>
            </>
          ) : (
            <span className="roster-l1">
              <span className="roster-n"><LevelLetter level={r.level} />{r.name}</span>
              <span className="roster-t">{r.lastFollowAt ? smartTime(r.lastFollowAt) : ""}</span>
            </span>
          )}
          <span className="roster-l2">
            {/* 名字一行、放不下省略号，悬停看全（11-04）；最近一句是辅助，最多两行 */}
            <span className="roster-note" title={r.lastNote ?? undefined}>{r.lastNote ?? `还没跟进 · ${r.ownerName}`}</span>
            <span className={`roster-dot ${d.cls}`} title={d.说} aria-label={d.说} />
          </span>
        </span>
      </RowLink>
    );
  };

  const 页头 = (
    <div className="pane-h">
      <span className="pane-t">
        {b.customer}
        <span className="pane-n">{data.total}</span>
      </span>
      <Link href="/customers" className="pane-ib" aria-label={`${b.customer}表格`} title="表格视图">
        <TableOutlined />
      </Link>
      {底部抽屉 ? (
        <button type="button" className="pane-ib sheet-x" aria-label={`关闭${b.customer}名单`} onClick={关名单}>
          <CloseOutlined />
        </button>
      ) : (
        <PaneToggle 栏="roster" 位置="中栏" />
      )}
    </div>
  );
  const 内容 = (
    <>
      {底部抽屉 ? (
        /* 把手 + 页头这一截往下拉 60px 以上松手就关（名单本身照常上下滑，不抢它的手势） */
        <div
          className="sheet-top"
          onTouchStart={(e) => (拉.current = e.touches[0]?.clientY ?? null)}
          onTouchEnd={(e) => {
            const 起 = 拉.current;
            拉.current = null;
            const 落 = e.changedTouches[0]?.clientY;
            if (起 != null && 落 != null && 落 - 起 > 60) 关名单();
          }}
        >
          <div className="sheet-grab" aria-hidden="true" />
          {页头}
        </div>
      ) : (
        页头
      )}
      <div className="roster-tabs">
        <SegTabs ariaLabel={`${b.customer}名单`} value={当前页签} onChange={set页签} options={(有别人的 ? (["全部", "我的", "本周"] as const) : (["全部", "本周"] as const)).map((t) => ({ value: t, label: t === "本周" ? "本周要跟" : t }))} />
      </div>
      <div className="pane-search">
        <SearchOutlined style={{ color: "var(--text-muted)" }} />
        <input
          ref={搜索框}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜姓名、最近一句"
          aria-label={`搜索${b.customer}`}
          onKeyDown={(e) => {
            // 回车：搜出来的第一位直接进（11-03 C1-2）；名单里一位都没有的，去全量表格里搜（lib/cmdk.ts）
            if (!真回车(e)) return;
            const 去 = 名单回车去处(q, 页签里, rows.length, "/customers");
            if (!去) return;
            e.preventDefault();
            if (抽屉开着) 关名单();
            去页.push(去);
          }}
        />
        <kbd className="pane-kbd"><Shortcut>⌘K</Shortcut></kbd>
      </div>
      {/* 原来这里有一排状态筛选（全部 / 待跟进 / 跟进中…）。分组以后它和组头说的是同一件事，
          想只看一种就把别的组收起来——同一个功能摆两套入口是在让人选一个不存在的区别（2026-10-02） */}
      {/* dt.roster：换页签时整片名单淡出淡入（key 换了重挂一次，动画只用令牌；减弱动效时不动） */}
      <div className="pane-rows roster-swap" key={当前页签} data-tab={当前页签}>
        {页签里.length === 0 && (
          <div className="pane-empty">
            {q
              ? `${data.分组 ? "名单上摆着的" : "这 50 位"}里没有，回车去全量里搜`
              : 当前页签 === "本周"
                ? 本周空态文案(Boolean(data.weekEnabled), 周状态) === null
                  ? "这一周没有排好的跟进"
                  : 周状态 === "失败"
                    ? <button type="button" className="pane-retry" onClick={重拉本周}>{本周空态文案(true, 周状态)}</button>
                    : 本周空态文案(true, 周状态)
                : 当前页签 === "我的"
                  ? `名下还没有${b.customer}`
                  : /* 一条都没有 ≠ 搜完没有。空库时说「没搜到」是句错话 */
                    `还没有${b.customer}`}
          </div>
        )}
        {/* 首页「重点项目」「暂未跟进」两张卡数的是项目，和这里名字相近：写明这里数的是客户 */}
        {分组 && data.分组 && 组们.length > 0 && <div className="pane-more">各组按客户数</div>}
        {分组
          ? 组们.map((g) => {
              const 开 = !收起的.includes(g.s);
              return (
                <div key={g.s} className="roster-group">
                  <button type="button" className="roster-sec" aria-expanded={开} onClick={() => 切组(g.s)}>
                    <span className="roster-car" aria-hidden="true"><DownOutlined aria-hidden /></span>
                    {data.分组 ? g.s : 状态名(g.s)}
                    <span className="roster-cnt">{g.n ?? g.rows.length}</span>
                  </button>
                  {开 && g.rows.map((r) => 一行(r, !!data.分组))}
                  {/* 组头是全量数，名单上只摆了一部分时说清（本周那份底下另有一句） */}
                  {开 && 当前页签 !== "本周" && (g.n ?? 0) > g.rows.length && (
                    <div className="pane-more">另有 {g.n! - g.rows.length} 位没摆出来</div>
                  )}
                </div>
              );
            })
          : 页签里.map((r) => 一行(r, true))}
        {/* 底下那句：数 = 点过去表格里的数（lib/enterprise/customer-scope.ts 名单底句；销售落在「我负责的」） */}
        {本周句 && <div className="pane-more">{本周句}</div>}
        {底句 && (
          <Link href={底句.href} className="pane-more">
            {data.分组 ? "这里没摆全" : `这里只有最近 ${底句.条} 位`}，{底句.名} {底句.总} 位在表格里 <RightOutlined aria-hidden />
          </Link>
        )}
      </div>
    </>
  );

  if (底部抽屉) {
    return (
      <Drawer
        placement="bottom"
        open={抽屉开着}
        onClose={关名单}
        closable={false}
        styles={{ wrapper: { height: "min(85dvh, 720px)" }, body: { padding: 0, display: "flex", flexDirection: "column" } }}
        rootClassName="pane-drawer pane-sheet"
      >
        {内容}
      </Drawer>
    );
  }

  if (抽屉里) {
    return (
      <Drawer
        placement="left"
        open={抽屉开着}
        onClose={关名单}
        closable={false}
        /* antd 6 里 Drawer 的 width 废了，宽度改在 wrapper 上给 */
        styles={{ wrapper: { width: 300 }, body: { padding: 0, display: "flex", flexDirection: "column" } }}
        rootClassName="pane-drawer"
      >
        {内容}
      </Drawer>
    );
  }

  return (
    <aside className="pane pane-roster pane-roster-cust">
      {内容}
      <RosterResizer />
    </aside>
  );
}

/* 名单还在路上时中栏摆的骨架挪到 components/RosterSkeleton.tsx（审查补：骨架被壳里的 SlotSkeleton 带进每页首屏包，不能连着名单的 Drawer、dayjs 一起带） */

/** 服务端没有 layout 阶段，退回 useEffect（只为不报警告；宽度首帧前已由 外观预设脚本 挂好） */
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * 名单右边缘的拖条（11-12 用户「这一栏要可调节宽度」）：悬停出一道细高亮线、光标 col-resize；
 * 拖动实时改 <html> 上的 --roster-cust-w，松手存 localStorage；双击回默认；
 * 键盘：聚焦后左右键每次 16px、Home / End 到最窄 / 最宽。最宽随窗口收紧（lib/roster-width.ts 名单可到）。
 * 用 pointer capture：拖出名单、拖过卡片 / iframe 也收得到松手；拖的时候整页不选字。名单收成抽屉时不摆它
 */
function RosterResizer() {
  const [宽, set宽] = useState(名单默认宽);
  const [上限, set上限] = useState(420);
  const 拖 = useRef<{ x: number; w: number; id: number } | null>(null);
  const 挂 = (w: number) => document.documentElement.style.setProperty(名单宽变量, `${w}px`);
  // 右边 AI 面板开着时正文少了 DOCK_W：上限一起扣掉（CSS .shell-dock-open 下的 max-width 同样收紧）
  const 面板开着 = useContext(DockOpenContext);
  const 量上限 = () => 名单可到(window.innerWidth - (面板开着 ? DOCK_W : 0), document.querySelector(".rail")?.getBoundingClientRect().width ?? 0);
  // 拖到一半名单被卸掉（切页、收成抽屉）：别把整页的 col-resize 光标、禁选字留在 <html> 上
  useEffect(() => () => document.documentElement.classList.remove("roster-resizing"), []);
  useIsoLayoutEffect(() => {
    const 量 = () => {
      const 顶 = 量上限();
      set上限(顶);
      const w = 夹名单宽(读名单宽(), 顶);
      set宽(w);
      挂(w);
    };
    量();
    window.addEventListener("resize", 量);
    return () => window.removeEventListener("resize", 量);
    // 量上限 读的是这一轮的 面板开着；面板开合时重量一次
  }, [面板开着]);
  const 定 = (w: number, 存 = true) => {
    const v = 夹名单宽(w, 上限);
    set宽(v);
    挂(v);
    if (存) 存名单宽(v);
  };
  const 按下 = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    拖.current = { x: e.clientX, w: 宽, id: e.pointerId };
    document.documentElement.classList.add("roster-resizing");
  };
  const 移 = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = 拖.current;
    if (!d || d.id !== e.pointerId) return;
    定(d.w + e.clientX - d.x, false);
  };
  const 松 = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = 拖.current;
    if (!d || d.id !== e.pointerId) return;
    拖.current = null;
    document.documentElement.classList.remove("roster-resizing");
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    定(d.w + e.clientX - d.x);
  };
  const 键 = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const 到 = e.key === "ArrowLeft" ? 宽 - 16 : e.key === "ArrowRight" ? 宽 + 16 : e.key === "Home" ? 名单最窄 : e.key === "End" ? 上限 : null;
    if (到 == null) return;
    e.preventDefault();
    定(到);
  };
  return (
    <div
      className="pane-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="调整客户名单宽度"
      title="拖动调整宽度，双击恢复默认"
      aria-valuenow={宽}
      aria-valuemin={名单最窄}
      aria-valuemax={上限}
      tabIndex={0}
      onPointerDown={按下}
      onPointerMove={移}
      onPointerUp={松}
      onPointerCancel={松}
      onDoubleClick={() => 定(名单默认宽)}
      onKeyDown={键}
    />
  );
}
