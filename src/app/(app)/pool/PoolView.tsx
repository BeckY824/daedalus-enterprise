"use client";

/**
 * 企业版统一公海（2026-10-29，P7）：客户公海 + 项目公海一张表。
 * 上面一排（10-31 晚定：入池方式、排序、搜索和属性放同一行）：公海属性（全部 / 线索池 / 商机池 / 订单池 / 客户池，带数，全部 = 四者之和，11-11；
 * 属性块自己不折行，窄了横向滚）、入池方式下拉（带数和一行说明，M-公海-09 原「入池原因」改名）、排序、搜索；整排太窄才把后面几个挤到下一行
 * 表里「入池原因」一列 = 退回时选的原因（M-公海-09）；「当前进程」一列 = 阶段-节点（如 线索-潜客培育），有结局再带结局（U-公海-04，11-01 改）
 * 条件都在地址栏（useUrlFilters），服务端筛排分页；规矩见 lib/enterprise/unified-pool.ts
 * 客户池一位客户一行（11-11）：名下不止一个项目在项目公海的，行上写最近那个的进程 +「共 N 个项目」，点行或「展开」逐个看、逐个领 / 分；
 * 勾这一行 = 勾下面能动的那几个项目（领取：能领的；分配：本业务线的），动不了的在提示条「看原因」里说
 *
 * 10-30 交互改版：领取、分配都带 6 秒撤销（规则 B）；老板、主管行内「⋯」和批量里有「分配给同事」（11-15 P-界面-43 写全、走选人框），业务员没有；
 * 领取灰着时原因写在按钮下面（规则 A）；持有上限开着时页头写「我手上 N / 上限 M」；批量有没领到的，提示条能展开看每一条为什么
 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { 分页总数文案, 行名, 叫 } from "./pool-footer";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Checkbox, Dropdown, Grid, Segmented, Select, Space, Tag } from "antd";
import type { MenuProps } from "antd";
import { WhyOff } from "@/components/SchemeC";
import { MoreOutlined, RightOutlined, ArrowLeftOutlined, CheckOutlined } from "@/components/icons";
import DataList, { type 列 } from "@/components/DataList";
import { useConsequence } from "@/components/ConsequenceDialog"; import { 问去掉再分 } from "@/lib/enterprise/cooldown-blocked-words"; import { useReasonGate, 手写设定 } from "@/components/ReasonWriteGate";
import { useBatchReady } from "./use-batch-ready";
import InlineConfirm from "@/components/InlineConfirm";
import SaveButton from "@/components/SaveButton";
import Skeleton from "@/components/Skeleton";
import { useMotionTheme } from "@/components/MotionTheme";
import { showUndo } from "@/components/UndoBar";
import type { 做的结果 } from "@/lib/confirm-result";
import PoolAssignPicker from "./PoolAssignPicker";
import PoolResultNote, { type 没到 } from "./PoolResultNote";
import ListSearch from "@/components/ListSearch";
import ResetFilters from "@/components/ResetFilters";
import CreatedRangeFilter from "@/components/CreatedRangeFilter";
import FollowRangeFilter from "@/components/FollowRangeFilter";
import { 不含已隐藏句 } from "@/lib/enterprise/history-hide-text";
import { 跟进档们, 跟进档叫法, 是跟进档 } from "@/lib/enterprise/pool-follow-filter";
import { useCustomFilters } from "@/components/CustomFilters";
import { PageHead, RowLink } from "@/components/ui";
import { fmtDateTime, smartTime, 成员选项, type 可选成员 } from "@/lib/utils";
import { useUrlFilters } from "@/lib/url-filters"; import { useListKeep } from "@/lib/list-keep";
import BatchFilterTag from "@/components/BatchFilterTag";
import { 带走说法, 转走项目说法, type 转走项目预览 } from "@/lib/carry-over";
import { 同事项目列表, 转走项目列表 } from "../customers/useCarryConfirm";
import { 公海规则, 原负责人不能领回提示, 项目不能单独领提示, 无效客户不能领短话, 并入无效说明 } from "@/lib/enterprise/pool-rules";
import { 导入未沟通小标, 公海属性们, 快捷们, 默认排序, 没原因, 入池类叫法, type 公海行, type 公海属性, type 快捷 } from "@/lib/enterprise/unified-pool";
import { 领取, 分配公海, 撤销公海, type 公海结果 } from "../customers/pool-actions";
import { 确认条行们 } from "@/lib/enterprise/pool-ask-rows";
import { 需附件的无效原因 } from "@/lib/enterprise/invalid-attach-texts";
import { 标无效客户, 恢复有效客户, 分配公海项目, 撤销公海项目, type 整包撤销 } from "./actions";
import FilterSelect from "@/components/FilterSelect"; const 没展开: string[] = [];
import FilterChip from "@/components/kit/FilterChip";
import PoolRatingChip, { 认领评级筛选项 } from "@/components/PoolRatingChip";
import { 快捷说明, 公海回收站, 快捷叫法 } from "./pool-words";

type Props = {
  /** 1212A-70c：服务端动作，分配框打开时取这批对象同线能接的人（page 传下来；没给 = 不筛） */
  取同线可选人?: (范围: { 客户?: string[]; 项目?: string[]; 公海?: boolean }) => Promise<{ 可选: string[] | null; 话: string | null; 放回过?: Record<string, string> }>;
  行: 公海行[];
  /** 总数、各池 / 入池方式的数：先出行（1214A-06）时不给，随 计数 到；没到时只留空格、不写 0 */
  总数?: number;
  /** 总数里几位客户（客户行）、几个项目（线索公海项目行）：页脚写清单位（审核 11-18 统计 P2-2）；没给照旧「共 N 条」 */
  分项?: { 客户: number; 项目: number };
  当前页: number;
  pageSize: number;
  快捷数?: Record<快捷, number>;
  属性数?: Record<公海属性 | "全部", number>;
  /** 后到的数（lib/enterprise/unified-pool-db.ts 读公海页先出行）：null = 没取到；换了新的 Promise 且 计数键 没变（保存后刷新）时旧数留着，到了再换 */
  计数?: Promise<公海计数 | null>;
  /** 两把键（page.tsx 按筛选算）：池键 = 只看关键词 / 来源 / 号码不全 / 小标 / 显示历史 / 跟进 / 名单（四个池的数、被隐藏数）；总键 = 池键再加池、入池方式（总数、入池方式的数、本线 / 别线数）。排序两份都不进。键没变就留旧数（换池、换排序不闪） */
  计数键?: { 池: string; 总: string };
  /** 先出行时服务端已查好「库里有没有历史隐藏标记」：有就先摆「显示历史导入」勾选框，只空后面那句数（不让勾选框等数到了才冒出来） */
  有历史隐藏?: boolean;
  /** 公海按业务线开着且限线（先出行时本线 / 别线数后到，这一行的位置先留好） */
  有分线?: boolean;
  截断: boolean;
  库里有: boolean;
  别线有?: boolean; // 限线用户本线没有行、公海里只剩别线的：空态写「本业务线公海里没有」
  /** 默认隐藏了几位历史导入的客户（E-679）：只有公海页平常的样子（客户行在库里分页那条路）才给，没给 = 渠道名单，不摆开关；开了「显示历史导入」时是 0（带关键词也照藏，E-829） */
  隐藏历史数?: number;
  /**
   * projChannel / phase：渠道名单（渠道页「另 M 条在公海」点进来）；不进筛选栏，页头挂一枚能关掉的标签。
   * createdFrom / createdTo：项目创建时间（「更多筛选」里的「创建时间」，渠道看板 TOP5 点进来也带）；筛了按项目一条一行
   */
  filters: { keyword: string; attr: string; quick: string; sort: string; channelId: string; projChannel: string; phase: string; createdFrom: string; createdTo: string;
    /** 号码不全（三态 T10）：=1 只看三态自动收回时打了「号码不全」的客户；三态关着服务端不认、页面不摆 */
    phoneIncomplete?: string;
    /** 导入后未沟通即放回小标（E-604 三）：=1 只看带小标的；没有看小标的权限服务端不认、页面不摆 */
    poolTag?: string;
    /** 显示历史导入（E-679，地址栏 hist=1）：默认不显示服务方批量结束的历史导入客户；翻页、换池都带着 */
    hist?: string;
    /** 最后一条跟进时间（E-679 阶段 3）：follow 快选档，followFrom / followTo 自定义起止日（北京日）；两种写法互不叠加 */
    follow?: string; followFrom?: string; followTo?: string;
    /** 导入批次（11-19，lib/project/import-batch.ts）：数据页点进来带的；不进筛选栏，页头挂一枚能关掉的标签 */
    batch?: string;
    /**
     * open=1 只看没结局的、onlyNew=1 按创建时间筛时排掉补建（filters.ts 读公海页筛）：不进筛选栏；open 单独带着也算在筛（重置键亮），
     * 都要留在 filters 里——翻页、换池、改筛选都按它重拼地址，不留就丢了，名单条数和点进来的卡对不上
     */
    open?: string; onlyNew?: string;
    /** ss=1：数据页点进来、启用了数据核算起始时间时带（filters.ts），随翻页回传 */
    ss?: string;
    /** 认领评级 A / B / C（T-1176） */
    grade?: string };
  /** 自定义筛选「客户来源」的候选 */
  渠道筛选项: { value: string; label: string }[];
  /** 老板、主管 */
  能标无效: boolean;
  /** 只有老板 */
  能恢复: boolean;
  /** 老板、主管：行内和批量里有「分配给同事」 */
  能分配: boolean;
  /** 不是我这条业务线的行（「c:客户 id」/「p:项目 id」，P-公海-07）：不摆分配、标无效、恢复；批量里混了服务端整批拦 */
  别线ids?: string[];
  /** 公海按业务线开着且限线时才有（1212A-64）：本线几位、别线几位（只显示名称）；没给 = 不分 */
  本线数?: number;
  别线数?: number;
  /** 分配给谁（能分配时才有） */
  users: 可选成员[];
  /** 选人框用（P-界面-43）：每位候选的部门（空 = 没分部门）、当前持有 / 上限（上限没开或不限 = null） */
  候选信息?: Record<string, { 组: string; 组序?: number; 持有: number | null; 上限: number | null }>;
  /** 标无效时选的原因（P-界面-42，字典「无效原因」启用项）；空 = 不问 */
  无效原因选项?: string[];
  /** 持有上限开着、我不是不限：手上几个（同 超上限 的口径） / 上限几个；没开为 null */
  持有: { 有: number; 上限: number } | null;
  /** 只读管理员（11-03 B2-1）：不摆领取、不给勾选；行末没别的操作时操作列整列不出 */
  只读?: boolean;
  /** 客户三态开着（P-界面-19 ⑦，构想页 C14）：客户名后「号码不全」小红标签、「号码不全」筛选、领取 / 分配前一句提示（不拦）。关着都不出 */
  三态开?: boolean;
  /** 认领评级开着、且不是按项目一条一行的名单（T-1176）：摆评级筛选，客户列头可按评级排 */
  评级可筛?: boolean;
  /** 「号码不全」上的数 = 在现在这些筛选上再点它会列出几行（三态开着才给，lib/enterprise/unified-pool-db.ts 读公海页） */
  号码不全数?: number | null;
  /** 能看「导入后未沟通即放回」小标和筛选（销售管理、总管理、系统管理员，E-604 三）；销售没有，行上不带这一格、筛选不摆 */
  能看小标?: boolean;
  /** E-990：系统管理员 / 条线总管理（本线）才有的「退回记录」轻链接，直达审批页的退回记录段 */
  能看退回记录?: boolean;
  /**
   * 领客户前数「会一起转走的项目」（customers/actions 转走项目预览of，页面当参数递进来）：行内点「领取」时原地确认里列出来，
   * 和客户详情页领取前那个框同一份数（P-转-07 / M-公海-05）。不给 = 不列（老调用方、界面测试）
   */
  转走预览?: (ids: string[]) => Promise<转走项目预览>;
};

