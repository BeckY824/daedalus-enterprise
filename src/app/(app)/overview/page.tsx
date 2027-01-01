import { 名下事项够不着 } from "@/lib/enterprise/follow-perm";
import { 签约叫 } from "@/lib/business-config";
import { requireUser } from "@/lib/auth";
import { dayjs } from "@/lib/utils";
import ReportsView from "@/packs/board/ui/reports/ReportsView";
import { 加载复盘 } from "@/packs/board/ui/overview/data";
import { 视图们, type 视图 } from "@/packs/board/ui/overview/views";
import DataShell from "@/packs/board/ui/overview/DataShell";
import { 唯一负责人 } from "@/lib/enterprise/owners";
import { getBusiness } from "@/lib/business";
import { 企业版只用项目 } from "@/lib/biz-core/project-only";
import { 数没填签约两类 } from "@/lib/enterprise/home-cards-db";
import { 项目现在, 项目一段 } from "@/packs/board/ui/overview/project-stats"; import { 数据页批次 } from "@/packs/board/ui/overview/import-batches";
import { 带三率 } from "@/lib/enterprise/response-rates";
import { 数已排除历史导入 } from "@/lib/biz-core/history-hide";
import { 批次参数, 范围含六万批 } from "@/lib/project-core/import-batch";
import { 读统计起算日 } from "@/lib/biz-core/stats-start";
import 起算小字 from "@/packs/board/ui/overview/SinceNote";
import { ProjectNowView, ProjectPeriodView } from "@/packs/board/ui/overview/ProjectStatsView";
import BoardTodos from "@/packs/board/ui/overview/BoardTodos";
import BoardProjectNext from "@/packs/board/ui/overview/BoardProjectNext";
import { 复盘项目下一步逾期of } from "@/packs/board/lib/board-project-next-db";
import "@/packs/board/ui/overview/review-cards.css";
import OverdueFollowList from "@/packs/board/ui/overview/OverdueFollowList";
import { 看板的人 } from "@/lib/biz-core/board-member";
import { 复盘待办of, 复盘看板of } from "@/packs/board/lib/board-todos-db";
import { 读页签, 读卡, 读页码, 读布局 } from "@/packs/board/lib/board-todos";
import { 读卡点看板筛, 读沟通段, 读沟通方式, 读沟通档, 读主题范围, 读主题状态 } from "@/packs/board/lib/review-tabs";
import { 多位串 } from "@/lib/biz-core/board-pick";
import { 带人串 } from "@/components/overview/drill-one";
import { 复盘主题of } from "@/lib/enterprise/review-topics";
import { 有规矩 } from "@/lib/house-rules";
import { 将回公海of, 缺沟通of, 复盘概况of, 客户分布of, 按人异常of, 超时未跟项目of } from "@/packs/board/lib/review-extras-db";
import { 复盘沟通of, 复盘点阵of } from "@/packs/board/lib/review-tabs-db";
import FollowDots from "@/components/FollowDots";
import { 卡点看板, 卡点给界面 } from "@/lib/biz-core/blocker";
import BoardBlockers from "@/packs/board/ui/overview/BoardBlockers";
import BoardTalks from "@/packs/board/ui/overview/BoardTalks";
import BoardTopics from "@/packs/board/ui/overview/BoardTopics";
import BoardEffTalk from "@/packs/board/ui/overview/BoardEffTalk";
import "@/packs/board/ui/overview/eff-talk.css";
import { 读周数, 读哪一周, 读状态 } from "@/packs/board/lib/eff-talk";
import { 有效沟通of, 有效沟通钻取of } from "@/packs/board/lib/eff-talk-db";
import { 读组织 } from "@/lib/biz-core/org";
import { 补项目去 } from "@/lib/project/customer-detail-direct"; import { 项目链接们 } from "@/lib/biz-core/project-links";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 统计按未收窄范围算 } from "@/lib/biz-core/coach-scope-stats";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只读角色, 是系统管理员 } from "@/lib/biz-core/permissions";
import { 读日期段, 日期段界, 日期段粒度, 日期段叫法, type 日期段 } from "@/lib/custom-date-range";
import { 名字打码页 } from "@/lib/biz-core/name-mask";

export const dynamic = "force-dynamic";

