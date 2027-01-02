import { 规整公海属性, 是快捷, 规整排序, 默认排序 } from "@/lib/enterprise/unified-pool";
import { 阶段们 } from "@/lib/project-core/stage-dict";
import { 是跟进档 } from "@/lib/enterprise/pool-follow-filter";
import { 是日期 } from "@/lib/custom-date-range";
import { 读批次, 批次参数 } from "@/lib/project-core/import-batch";

/** 公海页地址栏（page.tsx 的 searchParams）：attr 公海属性、quick 快捷按钮、sort pooled / follow / created，其余见各字段 */
export type 公海页地址 = { keyword?: string; attr?: string; quick?: string; sort?: string; channelId?: string; page?: string; pageSize?: string;
  /** 渠道名单（渠道页「另 M 条在公海」点进来，11-11）：项目来源渠道（项目没填跟客户来源）+ 同口径的阶段；按项目一条一行 */
  projChannel?: string; phase?: string;
  /** 项目创建时间（渠道看板 TOP5 点进来带时间段，11-11）：两个日历日，北京日，和项目列表同名同读法；带了也按项目一条一行 */
  createdFrom?: string; createdTo?: string;
  /** =1：渠道分档点进来的，按创建时间筛时排掉补建的项目（同项目列表 onlyNew） */
  onlyNew?: string;
  /** =1：渠道页「关联线索」、数据页「公海里还有 N 个」点进来的，只看没结局的（同项目列表 open） */
  open?: string;
  /** =1：数据页点进来、启用了数据核算起始时间时带，名单套同一个起算条件 */
  ss?: string;
  /** 号码不全（三态 T10）：=1 只看三态自动收回时打了「号码不全」的客户 */
  phoneIncomplete?: string;
  /** 导入后未沟通即放回小标（E-604 三）：=1 只看带小标的；只对销售管理、总管理、系统管理员生效，别人带了服务端忽略 */
  poolTag?: string;
  /** 显示历史导入（E-679）：=1 把默认隐藏的历史导入客户也列出来；翻页、换池、改筛选都按 filters 重拼地址（url-filters.ts），所以要回给界面 */
  hist?: string;
  /** 最后一条跟进时间（E-679 阶段 3）：follow 快选档（7 / 30 / 90 / over90 / over180 / none），followFrom / followTo 自定义起止日（北京日）；快选优先 */
  follow?: string; followFrom?: string; followTo?: string;
  /** 导入批次（11-19，lib/project-core/import-batch.ts）：数据页「公海里还有 N 个」点进来带的；带了按项目一条一行，同项目列表 batch */
  batch?: string;
  /** 认领评级 A / B / C（T-1176），开关开着页面才摆 */
  grade?: string };

/**
 * 公海页认地址栏，读成筛选（服务端取数用，也原样回给界面当 filters）。
 * open / onlyNew 不进筛选栏、不算「在筛」，但要跟着 filters 回给界面：界面翻页、换池、改筛选都按 filters 重拼地址（url-filters.ts），
 * 不回显就在第一次翻页时丢了，名单里混进已结束的项目，条数和点进来的那张卡对不上（审查 #368）
 */
export function 读公海页筛(sp: 公海页地址) {
  return {
    keyword: (sp.keyword ?? "").trim(),
    attr: 规整公海属性(sp.attr),
    quick: 是快捷(sp.quick) ? sp.quick : "",
    // 默认排序不写进地址：筛选栏的「重置」看得出没在筛
    sort: sp.sort && 规整排序(sp.sort) === sp.sort ? sp.sort : "",
    channelId: (sp.channelId ?? "").trim(),
    projChannel: (sp.projChannel ?? "").trim(),
    // 阶段只认三个，认不出的当没筛（同项目列表 阶段进程条件）
    phase: 阶段们.includes(sp.phase as never) ? sp.phase! : "",
    // 写错的那头当没给（custom-date-range.ts 创建时间段 同样认）
    createdFrom: 是日期(sp.createdFrom) ? sp.createdFrom : "",
    createdTo: 是日期(sp.createdTo) ? sp.createdTo : "",
    phoneIncomplete: sp.phoneIncomplete === "1" ? "1" : "",
    poolTag: sp.poolTag === "1" ? "1" : "",
    hist: sp.hist === "1" ? "1" : "",
    follow: 是跟进档(sp.follow) ? sp.follow : "",
    followFrom: 是日期(sp.followFrom) ? sp.followFrom : "",
    followTo: 是日期(sp.followTo) ? sp.followTo : "",
    // 认不出的当没筛
    batch: 批次参数(读批次(sp.batch)),
    onlyNew: sp.onlyNew === "1" ? "1" : "",
    open: sp.open === "1" ? "1" : "",
    // 数据页点进来、启用了数据核算起始时间时带：名单套同一个起算条件，随翻页回传
    ss: sp.ss === "1" ? "1" : "",
    grade: sp.grade === "A" || sp.grade === "B" || sp.grade === "C" ? sp.grade : "",
  };
}
export type 公海页筛 = ReturnType<typeof 读公海页筛>;

/** 按项目一条一行（渠道名单 / 创建时间 / 导入批次 / 只带 open=1 的数据页「公海里还有 N 个」）：这几样有一样就是 */
export const 按名单 = (f: Pick<公海页筛, "projChannel" | "createdFrom" | "createdTo" | "batch" | "open">) => !!(f.projChannel || f.createdFrom || f.createdTo || f.batch || f.open);

/** 筛选 → 读公海页 的参数：页面（pool-body.tsx）和 X³（lib/agent/pool-page-scope.ts）共用。客户三态关着时「号码不全」当没筛（P-界面-19 ⑦） */
export const 公海页读参 = (筛: 公海页筛, 三态开: boolean) => ({
  筛选: { 属性: 筛.attr, 快捷: 筛.quick, 排序: 筛.sort, keyword: 筛.keyword, 来源: 筛.channelId, 号码不全: 三态开 ? 筛.phoneIncomplete : "", 导入未沟通: 筛.poolTag, 显示历史导入: 筛.hist, 跟进档: 筛.follow, 跟进起: 筛.followFrom, 跟进止: 筛.followTo, 评级: 筛.grade },
  名单: 按名单(筛) ? { channelId: 筛.projChannel, phase: 筛.phase, createdFrom: 筛.createdFrom, createdTo: 筛.createdTo, onlyNew: 筛.onlyNew, open: 筛.open, batch: 筛.batch, ss: 筛.ss } : undefined,
});

/**
 * 后到的数的两把键（1214A-06 审稿必改 2）：池键 = 四个池的数、被隐藏数，只随关键词 / 来源 / 号码不全 / 小标 / 显示历史 / 跟进 / 名单变；
 * 总键 = 池键再加池、入池方式（总数、入池方式的数、号码不全、本线 / 别线跟着池和入池方式变），再加「是不是默认排序」：
 * 「公海按业务线」开着时，换成按字段排序别线行整个不出、总数跟着变（unified-pool-db 用了字段），所以默认 ↔ 非默认要算键变；
 * 非默认排序之间互换、翻页不进键：键没变就留旧数，不先变空
 */
export function 公海计数键(筛: Record<string, unknown>): { 池: string; 总: string } {
  const 去 = (o: Record<string, unknown>, 们: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !们.includes(k)));
  const 排序是默认 = !筛.sort || 筛.sort === 默认排序;
  return { 池: JSON.stringify(去(筛, ["attr", "quick", "sort"])), 总: JSON.stringify({ ...去(筛, ["sort"]), 默认排序: 排序是默认 }) };
}