/**
 * 页脚计数（UI-1208g 三.4）：只有客户行「共 N 位客户」；混着项目行「共 N 行（客户 X 位、项目 Y 个）」。数字都千分位，没有多余的中点或冒号
 * （原来是「N 位客户」「N 行：客户 X 位、项目 Y 个」，缺「共」，数字不分位）
 */
type 公海计数 = {
  总数: number;
  分项: { 客户: number; 项目: number };
  快捷数: Record<快捷, number>;
  属性数: Record<公海属性 | "全部", number>;
  隐藏历史数: number;
  号码不全数?: number;
  本线数?: number;
  别线数?: number;
};
type 一组 = { 态: "等" | "到" | "败"; 值?: 公海计数 };
type 计数态 = { 池: 一组; 总: 一组 };
type 到的类型 = { p: Promise<公海计数 | null>; 键?: { 池: string; 总: string }; 态: "到" | "败"; 值?: 公海计数 };
/**
 * 后到的数：到之前「等」（页面留固定宽空格）、取失败「败」（写「没取到」）；没给 计数 = 数在 props 里，不走这里。
 * 换了新 Promise 时按两把键各自判：键没变（保存后刷新、换排序、翻页）旧数留着，到了再换；键变了才回到「等」。
 * 池组 = 四个池的数、被隐藏数；总组 = 总数、入池方式的数、号码不全、本线 / 别线（见 Props.计数键）
 */
function useLateCounts(p: Promise<公海计数 | null> | undefined, 键: { 池: string; 总: string } | undefined): 计数态 {
  const [到的, set到的] = useState<到的类型 | null>(null);
  const 池键 = 键?.池, 总键 = 键?.总;
  useEffect(() => {
    if (!p) return;
    let 还在 = true;
    const 键们 = 池键 === undefined || 总键 === undefined ? undefined : { 池: 池键, 总: 总键 };
    p.then((v) => 还在 && set到的(v ? { p, 键: 键们, 态: "到", 值: v } : { p, 键: 键们, 态: "败" }), () => 还在 && set到的({ p, 键: 键们, 态: "败" }));
    return () => {
      还在 = false;
    };
  }, [p, 池键, 总键]);
  if (!p) return { 池: { 态: "到" }, 总: { 态: "到" } };
  const 判 = (组: "池" | "总"): 一组 => {
    if (到的?.p === p) return { 态: 到的.态, 值: 到的.值 };
    const 现 = 组 === "池" ? 池键 : 总键;
    return 到的 && 到的.值 && 现 !== undefined && 到的.键?.[组] === 现 ? { 态: "到", 值: 到的.值 } : { 态: "等" };
  };
  return { 池: 判("池"), 总: 判("总") };
}
const 空快捷数 = {} as Record<快捷, number>;
const 空属性数 = {} as Record<公海属性 | "全部", number>;

/** 「号码不全」标签的悬停说明（M-公海-51：同手动退回公海那把尺） */
const 号码不全说明 = "到期自动收回时查过联系方式：一个号码都没有，或者有号码但不对。可以照常领取，领到后记得补全";

/** 项目行操作列里的短说法（整句「项目不能单独领提示」在悬停里） */
const 项目不能单独领短说 = "要连客户一起领";

/** 客户池并成一行的里面有别线的项目：勾这一行分配时先不带它们（服务端混了别线的整批拦，P-公海-07） */
const 别线不分 = "不是你这条业务线的项目，分不了";

const 无效原因 = 无效客户不能领短话;
/** 回收站里没有恢复权限的人看到的一句（口径 P-删-02：能恢复的是系统管理员和回收站副手） */
const 回收站只读提示 = "以下客户已标为无效，不能直接领取；需要重新跟进请联系系统管理员或回收站副手恢复";

/** 领取 / 分配做完的结果：调用方决定写在哪（行下、批量条里、表格上方），不弹顶部提示 */
type 动手结果 =
  | { ok: false; error: string; 没领到: 没到[]; 挡住?: string[] }
  | { ok: true; 文案: string; 没领到: 没到[]; 撤销: () => Promise<做的结果>; 到行: string[]; 字: React.ReactNode; 限时?: boolean; 撤不了?: string };