type SP = Promise<{ view?: string; from?: string; to?: string; currency?: string; ownerId?: string; tab?: string; f?: string; kind?: string; t?: string; tf?: string; tt?: string; p?: string; lay?: string; m?: string; bm?: string; bo?: string; br?: string; bt?: string; bi?: string; bp?: string; tv?: string; team?: string; line?: string; tw?: string; ts?: string; ew?: string; eg?: string; eo?: string; ek?: string; es?: string; batch?: string }>;

/**
 * 「数据」——看数的唯一入口。
 *
 * 以前有三处：首页那个看板、`/overview`、原来的复盘页，外加两个各自独立的问答框。
 * 新来的人分不清该去哪儿，老用户也记不住哪个数在哪一页。现在合成一页三视图：
 *   现在 —— 此刻的状态：指标、漏斗、业绩排行、盯盘
 *   本月 —— 这个月签了多少，按天铺开，按人和渠道拆
 *   本年 —— 今年的走势，按月铺开
 *   自定义 —— from= to= 两个日历日（两头都算），62 天以内按天铺、再长按月（V3.5.1 P-界面-10）
 * 原来复盘页的老书签由 proxy.ts 转到「本年」（页面 11-15 删了）。
 */
async function DataPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const sp = await searchParams;
  const view: 视图 = (视图们 as readonly string[]).includes(sp.view ?? "") ? (sp.view as 视图) : "现在";

  // 企业版只用项目：三个视图都按项目数（10-26 用户：「「数据」页改成按项目统计」）
  if (await 企业版只用项目()) return <项目复盘 view={view} user={user} sp={sp} />;

  // 不按项目时的「现在」原来是老数据看板（Board），10-28 删了（企业版只用项目，到不了），落到「本月」
  const 业务 = await getBusiness();
  const 按 = 签约叫(业务) === "订单" ? "按订单确认日期算" : "按签约日期算";
  const 一段 = 这一段(view, sp);
  const 口径 = `${一段.口径}，${按}`;

  const 本位币 = 业务.currency;
  const [数, 唯一] = await Promise.all([
    加载复盘(一段.from, 一段.to, 一段.粒, { 想看: sp.currency?.toUpperCase(), 本位币 }),
    唯一负责人(),
  ]);
  const 只有一个人 = 唯一 !== null && [...数.bySales, ...数.byChannelOwner].every((r) => r.id === 唯一 || r.id === "__none__");
  return (
    <DataShell view={view} 段={一段.段}>
      <ReportsView {...数} 口径={口径} 单人={只有一个人} />
    </DataShell>
  );
}

/**
 * 按项目数的复盘页（P15）。四个页签（P7 U-复盘-01，10-31）：「任务」（默认，键 todo）｜「卡点」｜「沟通」｜「数据」，地址栏 tab= 记着；
 * 只取当前页签要的数——在「任务」不查图表，在「数据」不查待办，卡点、沟通各查各的。
 * 按成员看：管理层地址栏 ownerId 选人（下拉在 DataShell，页签上面、两个页签共用），业务员强制只看自己；
 * 只看某一个人时，图表、按负责人那张表（藏掉）和待办都只数他的。
 * 默认「全部」（10-29 定稿）：总管理 / 管理员 = 所有人；别的上级 = 自己 + 实线下属整条链 + 虚线下属（看板的人 的 谁，同项目列表的负责人范围），
 * 这一圈在服务端按负责人筛，地址栏塞别人的 id 也只回落到「全部」。
 */
