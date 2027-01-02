import { 号码脱敏器 } from "@/lib/biz-core/phone-mask";
import { 包库 } from "@/lib/pack-db";
import { 读人员, 读项目 } from "@/lib/pack-read";
import { requireUser } from "@/lib/auth";
import ChannelsView from "@/packs/channels/ui/ChannelsView";
import { listChannelFunnel } from "@/packs/channels/ui/actions";
import { 读统计起算日 } from "@/lib/biz-core/stats-start";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import { 有规矩 } from "@/lib/house-rules";
import { 可选项, 字典定义 } from "@/lib/biz-core/dict";
import { 读渠道分期统计, 取渠道底, 读客户数们, 读回收站用量 } from "@/packs/channels/lib/channel-stats-db";
import { 读看板底数, 读公海底数 } from "@/packs/channels/lib/channel-dash-db";
import { 读创成底 } from "@/packs/channels/lib/creator-deals-db";
import { 读市场身份 } from "@/lib/biz-core/market-detail-db";
import { 读日期段, 日期段界 } from "@/lib/custom-date-range";
import { 自定义 } from "@/packs/channels/lib/channel-dash";
import { 读渠道余额们 } from "@/packs/channels/lib/balance-read";
import { 能录投入, 能管渠道 } from "@/packs/channels/lib/channel-stats";
import { 能看归属名单, 能定协助奖 } from "@/packs/channels/lib/credit-access";
import { exportChannelCredits, listChannelCredits, readCreditPay, saveCreditPay, decideChannelAssist } from "@/packs/channels/ui/credit-actions";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/biz-core/org";
import { 读主渠道们 } from "@/lib/enterprise/channel-main";
import { 读策略, 沿用主渠道属性, 渠道不进分组统计 } from "@/lib/biz-core/channel-main-core";
import "@/packs/channels/ui/chan-kpi-cards.css";
import "@/packs/channels/ui/chan-drawer.css"; import "@/packs/channels/ui/creator-deals.css";
import "@/packs/channels/ui/chan-cell-cards.css";
import "@/packs/channels/ui/chan-default-cols.css"; import { 名字打码页 } from "@/lib/biz-core/name-mask";

const prisma = 包库("渠道");

export const dynamic = "force-dynamic";