export default 看别人时收(function PoolView({ 取同线可选人, 行, 总数: 总数0, 分项: 分项0, 当前页, pageSize, 快捷数: 快捷数0, 属性数: 属性数0, 截断, 库里有, 评级可筛, 别线有 = false, 隐藏历史数: 隐藏历史数0, 计数, 计数键, 有历史隐藏, 有分线, filters, 渠道筛选项, 能标无效, 能恢复, 能分配, 别线ids = [], 本线数: 本线数0, 别线数: 别线数0, users, 候选信息 = {}, 无效原因选项 = [], 转走预览, 持有, 只读 = false, 三态开 = false, 号码不全数: 号码不全数0 = null, 能看小标 = false, 能看退回记录 = false }: Props) {
  const 晚 = useLateCounts(计数, 计数键);
  // 池组：四个池的数、被隐藏数；总组：总数、入池方式的数、号码不全、本线 / 别线（两组各自等 / 到 / 败，键没变的留旧数）
  const 总等 = 晚.总.态 === "等", 总败 = 晚.总.态 === "败";
  const 池包 = 晚.池.值, 总包 = 晚.总.值;
  const 总数 = 总包?.总数 ?? 总数0 ?? 0;
  const 分项 = 总包?.分项 ?? 分项0;
  const 快捷数 = 总包?.快捷数 ?? 快捷数0 ?? 空快捷数;
  const 属性数 = 池包?.属性数 ?? 属性数0 ?? 空属性数;
  const 隐藏历史数 = 计数 ? 池包?.隐藏历史数 : 隐藏历史数0;
  const 本线数 = 总包 ? 总包.本线数 : 本线数0;
  const 别线数 = 总包 ? 总包.别线数 : 别线数0;
  const 号码不全数 = 总包 ? (总包.号码不全数 ?? null) : 号码不全数0;
  const 分线 = 有分线 ?? 别线数 !== undefined;
  const 别线 = new Set(别线ids);
  const router = useRouter();
  /*
    设计语言 G-A：页头计数和持有胶囊、池子行 + 筛选行两行、回收站开关挪到池子行右端、
    390 池子改下拉、属性列灰标签 / 选了池整列不摆、同客户名、1024 列取舍、领取确认挪到行下、批量条同客户列表
  */
  const 屏 = Grid.useBreakpoint();
  /** 手机宽（< 768；服务端那一版还不知道多宽，照电脑画）：池子分段改下拉（D34） */
  const 手机 = 屏.md === false;
  /** 1024 这一档（< 1200）：不摆「当前进程」、两列时间并成一列，「入池原因」留着（G-新4） */
  const 窄 = 屏.xl === false;
  /**
   * 1440 起（UI-1208g 一）：容器够宽，各列给到放得下全文的宽（表头、公海属性、有无电话、当前进程、入池原因胶囊）；
   * 1200–1439 仍是原来那组（Windows 纵向滚动条占 17 也不横滚，ent-design-ga-layout 守着）。服务端那一版按 false 画，水合后再放宽
   */
  const 宽档 = useSyncExternalStore(
    (通知) => { const m = window.matchMedia("(min-width: 1440px)"); m.addEventListener("change", 通知); return () => m.removeEventListener("change", 通知); },
    () => window.matchMedia("(min-width: 1440px)").matches,
    () => false,
  );
  const 数 = (n: number) => n.toLocaleString("zh-CN");
  /** 后到的数那一小格：没到留固定宽的空格（不写 0、不撑版面），取失败写「没取到」；到了照常千分位 */
  const 数格 = (组: "池" | "总", n: number | undefined) => {
    const 态 = 晚[组].态;
    // 到了的数和占位用同一个最小宽（pool-page.css），数到了不推动旁边的字；数在 props 里（没给 计数）照旧直接写
    return 态 === "等" ? <span className="pool-n-wait" aria-hidden="true" /> : 态 === "败" ? <span className="pool-n-fail">没取到</span> : 计数 ? <span className="pool-n-num">{数(n ?? 0)}</span> : 数(n ?? 0);
  };
  const 数串 = (组: "池" | "总", n: number | undefined) => (晚[组].态 !== "到" || n === undefined ? "" : ` ${n}`);
  const { f, setF, apply, 翻页, reset, pending } = useUrlFilters("/pool", filters, pageSize, undefined, "pool");
  const 在筛 = !!(f.keyword || f.attr || f.quick || f.sort || f.channelId || f.projChannel || f.createdFrom || f.createdTo || f.batch || (三态开 && f.phoneIncomplete) || (能看小标 && f.poolTag) || f.follow || f.followFrom || f.followTo || f.open || f.grade);
  /** 关掉名单类的标签 / 清掉创建时间：名单的条件都没了，open / onlyNew 一起去掉（它们只对名单起作用，留着会跟到下次筛的名单上） */
  const 改名单 = (改: Partial<typeof f>) => {
    const 后 = { ...f, ...改 };
    apply(后.projChannel || 后.createdFrom || 后.createdTo || 后.batch ? 改 : { ...改, open: "", onlyNew: "", ss: "" });
  };
  // 渠道名单：说清现在只看哪个渠道、哪个阶段的公海项目（一条一行，条数 = 渠道页的「另 M 条在公海」），能关掉
  const 名单渠道 = filters.projChannel?.includes(",") ? `${filters.projChannel.split(",").length} 个渠道` : filters.projChannel ? (渠道筛选项.find((o) => o.value === filters.projChannel)?.label ?? "这个渠道") : "";
  const 名单标 = filters.projChannel ? (
    <FilterChip className="batch-filter-tag" title="从渠道页点进来的：这个渠道（项目没填来源的跟客户来源）在公海里的项目，一个一行" 清掉={() => 改名单({ projChannel: "", phase: "", ss: "" })} 清掉话="清掉渠道名单筛选">
      <span className="batch-filter-t">只看：渠道名单 {名单渠道}{filters.phase ? ` · ${filters.phase}` : ""}{filters.ss ? "（核算起始时间之后）" : ""}</span>
    </FilterChip>
  ) : undefined;
  // 导入批次（数据页「公海里还有 N 个」点进来）：说清只看 / 排掉了哪一批，能关掉；样子同项目列表那一枚
  const 批标 = filters.batch ? <BatchFilterTag batch={filters.batch} 清掉={() => 改名单({ batch: "" })} /> : undefined;
  // 只带 open=1（数据页没选批次时「公海里还有 N 个 ›」点进来）：公海里还没结局的项目一个一行，条数 = 那个 N；能关掉回到平常的公海
  const 进行中标 = filters.open && !(filters.projChannel || filters.createdFrom || filters.createdTo || filters.batch) ? (
    <FilterChip className="batch-filter-tag" title={filters.ss ? "从数据页点进来的：公海里还没结局、建档在「数据核算起始时间」之后的项目，一个一行" : "从数据页点进来的：公海里还没结局的项目，一个一行"} 清掉={() => 改名单({ ss: "" })} 清掉话="清掉进行中项目筛选">
      <span className="batch-filter-t">只看：公海里进行中的项目{filters.ss ? "（核算起始时间之后）" : ""}</span>
    </FilterChip>
  ) : undefined;
  const 到上限 = !!持有 && 持有.有 >= 持有.上限;
  const 分给谁 = 成员选项(users);
  /** 客户池并成一行、展开着的（行 id） */
  const [展开的, set展开的] = useListKeep<string[]>("list-keep:pool:open", 没展开);
  const 切展开 = (id: string) => set展开的(展开的.includes(id) ? 展开的.filter((k) => k !== id) : [...展开的, id]);
  /** 企业版 C-06：领取、分配时，进公海时关掉的原负责人待办一起转给新负责人（默认勾，可以手动关掉；pool-rules.ts） */
  const [带待办, set带待办] = useState<boolean>(公海规则.带待办默认勾);
  /** 后果框（标无效、批量分配） */
  const [问后果, 后果框] = useConsequence(); const 手写门槛 = useReasonGate();
  /** 正在就地确认领取的那一行（同一时刻只一行） */
  const [问着, set问着] = useState<string | null>(null);
  /*
    行下确认条是键盘点开的：焦点从行上的「领取」挪到条里的「取消」，和旧摆法（InlineConfirm 包着键）一样——
    回车再按一下是退出不是领取；焦点在条里 InlineConfirm 才停住 8 秒计时、Esc 才收得回（G-A 审查）。
    只认键盘点开的：按这一下是怎么点的算（click 的 detail 为 0 = 回车 / 空格），不看 :focus-visible——
    键盘开过一次、Esc 收回后焦点回到「领取」还带着 :focus-visible，再用鼠标点它会被当成键盘（#414 3704 实操）。
    鼠标点开的不挪，焦点停在条里会让它一直不收。收起时焦点还给「领取」见 收确认
  */
  const 键盘开 = useRef(false);
  useEffect(() => {
    if (!问着 || !键盘开.current) return;
    键盘开.current = false;
    const 键 = document.activeElement;
    if (!(键 instanceof HTMLElement) || 键.dataset.claim !== 问着) return;
    const 帧 = requestAnimationFrame(() => document.querySelector<HTMLElement>(`.pool-ask[data-for="${CSS.escape(问着)}"] .inlc-no`)?.focus());
    return () => cancelAnimationFrame(帧);
  }, [问着]);
  /** 鼠标停在行下确认条上：读到一半不自己收 */
  const [悬着, set悬着] = useState(false);
  /**
   * 行内领客户时会一起转走的项目（行 id → 说法；「取中」= 在数，null = 没有要转走的 / 数不出来）：点「领取」时现取，原地确认里列名单（同客户详情页的领取框）。
   * 数不出来不拦着（领取本身照样带走项目），只是不列
   */
  const [转走, set转走] = useState<Record<string, ReturnType<typeof 转走项目说法> | "取中">>({});
  function 数转走(r: 公海行) {
    if (!转走预览 || r.种 !== "客户" || r.子) return;
    set转走((x) => ({ ...x, [r.id]: "取中" }));
    转走预览([r.customerId]).then(
      (p) => set转走((x) => ({ ...x, [r.id]: 转走项目说法(p) })),
      () => set转走((x) => ({ ...x, [r.id]: null })),
    );
  }
  /** 行上没领到的原因（行 id → 原因），写在按钮下面 */
  const [行错, set行错] = useState<Record<string, string>>({});
  /** 表格上方的就地提示：这一批有几个没领到 / 没分出去 */
  const [结果, set结果] = useState<{ 文案: string; 没领到: 没到[] } | null>(null);
  /** 选人框：分给谁（单个 / 批量） */
  const [选人, set选人] = useState<{ 们: 公海行[]; 批: boolean; 完?: () => void } | null>(null);
  const 取同线可选 = useCallback(() => !取同线可选人 ? Promise.resolve(null) : 取同线可选人({ 公海: true, 客户: (选人?.们 ?? []).filter((r) => r.种 === "客户").map((r) => r.customerId), 项目: (选人?.们 ?? []).filter((r) => r.种 === "项目" && r.projectId).map((r) => r.projectId!) }), [取同线可选人, 选人]);
  /** 批量领取：选择条原地变确认（原型 pool.batch）。存的是那一批勾选的键，勾选变了就回到平时 */
  const [批问, set批问] = useState<string | null>(null);
  const [批备, set批备] = useBatchReady(批问);
  const [批忙, set批忙] = useState(false);
  const [批错, set批错] = useState("");
  /**
   * 原型 pool.claim / pool.batch：领到 / 分出去的行先在按钮处写「已领取 ✓」，停一下滑出（行 id → 那一句），刷新回来它就不在了；
   * 原型 pool.undo：撤销成了，回来的行滑回原位、淡亮一下（行 id），不另弹提示
   */
  const [走的, set走的] = useState<Record<string, React.ReactNode>>({});
  const [回来的, set回来的] = useState<string[]>([]);
  const 回来计时 = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 新的一页数据到了：滑出的那几行已经不在了，记号清掉（同一行以后再回来——比如别人放回公海——不该还是透明的）。渲染时比上一次的行，不用 effect
  const [上次行, set上次行] = useState(行);
  if (行 !== 上次行) {
    set上次行(行);
    if (Object.keys(走的).length) set走的({});
  }
  /**
   * 原型 pool.attr / pool.bin：换分池、开关公海回收站、换入池方式时表格先换成骨架，数据到了再换内容（翻页、排序、搜索照旧表格内转圈）。
   * 记下要去的那一池；页面拿到的 filters 还不是它、又在等，就是换池在路上
   */
  const [去池, set去池] = useState<{ attr: string; quick: string } | null>(null);
  const 换池中 = pending && !!去池 && (去池.attr !== filters.attr || 去池.quick !== filters.quick);
  const 换池 = (改: { attr?: string; quick?: string }) => {
    const 到 = { attr: 改.attr ?? f.attr, quick: 改.quick ?? f.quick };
    set去池(到);
    apply(改);
  };
  /**
   * 离开公海回收站（12-08 UI-1208g 三.2 + 交互专项 5）：清掉 quick=无效客户、回第 1 页（apply 重拼地址不带页码），表格换骨架等正常公海的数。
   * 「← 返回正常公海」和点左侧任一正常池 Tab 走同一个函数；不在回收站里点 Tab 只换池、不碰别的入池方式筛选
   */
  const 离开回收站 = (改: { attr?: string } = {}) => 换池({ ...改, quick: "" });
  const 点池 = (attr: string) => (f.quick === "无效客户" ? 离开回收站({ attr }) : 换池({ attr }));
  const { 曲线, 时长 } = useMotionTheme();
  /** 无效行、能恢复、本线：行上只一个「恢复」（P-界面-44） */
  const 可恢复 = (r: 公海行) => r.种 === "客户" && r.类 === "无效" && 能恢复 && !别线.has(r.id);
  /**
   * 公海回收站态（地址 ?quick=无效客户，12-08 UI-1208g）：按服务端给的筛选算（行是它查的），不按本地还没提交的草稿。
   * 这一态里领取、分配、标无效一律不出：能恢复的人只有「恢复」（行上一个、批量一个），别人没有勾选列和操作列，只给一条只读提示
   */
  const 回收站态 = filters.quick === "无效客户";
  /** 回收站里没有恢复权限的人（销售、渠道运营、只读、销售管理……）：只读看，不勾选、不出操作列 */
  const 回收站只读 = 回收站态 && !能恢复;

  /** 领取按钮灰着的原因（规则 A：写在按钮下面）；能领返回 null。持有上限只拦项目（同 领取公海项目），客户行不拦 */
  function 领不了(r: 公海行): string | null {
    if (r.类 === "无效") return 无效原因;
    if (r.原负责人是我) return 原负责人不能领回提示;
    // 项目只能随客户一起领（10-31 晚定，pool-rules.ts）；主管照样能分配
    if (r.种 === "项目" && !公海规则.项目能单独领) return 项目不能单独领提示;
    if (r.种 === "项目" && 到上限) return `你已持有 ${持有!.有} / ${持有!.上限}，到上限了，再领会超出 ${持有!.有 + 1 - 持有!.上限} 个；要放宽请找系统管理员`;
    return null;
  }

  /**
   * 领取 / 分配一行或几行：客户行、项目行一起勾的，一次交给 领取 / 分配公海（同一个事务，持有上限整批核，超了一个都不做）；只勾了项目行的分配走 分配公海项目。
   * 不弹提示：回结果，调用方写在行下 / 批量条里 / 表格上方，成了的给顶部撤销条（客户行走 撤销公海，项目行走 撤销公海项目）。
   * 号码不全（M-公海-51、C14：只提示，不拦）不再单独弹框，写进领取确认 / 分配后果里（原型 pool.phone）
   */
  async function 动手(动作: "领取" | "分配", 选的: 公海行[], 给?: string): Promise<动手结果> {
    // 客户池并成一行的（11-11）：勾它 = 勾下面能动的那几个项目；动不了的不交上去，原因记下来一起说
    const 先拦: { 名: string; 原因: string }[] = [];
    const 们 = 选的.flatMap((r) => (r.子 ?? [r]).filter((c) => {
      if (!r.子) return true;
      const 因 = 动作 === "领取" ? 领不了(c) : 别线.has(c.id) ? 别线不分 : null;
      if (因) 先拦.push({ 名: 行名(c), 原因: 因 });
      return !因;
    }));
    if (!们.length) {
      if (先拦.length === 1) return { ok: false, error: 先拦[0].原因, 没领到: 先拦 };
      return { ok: false, error: 动作 === "领取" ? "一个都没领到" : "一个都没分出去", 没领到: 先拦 };
    }
    // 企业版 C-06：页头那个勾，这一页的领取、分配都按它（进公海时关掉的待办要不要重新打开给新负责人）
    const 带 = 公海规则.换负责人带待办 ? 带待办 : undefined;
    const 客户们 = 们.filter((r) => r.种 === "客户");
    const 项目们 = 们.filter((r) => r.种 === "项目" && r.projectId);
    const 没领到: { 名: string; 原因: string }[] = [];
    const 项目到: string[] = [];
    let 客户res: 公海结果 | null = null;
    /** 整批没做成的那句（超持有上限等）：一个都没到手时直接说它，不让人展开逐条看同一句 */
    let 整批错: string | null = null;
    // 客户行、项目行一次交给 领取 / 分配公海（同一个事务、整批核持有上限，超了一个都不做，M-公海-18）；分配只有项目行的走下面 分配公海项目
    if (项目们.length && (动作 === "领取" || 客户们.length)) {
      客户res = 动作 === "领取"
        ? await 领取(客户们.map((r) => r.customerId), 带, 项目们.map((r) => r.projectId!))
        : await 分配公海(客户们.map((r) => r.customerId), 给!, 带, 项目们.map((r) => r.projectId!));
      if (客户res.ok) {
        项目到.push(...(客户res.项目?.领到 ?? []));
        for (const x of 客户res.项目?.没领到 ?? []) 没领到.push({ 名: 行名(项目们.find((r) => r.projectId === x.id)!), 原因: x.原因 });
      } else for (const r of 项目们) 没领到.push({ 名: 行名(r), 原因: 客户res.error });
    } else if (客户们.length) {
      客户res = 动作 === "领取" ? await 领取(客户们.map((r) => r.customerId), 带) : await 分配公海(客户们.map((r) => r.customerId), 给!, 带);
    }
    if (客户res && !客户res.ok) 整批错 = 客户res.error;
    if (客户们.length && 客户res) {
      const 到 = new Set(客户res.ok ? [...(客户res.原负责人 ?? []).map((x) => x.id), ...(客户res.随带?.客户 ?? [])] : []);
      for (const r of 客户们) {
        if (到.has(r.customerId)) continue;
        没领到.push({
          名: 行名(r),
          原因: !客户res.ok ? 客户res.error : 客户res.回避?.includes(r.customerId) ? 客户res.回避话?.[r.customerId] ?? "从你名下进公海的，按规矩回避" : r.类 === "无效" ? 无效原因 : 动作 === "领取" && r.原负责人是我 ? 原负责人不能领回提示 : "已经被别人领走了",
        });
      }
    }
    // 分配时客户整包出了客户公海（P-公海-10）：撤销时整包退回
    let 整包: 整包撤销 | undefined = 客户res?.ok ? 客户res.项目?.整包 : undefined;
    let 给谁: { id: string; name: string } | undefined = 客户res?.ok ? 客户res.给谁 : undefined; let 撤不了 = 客户res?.ok ? 客户res.撤不了 : undefined;
    let 随带 = 客户res?.ok ? 客户res.随带 : undefined; // 跟着整包走了的勾选项：算分出去了，撤销走整包
    // 分配只勾了项目行：一次分（分配公海项目）
    if (项目们.length && 动作 === "分配" && !客户们.length) {
      const res = await 分配公海项目(项目们.map((r) => r.projectId!), 给!, 带);
      if (!res.ok) 整批错 = res.error;
      if (res.ok) {
        给谁 = res.给谁; 撤不了 = res.撤不了;
        整包 = res.整包; 随带 = res.随带;
        项目到.push(...res.分到);
        for (const x of res.没分到) 没领到.push({ 名: 行名(项目们.find((r) => r.projectId === x.id)!), 原因: x.原因 });
      } else for (const r of 项目们) 没领到.push({ 名: 行名(r), 原因: res.error });
    }
    // 刷新：一个都没到手的这里就刷；到手了的交给 报——等「已领取 ✓」停一下、行滑出去之后再刷（原型 pool.claim），不然行没滑就没了
    没领到.push(...先拦);
    const 客户到 = 客户res?.ok ? 客户res.updated : 0;
    const 到数 = 客户到 + 项目到.length + (随带 ? 随带.客户.length + 随带.项目.length : 0);
    if (!到数) router.refresh();
    if (!到数) {
      if (们.length === 1) return { ok: false, error: 没领到[0]?.原因 ?? "没领到，刷新看看", 没领到 };
      if (整批错) return { ok: false, error: 整批错, 没领到: [], 挡住: 客户res && !客户res.ok ? 客户res.挡住 : undefined };
      return { ok: false, error: 并入无效说明(动作 === "领取" ? "一个都没领到" : "一个都没分出去", 客户res?.ok ? 客户res.无效说明 : undefined), 没领到 };
    }
    const 带走 = 客户res?.ok ? 带走说法(客户res.带走) : "";
    // 领取成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：服务端算好钟点，批量领的合成一句
    const 限时 = 动作 === "领取" && 客户res?.ok && 客户res.沟通限时 ? 客户res.沟通限时 : "";
    const 单 = 们.length === 1 && !先拦.length;
    const 主文案 = 动作 === "领取"
      ? `${限时 ? `${限时}；` : ""}${单 ? `已领取${叫(们[0])}${带走}` : 没领到.length ? `领到 ${到数} 个，${没领到.length} 个没领到` : `已领取 ${到数} 个${带走}`}`
      : (单 ? `已把${叫(们[0])}分给 ${给谁?.name ?? "同事"}${带走}` : `已分给 ${给谁?.name ?? "同事"} ${到数} 个${没领到.length ? `，${没领到.length} 个没分出去` : ""}`);
    // 混着标了无效的：服务端算好的「这几个是无效客户，没领 / 没分：名字…」原样接在后面（和客户列表页同一句）
    const 文案 = 并入无效说明(主文案, 客户res?.ok ? 客户res.无效说明 : 随带?.话) + (撤不了 ? `；${撤不了}` : "");
    // 撤销（顶部撤销条调）：没撤成的原因写在撤销条上（UndoBar「撤销不了：原因」），不另弹提示
    // 中途出错的（没撤完，T-0993）：再点一次只交剩下的客户、项目
    const 撤这些 = async (客户原: NonNullable<Extract<typeof 客户res, { ok: true }>["原负责人"]>, 项目到: string[], 整包: 整包撤销 | undefined, 客户到: number, 再 = false): Promise<做的结果> => {
      let 客户剩: string[] = [];
      let 项目剩: { 项目: string[]; 客户: string[] } = { 项目: [], 客户: [] };
      let 撤了 = 0;
      // 客户、项目两部分各说各的（复审 11-26 S2）：一边撤成、另一边 ok:false 时，不让后者盖掉整条成「撤销不了」
      let 客户撤了 = 0;
      let 客户错: string | null = null;
      let 客户话: string | undefined;
      let 项目撤了 = 0;
      let 项目错: string | null = null;
      let 项目话: string | undefined;
      let 随客户没撤 = 0; // 客户移交没了结、跟着没撤的项目：服务端已在 提示 里说了，下面不再算进「有人动过」（T-0931）
      let 有没撤成 = false;
      if (客户res?.ok && 客户到) {
        const r = await 撤销公海(动作, 客户原, 客户res.带过来, 客户res.给谁?.id, 客户res.公海项目);
        客户剩 = r.没撤完 ?? [];
        // 并发里先撤回去的（已撤回）也已经回了公海：算撤了，撤销条上说一句，不报错（11-26 审查）。
        // 撤成、已撤回、没撤成（负责人被改过 / 培育项目动过）混着时，服务端拼好了整句（「已撤销 N 位；…」），原样交给撤销条
        if (r.ok) {
          客户撤了 = r.updated + (r.已撤回 ?? 0);
          客户话 = r.提示;
          if (r.有没撤成) 有没撤成 = true;
        } else 客户错 = r.error;
      }
      if (项目到.length || (再 && 整包?.原.length)) {
        const r = await 撤销公海项目(动作, 项目到, 给谁?.id, 整包);
        if (r.没撤完) 项目剩 = r.没撤完;
        // 只勾项目行的分配走整包：客户那一半的话（已撤回 / 没撤成）在 提示 里带回来（S1）
        // 另一个标签页先撤回了的（已撤回）也算撤了，服务端在 提示 里说「刚才已经撤回公海了」，不按「有人动过」算（小修 1126-g 第 4 条）
        if (r.ok) {
          项目撤了 = r.updated + (r.已撤回 ?? 0);
          项目话 = r.提示;
          随客户没撤 = r.随客户没撤 ?? 0;
          if (r.有没撤成) 有没撤成 = true;
        } else 项目错 = r.error;
      }
      撤了 = 客户撤了 + 项目撤了;
      router.refresh();
      const 再撤 = 客户剩.length || 项目剩.项目.length || 项目剩.客户.length
        ? { 再撤: () => 撤这些(客户原.filter((x) => 客户剩.includes(x.id)), 项目剩.项目, 整包 && { ...整包, 原: 整包.原.filter((x) => 项目剩.客户.includes(x.id)) }, 客户剩.length, true) }
        : {};
      // 回了 ok、但比到手的少、服务端又没带话的（项目逐个撤，撤不动的只少算、不说）：撤销条上按客户 / 项目各说一句，
      // 不再在表格上方另冒一条「已撤销 N 个，其余已经有人动过了」（位、个混着数，跟撤销条那句重复）
      const 客户没撤 = 客户res?.ok && 客户到 && !客户错 && !客户话 ? Math.max(0, 客户到 - 客户撤了) : 0;
      const 项目没撤 = 项目到.length && !项目错 ? Math.max(0, 项目到.length - 项目撤了 - 随客户没撤 - 项目剩.项目.length) : 0;
      const 错们 = [
        客户错 && `客户没撤销：${客户错}`,
        项目错 && `项目没撤销：${项目错}`,
        客户没撤 && `${客户没撤} 位客户刚才有人动过，这次没有撤销`,
        项目没撤 && `${项目没撤} 个项目刚才有人动过，这次没有撤销`,
      ].filter((x): x is string => !!x);
      // 一个都没撤成：只有一边出错照旧说那一句，两边都出错各说各的。
      // 只勾项目行的整包撤销：项目 0 个撤成、客户那一半撤成了，服务端把客户那句放在 项目话 里带回来，算撤成一部分（小修 1126-g 第 1 条）
      if (!撤了 && !项目话) return { ok: false, error: 错们.length > 1 ? 错们.join("；") : (客户错 ?? 项目错 ?? 错们[0] ?? "已经有人动过了"), ...再撤 };
      if (错们.length) 有没撤成 = true;
      // 一句话：撤成的那部分在前（客户那句只数客户，一起撤回的项目接在后面，不然像是只撤了那几位），没撤成的那部分接在后面。
      // 客户那句以「已撤销 N 位」开头、后面还有话（没撤成的原因、已撤回）时，「另撤销 N 个项目」插在开头那段后面、原因前面（复审 S-f）。
      // 项目话（整包退回客户那一半，服务端已拼好「已撤销 N 个项目；…」）自带项目数，不再另拼
      const [客头, ...客尾] = 客户话 && /^已撤销 \d+ 位；/.test(客户话) ? 客户话.split("；") : [客户话];
      const 段 = 客户错
        ? [项目话 ? undefined : `已撤销 ${项目撤了} 个项目`, 项目话, ...错们]
        : [
          客头 ?? (客户撤了 && (项目错 || 项目话 || 客户没撤 || 项目没撤) ? `已撤销 ${客户撤了} 位客户` : !客户撤了 && 项目撤了 && !项目话 && 项目没撤 ? `已撤销 ${项目撤了} 个项目` : undefined),
          项目撤了 && 客户撤了 && !项目话 ? `另撤销 ${项目撤了} 个项目` : undefined, ...客尾, 项目话, ...错们,
        ];
      const 话们 = 段.filter((x): x is string => !!x);
      // 只撤成了、没别的话说：照旧「已撤销」（客户那边没提示、项目这边没出错时不拼「另撤销 N 个项目」）
      const 提示 = 客户话 || 项目话 || 错们.length ? 话们.join("；") : undefined;
      return { ok: true, 提示, ...(有没撤成 ? { 有没撤成: true } : {}), ...再撤 };
    };
    const 撤销 = () => 撤这些(客户res?.ok ? (客户res.原负责人 ?? []) : [], 项目到, 整包, 客户到);
    // 真到手 / 分出去的那几行（客户池并成一行的：名下有一个项目到了就算），滑出、撤销后滑回用
    const 到客户 = new Set(客户res?.ok ? [...(客户res.原负责人 ?? []).map((x) => x.id), ...(随带?.客户 ?? [])] : []);
    const 到项目 = new Set([...项目到, ...(随带?.项目 ?? [])]);
    const 到行 = 选的.filter((r) => (r.子 ? r.子.some((c) => !!c.projectId && 到项目.has(c.projectId)) : r.种 === "客户" ? 到客户.has(r.customerId) : !!r.projectId && 到项目.has(r.projectId))).map((r) => r.id);
    const 字 = <>{动作 === "领取" ? "已领取" : `已分给 ${给谁?.name ?? "同事"}`} <CheckOutlined aria-hidden /></>;
    return { ok: true, 文案, 没领到, 撤销, 到行, 字, ...(限时 ? { 限时: true } : {}), ...(撤不了 ? { 撤不了 } : {}) };
  }

  /** 做成了：顶部 8 秒撤销条（原型 pool.undo：撤销后行回原位、不再多弹提示）；有没领到的在表格上方就地列出来 */
  function 报(r: Extract<动手结果, { ok: true }>) {
    set结果(r.没领到.length ? { 文案: r.文案, 没领到: r.没领到 } : null);
    set走的(Object.fromEntries(r.到行.map((id) => [id, r.字])));
    // 行滑出（CSS：停 --t 再走 --t；--t-seal 只许落印用，见 motion-tokens 测试）放完再刷新，刷新回来它就不在了
    if (r.到行.length) setTimeout(() => router.refresh(), (时长.base * 2) * 1000 + 40);
    else router.refresh();
    showUndo({
      话: r.文案,
      ...(r.限时 || r.撤不了 ? { 折行: true } : {}),
      // 撤成了：那几行滑回原位、淡亮一下（撤销条自己写「已撤销」，不另弹提示）
      撤销: r.撤不了 ? undefined : 滑回(r.撤销),
    });
    function 滑回(撤: () => 做的结果 | Promise<做的结果>): () => Promise<做的结果> {
      return async () => {
        const x = await 撤();
        if (!x || x.ok) {
          set走的({});
          set回来的(r.到行);
          if (回来计时.current) clearTimeout(回来计时.current);
          回来计时.current = setTimeout(() => set回来的([]), 2400);
        }
        return x?.再撤 ? { ...x, 再撤: 滑回(x.再撤) } : x;
      };
    }
  }

  /**
   * 领取前就地确认写的后果（P-界面-41）：占几个名额、超时按节点收回、退回后不能再领回；号码不全的提一句（原型 pool.phone）。
   * 持有上限只算项目（同 领不了），客户行不占
   */
  function 领取后果(们: 公海行[]): string[] {
    const 项目数 = 们.flatMap((r) => (r.子 ? r.子.filter((c) => !领不了(c)) : [r])).filter((r) => r.种 === "项目").length;
    const 线: string[] = [];
    if (持有 && 项目数) 线.push(`占 ${项目数} 个名额（${持有.有 + 项目数} / ${持有.上限}）`);
    线.push(项目数 ? "没跟进按节点天数收回公海" : "超时没跟进会收回公海");
    线.push("以后退回公海就不能再领回");
    if (公海规则.换负责人带待办) 线.push(带待办 ? "原负责人关掉的待办由你接着办" : "原负责人关掉的待办不带过来");
    const 不全 = 三态开 ? 们.filter((r) => r.号码不全).length : 0;
    if (不全) 线.push(们.length === 1 ? "号码不全，领到后记得补全" : `其中 ${不全} 位号码不全，领到后记得补全`);
    return 线;
  }

  const 清行错 = (id: string) => set行错((x) => { if (!(id in x)) return x; const y = { ...x }; delete y[id]; return y; });

  /** 单个领取：就地确认之后。没领到原因写在这一行按钮下面 */
  async function 领一个(r: 公海行): Promise<做的结果> {
    清行错(r.id);
    const res = await 动手("领取", [r]);
    set问着(null);
    if (!res.ok) {
      set行错((x) => ({ ...x, [r.id]: res.error }));
      return { ok: false, error: res.error };
    }
    报(res);
  }

  /** 分配的后果（选人框底下那句、批量后果框）：待办怎么走、号码不全 */
  const 待办说法 = (名: string) => (公海规则.换负责人带待办 ? (带待办 ? `原负责人没做完的待办、跟进计划一起转给 ${名}` : "原负责人没做完的待办、跟进计划不转") : "");
  const 不全数 = (们: 公海行[]) => (三态开 ? 们.filter((r) => r.号码不全).length : 0);

  /** 批量分配：选人框选好人 → 后果框（P-界面-40 批量分配走后果框）→ 分；成了清掉勾选、给撤销条 */
  async function 批分(们: 公海行[], 给: string, 名: string, 完?: () => void) {
    const 盒: { r?: Extract<动手结果, { ok: true }>; 挡?: { 话: string; 们: 公海行[]; 几位: number } } = {};
    const 不全 = 不全数(们);
    const 待办 = 待办说法(名);
    const 成 = await 问后果({
      题: `把 ${们.length} 个分配给 ${名}`,
      后果: [
        { 标: "换负责人", 话: `这 ${们.length} 个归 ${名} 负责，${名} 会收到通知`, 级: "警" },
        ...(待办 ? [{ 标: "待办", 话: 待办 }] : []),
        ...(不全 ? [{ 标: "号码不全", 话: `其中 ${不全} 位客户号码不全，分出去后记得补全`, 级: "警" as const }] : []),
        { 标: "之后", 话: "分完 8 秒内可撤销" },
      ],
      是: "分配",
      危: false,
      做: async () => {
        const r = await 动手("分配", 们, 给);
        if (!r.ok) {
          // T-1217：整批被冷却挡住、还有能分的：关掉这个框，接着问要不要去掉那几位、分其余
          const 挡 = new Set(r.挡住), 其余 = 们.filter((x) => !!x.子 || x.种 !== "客户" || !挡.has(x.customerId));
          if (挡.size && 其余.length) return void (盒.挡 = { 话: r.error, 们: 其余, 几位: 挡.size });
          if (r.没领到.length > 1) set结果({ 文案: r.error, 没领到: r.没领到 });
          return { ok: false, error: r.error };
        }
        盒.r = r;
      },
    });
    if (成 && 盒.r) {
      完?.();
      报(盒.r);
    }
    if (成 && 盒.挡) await 问去掉再分(问后果, 盒.挡, 名, (们) => 动手("分配", 们, 给), (r) => { 完?.(); 报(r); });
  }

  /** 标成无效（P-界面-40 后果框：能恢复的人少，保留确认；原型 pool.invalid 后果分条写）。没成原因写在框里 */
  function 标无效(r: 公海行) {
    void 问后果({
      题: `把「${行名(r)}」标成无效客户`,
      后果: [
        { 标: "会发生", 话: `进${公海回收站}，谁都领不了`, 级: "警" },
        { 标: "谁能恢复", 话: "系统管理员、回收站副手" },
        { 标: "不变", 话: "全员还看得到、查重查得到" },
      ],
      是: "标成无效",
      // P-界面-42：字典常用项做小块，「其他」原地写（后果框自带）；字典一项都没启用就不问
      原因: 无效原因选项.length ? { 选项: 无效原因选项, 叫: "无效原因" } : undefined, 填写: 手写门槛 ? 手写设定(手写门槛, "判无效", "无效原因", `判无效:cust:${r.customerId}`) : undefined,
      // 「销售自述客户终止、无沟通佐证」：最近一条沟通没附件时上传客户终止凭证（E-637）；公海现在只一位一位标，没有批量标无效
      凭证: { 当原因是: 需附件的无效原因, 查询: `customerId=${encodeURIComponent(r.customerId)}` },
      做: async (原因, 凭证id) => {
        const res = 凭证id ? await 标无效客户([r.customerId], 原因, { [r.customerId]: 凭证id }) : await 标无效客户([r.customerId], 原因);
        router.refresh();
        if (!res.ok) return res;
        if (!res.updated) return { ok: false, error: "已经是无效客户，或者已被领走" };
      },
    });
  }

  /** 恢复成有效（P-界面-44：回收站只这一个操作，行上直接放「恢复」；原型 pool.restore 一步完成、6 秒可撤销） */
  async function 恢复(r: 公海行): Promise<做的结果> {
    const res = await 恢复有效客户([r.customerId]);
    if (!res.ok) return res;
    if (!res.updated) return { ok: false, error: "已经恢复过了" };
    if (res.能撤) showUndo({
      话: `已恢复「${行名(r)}」，现在能领了`,
      撤销: async () => {
        const x = await 标无效客户([r.customerId]);
        router.refresh();
        if (x.ok && !x.updated) return { ok: false, error: "已经有人动过了" };
        return x;
      },
    }); else set结果({ 文案: `已恢复「${行名(r)}」，现在能领了`, 没领到: [] }); // 能恢复、不能标无效的人撤不了，不摆撤销（T-0991）
    router.refresh();
  }

  /** 行末「⋯」：分配给同事（老板、主管）、标成无效客户。都没有就不放。恢复不进菜单，行上直接放（P-界面-44） */
  function 更多(r: 公海行): MenuProps["items"] {
    const 无效 = r.类 === "无效";
    const items: NonNullable<MenuProps["items"]> = [];
    if (别线.has(r.id)) return items;
    // P-界面-43：写全「分配给同事」，人多走选人框（不再是二级菜单点人就分）
    if (能分配 && !无效 && 分给谁.length) items.push({ key: "分配", label: "分配给同事", onClick: () => set选人({ 们: [r], 批: false }) });
    if (r.种 === "客户" && !无效 && 能标无效) {
      // 按危险项写（UI-1226 己丁）：红字、放组末、前面有别的项时隔一道分隔线
      if (items.length) items.push({ type: "divider", key: "无效-线" });
      items.push({ key: "无效", label: "标成无效客户", danger: true, onClick: () => 标无效(r) });
    }
    return items;
  }

  /**
   * 一个项目的领取（就地确认，P-界面-41）/ 恢复 + ⋯（行末和展开里共用）。
   * 行下确认（表格里的一行，K4）：「领取」只是开关，确认条在这一行下面整行宽（确认条()），操作格不再变成「确认领取 · 取消」
   */
  function 操作(r: 公海行, 因: string | null, 菜单: MenuProps["items"], 行下确认 = false): ReactNode {
    const 问 = 问着 === r.id;
    const 能恢复这行 = 可恢复(r);
    // 刚领到 / 分出去：按钮处写「已领取 ✓」，这一行随后滑出（原型 pool.claim）
    if (走的[r.id]) return <span className="pool-act" data-no-tip><Tag color="success" className="pool-done">{走的[r.id]}</Tag></span>;
    return (
      // data-no-tip：操作格展开成「确认领取 · 取消」时不冒全文悬停（TruncTip），按钮自己就是全文
      <span className="pool-act" data-no-tip onClick={(e) => e.stopPropagation()}>
        {能恢复这行 ? (
          <SaveButton type="default" size="small" className="row-act" aria-label={`恢复 ${行名(r)}`} 已保存="已恢复" 没保存="没恢复上" 做={() => 恢复(r)}>
            恢复
          </SaveButton>
        ) : 回收站态 ? null : !只读 && 行下确认 ? (
          <Button className="row-act" aria-label={`领取 ${行名(r)}`} aria-expanded={问} data-claim={r.id} disabled={!!因} size="small"
            onClick={(e) => { 清行错(r.id); if (问) set问着(null); else { 键盘开.current = e.detail === 0; set问着(r.id); 数转走(r); } }}>
            领取
          </Button>
        ) : !只读 && (
          <InlineConfirm 问="" 中性 是="确认领取" 毫秒={8000} 开={问} set开={(v) => set问着(v ? r.id : null)} 做={() => 领一个(r)}>
            <Button className="row-act" aria-label={`领取 ${行名(r)}`} disabled={!!因} size="small"
              onClick={() => { 清行错(r.id); set问着(r.id); 数转走(r); }}>
              领取
            </Button>
          </InlineConfirm>
        )}
        {!问 && !能恢复这行 && !!菜单?.length && (
          <Dropdown trigger={["click"]} menu={{ items: 菜单, onClick: ({ domEvent }) => domEvent.stopPropagation() }}>
            <Button className="row-act" aria-label={`更多操作 ${行名(r)}`} type="text" size="small" icon={<MoreOutlined />} />
          </Dropdown>
        )}
      </span>
    );
  }

  /**
   * 领取就地确认展开时写后果；没领到的原因也写在这里（不弹顶部提示）。
   * 原型 pool.claim：写在名字下（操作列只放「确认领取 · 取消」两颗键），高度从 0 长出来、收回去也是收，行高不跳一下
   */
  function 行下(r: 公海行): ReactNode {
    const 问 = 问着 === r.id;
    const 错 = !问 && !走的[r.id] ? 行错[r.id] : undefined;
    return (
      <AnimatePresence initial={false}>
        {(问 || 错) && (
          <motion.div
            key={问 ? "问" : "错"}
            className="pool-why-box"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 时长.base, ease: 曲线.ease }}
          >
            {问
              ? <div className="pool-why" aria-live="polite">{领取后果([r]).map((t) => <div key={t}>{t}</div>)}{转走说法(r)}</div>
              : <div className="pool-err pool-row-err" role="alert">{错}</div>}
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  /**
   * 行下确认条（K4 / P-界面-41）：表格展开行，整行宽、贴着可视区（antd 展开行在横滚表里是 sticky 的），不被钉住的操作列盖。
   * 左边后果（名额、超时收回、不能领回、号码不全、会一起转走的项目），右边「确认领取 · 取消」；8 秒不动自己收，鼠标停在条上不收，Esc 取消（InlineConfirm）。
   * 没领到的原因也写在这里（不弹顶部提示）
   */
  function 确认条(r: 公海行): ReactNode {
    const 问 = 问着 === r.id;
    const 错 = !问 && !走的[r.id] ? 行错[r.id] : undefined;
    if (!问 && !错) return null;
    return (
      <div className="pool-ask" data-for={r.id} data-no-tip role={问 ? "group" : undefined} aria-label={问 ? `确认领取 ${行名(r)}` : undefined}
        onMouseEnter={() => set悬着(true)} onMouseLeave={() => set悬着(false)}>
        {问 ? (
          <>
            <div className="pool-why" aria-live="polite">{领取后果([r]).map((t) => <div key={t}>{t}</div>)}{转走说法(r)}</div>
            <InlineConfirm 问="" 中性 是="确认领取" 毫秒={悬着 ? 3_600_000 : 8000} 开 set开={(v) => { if (!v) 收确认(r.id); }} 做={() => 领一个(r)}>
              {null}
            </InlineConfirm>
          </>
        ) : <div className="pool-err pool-row-err" role="alert">{错}</div>}
      </div>
    );
  }
  /** 收起行下确认条：焦点在条里的，还给这一行的「领取」，不掉回 <body> */
  function 收确认(id: string) {
    const 条里 = !!document.activeElement?.closest(".pool-ask");
    set问着((x) => (x === id ? null : x));
    set悬着(false);
    if (条里) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-claim="${CSS.escape(id)}"]`)?.focus());
  }

  /** 原地确认里「会一起转走的 N 个项目」：项目名一行一个（同客户详情页领取框，useCarryConfirm 的 转走项目列表）；同事在推的写项目名和负责人 */
  function 转走说法(r: 公海行): ReactNode {
    const 说 = 转走[r.id];
    if (说 === "取中") return <div className="muted">在数会一起转走的项目…</div>;
    if (!说) return null;
    return (
      <div className="pool-carry">
        <div>{说.标题}{说.行.length ? "，负责人一起改成你" : ""}</div>
        <转走项目列表 说法={说} />
        {说.同事 && <div>{说.同事}</div>}
        <同事项目列表 说法={说} />
      </div>
    );
  }

  /** 客户池并成一行的展开（11-11）：每个项目一小行——项目名、当前进程、入池方式 / 原因、入池时间、领取 / 分配 */
  function 子列表(r: 公海行): ReactNode {
    return (
      <div className="pool-sub" role="list" aria-label={`${r.客户名 ?? "这位客户"}名下在公海的 ${r.子?.length ?? 0} 个项目`}>
        {(r.子 ?? []).map((c) => {
          const 因 = 领不了(c);
          const 方式 = c.快捷 ? 快捷叫法(c.快捷) : 入池类叫法[c.类];
          return (
            <div key={c.id} className={走的[c.id] ? "pool-sub-row pool-sub-leave" : 回来的.includes(c.id) ? "pool-sub-row pool-sub-back" : "pool-sub-row"} role="listitem">
              <RowLink href={c.项目去 ?? `/projects/${c.projectId}`} className="fulltext" title={c.项目名 ?? ""}>{c.项目名 ?? "项目"}</RowLink>
              <span className="clamp">{c.进程 ?? 没原因}</span>
              <span className="clamp muted">{方式} · {c.入池原因}</span>
              <span className="nowrap muted" title={fmtDateTime(c.入池时间)}>{smartTime(c.入池时间)}</span>
              <span className="pool-sub-act">
                {操作(c, 因, 更多(c))}
                {因 && !只读 && !可恢复(c) && <span className="muted clamp pool-sub-why" title={因}>{因 === 项目不能单独领提示 ? 项目不能单独领短说 : 因}</span>}
                {行下(c)}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  /** 入池原因那一格：退回原因（M-公海-09）；标了无效的前面多一个红标，原因照旧写（无效是入池方式，不是原因） */
  const 原因格 = (r: 公海行): ReactNode => r.别线 ? <span className="muted">—</span> : (
    // 胶囊整颗放得下才摆，原因文字在后面整段省略（悬停看全文）：不再把胶囊截成半个字（UI-1208g 一）
    <span className="pool-why-cell" title={`${能看小标 && r.导入未沟通 ? `${导入未沟通小标}。` : ""}${r.类 === "无效" ? `无效客户：${r.入池原因}` : r.入池原因}`}>
      {r.类 === "无效" && <Tag color="red">无效</Tag>}
      {能看小标 && r.导入未沟通 && <Tag className="pool-imp-tag">{导入未沟通小标}</Tag>}
      <span className={r.入池原因 === 没原因 ? "pool-why-t muted" : "pool-why-t"}>{r.入池原因}</span>
    </span>
  );

  /** 客户名称那一格：三态号码不全的小红标；看不到的写「领取后可见」 */
  const 客户格 = (r: 公海行): ReactNode => r.客户名
    ? (三态开 && r.号码不全
      // C14：客户名后一个小红标签（三态自动收回时打的）
      ? (
        <span className="tri-name-row">
          <RowLink href={`/customers/${r.customerId}`} className="link-strong fulltext" title={r.客户名}>{r.客户名}</RowLink>
          <span className="tri-miss" title={号码不全说明}>号码不全</span>
        </span>
      )
      : <RowLink href={`/customers/${r.customerId}`} className="link-strong fulltext" title={r.客户名}>{r.客户名}</RowLink>)
    : <span className="muted">领取后可见</span>;

  /** 操作那一格：客户池并成一行的是「展开 N 个 / 收起」，别的是领取 / 恢复 + ⋯（确认条在行下），领不了的短原因写在下面 */
  const 操作格 = (r: 公海行): ReactNode => {
    // 别线行（公海按业务线）：不摆领取 / 分配 / 标无效，只留一个「—」
    if (r.别线) return <span className="muted">—</span>;
    if (r.子) {
      const 开 = 展开的.includes(r.id);
      return (
        <Button className="row-act" size="small" aria-expanded={开} aria-label={`${开 ? "收起" : "展开"} ${行名(r)} 名下 ${r.子.length} 个项目`}
          onClick={(e) => { e.stopPropagation(); 切展开(r.id); }}>
          {开 ? "收起" : `展开 ${r.子.length} 个`}
        </Button>
      );
    }
    const 因 = 领不了(r);
    const 菜单 = 更多(r);
    return (
      <div className="pool-op" data-no-tip>
        {操作(r, 因, 菜单, true)}
        {/* 操作列窄：长的那句（项目不能单独领）行内写短的、整句放悬停里；回收站「标了无效…」那句折行写完，不被表格右边裁掉（原型 pool.bin） */}
        {因 && !只读 && !可恢复(r) && !走的[r.id] && <span className="muted pool-op-why" title={因}>{因 === 项目不能单独领提示 ? 项目不能单独领短说 : 因}</span>}
      </div>
    );
  };

  /**
   * 列（设计语言 G-A · G3）：
   *   客户名称排第一、钉左（这一行是谁，同客户列表；390 不再是属性钉着、客户名滑到操作列底下）；客户池并成一行的名字前一个展开箭头（G5）
   *   公海属性：「全部」里灰标签（D10：绿只给完成）；选了某一池整列不摆（同一池不用每行说）
   *   项目名 = 客户名：项目格写灰字「同客户名」，照旧点得进、悬停看全名（G-新5）
   *   最后跟进跨年写全「2025 年 10 月 26 日」不截（D15）；日期 13 号字、右对齐、等宽数字（并成两行那一列 12 号）
   *   1024 这一档：不摆「当前进程」，「最后跟进」「入池时间」并成一列两行，「入池原因」留着（G-新4：领不领看它）
   */
  /** 表头箭头（12-09，取代原「按入池 / 跟进 / 创建时间」下拉）：地址栏 sort = 键 / 键-asc；没选 = 默认入池时间新的在前，箭头亮在入池时间降序 */
  const 当前序 = f.sort || 默认排序;
  const 序列 = (键: "pooled" | "follow" | "created" | "rating") => ({
    sorter: true,
    sortDirections: ["descend", "ascend"] as ("descend" | "ascend")[],
    sortOrder: (当前序 === 键 ? "descend" : 当前序 === `${键}-asc` ? "ascend" : null) as "descend" | "ascend" | null,
  });
  const 点排序 = (key: string, order: "ascend" | "descend" | null) => {
    const 键 = ({ 入池: "pooled", 跟进: "follow", 创建: "created", 时间: "pooled", 客户: "rating" } as Record<string, string>)[key];
    if (!键) return;
    // 再点一次回默认（入池时间新的在前，不写进地址）
    const v = order === "ascend" ? `${键}-asc` : order === "descend" ? 键 : "";
    apply({ sort: v === 默认排序 ? "" : v });
  };
  const 时间 = (d: string | Date | null | undefined, 空 = "没跟进过") =>
    d ? <span className="nowrap pool-t" title={fmtDateTime(d)}>{smartTime(d)}</span> : <span className="muted">{空}</span>;
  /** 别线行（公海按业务线）除名字外一律「—」：不能写「没跟进过」（暗示没人跟过），时间也不给 */
  const 行时间 = (r: 公海行, d: string | Date | null | undefined) => (r.别线 ? <span className="muted">—</span> : 时间(d));
  const 全部列: 列<公海行>[] = [
    {
      // 列宽留余量（G-A 审查）：1366 各列 + 勾选列 1062 对内容区 1094、1024 是 732 对 752（入池原因 +20、项目名与入池 / 跟进各 -4 后），留 20——Windows 纵向滚动条占 17 也不横滚、
      // 钉住的操作列不冒阴影线；客户名、项目名各让出 8（原来 168 / 160、窄档 132 / 116，只留 16）
      title: 评级可筛 ? "客户·评级" : "客户名称", key: "客户", width: 窄 ? 94 : 宽档 ? 136 : 112, 常驻: true, ...(评级可筛 ? 序列("rating") : {}),
      render: (_, r) => r.子 ? (
        <span className="pool-name">
          <RightOutlined className="pool-fold" rotate={展开的.includes(r.id) ? 90 : 0} aria-hidden />
          {客户格(r)}
        </span>
      ) : r.认领评级 ? <span className="pool-name pool-rated">{客户格(r)}<PoolRatingChip 评级={r.认领评级} 带理由 /></span> : 客户格(r),
    },
    ...(filters.attr ? [] : [{
      title: "公海属性", key: "属性", width: 窄 ? 104 : 108, /* 列头字 ≈53（苹方 / 雅黑实测）+ 左 32（紧挨勾选列的渐隐留白 24+8）+ 右 8 + 真页多出的 6 + 余量；97 在 3703 仍被截，这两列不排序故无排序图标区 */ 常驻: true,
      render: (_: unknown, r: 公海行) => r.别线 ? <span className="muted">—</span> : <Tag className="pool-attr">{r.属性}</Tag>,
    }]),
    {
      title: "项目名称", key: "项目", width: 窄 ? 68 : 宽档 ? 100 : 84,
      render: (_, r) => {
        if (r.子) return (
          <span className="pool-many">
            <span className="fulltext" title={r.子.map((c) => c.项目名 ?? "").join("、")}>{r.项目名}</span>
            <span className="pool-many-n">{r.子.length} 个项目</span>
          </span>
        );
        if (r.别线) return <span className="muted">—</span>;
        if (!r.项目名) return <span className="muted">{只读 ? "暂不可见（只读）" : "领取后可见"}</span>;
        const 同 = !!r.客户名 && r.项目名 === r.客户名;
        const 类 = 同 ? "fulltext pool-same" : "fulltext";
        const 字 = 同 ? "同客户名" : r.项目名;
        return r.projectId && r.种 === "项目"
          ? <RowLink href={r.项目去 ?? `/projects/${r.projectId}`} className={类} title={r.项目名}>{字}</RowLink>
          : <span className={类} title={r.项目名}>{字}</span>;
      },
    },
    ...(窄 ? [] : [{
      title: "当前进程", key: "进程", width: 宽档 ? 116 : 84,
      render: (_: unknown, r: 公海行) => r.进程 ? <span className="clamp" title={r.进程明细 ?? r.进程}>{r.进程}</span> : <span className="muted">—</span>,
    }]),
    ...(窄
      ? [{
        title: "入池 / 跟进", key: "时间", width: 116, align: "right" as const, className: "pool-tcol", ...序列("pooled"),
        render: (_: unknown, r: 公海行) => (
          <div className="pool-t2">
            <div>{行时间(r, r.入池时间)}</div>
            <div className="muted">{行时间(r, r.最后跟进)}</div>
          </div>
        ),
      }]
      : [
        { title: "最后跟进", key: "跟进", width: 宽档 ? 128 : 140, align: "right" as const, className: "pool-tcol", ...序列("follow"), render: (_: unknown, r: 公海行) => 行时间(r, r.最后跟进) },
        { title: "入池时间", key: "入池", width: 100, align: "right" as const, className: "pool-tcol", ...序列("pooled"), render: (_: unknown, r: 公海行) => 行时间(r, r.入池时间) },
      ]),
    // 创建时间（原排序下拉里的一项）：默认收在「列」里，勾出来再点表头排
    { title: "创建时间", key: "创建", width: 104, align: "right" as const, className: "pool-tcol", 默认: false, ...序列("created"), render: (_: unknown, r: 公海行) => (!r.别线 && r.创建时间 ? <span className="nowrap pool-t">{smartTime(r.创建时间)}</span> : <span className="muted">—</span>) },
    // T-0165：1024 / 1280 原因文字区原只露 4 个字（53 / 65px），1280 让到至少 6 个字（表左右各留 16 后从项目名、进程、入池时间匀 10，UI-1229）、1024 让到 5 个字（1024 再多就破「内容区减 24px 不横滚」）；仍一行省略号 + 悬停看全文
    { title: "入池原因", key: "原因", width: 窄 ? 96 : 宽档 ? 148 : 112, render: (_, r) => 原因格(r) },
    // 有无电话（E-628 三）：公海里号码打码，列表只告诉有没有（任一电话类号码有值 = 有）；项目行（客户不在客户公海）没有这一说，写「—」
    {
      title: "有无电话", key: "电话", width: 窄 ? 104 : 108, /* 列头字 ≈53 + 左 8 + 右 32（紧挨钉住操作列的渐隐留白）+ 真页多出的 6 + 余量；再窄表头被省略号截 */
      render: (_, r) => (r.有电话 === undefined ? <span className="muted">—</span> : r.有电话 ? <span className="nowrap">有</span> : <span className="muted nowrap">无</span>),
    },
    // 手机宽「领取」触屏 44 高、左右各 12 内边距（D34，约 54 宽）+「⋯」44：格子 136 才放得下，原来 120 撑出 12（PR #414 排版闸门 375 / 390）
    { title: "操作", key: "操作", width: 手机 ? 136 : 宽档 ? 168 : 104, /* 1440 起放宽到整句；1200–1439 与窄档同 104（一行省略号 + 悬停全文）：1366 内容区减 17px 滚动条后整表不横滚 */ 常驻: true, fixed: "right", render: (_, r) => 操作格(r) },
  ];
  const 列们 = 全部列.filter((c) => !(c.key === "操作" && (回收站态 ? !能恢复 : 只读 && !能分配 && !能标无效 && !能恢复)));

  // 自定义筛选（11-06）：属性分段、排序、搜索固定；默认摆的和原来一样只有入池方式，「客户来源」收在更多筛选
  const { 外露: 筛选外露, 更多按钮: 更多筛选按钮, 手机钮 } = useCustomFilters("pool", [
    {
      键: "quick", 名: "入池方式", 宽: 140, 默认外露: true, 有值: !!f.quick,
      渲染: (style: CSSProperties) => (
        <FilterSelect style={style} aria-label="入池方式" placeholder="全部入池方式" allowClear
          popupMatchSelectWidth={260}
          // 6 项（每项两行：名称 + 一行说明）一次放下不滚动、不出搜索框（12-08 UI-1208g 二.1）
          showSearch={false}
          listHeight={420}
          value={f.quick || undefined}
          onChange={(v) => 换池({ quick: v ?? "" })}
          options={快捷们.map((k) => ({ value: k, label: `${快捷叫法(k)}${数串("总", 快捷数[k])}` }))}
          optionRender={(o) => (
            <div>
              <div>{o.label}</div>
              <div className="muted" style={{ fontSize: 12, whiteSpace: "normal" }}>{快捷说明[o.value as 快捷]}</div>
            </div>
          )}
        />
      ),
    },
    {
      // 项目创建时间（11-11）：按项目算，筛了客户公海里的客户按名下项目拆成几行（同渠道名单），条数和渠道看板对得上
      键: "created", 名: "创建时间", 宽: 240, 默认外露: false, 有值: !!(f.createdFrom || f.createdTo),
      渲染: (style: CSSProperties) => (
        <CreatedRangeFilter style={style} className="pool-date" from={f.createdFrom} to={f.createdTo} 改={(v) => 改名单(v)} />
      ),
    },
    // 最后一条跟进时间（E-679 阶段 3）：快选档 + 自定义起止日，和「显示历史导入」独立；选一种就清掉另一种
    {
      键: "follow", 名: "最后跟进", 宽: 160, 默认外露: false, 有值: !!f.follow,
      渲染: (style: CSSProperties) => (
        <FilterSelect style={style} aria-label="最后跟进" placeholder="最后跟进时间" allowClear popupMatchSelectWidth={false}
          value={是跟进档(f.follow) ? f.follow : undefined}
          onChange={(v?: string) => apply({ follow: v ?? "", followFrom: "", followTo: "" })}
          options={跟进档们.map((k) => ({ value: k, label: 跟进档叫法[k] }))} />
      ),
    },
    {
      键: "followRange", 名: "跟进日期", 宽: 240, 默认外露: false, 有值: !!(f.followFrom || f.followTo),
      渲染: (style: CSSProperties) => (
        <FollowRangeFilter style={style} className="pool-date" from={f.followFrom ?? ""} to={f.followTo ?? ""} 改={(v) => apply(v)} />
      ),
    },
    {
      键: "channelId", 名: "客户来源", 宽: 150, 默认外露: false, 有值: !!f.channelId,
      渲染: (style: CSSProperties) => (
        <FilterSelect style={style} aria-label="客户来源" placeholder="全部客户来源" allowClear showSearch popupMatchSelectWidth={false} value={f.channelId || undefined} onChange={(v?: string) => apply({ channelId: v ?? "" })} options={渠道筛选项} />
      ),
    },
    ...(评级可筛 ? [认领评级筛选项(f.grade, (grade) => apply({ grade }))] : []), // 认领评级（T-1176，开关开着才有）
    // 导入后未沟通即放回（E-604 三）：只看带这个小标的公海行，再点一次取消；只有销售管理、总管理、系统管理员有，收在「更多筛选」里（同号码不全，不折第三行）
    ...(能看小标 ? [{
      键: "poolTag", 名: 导入未沟通小标, 宽: 160, 默认外露: false, 有值: f.poolTag === "1",
      渲染: (style: CSSProperties) => (
        <Button style={style} className="nowrap" aria-pressed={f.poolTag === "1"} type={f.poolTag === "1" ? "primary" : "default"} ghost={f.poolTag === "1"}
          title="只看导入的线索、退回公海时原负责人没沟通过的客户"
          onClick={() => apply({ poolTag: f.poolTag === "1" ? "" : "1" })}>
          {导入未沟通小标}
        </Button>
      ),
    }] : []),
    // 号码不全（C14，三态开着才有）：只看三态自动收回时打了「号码不全」的客户，再点一次取消。
    // 收在「更多筛选」里（可钉到外面）：公海筛选行 1024 宽有筛选时已满两行，摆外面会折出第三行（11-12 量过）；三态关着这一项不在
    ...(三态开 ? [{
      键: "phoneIncomplete", 名: "号码不全", 宽: 126, 默认外露: false, 有值: f.phoneIncomplete === "1",
      渲染: (style: CSSProperties) => (
        <Button style={style} className="nowrap" aria-pressed={f.phoneIncomplete === "1"} type={f.phoneIncomplete === "1" ? "primary" : "default"} ghost={f.phoneIncomplete === "1"}
          title="只看到期自动收回时号码不全的客户"
          onClick={() => apply({ phoneIncomplete: f.phoneIncomplete === "1" ? "" : "1" })}>
          号码不全{号码不全数 === null || 晚.总.态 !== "到" ? "" : ` ${号码不全数}`}
        </Button>
      ),
    }] : []),
  ], { 手机面板: true });

  /** 公海回收站开关（P-公海-09）= 入池方式筛「无效客户」，再点一次取消；和入池方式下拉同一个值、联动照旧 */
  const 回收站开 = f.quick === "无效客户";
  // 进回收站清掉 attr（池子在回收站里不亮；留着会让地址、「列」里的公海属性和计数还挂着上一个池，2-三-1）
  const 切回收站 = () => (回收站开 ? 离开回收站() : 换池({ quick: "无效客户", attr: "" }));
  /**
   * 设计语言 G-A · G1：两行固定结构——
   *   池子行：全部 / 线索池 / 商机池 / 订单池 / 客户池（数用 --count-fg 灰、等宽，0 的照摆）；最右「公海回收站」独立开关（按下态，不并进分段、不叫池），
   *     数是当前池里的（选了某一池写「（线索池 N）」）；390 池子改下拉（D34：分段横滑「订单池」露半个、「客户池」看不到）
   *   筛选行：搜索（占位写全）、入池方式（「全部入池方式」墨色，D37）、排序、更多筛选（N）、有筛选才出的重置；右端「列」。1024 不折第三行
   */
  const 池名 = (k: "全部" | 公海属性) => (
    // 池名单独一个 span：390 下拉选了值、挤的时候只截池名，后面的数照全写（globals.css .pool-pick-attr）
    <span className="pool-seg"><span className="pool-seg-k">{k}</span> <span className="pool-n">{数格("池", 属性数[k])}</span></span>
  );
  const 池选项 = (["全部", ...公海属性们] as const).map((k) => ({ value: k, label: 池名(k) }));
  const 池下拉 = (
    <FilterSelect aria-label="公海属性" className="pool-pick-attr" value={f.attr || "全部"} popupMatchSelectWidth={false}
      onChange={(v) => 点池(v === "全部" ? "" : String(v))} options={池选项} />
  );
  const 回收站钮 = (
    <Button className="pool-bin nowrap" aria-pressed={回收站开}
      title={`标了无效的客户都在这里：全员看得到、查重查得到，不会自动删${f.attr ? `；数字是${f.attr}里的` : ""}`}
      onClick={切回收站}>
      {/* 一整段字（antd 按钮里每个子元素是一格 flex，分开写会被按钮的 gap 隔开） */}
      <span>{公海回收站}{f.attr ? <span className="pool-n">（<span className="pool-bin-attr">{f.attr} </span>{数格("总", 快捷数.无效客户)}）</span> : <> <span className="pool-n">{数格("总", 快捷数.无效客户)}</span></>}</span>
    </Button>
  );
  const 返回钮 = <Button type="link" className="pool-back nowrap" onClick={() => 离开回收站()}><ArrowLeftOutlined aria-hidden /> 返回正常公海</Button>;
  const 筛选 = (
    <div className="pool-bar">
      {/* 手机（UI-1226 丑四）：池别、回收站进筛选面板，这一行只在回收站里留返回键 */}
      {手机钮 ? 回收站开 && <div className="pool-pools">{返回钮}</div> : <div className="pool-pools">
        {/* 在回收站里五个池页签收起，只留返回和回收站键（T-1109）；回正常公海走返回键 */}
        {回收站开 ? 返回钮 : 手机 ? 池下拉 : (
          <Segmented aria-label="公海属性" className="pool-seg-attr" value={f.attr || "全部"}
            onChange={(v) => 点池(v === "全部" ? "" : String(v))} options={池选项} />
        )}
        {回收站钮}
      </div>}
      <div className="pool-fl">
        <ListSearch
          value={f.keyword}
          onChange={(v) => setF({ ...f, keyword: v })}
          onSearch={(v) => apply({ keyword: v })}
          placeholder="搜客户名 / 项目名"
        />
        {筛选外露}{名单标}{批标}{进行中标}
        {手机钮 ? 手机钮(回收站开 ? null : 池下拉, <>{回收站钮}<ResetFilters 显示={在筛} onClick={reset} /></>, f.attr ? 1 : 0)
          : <>{更多筛选按钮}<ResetFilters 显示={在筛} onClick={reset} /></>}
      </div>
    </div>
  );

  /**
   * 回收站里的批量条（UI-1208g 三.1）：只有「批量恢复到公海」，服务端 恢复有效客户(ids) 一次收一批、按 能恢复 + 公海按线拦 校验（前端不猜角色）。
   * 正常公海里的领取 / 分配给同事 / 原负责人待办一起转，这里一律不出。错误原样写在条里；成功后刷新列表和计数
   */
  const 恢复批量条 = (选中: string[], 清空: () => void, 选中行: 公海行[]): ReactNode => {
    const ids = 选中行.filter(可恢复).map((r) => r.customerId);
    return (
      <Space size={6} wrap>
        <b className="pool-sel-n">已选 {选中.length} 位</b>
        <WhyOff why={!ids.length && "勾的里没有能恢复的无效客户，换勾标了无效的再试"}><Button size="small" type="primary" loading={批忙} disabled={!ids.length}
          onClick={async () => {
            if (批忙) return;
            set批忙(true);
            set批错("");
            const res = await 恢复有效客户(ids);
            set批忙(false);
            if (!res.ok) return void set批错(res.error);
            清空();
            router.refresh();
            set结果({ 文案: res.updated ? `已恢复 ${数(res.updated)} 位客户到公海，现在能领了${res.unchanged ? `；另有 ${数(res.unchanged)} 位已经恢复过` : ""}` : "这几位已经恢复过了", 没领到: [] });
          }}>
          批量恢复到公海（{数(ids.length)} 位）
        </Button></WhyOff>
        {批错 && <span className="pool-err" role="alert">{批错}</span>}
      </Space>
    );
  };

  /** 显示历史导入（E-679 / E-696）：隐藏数为 0 且未勾时不渲染（程序先上线时页面和现在一致）；已勾（如 URL 带 hist=1）仍显示以便取消勾选 */
  // 先出行时（给了 计数）勾选框按服务端随行带来的「库里有历史隐藏标记」先摆好，数没到只空后面那句（1214A-06 审稿必改 3：不等数到了才冒出来、勾一下自己消失再出现）；取消勾选时 f.hist 先清空、页面拿到的 filters.hist 还是 "1"：这一段框也留着，不先消失再出现
  const 摆历史开关 = 计数 ? !!有历史隐藏 || f.hist === "1" || filters.hist === "1" : !(隐藏历史数 === undefined || (隐藏历史数 === 0 && f.hist !== "1"));
  const 历史开关 = !摆历史开关 ? undefined : (
    <span className="pool-hist nowrap">
      <Checkbox checked={f.hist === "1"} onChange={(e) => apply({ hist: e.target.checked ? "1" : "" })}
        title="历史导入的、还没人领走也没人跟进过的公海客户默认不列（搜索时也一样）；勾上就和以前一样全列">
        显示历史导入
      </Checkbox>
      {f.hist !== "1" && (隐藏历史数 ?? 0) > 0 && <span className="pool-n" data-testid="pool-hist-n">{不含已隐藏句(隐藏历史数, 数)}</span>}
    </span>
  );

  /** G7 / D21：筛了没对上时那一句；只选了某一池、别的都没筛时说「X 池里还没有」 */
  const 只筛了池 = !!filters.attr && !filters.keyword && !filters.quick && !filters.channelId && !filters.projChannel && !filters.createdFrom && !filters.createdTo && !filters.batch && !(三态开 && filters.phoneIncomplete) && !(能看小标 && filters.poolTag) && !filters.follow && !filters.followFrom && !filters.followTo && !filters.grade;
  const 没对上话 = 只筛了池 ? `${filters.attr}里还没有`
    : filters.keyword ? `没有对得上「${filters.keyword}」的客户或项目` : "没有对得上这些筛选的客户或项目";
  /** 行下确认条 / 没领到的原因（K4）：表格展开行；客户池并成一行的照旧展开子列表 */
  const 顶行 = new Set(行.filter((r) => !r.子).map((r) => r.id));
  const 条行 = 确认条行们({ 问着, 行错, 走的, 顶行 });

  return (
    <>
      <PageHead 条线范围
        title={回收站态 ? 公海回收站 : "公海"}
        // G0：标题后挂总数（四池之和，--count-fg，同客户列表「客户 N」的位置）；跟着搜索 / 来源变，不跟池子、入池方式变。
        // 名单类标签（渠道名单 / 导入批次 / 进行中的项目）12-16 起在筛选行，不挂标题旁
        titleAside={<>{回收站态
          ? <span className="pool-head-n" title="标了无效的客户；数字是现在这一池里的">· {数格("总", 快捷数.无效客户)} 位无效客户</span>
          : <span className="pool-head-n" title="四个池加起来">{数格("池", 属性数.全部)}</span>}{回收站态 ? null : 历史开关}</>}
        // 只读角色（没有领取权限，如渠道运营）：副标题写明是总览、不是待领名单（UI-1208g 四）
        subtitle={回收站态 ? "标了无效的客户都在这里：全员看得到、查重查得到，不能直接领取" : 只读 ? "公海客户与项目总览（只读）" : "没人负责的客户和项目都在这里：领了就归你"}
        // G0：「我手上 N / 上限 M」做成右上一枚中性胶囊（--tag-bg），到上限换要人处理的橙底（--warning-bg）
        extra={持有 || 能看退回记录 ? <>{能看退回记录 && <Link className="nowrap" href="/pool/approvals#return-log">退回记录</Link>}{持有 && <span className="pool-hold nowrap" data-full={到上限 || undefined}>我手上 {持有.有} / 上限 {持有.上限}</span>}</> : undefined}
      />
      <DataList<公海行>
        白底
        页="pool"
        // 手机宽（≤767）一行一张轻卡片（P3-4）：公海里没人负责，负责人写「—」
        手机卡={{ 名: "客户", 节点: (r) => (r.进程 ? <Tag title={r.进程明细 ?? r.进程}>{r.进程}</Tag> : null), 负责人: () => null, 跟进: (r) => 行时间(r, r.最后跟进), 操作: "操作" }}
        // 进详情再回来、刷新：勾选和横滚位置还原（29R）
        回来还原
        列={列们}
        排序={点排序}
        行={行}
        空库={!库里有 && !在筛}
        // G7 / D21 空态句
        空态={别线有 ? { title: "本业务线公海里没有", hint: "别的业务线的不在这里显示", demo: false } : { title: "公海里还没有客户和项目", hint: "超时没跟进、被退回的客户和项目会出现在这里", demo: false }}
        没对上={filters.keyword && f.hist !== "1" && (隐藏历史数 ?? 0) > 0
          ? <div className="list-none" data-testid="pool-hist-empty">
              {没对上话}；{不含已隐藏句(隐藏历史数, 数)}，勾「显示历史导入」可看{" "}
              <Button type="link" size="small" onClick={() => apply({ hist: "1" })}>显示历史导入</Button>
            </div>
          : <div className="list-none">{没对上话}{!只筛了池 && <>，换个条件或点<span className="nowrap">「重置」</span>看全部</>}</div>}
        筛选={筛选}
        手机合行
        汇总={结果 || 截断 || 回收站只读 || 分线 ? (
          <>
            {回收站只读 && <div className="pool-note pool-bin-tip" role="note">{回收站只读提示}</div>}
            {结果 && <PoolResultNote 文案={结果.文案} 没领到={结果.没领到} 关={() => set结果(null)} />}
            {/* G2：13 号灰字、写数 */}
            {截断 && <div className="muted pool-cut">公海里太多了，这里只列最近入池的 {数(总数)} 条；更早的请用搜索找</div>}
          </>
        ) : undefined}
        不可勾={回收站态 ? (r) => !可恢复(r) || !!r.别线 : 分线 ? (r) => !!r.别线 : undefined}
        批量={回收站态 ? (能恢复 ? 恢复批量条 : undefined) : 只读 ? undefined : (选中, 清空, 选中行) => {
          const 键 = 选中.join(",");
          // 原型 pool.batch：选择条原地变确认，写清后果；确认后清掉勾选、顶部撤销条
          // G6：批量条同客户列表那一款（浮在底部）；条头自己写「已选 N 个」——公海一行可能是客户也可能是项目，不说「位」
          const 已选 = <b className="pool-sel-n">已选 {选中.length} 个</b>;
          if (批问 === 键) return (
            <span className="pool-batch-ask" role="group" aria-label="确认批量领取">
              {已选}
              <b>领取 {选中行.length} 个？</b>
              <span className="pool-batch-why">{领取后果(选中行).join(" · ")}</span>
              {批错 && <span className="pool-err" role="alert">{批错}</span>}
              <Button size="small" type="text" disabled={批忙} onClick={() => { set批问(null); set批错(""); }}>取消</Button>
              <Button size="small" type="primary" loading={批忙} aria-disabled={批备 !== 键} onClick={async () => {
                if (批忙 || 批备 !== 键) return;
                set批忙(true);
                set批错("");
                const res = await 动手("领取", 选中行);
                set批忙(false);
                if (!res.ok) {
                  if (res.没领到.length > 1) set结果({ 文案: res.error, 没领到: res.没领到 });
                  return void set批错(res.error);
                }
                set批问(null);
                清空();
                报(res);
              }}>确认领取</Button>
            </span>
          );
          return (
            <Space size={6} wrap>
              {已选}
              {/* 原型 pool.carry：带待办跟着这一批走，默认勾上，可当场改 */}
              {公海规则.换负责人带待办 && (
                <Checkbox className="nowrap" checked={带待办} onChange={(e) => set带待办(e.target.checked)} title="原负责人没做完的待办、跟进计划一起转给新负责人">
                  原负责人的待办、跟进计划一起转
                </Checkbox>
              )}
              {/* 「领取」是这一条唯一的主色钮 */}
              {能分配 && 分给谁.length > 0 && (
                <Button size="small" onClick={() => set选人({ 们: 选中行, 批: true, 完: 清空 })}>分配给同事</Button>
              )}
              <Button size="small" type="primary" onClick={() => { set批错(""); set批备(null); set批问(键); }}>领取</Button>
            </Space>
          );
        }}
        // 换池时先出骨架（原型 pool.attr / pool.bin），翻页、排序、搜索照旧表格内转圈
        加载中={pending && !换池中}
        替表格={换池中 ? <Skeleton 行={6} 高={14} 间距={18} className="pool-skel" 说法="正在换一池" /> : undefined}
        亮={回来的}
        // 客户池并成一行的：点行展开 / 收起（客户归别人，不跳客户页）
        行链接={(r) => (r.子 ? "" : r.种 === "项目" ? r.项目去 ?? `/projects/${r.projectId}` : `/customers/${r.customerId}`)}
        行点击={(r) => { if (r.子) 切展开(r.id); }}
        浮起操作条
        展开={{ expandedRowKeys: [...展开的, ...条行], showExpandColumn: false, rowExpandable: (r) => !!r.子 || 条行.includes(r.id), expandedRowRender: (r) => (r.子 ? 子列表(r) : 确认条(r)), expandedRowClassName: (r) => (r.子 ? "pool-sub-tr" : "pool-ask-tr") }}
        行类={(r) => [r.类 === "无效" ? "row-off" : "", 走的[r.id] ? "pool-row-leave" : "", 回来的.includes(r.id) ? "pool-row-back" : ""].filter(Boolean).join(" ") || undefined}
        // 数没到 / 取失败：总数当「多一条」，下一页能点（原来 = 当前页 × 每页，下一页是灰的，取失败时用户卡在这一页，1214A-06 可改 1）；
        // 页码只摆当前页和前后箭头（pool-page.css 靠 pool-pg-wait 收），「共 N 位」留好位置，数到了不跳（审稿「逐条回答」5）
        分页={{ 当前页, 每页: pageSize, 总数: 总等 || 总败 ? 当前页 * pageSize + 1 : 总数, 翻页, ...(总等 || 总败 ? { 单位: () => <span className="pool-pg-wait">{总败 ? 数格("总", undefined) : <>共 {数格("总", undefined)} 位客户</>}</span> } : 分项 ? { 单位: () => <>{分页总数文案(总数, 分项, 数, !!计数)}</> } : {}) }}
      />
      {后果框}
      <PoolAssignPicker
        open={!!选人}
        题={选人 ? (选人.们.length === 1 && !选人.批 ? `把「${行名(选人.们[0])}」分配给` : `把 ${选人.们.length} 个分配给`) : ""}
        人们={分给谁.map((o) => ({ ...o, ...候选信息[o.value] }))}
        取同线可选={取同线可选}
        批={选人?.批}
        后果={(名) => [`${名} 会收到通知`, 待办说法(名), 选人 && 不全数(选人.们) ? "号码不全，分出去后记得补全" : "", 选人?.批 ? "" : "8 秒内可撤销"].filter(Boolean).join(" · ")}
        做={async (id, 名) => {
          const 这次 = 选人;
          if (!这次) return;
          if (这次.批) {
            // 选好人先关选人框，再进后果框
            queueMicrotask(() => void 批分(这次.们, id, 名, 这次.完));
            return;
          }
          const r = await 动手("分配", 这次.们, id);
          if (!r.ok) return { ok: false, error: r.error };
          报(r);
        }}
        onClose={() => set选人(null)}
      />
    </>
  );
}, { 只读: true, 能分配: false, 能标无效: false, 能恢复: false });