async function 项目数据({ view, user, sp }: { view: 视图; user: { id: string; role: string }; sp: Awaited<SP> }) {
  // 起算日：设了数据核算起始时间，名单 / 卡片页签顶上加一行小字（没设 = null，不渲染）；和看谁的互不依赖，一起查
  const [人, 起算日] = await Promise.all([看板的人(user, sp), 读统计起算日()]);
  const 只看 = 人.只看;
  const 多位 = 多位串(人.选, 只看);
  const 带人 = 带人串(多位, !!人.选, 只看);
  const 范围 = 只看 ?? 人.谁;
  // 我 = 「我的 / 团队」快捷分段用（只是下拉的快捷键，范围还是 看板的人 定）
  const 选人 = 人.选项 ? { 选项: 人.选项, 当前: 只看 ?? "", 我: user.id, 选: 人.选, 团队: 人.团队, 业务线: 人.业务线 } : undefined;
  const 页签 = 读页签(sp.tab, sp.view);

  if (页签 === "todo" && sp.f === "overdue-follow") {
    // 数据页签「超时未跟」列的钻取：范围同表（看板的人 兜底，不扩大）
    const 行们 = await 超时未跟项目of(范围);
    const 去 = await 项目链接们(user, 行们?.map((r) => r.id) ?? []);
    return (
      <DataShell view={view} 项目 选人={选人} 页签="todo">
        <起算小字 日={起算日} 去="计划页" />
        <OverdueFollowList 行们={行们} 项目去={去} 返回={`/overview?tab=todo${sp.ownerId ? `&ownerId=${encodeURIComponent(sp.ownerId)}` : ""}${sp.team ? `&team=${encodeURIComponent(sp.team)}` : ""}${sp.line ? `&line=${encodeURIComponent(sp.line)}` : ""}${sp.batch ? `&batch=${encodeURIComponent(sp.batch)}` : ""}`} />
      </DataShell>
    );
  }

  if (页签 === "todo") {
    const 卡 = 读卡(sp.f);
      // 「全部待办」默认三列看板（lay=list 回到表格）；四张卡筛的时候照旧是表格（首页链接 f=today 落表格）
    const 布局 = 卡 === "all" ? 读布局(sp.lay) : "list";
    const [d, 板, 回公海, { 只读, 管理员 }, 够不着, 项目逾期] = await Promise.all([
      // 我 = 去项目的直接给客户页地址（跳转优化 PR-A：不经过 /projects/<id> 的重定向，那段正文空约 130ms）
      布局 === "list" ? 复盘待办of(范围, { 卡, 页: 读页码(sp.p), 我: user }) : undefined,
      布局 === "board" ? 复盘看板of(范围, { 我: user }) : undefined,
      将回公海of(范围, undefined, user),
      // 只读角色（业务角色只读管理员 / 销售教练）不摆「勾完成」：只认业务角色，同服务端那道（permissions.ts 只读角色）
      权限组织().then((org) => ({ 只读: 只读角色(user, org), 管理员: 是系统管理员(user, org) })),
      // 销售管理等上级看下属客户上的事项只能看（客户事项挡）：不给勾，同计划页（E-1005 批 2 实操）
      名下事项够不着(user),
      // T-0562：下属（范围里的人）名下逾期的项目下一步，只在「逾期 / 全部待办」摆；口径同日程页
      卡 === "overdue" || 卡 === "all" ? 复盘项目下一步逾期of(范围, user) : { 总数: 0, 行: [] },
    ]);
    return (
      <DataShell view={view} 项目 选人={选人} 页签="todo">
        <起算小字 日={起算日} 去="计划页" />
        <BoardTodos 多位={带人} 数={d} 看板={板} 布局={布局} 回收={回公海.提醒} 回收项目={回公海.预警} 卡={卡} 只看自己={只看 === user.id} 看全员={只看 !== user.id} 范围词={只看 === user.id ? "我的" : 人.选 ? "所选成员" : "团队"} 只读={只读} 我id={user.id} 我是系统管理员={管理员} 改不了的客户={够不着.改不了} 我负责项目的客户={够不着.我负责项目的客户} />
        <BoardProjectNext 行={项目逾期.行} 总数={项目逾期.总数} 范围词={只看 === user.id ? "我的" : 人.选 ? "所选成员" : "团队"} 只有我={只看 === user.id} />
      </DataShell>
    );
  }

  // 卡点、沟通：范围同上，用 看板的人 的 谁（选了人 = [他]；总管理、管理员看全部 = 不限）
  const 谁 = 只看 ? [只看] : 人.谁;
  // 卡点（11-01 B15）：三栏看板，谁看得到按卡点的角色开关（只看自己 / 可看全部），不跟上面的人员选择走；
  // 选人照传，只为人员那一行留在原地（DataShell 在卡点页签把它变淡、点不了），切页签整页不往上跳
  if (页签 === "block") {
    const 筛 = 读卡点看板筛(sp);
    const d = await 卡点看板(user, 筛);
    // 卡上的项目名直接链到项目页会跳去的地址（同上）：三栏一次算
    const 链 = await 项目链接们(user, [...d.栏.待接受, ...d.栏.处理中, ...d.栏.已解决].map((b) => b.projectId));
    const 给界面 = (b: Parameters<typeof 卡点给界面>[0]) => ({ ...卡点给界面(b), 项目去: 链.get(b.projectId) });
    return (
      <DataShell view={view} 项目 选人={选人} 页签="block">
        <起算小字 日={起算日} />
        <BoardBlockers
          开={d.开}
          全部={d.全部}
          栏={{ 待接受: d.栏.待接受.map(给界面), 处理中: d.栏.处理中.map(给界面), 已解决: d.栏.已解决.map(给界面) }}
          已解决共={d.已解决共}
          统计={d.统计}
          项目们={d.项目们}
          原因们={d.原因们}
          筛={筛}
          能管={d.能管}
        />
      </DataShell>
    );
  }
  // 沟通页签的档：企业版才有「主题」「有效沟通」，别的当「沟通」
  const 档 = 页签 === "talk" && 有规矩("看板") ? 读沟通档(sp.tv) : "talk";
  if (档 === "eff") {
    // 「沟通」页签里的「有效沟通」一档（T-0206）：每人每周有效 / 无效条数 + 超时被转走；范围同「沟通」页签（谁），点数进去看那些沟通
    const 周数 = 读周数(sp.ew);
    const d = await 有效沟通of(谁, { 周数, 组: sp.eg, org: await 读组织() });
    const 哪周 = 读哪一周(sp.ek, d.周们);
    const 状态 = 读状态(sp.es);
    const 钻 = sp.eo ? { 数: await 有效沟通钻取of(谁, { 人: sp.eo, 周们: d.周们, 哪周, 状态, 页: 读页码(sp.p), 我: user }), 人: sp.eo, 哪周, 状态 } : null;
    return (
      <DataShell view={view} 项目 选人={选人} 页签="talk">
        <起算小字 日={起算日} />
        <BoardEffTalk 数={d} 周数={周数} 钻={钻} />
      </DataShell>
    );
  }
  if (档 === "topic") {
    // 「沟通」页签里的「主题」一档（教练主题，11-17）：全部 = 这一圈负责的项目上的，每条再过 能看主题
    const 范围档 = 读主题范围(sp.tw);
    const 状态 = 读主题状态(sp.ts);
    const 原 = await 复盘主题of(user, 谁, { 范围: 范围档, 状态, 页: 读页码(sp.p) });
    const d = { ...原, 行: await 补项目去(user, 原.行, (r) => r.projectId) };
    return (
      <DataShell view={view} 项目 选人={选人} 页签="talk">
        <起算小字 日={范围档 === "wait" ? null : 起算日} />
        <BoardTopics 数={d} 范围={范围档} 状态={状态} />
      </DataShell>
    );
  }
  if (页签 === "talk") {
    const 段 = 读沟通段(sp.t);
    // 自定义（t=custom）：tf= tt= 两头都算，缺 / 错 = 本月 1 号到今天
    const 区间 = 段 === "custom" ? 读日期段(sp.tf, sp.tt) : undefined;
    const 方式 = 读沟通方式(sp.m);
    // 点阵只跟人员选择走，不跟时间段、方式（它自己固定 28 天）
    const [原, 缺, 点阵] = await Promise.all([复盘沟通of(谁, { 段, 区间, 方式, 页: 读页码(sp.p), 我: user }), 缺沟通of(范围, user), 复盘点阵of(谁)]);
    const d = { ...原, 行: await 补项目去(user, 原.行, (r) => r.projectId) };
    return (
      <DataShell view={view} 项目 选人={选人} 页签="talk">
        <起算小字 日={起算日} />
        <BoardTalks 多位={带人} 点阵={<FollowDots 数={点阵} />} 数={d} 段={段} 区间={区间} 方式={方式} 缺={缺} 只看自己={只看 === user.id} 有主题={有规矩("看板")} />
      </DataShell>
    );
  }

  // 导入批次（11-19，lib/project-core/import-batch.ts）：看得到全部的人（总管理、管理员）才有这个下拉；地址栏 batch= 只认库里有的批次，别的当「全部」
  const [业务, { 批, 下拉: 批次 }] = await Promise.all([getBusiness(), 数据页批次(人.全看, sp.batch)]);
  const 本位币 = 业务.currency;
  const 链批 = 批次参数(批) || undefined;
  // 启用了数据核算起始时间：卡片、名字点进名单带 ss=1，名单套同一个起算条件（数字 = 名单条数）
  const 起算开 = !!起算日;
  if (view === "现在") {
    // 统计汇总（含概况、客户分布、按人异常）按未收窄范围算：设了名单的教练汇总数不变，点进去的名单才收窄（coach-scope-stats.ts）
    const [数, 唯一, 概况, 规则, 客户, 已排除, 异常] = await 统计按未收窄范围算(() => Promise.all([项目现在(本位币, 范围, 批, user), 唯一负责人(), 复盘概况of(范围, user, 本位币), 生效组织规则(), 客户分布of(范围), 范围含六万批(批) ? 数已排除历史导入() : 0, 按人异常of(范围)]));
    return (
      <DataShell view={view} 项目 选人={选人} 页签="data" 批次={批次}>
        <ProjectNowView 限人={!带人 && 范围 !== undefined} 多位={带人} 异常数={异常} 已排除历史导入={已排除} 数={数} 本位币={本位币} 概况={概况} 客户={客户} 出口叫法={规则.阶段.出口叫法} 批次={链批} 起算={起算开} 单人={!!只看 || (唯一 !== null && 数.按人.every((r) => r.id === 唯一))} />
      </DataShell>
    );
  }
  const 一段 = 这一段(view, sp);
  // 没填签约那两个数照旧不在「未收窄范围」里算，和上面这组一起查
  const [[数, 唯一, 规则, 已排除, 异常], 没填] = await Promise.all([
    统计按未收窄范围算(() => Promise.all([项目一段(一段.from, 一段.to, 一段.粒, 本位币, 范围, 批, user).then((d) => 带三率(d, { from: 一段.from, to: 一段.to, 现在: dayjs().toDate(), 只看: 范围, 批 })), 唯一负责人(), 生效组织规则(), 范围含六万批(批) ? 数已排除历史导入() : 0, 按人异常of(范围)])),
    数没填签约两类(user, { 人: 范围, 批, 段: { gte: 一段.from, lte: 一段.to } }),
  ]);
  return (
    <DataShell view={view} 项目 选人={选人} 页签="data" 段={一段.段} 批次={批次}>
      <ProjectPeriodView 多位={多位} 只看人={只看 ?? undefined} 未填签约={没填.没算} 暂按签约={没填.暂按} 异常数={异常} 已排除历史导入={已排除} 数={数} 本位币={本位币} 口径={一段.口径} 出口叫法={规则.阶段.出口叫法} 批次={链批} 起算={起算开} 单人={!!只看 || (唯一 !== null && 数.按人.every((r) => r.id === 唯一))} />
    </DataShell>
  );
}

/**
 * 「本月」「本年」「自定义」看哪一段（「现在」不走这里；不按项目时「现在」落到本月）。
 * 自定义的 段 给 DataShell 回显在 RangePicker 上（地址栏缺 / 错时回显的是落到的默认那段）
 */
function 这一段(view: 视图, sp: { from?: string; to?: string }): { from: Date; to: Date; 粒: "day" | "month"; 口径: string; 段?: 日期段 } {
  if (view === "自定义") {
    const 段 = 读日期段(sp.from, sp.to);
    return { ...日期段界(段), 粒: 日期段粒度(段), 口径: 日期段叫法(段), 段 };
  }
  const now = dayjs();
  const 本年 = view === "本年";
  return {
    from: (本年 ? now.startOf("year") : now.startOf("month")).toDate(),
    to: (本年 ? now.endOf("year") : now.endOf("month")).toDate(),
    粒: 本年 ? "month" : "day",
    口径: 本年 ? `${now.year()} 年` : now.format("YYYY 年 M 月"),
  };
}

/** 名字里的手机号按看的人打码（T-1099）。里层的异步组件渲染在外层套壳之后，单独套一次 */
const 项目复盘 = 名字打码页(项目数据);
export default 名字打码页(DataPage);