// 老用例直接 Page() 调，不带 searchParams：当没选自定义
export default 名字打码页(async function ChannelsPage({ searchParams }: { searchParams?: Promise<{ view?: string; from?: string; to?: string }> } = {}) {
  const me = await requireUser();
  // 看板的「自定义」（11-04 P-界面-10）：地址栏 view=自定义&from=&to=，读法同数据页（缺 / 错落到本月 1 号到今天，倒过来对调）
  const sp = (await searchParams) ?? {};
  const 段 = sp.view === 自定义 ? 读日期段(sp.from, sp.to) : null;
  const 区间 = 段 ? 日期段界(段) : null;
  const 市场 = 有规矩("渠道") ? await 读市场身份(me.id) : null;
  // 打开页面不写库（11-17 复盘第 7 类）：原来这里给没挂主渠道的渠道补建同名主渠道，删了子渠道影子主渠道还留着。
  // 主渠道改在建渠道那一刻挂好（channel-main.ts 建渠道挂主）；万一还有没挂的老渠道，列表按名字归组照常显示，不补

  const [channels, users] = await Promise.all([
    prisma.channel.findMany({
      orderBy: [{ active: "desc" }, { createdAt: "desc" }],
      select: {
        id: true, name: true, phone: true, remark: true, active: true, createdAt: true, updatedAt: true,
        attr: true, platform: true, endDate: true, createdById: true,
        mainId: true, strategies: true,
        balanceLine: true, balanceLineCurrency: true,
        channelOwnerId: true,
        channelOwner: { select: { name: true } },
        // 挂的主渠道分类：「历史渠道」下的不进按渠道分组的统计（E-1186）
        main: { select: { category: true } },
      },
    }),
    /*
      走 负责人候选()，不直接查「排除管理员」。
      「渠道负责人」是必填项，而刚开的工作区里只有一个人、那个人是管理员——
      直接用严格口径的话这个下拉是空的，于是**新建渠道这条路整个走不通**（2026-09-18 报上来的）。
      候选名单里留了「没有别人时列出全部在职成员」那条回退，见 lib/enterprise/owners.ts。
    */
    负责人候选(),
  ]);

  /*
    统计一次读完（2026-10-29 渠道改版）：项目一趟、投入一趟，按渠道在内存里分组，
    口径全在 packs/channels/lib/channel-stats.ts 的 算渠道统计。原来的转介绍链汇总、雷达整个不算了——
    企业版的渠道是预设的来源清单，没有推荐链。
    统计只数「我看得见的」项目（10-30 B2）：和客户列表同一套「按组织看客户」范围，见 channel-stats-db.ts 文件头
  */
  /*
    行上「⋯ → 删除」有没有关联数据（10-30 交互规则 A）：口径照 deleteChannel——名下客户（来源或归属落在这个渠道）、录过的投入，
    有就把删除项变灰、原因写在旁边，不等点了确认才说删不了。只读，删不删照旧由 deleteChannel 判
  */
  // 历史渠道（E-1186）：列表照列、标「历史专用」，统计与看板不算它们（口径 channel-main-core.ts 渠道不进分组统计）；
  // 总数（客户总数、项目总数）不在这一页，照常计入
  const 统计渠道们 = channels.filter((c) => !渠道不进分组统计(c));
  const 渠道ids = 统计渠道们.map((c) => c.id);
  // 项目、投入、名单落点只读一趟，列表统计和看板共用（11-18 提速：原来两边各读一遍，渠道页比别的页慢一截）
  const 底 = 取渠道底(渠道ids, me);
  // 新建、编辑、停用、删除给谁摆（10-30 B1）：和 actions.ts 的 挡管 同一个口径；团队版照旧谁都摆。回收站也看它
  const 可管 = (async () => !有规矩("渠道") || 能管渠道(await 读组织(), me))();
  const [统计, 看板底数, 创建人们, 属性选项, 客户数, 投入笔数, 挂项目, 能录, 能管, 公海底数, 圈里的人, 主渠道们, 策略选项, 创成, 回收] = await Promise.all([
    // 带上是谁在看：每个数点进项目列表能看到几条（名单），对不上的抽屉里写一句
    // 列表统计跟看板时间段（2D）：同一趟取数按 本月 / 本季 / 全部（带了自定义再加那一段）各算一份，界面跟看板的档换
    读渠道分期统计(统计渠道们, new Date(), 区间, me, 底),
    // 总览看板（11-03）：每个渠道 × 本月 / 本季 / 全部（带了「自定义」再加那一段）的底数，界面按列表的筛选结果再合，口径见 channel-dash.ts；
    // 带上是谁在看：TOP5 每行拆「项目列表里 N 条、另 M 条在公海」（11-11）
    有规矩("渠道") ? 读看板底数(渠道ids, new Date(), 区间, me, 底) : Promise.resolve(null),
    读人员("渠道").user.findMany({
      where: { id: { in: [...new Set(channels.map((c) => c.createdById).filter((x): x is string => Boolean(x)))] } },
      select: { id: true, name: true },
    }),
    // 不是企业版（单测里）字典是空的，退回默认那五项，表单照样能选
    有规矩("渠道") ? 可选项("channelAttr") : Promise.resolve([...字典定义.channelAttr.默认]),
    // 数全部客户（和 deleteChannel 一样不按「按组织看客户」限定），不然别人名下有客户的渠道删除项不变灰
    读客户数们(),
    prisma.entChannelInvest.groupBy({ by: ["channelId"], _count: { _all: true } }),
    // 项目来源挂在渠道上的项目（11-03 A1-1），同样数全部
    看全部(() => 读项目("渠道").project.groupBy({ by: ["channelId"], where: { channelId: { not: null } }, _count: { _all: true } })),
    // 行上「录投入」给谁摆：和 挡投入 同一个口径
    (async () => (有规矩("渠道") ? 能录投入(await 读组织(), me) : me.role === "ADMIN"))(),
    可管,
    // 进公海那一段（11-04 P-界面-09）：只给市场成员 / 市场管理，按创建人归
    市场 ? 读公海底数(渠道ids, 市场.圈, new Date(), 区间) : Promise.resolve(null),
    市场?.视角 === "市场管理" ? 读人员("渠道").user.findMany({ where: { id: { in: 市场.圈 } }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    有规矩("渠道") ? 读主渠道们() : Promise.resolve([]),
    有规矩("渠道") ? 可选项("channelStrategy") : Promise.resolve([] as string[]),
    有规矩("渠道") ? 读创成底(渠道ids, new Date(), 区间, me, 底) : Promise.resolve(null),
    // 回收站里还用着的，删除项一样先灰（T-1623）
    可管.then((能) => (能 ? 读回收站用量() : null)),
  ]);
  const 余额们 = await 读渠道余额们(channels, { ids: 渠道ids, 投入们: (await 底).投入们 });
  const 创建人 = new Map(创建人们.map((u) => [u.id, u.name]));
  const 投入数 = new Map(投入笔数.map((x) => [x.channelId, x._count._all]));
  const 项目数 = new Map(挂项目.map((x) => [x.channelId, x._count._all]));

  const 没填属性 = new Set(channels.filter((c) => !c.attr?.trim()).map((c) => c.id));
  const 号 = await 号码脱敏器();
  // 启用了「数据核算起始时间」：点数字进去的名单带 ss=1，套同一个起算条件（数 = 名单条数）
  const 起算开 = !!(await 读统计起算日());
  return (
    <ChannelsView
      取名单={listChannelFunnel}
      起算开={起算开}
      users={users}
      属性选项={属性选项}
      能录={能录}
      能管={能管}
      取归属={(await 能看归属名单(me)) ? { 取: listChannelCredits, 导: exportChannelCredits, 钱: { 读: readCreditPay, 存: saveCreditPay }, 定: (await 能定协助奖(me)) ? decideChannelAssist : undefined } : undefined}
      看板底数={看板底数}
      看板段={段}
      创成={创成}
      主渠道们={主渠道们}
      两层={有规矩("渠道")}
      策略选项={策略选项}
      公海={市场 && 公海底数 ? { 底: 公海底数, 视角: 市场.视角, 创建人们: 圈里的人 } : null}
      // 子渠道自己没填属性的沿用主渠道的（迁移 118，P-渠道-11）：列表、属性筛选、看板「按属性分布」吃的都是沿用后的；只读时带出，不回写
      rows={沿用主渠道属性(channels, 主渠道们).map((c) => ({
        id: c.id,
        name: c.name,
        // 表单里不再问电话，编辑时原样交回去（打码的由 认回打码号 认回原号，不会被抹掉）
        phone: 号(c.phone),
        remark: c.remark,
        active: c.active,
        attr: c.attr,
        属性沿用: 没填属性.has(c.id),
        platform: c.platform,
        mainId: c.mainId,
        strategies: 读策略(c.strategies),
        endDate: c.endDate ? c.endDate.toISOString() : null,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
        createdByName: c.createdById ? 创建人.get(c.createdById) ?? null : null,
        channelOwnerId: c.channelOwnerId,
        channelOwnerName: c.channelOwner.name,
        历史专用: 渠道不进分组统计(c) || undefined,
        统计: 统计.全部[c.id],
        余额: 余额们.get(c.id),
        提醒线: c.balanceLine,
        提醒线币种: c.balanceLineCurrency,
        // 看板才有时间段（企业版）；全部那一份就是上面的 统计，不重复带
        ...(看板底数 && !渠道不进分组统计(c) ? { 期统计: { 本月: 统计.本月[c.id], 本季: 统计.本季[c.id], ...(统计.自定义 ? { 自定义: 统计.自定义[c.id] } : {}) } } : {}),
        客户数: 客户数.get(c.id) ?? 0,
        投入数: 投入数.get(c.id) ?? 0,
        项目数: 项目数.get(c.id) ?? 0,
        回收客户数: 回收?.客户.get(c.id) ?? 0,
        回收项目数: 回收?.项目.get(c.id) ?? 0,
      }))}
    />
  );
});
