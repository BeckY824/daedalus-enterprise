import { redirect } from "next/navigation";
import { 后售项目们 } from "@/lib/project/after-sale";
import { 我放出去的公海客户 } from "@/lib/owner-log-db";
import { prisma, defaultClient } from "@/lib/prisma";
import { 待分配不能转让, 待分配占位的客户 } from "@/lib/enterprise/await-assign"; import { 客户在市场手里 } from "@/lib/enterprise/market-transfer";
import { requireUser } from "@/lib/auth";
import CustomersView from "./CustomersView";
import "./cust-default-cols.css";
import VerifyInbox from "../projects/VerifyInbox";
import HandoverPending from "./HandoverPendingLazy"; import { Fragment } from "react"; import LandingNote from "@/components/LandingNote";
import { 待确认的交接 } from "./handover-actions";
import { 企业版 } from "@/lib/enterprise/switch";
import { 公海页能搜到几位 } from "@/lib/enterprise/unified-pool-db";
import { 负责人候选, 公海分配候选 } from "@/lib/owners";
import { 暂停置灰话们, 只留候选的暂停话, 手工退回放行们 } from "@/lib/enterprise/leave-manual-assign";
import { 取同线可选人, 取标签线数 } from "./pick-actions";
import { 可选渠道 } from "@/lib/options";
import { 带常用 } from "@/lib/enterprise/channel-recent";
import { 号码脱敏器按客户 } from "@/lib/enterprise/phone-mask";
import { 离职交接概况 } from "@/lib/enterprise/offboard-handover";
import { 重复客户处理待办数 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import { 疑似重复页 } from "@/lib/enterprise/dupe-groups"; import { llmEnabled } from "@/lib/llm";
import { 金额能排 } from "@/lib/enterprise/amount-sort-gate"; import { 客户节点分页 } from "./node-sort-page"; import { 规整多选条件 } from "./multi-filters";
import { 客户筛选条件, 客户行字段, 成列表行, 客户金额分页, 在看子集, 只按页签, 关键词分页, 按序取客户行, 客户排序, 客户转入分页, 取转入时间, 认得的xf, 按排好的ids取行 } from "./query"; import { 待跟排序ids, 带到期 } from "@/lib/enterprise/customer-due-list";
import type { Prisma } from "@/generated/prisma";
import { 规整币种 } from "@/lib/currency";
import { 号码藏着 } from "@/lib/search-keyword";
import { 自动掉公海, 客户页签数 } from "@/lib/pool-db";
import { 看得到的下拉值 } from "@/lib/scope-sql";
import { getBusiness } from "@/lib/business";
import { 读的我, 虚线只读的 } from "@/lib/team-scope";
import { 本线能转的 } from "@/lib/enterprise/line-transfer";
import { 读团队 } from "@/lib/sync/client";
import { 客户页签归属 } from "@/lib/pool";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能管公海, 能转出自己的, 能删除, 能新建, 被新建限角色拦, 能新建和领取, 能放回客户公海, 能领公海, 只读角色, 只看的人 } from "@/lib/enterprise/permissions"; import { 只看新建挡话 } from "@/lib/enterprise/create-why"; import { 读删除设定 } from "../delete-requests/setting";
import { 范围身份 } from "@/lib/enterprise/customer-scope-server"; import { 生效客户范围, 默认客户范围, 客户范围选项, 是客户范围, 回显负责人 } from "@/lib/enterprise/customer-scope";
import { 公海别线的 } from "@/lib/enterprise/pool-line-guard";
import { 摊平部门 } from "@/lib/sync/dept-policy";
import { 拦原负责人 } from "@/lib/enterprise/pool-rules";
import { 回显可见 } from "@/lib/enterprise/visibility";
import { 规则开着 } from "@/lib/enterprise/rules";
import { 分配方式字典全部名, 页面分配方式五值, 页面可选项, 页面字典, 页面客户释义, 预读页面字典 } from "@/lib/enterprise/dict";
import { 渠道筛选选项 } from "@/lib/enterprise/channel-options";
import { 客户来源筛选项 } from "@/lib/enterprise/customer-source-filter";
import { 建档向导数据 } from "../projects/new/wizard-data";
import { 客户状态色表 } from "@/lib/enterprise/cust-status-color";
import { 客户状态自动 } from "@/lib/enterprise/cust-status-auto-db";
import { 能导入导出, 新建只给自己 } from "@/lib/enterprise/import-perm";
import { 删除挡 } from "@/lib/enterprise/soft-delete";
import { 客户项目概况们 } from "@/lib/project/customer-list-projects";
import { 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";
import { 抬头节点们, 只留看得见的项目名 } from "@/lib/enterprise/customer-title";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { cookies } from "next/headers";
import { 客户页看法键 } from "@/lib/customers-view-pref";
import { 项目页, type 项目页参数 } from "../projects/board-page";
import { 待我复核的 } from "@/lib/project/lead-verify";
import { 并代判, 我能代判的稳 } from "@/lib/project/lead-verify-proxy-list";
import { 客户页看板首屏条件 } from "./board-query";
import { 仅项目一小块 } from "./project-only-block"; import { 星回显, type 星条件键 } from "@/lib/customer-star-filter"; import { 星前行, 带下一步, 带星 } from "@/lib/customer-star-list"; import { 切换收藏 } from "../favorites"; import { 改项目下一步时间 } from "../projects/actions";
import { 阶段筛选太多 } from "@/lib/project/customer-list-projects";
import { 读市场身份, 是部门市场无市场角色 } from "@/lib/enterprise/market-view-db";
import type { SessionUser } from "@/lib/auth";
import { 三态标们, 三态界面开着 } from "@/lib/enterprise/tri-state-list";
import { 即将逾期天数 } from "@/lib/project/home-cards";
import { 批量可自动分配, 批量转让能用 } from "@/lib/enterprise/cust-auto-assign";
import { 批量客户自动分配预看, 批量客户自动分配 } from "../leads/assign-actions";

export const dynamic = "force-dynamic";

type SP = Promise<星条件键 & {
  keyword?: string;
  grade?: string;
  followStatus?: string;
  decisionStatus?: string;
  /** 客户状态（企业版字典 custStatus，10-28）；别的版本不认 */
  custStatus?: string;
  /** 客户类型（企业版字典 custType，2026-10-29 P13）；别的版本不认 */
  customerType?: string;
  /** 归档档位（企业版，M-导入-23）；别的版本不认 */
  archiveTier?: string;
  salesOwnerId?: string;
  /** salesOwnerId 的别名（AI 标签、外部链接习惯写 ownerId）；两个都给时 salesOwnerId 优先 */
  ownerId?: string;
  channelOwnerId?: string;
  /** 外贸档案的国家 / 来源（2026-10-05） */
  country?: string;
  source?: string;
  /** 客户等级（2026-10-16）：A–D 或「未分级」 */
  level?: string;
  /** 团队版部门（1b，2026-10-23）：负责人在这个部门连下级里的 */
  dept?: string;
  /** 客户来源（企业版，11-06） */
  channelId?: string;
  /** 创建（入库）时间段（11-11）：YYYY-MM-DD 两个日历日，两头都算，北京日 */
  createdFrom?: string;
  createdTo?: string;
  /** 「手机号」筛选（11-11）：只比号码，口径见 lib/search-keyword.ts 客户号码SQL；电话藏着的人不认 */
  phone?: string;
  /** 「全部阶段」「全部进程」（企业版项目模式，11-12 第 3 批）：名下有一个我能看的项目在这个阶段 / 进程上 */
  phase?: string;
  node?: string;
  /** 「全部回收状态」（客户三态开着才认，P-界面-19 ①）：沉睡 / 待回收 / 暂缓回收中 / 不计时 */
  triState?: string;
  /** 「超过 N 天没跟进」（员工反馈 1I，11-16）：正整数天数，口径见 query.ts 久未跟进条件 */
  idleDays?: string;
  recycleWithin?: string; // 首页「3 天内回公海」卡点进来（1215A-16），口径见 query.ts 将回公海条件
  xf?: string; page?: string; // xf：按字段类型筛的那批（extra-filters.ts）
  pageSize?: string;
  sort?: string;
  sortCurrency?: string;
  /**
   * 「数据」页上那张「新增学员」卡点进来的。眼下只认「本月」一个值。
   *
   * 它不进筛选栏：筛选栏摆的是每天都在用的那几个，这一条是**从一个数走进它的明细**，
   * 用完就走。但它必须写在筛选提示里让人看见自己正在看一个子集——
   * 否则人会把一屏 24 条当成全部（见 CustomersView 里那条提示）。
   */
  createdWithin?: string;
  /** 只看这个渠道直接带来的（渠道页「直接推荐 N 人」点进来）。口径同 lib/attribution.ts 渠道汇总 */
  directOf?: string;
  /** 从首页那张「开始」卡过来的：直接把新建表单打开，省一次点击 */
  new?: string;
  /**
   * `paste`：直接把导入抽屉开在「粘一段文本」那一栏。
   *
   * 主线是「粘一段聊天 → 客户本自己长出来」，而这条路原来要先点「导入」、
   * 再在抽屉里切到第二个栏位。首页那张「开始」卡、以后的菜单项和快捷键都指这个地址。
   */
  import?: string;
  /** 导入抽屉点「完成」过来的：只看这一批导入建的 / 补过的那几位（审查 D10） */
  batch?: string;
  /** 「1」= 「公海」页签；不给 = 「客户」页签，不含公海里的（子集入口例外，见 query.ts 在看子集） */
  pool?: string;
  /** 市场角色被挡在项目详情外转来的（P-界面-11）：q 搜项目名、hl 高亮那一行，落在「我分出去的」视图 */
  q?: string;
  hl?: string;
  /** 市场角色：view=out 才画「我分出去的」，不带 = 客户列表（UI-1208e B2，地址可直达、可分享） */
  view?: string;
  /** 「范围」（客户 11-18 第 12 题，lib/enterprise/customer-scope.ts）：mine / joined / visible；不给 = 按角色默认 */
  scope?: string;
}>;

/** 公海兜底（「公海里有 N 位匹配」）不当筛选条件看的参数：范围、页签、翻页、排序、一次性入口 */
const 不算兜底条件 = new Set(["pool", "scope", "page", "pageSize", "sort", "sortCurrency", "starTop", "new", "import", "hl", "q"]);

/** 客户页记的「列表 / 看板」（cookie）；不在请求里（测试直接调页面函数）读不到 = 没记 */
async function 记的看法(): Promise<string | undefined> {
  try {
    return (await cookies()).get(客户页看法键)?.value;
  } catch {
    return undefined;
  }
}

/**
 * 看板视图的那块看板：先按这一行筛选筛出客户（C18：「先筛客户、再出这些客户的项目卡」），再出这些客户名下我看得到的项目。
 * 阶段 / 进程直接按项目筛（看板的列就是进程，按客户筛会冒出同一位客户别的阶段的项目，见回报待定）；页码、每页条数是看板自己的。
 * 除了页签什么都没筛 = 不收窄（和项目页一样）
 */
async function 看板体(me: SessionUser, sp: Awaited<SP>) {
  // 条件和列底「再看」同一份（board-query.ts）；sort 给看板每列的序、临时切成的项目列表排表头用（客户的排序在看板视图里不起作用）
  const { 项目, 客户, 仅项目客户 } = await 客户页看板首屏条件(sp, me.id);
  return 项目页(me, 项目, { 客户, 仅项目客户 });
}

export default async function CustomersPage({ searchParams }: { searchParams: SP }) {
  const me = await requireUser();
  let sp = await searchParams;
  // 开了「N 天没跟进自动放进公海」的话，一天扫一次；扫出来的这一页就能看到。业务配置和它互不相干，一起读
  const [, b] = await Promise.all([自动掉公海(me), getBusiness()]);

  const 正整数 = (raw: string | undefined, fallback: number) => {
    const n = Number(raw);
    return Number.isSafeInteger(n) && n > 0 ? n : fallback;
  };
  const pageSize = Math.min(100, Math.max(10, 正整数(sp.pageSize, 20)));
  // 企业版项目模式：公海统一在 /pool（P7），老链接 ?pool=1 转过去，关键词带上
  if (企业版() && b.projectMode && sp.pool === "1") redirect(sp.keyword ? `/pool?${new URLSearchParams({ keyword: sp.keyword })}` : "/pool");
  const 金额可排 = await 金额能排(me.id); // 金额字段藏着的人不认金额排序（改地址也排不出来，T-0158）
  const sort = 金额可排 && (sp.sort === "amount-asc" || sp.sort === "amount-desc") ? sp.sort : "";
  /** 按客户等级排（2026-10-16）：A→D 或 D→A，没分级的总在最后 */
  const 等级排序 = sp.sort === "level-asc" || sp.sort === "level-desc" ? sp.sort : "";
  /** 按创建时间排（11-11）：默认就是新的在前，点表头可以换成旧的在前；不给 = 默认 */
  const 创建排序 = sp.sort === "created-asc" || sp.sort === "created-desc" ? sp.sort : "";
  /**
   * 按最近跟进排（员工反馈 1I，11-16，提醒的临时替代）：follow-asc = 最久没跟进的在前，从没跟进过的排最前（其中建档早的在前）；
   * follow-desc 反过来、从没跟进过的在最后。lastFollowAt 没有索引（迁移 138 试过、会把「我的」那几句带歪，没留）：
   * 只在点了这个排序时整段排一次，默认的按建档时间翻页不受影响
   */
  const 跟进排序 = sp.sort === "follow-asc" || sp.sort === "follow-desc" ? sp.sort : "";
  const sortCurrency = 规整币种(sp.sortCurrency, b.currency);
  /*
    市场成员、市场管理（X-107，用户 11-12「按第 1 种做」）：左栏只有「客户」，客户页给他们的就是原来项目页给他们的那套只读视图
    （P-界面-05 范围 / 默认列 / 列锁定 / 创建人筛选、P-看-06 点不进、P-界面-11 被挡转来的 q / hl 高亮），照搬、不增不减：
    同一个 项目页 画法，地址落在 /customers。新建客户、导入、子集这几个客户页自己的入口照旧画客户页
  */
  const 市场角色 = 企业版() && b.projectMode && !!(await 读市场身份(me.id));
  // 按部门认的市场成员、没有市场角色（P-看-17，用户 11-24；X-165 扩到不论兼什么业务角色）：市场视角不认他，客户页照他业务角色那套；只有被挡在项目详情外转来的（带 hl，
  // projects/[id]/load.ts 市场去向）给同一套项目页，搜上项目名、高亮那一行，不落在不认 q / hl 的客户列表上
  const 被挡转来 = 企业版() && b.projectMode && !市场角色 && !!sp.hl && (await 是部门市场无市场角色(me.id));
  if ((市场角色 || 被挡转来) && !sp.new && !sp.import && !在看子集(sp)) {
    // 两个视图（用户 11-12「按第 1 种做」，12-08 B2 改默认列表）：列表 = 原来的客户列表；我分出去的 = 地址带 view=out，或被挡转来的（带 hl）。
    // 不再看 cookie 记的看法：地址就是视图，刷新、前进后退、发给同事都落在同一边；不带 view 一律是客户列表（含 ?scope=mine 那种入口）
    if (sp.hl || (市场角色 && sp.view === "out")) {
      // 页头「新建 ▾」里的「新建客户」和客户列表那一边同一个判定（没设业务角色、只读管理员不摆）
      const 落 = { 基址: "/customers", 标题: b.customer, 换回客户列表: true, 能新建客户: 能新建(me, await 权限组织()) };
      // F-078b：这一支（市场角色 / 被挡转来，两样的前提都是企业版）不走 CustomersView，「等你确认 / 移交申请中」条要自己挂在看板上面（和列表视图同一个组件、同一份数据），否则停在看板视图时接手人看不到。
      // 条作为 顶条 传进项目页、由它画在页首，不在外面包一层 Fragment（返回的还是那一个 ProjectsView 元素，按 props 取页数据的用例不受影响）
      const [交接们, 候选们] = await Promise.all([待确认的交接(), 负责人候选()]);
      const 条 = <Fragment><LandingNote 路径="/customers" /><HandoverPending 等我确认={交接们.等我确认} 我发起的={交接们.我发起的} 候选={候选们} 暂停话们={只留候选的暂停话(await 暂停置灰话们(), 候选们)} 我={me.id} /></Fragment>;
      return 项目页(me, sp as 项目页参数, undefined, { ...落, 顶条: 条 });
    }
  }

  // ?ownerId= 是 ?salesOwnerId= 的别名（salesOwnerId 优先）；换成 salesOwnerId 后列表、筛选框、导出都走原路径和原权限校验。
  // 放在市场角色 / 项目页分支之后：那一支把 ownerId 当项目负责人原样交给项目页，只有走客户列表时才换
  if (sp.ownerId !== undefined) {
    const { ownerId, ...其余 } = sp;
    sp = { ...其余, salesOwnerId: sp.salesOwnerId || ownerId };
  }

  /*
    「范围」（客户 11-18 第 12 题）：我负责的 / 我参与的 / 我可见的（有可见范围项 的人）。有这一项的默认它；
    别人默认我负责的（列表总数 = 设置里他的客户数），名下 0 位的默认我参与的；补好的值写回 sp，列表、看板、导出（filters.scope）都按它。子集（导入这一批、本月新增、直接推荐）不按范围筛
  */
  const 范围组织 = 企业版() && b.projectMode ? await 权限组织() : null;
  const { 有可见项, 名下空 } = await 范围身份(me, 范围组织);
  const 范围 = 范围组织 && !在看子集(sp) ? 生效客户范围(sp.scope, 有可见项, 名下空) : undefined;
  sp = 规整多选条件({ ...sp, scope: 范围 }); // 可多选的几项只留认得的值：列表、回显、全选同一份（T-0795）

  /*
    带关键词、只筛本表等值的（最常见的「搜一下」）：总数、页码和这一页的 id 一条 SQL 出（P2，query.ts 关键词分页）。
    接不住的组合 快 = null，下面照原来 count + findMany
  */
  // URL 参数、删空最后一页都不能使 skip 变成 NaN 或停留在空的越界页。
  const 子集 = 在看子集(sp);
  // 页签上的数不看筛选，和关键词那条 SQL 一起跑（见下）
  const 页签数P = 子集 ? Promise.resolve(null) : 客户页签数();
  // 中间那两步先抛了的话，这条别成「没人接的拒绝」；它自己出错照样在下面 Promise.all 里抛
  页签数P.catch(() => {});
  const 企 = 企业版(), 编号排序 = 企 && (sp.sort === "no-asc" || sp.sort === "no-desc") ? sp.sort : "", 节点排序 = 企 && b.projectMode && (sp.sort === "node-asc" || sp.sort === "node-desc") ? sp.sort : ""; // 编号列只有企业版有（T-0158）、当前节点列只有项目模式有（1214A-sort2）
  /** 按转入时间排（12-09，企业版）：in-asc / in-desc，负责人最近一次变成现在这位的时间；新转入的在最前 */
  const 转入排序 = 企 && (sp.sort === "in-asc" || sp.sort === "in-desc") ? sp.sort : "";
  /** 企业版项目模式：客户表格多「当前节点」「项目数」两列和「阶段」「进程」两个筛选（第 3 批） */
  const 按项目 = 企 && b.projectMode;
  /*
    「看板」视图（11-12 客户详情合并第 3 批，构想页 C17 / C18）：页头、筛选行和客户列表一样，表格换成按节点分列的项目看板
    （和项目页同一份取数和画法，projects/board-page.tsx）。记在 cookie（lib/customers-view-pref.ts），服务端据此只取一边：
    看板视图不取这一页客户行和两列，列表视图不取看板。子集（导入这一批、本月新增、直接推荐）里照旧是列表。
    11-26 提速：判定和看板那份挪到总数之前起，和下面的关键词分页 / 数总数一起跑（原来等总数、公海兜底都完了才起）。
    看板视图里总数照样要：页头「导出」悬停写「导出 N 位」、空库判定（CustomersView 空库）都用 total，所以总数那条不省
  */
  // 市场角色的看板是上面那套（我分出去的），走到这里的市场角色都是列表
  // 首页「3 天内回公海」卡点进来（recycleWithin=3，1215A-16）：值有效、客户回收开着才算数；这时一律走客户列表（卡的数是客户数，看板里是项目），不改用户存的看法
  const 回收天内 = sp.recycleWithin === String(即将逾期天数) && (await 三态界面开着());
  const 看板视图 = 按项目 && !子集 && !市场角色 && !回收天内 && (await 记的看法()) === "board";
  const 看板P = 看板视图 ? 看板体(me, sp) : null;
  看板P?.catch(() => {});
  // 这两样和总数互不相干，先起（原来总数、公海兜底之后才一个个 await）；出错照样在下面 await 时抛
  const 号码藏着P = 号码藏着();
  号码藏着P.catch(() => {});
  const 删权限orgP = 企 ? 权限组织() : Promise.resolve(null);
  删权限orgP.catch(() => {});
  const 慢路 = !!(sort || 编号排序 || 节点排序 || 等级排序 || 创建排序 || 跟进排序 || 转入排序);
  /*
    「客户」页签搜不到、公海里却有对得上的：数出来给一条去公海页签的路（领导点「搜一下」找不到人，多半是掉进公海了）。
    负责人条件不带：换到公海页签时它会清掉（公海里的负责人是「原负责人」），数要和点过去看到的对得上。
    企业版项目模式（统一公海）点过去是 /pool、只带关键词（CustomersView「公海里有 N 位匹配 ›」）：「客户来源」也不带（F-049 审查），
    不然筛着「未填」/ 某个触点数出 N 位、点过去那页不按它筛，对不上
  */
  const 去公海筛 = { ...sp, pool: "1", salesOwnerId: undefined, scope: undefined, ...(企业版() && b.projectMode ? { channelId: undefined } : {}) };
  /*
    看板视图不数它：「公海里有 N 位匹配 ›」只画在列表表格的空态里（DataList 没对上），看板视图表格整块换成看板体，这一句不渲染（11-26 核过）
  */
  const 可能兜底 = !子集 && sp.pool !== "1" && !看板视图;
  const 数公海筛 = async () => prisma.customer.count({ where: await 客户筛选条件(去公海筛) });
  /*
    公海兜底按需（11-26 小修 h）：之前带关键词时预先和主查询并行多跑一句公海查询，客户页签搜到人时白丢（实测是主查询 2.5–3 倍，30 人并发白占读库）。
    现在只有客户页签 0 条、要出「公海里有 N 位」时才查（串行在客户查询之后）；用哪一条和原来一样——快路走得通用关键词分页的数，走不通 / 按别的排序数 count
  */
  const 快 = 慢路 ? null : await 关键词分页(sp, 正整数(sp.page, 1), pageSize);
  const where = 快 ? null : await 客户筛选条件(sp);
  /*
    两个页签上的数：都不带筛选、和左栏「客户」角标在同一套限定下数（layout.tsx 的 customer.count()），
    所以「我的 / 团队客户 N」+「公海 M」= 角标。子集里不摆页签，不数
  */
  const 就是页签 = 子集 || !where ? null : 只按页签(where);
  const [筛出, 页签数] = await Promise.all([
    快 ? Promise.resolve(快.total) : 就是页签 ? Promise.resolve(null) : prisma.customer.count({ where: where! }),
    页签数P,
  ]);
  const 公海总数 = 页签数?.公海 ?? null;
  const 非公海总数 = 页签数?.非公海 ?? null;
  // 除了页签什么都没筛（最常见的「点进客户页」）：总数就是页签上那个数，不再数一遍
  const total = 筛出 ?? (就是页签 === "公海" ? 公海总数 : 非公海总数) ?? 0;
  // 公海兜底（口径见上面 去公海筛）：客户页签 0 条才查
  // 没关键词、也没别的筛选（只剩「我参与的」「负责人」「项目模式的渠道」这类去公海时会清掉的条件、翻页、排序）：客户行直接用页签上的公海数，不查；项目模式另数项目公海行（#846）
  // 用 去公海筛 判断：它清掉的 scope / salesOwnerId / 项目模式 channelId 自然不算条件
  const 兜底有条件 = Object.entries(去公海筛).some(([k, v]) => !不算兜底条件.has(k) && typeof v === "string" && v.trim() !== "");
  /*
    E-797 第 1 条 A：企业版项目模式点过去是 /pool、只带关键词，N 就取公海页同一个查询（公海页能搜到的范围：客户名、简称、编号、项目名，
    可见 / 回避 / 项目行都按公海页），数字和点过去看到的一致；搜号码时公海页搜不到，这里也是 0、不出提示。
    团队版 / 没开项目模式：点过去是本页的公海页签（同一套 客户筛选条件），照原来数
  */
  const 统一公海兜底 = !!(企业版() && b.projectMode);
  // 公海页只认关键词：没关键词、又带着别的筛选（等级、国家……）的，点过去也筛不了，不提示；没关键词也没筛选（「我参与的」0 条）点过去就是整个公海，照提示
  const 公海页接得住 = !!sp.keyword?.trim() || !兜底有条件;
  const 统一公海搜到 = 可能兜底 && total === 0 && 统一公海兜底 && 公海页接得住 ? await 公海页能搜到几位(me, sp.keyword) : null;
  // 公海页默认不含已隐藏的历史导入（E-829）：这里同一个数，旁边标「不含已隐藏的 N 位」
  const 公海里隐藏 = 统一公海搜到?.隐藏数 ?? 0;
  const 公海里匹配 = 可能兜底 && total === 0 && 统一公海兜底
    ? (统一公海搜到?.总数 ?? 0)
    : 可能兜底 && total === 0 && 公海总数
    ? (兜底有条件
      ? ((快 ? await 关键词分页(去公海筛, 1, 1) : null)?.total ?? await 数公海筛())
      : (公海总数 ?? 0))
    : 0;
  const page = 快?.page ?? Math.min(正整数(sp.page, 1), Math.max(1, Math.ceil(total / pageSize)));

  // 这一页的行和页面上别的几样互不依赖，一次并起来取（10-29 提速：原来行取完以后再一个个 await，十来次往返串着）
  const [号藏, 删权限org] = await Promise.all([号码藏着P, 删权限orgP]);
  const 能按号码筛 = !号藏;
  const 行P = 看板视图 ? Promise.resolve([]) : 快 ? 按序取客户行(快.ids) : 范围 === "due" && !慢路 ? 待跟排序ids(me.id, where!, sp).then((ids) => 按排好的ids取行(where!, ids.slice((page - 1) * pageSize, page * pageSize))) : sp.starTop === "1" ? 星前行(where!, sort || 转入排序 || 节点排序 || 等级排序 || 跟进排序 || 创建排序 || 编号排序, sortCurrency, me, page, pageSize) : sort ? 客户金额分页(where!, sort, sortCurrency, page, pageSize) : 转入排序 ? 客户转入分页(where!, 转入排序, page, pageSize) : 节点排序 ? 客户节点分页(me, where!, 节点排序, page, pageSize) : prisma.customer.findMany({
      where: where!,
      // 顺序和详情页「上一条 / 下一条」同一份（query.ts 客户排序；金额的上面另走）
      orderBy: 客户排序(等级排序 || 跟进排序 || 创建排序 || 编号排序) as Prisma.CustomerOrderByWithRelationInput[],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: 客户行字段,
    });
  /*
    「仅项目」一小块（只负责项目的人，lib/enterprise/project-only-list-rows.ts）：第 1 页、「客户」页签、不是子集、不是市场角色、列表视图，
    筛选只认白名单（仅项目安全条件：名字 / 简称 / 公司、客户类型；别的有值、按金额 / 级别 / 创建时间排 = 不摆）。不进 total、不进导出
  */
  // 组织规则（设置缓存里读）：进程下拉的结局叫法、三态开没开都看它
  const 规则P = 按项目 ? 生效组织规则() : null;
  const 仅项目行P = !按项目 || 子集 || sp.pool === "1" || 市场角色 || 看板视图 || page !== 1 ? Promise.resolve(undefined) : 仅项目一小块(me, sp, 规则P, 回收天内);
  仅项目行P.catch(() => {});
  // 这一屏要读的字典先说一声，合成两句（同客户详情，lib/enterprise/dict.ts 预读页面字典）：原来五类各读一遍，每类 2～4 句
  const 直接开表单 = sp.new === "1";
  if (企) 预读页面字典(["custStatus", "assign", "custType", "transfer", "custAttr"]);
  const [
    rows, users, channels, 用着的职位, 用着的国家,
    号, aiEnabled, 交接, 可导入导出, 只给自己, 客户状态选项, 分配方式选项, 客户类型选项, 只读ids, 转让选项, 直接推荐, 业务员,
    建档, 客户状态字典, 状态自动, 客户属性选项, 客户属性字典, 字典释义, 待交接入口, 重复待处理, 渠道筛选项, 项目概况, 组织规则, 三态标, 最近一句, 抬头节点,
    公海分给, 删挡, 公海别线ids, 原负责人领不回ids, 可自动分配, 仅项目行, 阶段太多, 看板, 待复核原, 代判, 疑似重复数, 转入时间们,
  ] = await Promise.all([
    行P,
    负责人候选(),
    // 新建 / 编辑表单的渠道候选、建档向导数据：首屏用不上，点开时再取（form-data-action.ts，11-15）；进来就开表单（?new=1）的照旧一起给
    直接开表单 ? 可选渠道().then((cs) => 带常用(cs, me.id)) : undefined,
    // 下拉只要去重后的值：用 groupBy 在库里去重。Prisma 的 distinct 是整列拉回来在 JS 里去重，10 倍数据一次 50–60 ms（2026-10-25）。
    // 第三轮（11-14）起按这个人的范围进 60 秒的进程内缓存、写过库就作废（lib/scope-sql.ts 看得到的下拉值）
    看得到的下拉值("grade"),
    // 国家筛选只给库里真有的（外贸，2026-10-05）：一百多个国家摆一长串，挑到的多半是 0 条。
    // 企业版（1C，11-16）按客户地址里的国家（列表「国家」一列那一格），不再取外贸档案的国家（企业版不用它）
    看得到的下拉值(企 ? "addrCountry" : "country"),
    行P.then((rs) => 号码脱敏器按客户(rs.map((r) => r.id))),
    llmEnabled(),
    // 企业版「交接中」（D10）：等我确认 / 我发起的交接，客户页顶上一条。不是企业版不查、不放
    企 ? 待确认的交接() : null,
    能导入导出(me),
    新建只给自己(me),
    页面可选项("custStatus"),
    企 ? 页面分配方式五值() : [],
    企 ? 页面可选项("custType") : [],
    // 企业版虚线下属的客户：只能看（10-25 实测 F4）。团队版、没开组织架构可见范围时一律空
    行P.then((rs) => 虚线只读的(defaultClient, rs.map((r) => r.id))),
    页面可选项("transfer"),
    sp.directOf ? prisma.channel.findUnique({ where: { id: sp.directOf }, select: { name: true } }).then((c) => c?.name ?? "这个渠道") : null,
    读的我(defaultClient),
    // 下面这几样原来在 JSX 里一个个 await，各等一轮库（11-01 速度闸门：按组织看那组客户页超 300ms），并进来一起取
    // 项目模式开着：?new=1 进来就弹「新增客户」向导框（U-新建-01；团队版原来跳 /projects/new 整页，11-15 删了）
    b.projectMode && 直接开表单 ? 建档向导数据(me) : null,
    企 ? 页面字典("custStatus") : null,
    企 ? 客户状态自动() : false,
    企 ? 页面可选项("custAttr") : [],
    企 ? 页面字典("custAttr") : [],
    企 ? 页面客户释义() : undefined,
    // 离职交接入口（11-03 B7-2）：企业版都摆在客户页页头（11-12 C15：导航去掉「项目」后入口挪到这里），谁看得见、数怎么数照原来
    企 ? 离职交接概况(me) : null,
    // 「重复客户处理」入口（左栏没有「项目」，/projects/attach 只能从通知进）：页头按钮的角标 = 那一页上等我动手的条数，只数不拉行；0 / null 不摆
    企 ? 删权限orgP.then((o) => 重复客户处理待办数(me, o)).catch(() => null) : null,
    // 「客户来源」筛选的候选（11-06 自定义筛选）：含停用的，老客户还挂着；F-049（11-25）前面加「未填」和渠道触点一组
    企 ? 渠道筛选选项().then(客户来源筛选项) : [],
    // 「当前节点」「项目数」两列（11-12 客户详情合并第 3 批）：这一页的客户一句取项目，只算我能看的（和客户详情的页签同一圈）
    按项目 && !看板视图 ? 行P.then((rs) => 客户项目概况们(me, rs.map((r) => r.id))) : undefined,
    // 进程下拉的结局叫法跟组织规则里改过的出口叫法（同项目页）
    规则P,
    /*
      「回收状态」一列（客户三态开着才有，P-界面-19 ①，构想页 C2）：这一页的客户一次取钟（两套进公海天数不同时再一句项目选套），不随行数加查询。
      三态关着不取、不出列
    */
    按项目 && !看板视图 && 规则P
      ? Promise.all([行P, 规则P]).then(([rs, 规]) => (规.三态.开 ? 三态标们(rs.map((r) => ({ id: r.id, salesOwnerId: r.salesOwnerId, 在公海: !!r.pool })), 规.三态) : undefined))
      : undefined,
    /*
      「最近跟进」后面那一句（员工反馈 2I，11-17）：这一页一句取回，时间还是 lastFollowAt（#307 筛选、排序同一个字段）；
      内容按项目可见范围给，同客户页「沟通记录」（lib/enterprise/customer-follow-feed.ts 列表最近一句们）
    */
    企 && !看板视图 ? 行P.then((rs) => 列表最近一句们(me, rs, 按项目)) : undefined,
    /*
      第一列的抬头（11-17 客户抬头 PR-5，lib/enterprise/customer-title.ts）：区域、简称、全称、类型都在行上，现算；
      只有简称、全称、类型都空的客户要当前节点，这一页一句取回（一位都没有就不查），含公海项目、不按看的人算（U9）；
      项目名（F-040）只给我看得见的项目：限定层主键查多一句，看不见的回到「编号|节点」（P-看-12）。看板卡片用的也是这一份
    */
    企 && !看板视图 ? 行P.then((rs) => 抬头节点们(prisma, rs, 后售项目们)).then((m) => 只留看得见的项目名(m, (ids) => prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true } }))) : undefined,
    /*
      下面这几样原来写在 JSX 里一个个 await（每样等一轮库，11-26 提速并进来）；口径、条件一字不改。
      要这一页行的（公海别线、原负责人领不回）接在 行P 后面——行没回来它们没法算，这是唯一的先后
    */
    // 公海「分配给…」只列分得过去的（11-03 B2-7）；不是企业版同 users
    企 ? 公海分配候选(me, { 置灰: true }) : undefined,
    删除挡(me),
    // P-公海-07：公海里不是我这条业务线的（销管、条线总管理），不摆「分配给…」；服务端 分配公海 另拦
    企 && 能管公海(me, 删权限org)
      ? 行P.then((rs) => 公海别线的(prisma, me, 删权限org, { 客户: rs.filter((r) => r.pool).map((r) => r.id) })).then((x) => x.客户.map((c) => c.id))
      : [],
    // 企业版「非原负责人均可领取」（10-26 定稿）：这一页公海里原负责人是我的，领取按钮灰着（接口也拦，pool-actions.ts 领取）
    拦原负责人() ? 行P.then((rs) => 我放出去的公海客户(rs.map((r) => ({ id: r.id, 在公海: !!r.pool, salesOwnerId: r.salesOwnerId })), me.id)) : [],
    批量可自动分配(me),
    仅项目行P,
    // 阶段 / 进程命中的客户太多、点不了名（customer-list-projects.ts 点名上限）：和筛选同一份请求内缓存，不另查
    按项目 && !看板视图 ? 阶段筛选太多(me, sp) : false,
    看板P ?? undefined,
    // 「待我复核」（审核 11-18 节点 P2-3）：列表视图顶上摆（看板视图里的项目列表自己带）；读不出来不挡列表
    企 && 按项目 && !看板视图 ? 待我复核的(me).catch((e) => { console.error("[待我复核] 客户页没读出来", e); return []; }) : [],
    企 && 按项目 && !看板视图 ? 我能代判的稳(me) : { 们: [], 还有: false },
    // 页头「疑似重复 N ›」胶囊的数（12-08 UI-1208e A1）：同「疑似重复」清单那一页的口径（谁看哪些组不变；整表成组有进程内增量缓存），读不出来不挡列表、不摆胶囊
    企 ? 删权限orgP.then((o) => 疑似重复页(prisma, me, o, 1, "普通")).then((r) => r.共).catch(() => null) : null,
    // 「转入时间」列（12-09）：这一页每位客户的负责人最近一次变成现在这位的时间，来源 CustomerOwnerLog（query.ts 取转入时间）；一页一句
    企 && !看板视图 ? 行P.then((rs) => 取转入时间(rs.map((r) => ({ id: r.id, salesOwnerId: r.salesOwnerId, createdAt: r.createdAt, 在公海: !!r.pool })))) : undefined,
  ]);
  // 1213A：条线总管理名下「本线、非下属」的客户在只读名单里（读得到、写不了），但能转让：给页面单独一份（勾选框、操作列、详情入口用），判定同服务端 assignSalesOwner；别的角色为空、不查库
  const 只读能转ids = 企 && 只读ids.length ? [...(await 本线能转的(me, 只读ids)).keys()] : [];
  const 三态开 = !!组织规则?.三态.开;
  /*
    负责人筛选同名的带部门（设计语言 L-A · L-新6）：企业版按组织架构给每人带上部门名，下拉里只有撞名的那几位才显示出来（lib/utils.ts 成员选项带部门）。
    组织读不到（不是企业版）就照原样
  */
  // 权限组织() 就是 删权限org 那一份（企业版读组织缓存，别的版本 null），不再另 await
  const 组织 = 删权限org;
  // 负责人框回显要按列表同一口径（规则「按组织看客户」开没开）；常用筛选也按它收负责人。规则在设置缓存里，不多查库
  const 按组织看开着 = !!组织 && (await 规则开着("按组织看客户"));
  const 带部门的人 = 组织 ? users.map((u) => {
    const 部门id = 组织.成员.get(u.id)?.deptId;
    return { ...u, 部门: 部门id ? 组织.部门.get(部门id)?.name ?? null : null };
  }) : users;
  // 业务配置里删掉了、库里还有人在用的职位：筛选下拉照样给（第 2 期 2b「删选项后老记录照样能筛」）
  const 旧职位 = 用着的职位.map((g) => g.trim()).filter((g) => g && !b.grades.includes(g)).sort();
  // 团队有两个以上一级部门才摆「全部部门」（10-23：总管理默认看全公司，列表加部门筛选）；只有一个时等于没分部门
  const 编制 = 读团队()?.编制;
  const 部门选项 = 编制 && new Set(编制.部门.map((d) => d.top).filter(Boolean)).size >= 2
    ? 摊平部门(编制.部门).map(({ d, 层 }) => ({ value: d.id, label: `${"　".repeat(层 - 1)}${d.name}` }))
    : [];

  // 「待我复核」：上面 Promise.all 里一起取的
  const 待复核们 = 并代判(待复核原, 代判);
  const 视图 = (
    <CustomersView
      取同线可选人={企 ? 取同线可选人 : undefined}
      取标签线数={企 ? 取标签线数 : undefined}
      交接条={企 ? <HandoverPending 等我确认={交接?.等我确认 ?? []} 我发起的={交接?.我发起的 ?? []} 候选={users} 暂停话们={只留候选的暂停话(await 暂停置灰话们(), users)} 我={me.id} 待交接概况={待交接入口?.概况 ?? undefined} /> : undefined}
      待复核={待复核们.length || 代判.还有 ? <VerifyInbox 们={待复核们} 还有={代判.还有} /> : undefined}
      // 公海里的直接分给同事：只给管理员（团队版的老板）。业务员那边不摆（2026-10-20）
      能分配公海={能管公海(me, 删权限org)}
      能转出自己的={能转出自己的(me, 删权限org)} 没开通批量转让={!批量转让能用()}
      能导入导出={可导入导出}
      // 没设业务角色、只读管理员不摆「新建」「领取」（11-03 D3-7 ④）
      能新建和领取={能新建和领取(me, 删权限org)}
      // 新建客户 / 新建项目 / 新建第一位另按 能新建（「新建客户限角色」开着时销售管理、市场管理、总管理不摆，1212A-71）；领取不受影响
      能新建={能新建(me, 删权限org)}
      新建挡话={只看新建挡话(删权限org, me.id)}
      // 领取钮和服务端同一把尺：市场管理、渠道运营能新建、不能领公海，不摆（P-公海-01）
      能领公海={能领公海(me, 删权限org)}
      // 公海「分配给…」只列分得过去的（11-03 B2-7）；不是企业版同 users
      公海分给={公海分给}
      暂停话们={企 ? 只留候选的暂停话(await 暂停置灰话们(), users) : undefined} 待退回异议人={企 ? await 手工退回放行们(me.id, { customerIds: rows.map((r) => r.id) }) : undefined}
      // 企业版能删的角色才摆删除（V3.5.1：系统管理员；销售、销管、渠运删自己负责的），不是自己负责的行不摆
      能删={删挡 == null} 删除设定={企 ? await 读删除设定(me, 删权限org) : null}
      删不了ids={企 ? rows.filter((r) => !能删除(me, 删权限org, r.pool ? null : r.salesOwnerId)).map((r) => r.id) : []}
      // P-公海-05：这一页里我放不回公海的（和服务端 放进公海 同一个判定）；勾的全是放不了的，批量条不摆「放回公海」
      // 市场成员手里的客户分给销售是分配（P-转-17），不拦：这些行不灰
      转让待分配ids={企 ? [...(await 待分配占位的客户(prisma, me.id, rows.filter((r) => !r.pool && !(删权限org && 客户在市场手里(删权限org, { salesOwnerId: r.salesOwnerId, pool: null }))).map((r) => r.id)))] : []}
      转让待分配话={待分配不能转让}
      放不了ids={rows.filter((r) => !能放回客户公海(me, { salesOwnerId: r.salesOwnerId, 在公海: !!r.pool }, 删权限org)).map((r) => r.id)}
      // P-公海-07：公海里不是我这条业务线的（销管、条线总管理），不摆「分配给…」；服务端 分配公海 另拦
      公海别线ids={公海别线ids}
      负责人只能自己={只给自己}
      切星={切换收藏} 存下一步={改项目下一步时间} rows={await 带到期(范围 === "due", me.id, await 带下一步(按项目 && sp.star === "1", me, await 带星(me.id, rows.map((r) => ({ ...成列表行(r, 号(r.id)), 转入时间: 转入时间们?.get(r.id)?.toISOString() ?? null })))))}
      total={total}
      page={page}
      // 看板视图的 page 是看板翻项目用的（项目页自己纠正），不按客户总数改地址
      requestedPage={看板视图 ? undefined : sp.page}
      pageSize={pageSize}
      金额排序={sort}
      等级排序={等级排序}
      创建排序={创建排序}
      跟进排序={跟进排序}
      转入排序={转入排序}
      编号排序={编号排序} 节点排序={节点排序} 金额可排={金额可排}
      能按号码筛={能按号码筛}
      排序币种={sortCurrency}
      users={带部门的人}
      channels={channels}
      渠道筛选项={渠道筛选项}
      直接新建={sp.new === "1" && !被新建限角色拦(me, 删权限org) && !只看的人(删权限org, me.id)}
      // 企业版项目模式：「新建客户」在本页弹向导框「新增客户」（U-新建-01），向导要的数据一起给
      建档={建档}
      建档要取={!!b.projectMode && !建档}
      待交接={待交接入口?.入口 ?? null}
      重复待处理={重复待处理}
      疑似重复数={疑似重复数}
      /* ?import=paste：直接把导入抽屉开在「粘一段文本」那一栏（首页那张「开始」卡指过来） */
      直接粘贴={sp.import === "paste"}
      filters={{
        keyword: sp.keyword ?? "",
        grade: sp.grade ?? "",
        followStatus: sp.followStatus ?? "",
        decisionStatus: sp.decisionStatus ?? "",
        // 无管理范围的人带别人的 id：列表照旧（0 条），框里不回显那人（回显负责人，customer-scope.ts）
        salesOwnerId: 回显负责人(sp.salesOwnerId, me.id, (id) => !组织 || 回显可见(组织, me.id, id, 按组织看开着)),
        channelOwnerId: sp.channelOwnerId ?? "",
        createdWithin: sp.createdWithin ?? "",
        directOf: sp.directOf ?? "",
        batch: sp.batch ?? "",
        pool: sp.pool === "1" ? "1" : "",
        country: sp.country ?? "",
        source: sp.source ?? "",
        level: sp.level ?? "",
        dept: sp.dept ?? "",
        createdFrom: sp.createdFrom ?? "",
        createdTo: sp.createdTo ?? "",
        // 电话藏着的人（字段权限 Y27）不按号码筛：服务端不认，这里也不回显，页面不摆这一项
        phone: 能按号码筛 ? sp.phone ?? "" : "", xf: await 认得的xf(sp.xf, me.id), ...星回显(sp), // 只回显认得的项：全选按它取，见 actions.ts 取全部客户ids
        ...(按项目 ? { phase: sp.phase ?? "", node: sp.node ?? "" } : {}),
        // 「范围」：补过默认的值（导出、AI 读页面筛选都拿这一份）；不按范围筛时没有这一格
        ...(范围 ? { scope: 范围 } : {}),
        // 三态开着才有「全部回收状态」这一格；关着 filters 和原来一样
        ...(三态开 && !看板视图 ? { triState: sp.triState ?? "" } : {}),
        // 3 天内回公海（1215A-16）：只在值有效、客户回收开着时给，翻页 / 排序 / 每页条数 / 导出 / 跨页全选都用这份 filters，带着才不会丢
        ...(回收天内 ? { recycleWithin: sp.recycleWithin } : {}),
        // 企业版才有客户状态这一格（10-28）；别的版本 filters 和原来一样
        ...(企业版() ? { custStatus: sp.custStatus ?? "", customerType: sp.customerType ?? "", archiveTier: sp.archiveTier ?? "", channelId: sp.channelId ?? "", idleDays: sp.idleDays ?? "" } : {}),
      }}
      企业版={企业版()}
      客户状态选项={客户状态选项}
      // 客户状态标签按字典项上色（cust-status-color.ts）；项目模式开着按项目自动算，新建 / 编辑表单只读（10-30）
      客户状态色={客户状态字典 ? 客户状态色表(客户状态字典) : undefined}
      客户状态自动={状态自动}
      分配方式选项={分配方式选项} 分配方式筛选名={企 ? await 分配方式字典全部名() : []} /* 更多筛选 · 分配方式候选：字典现有项含停用的，服务端同一份 */
      客户类型选项={客户类型选项}
      // 客户属性（A-17，字典 custAttr）：表单下拉、列表一列、看板按它分列；看板要整份字典（含停用）排旧值的位置
      客户属性选项={客户属性选项}
      客户属性字典={客户属性字典.map((x) => ({ name: x.name, active: x.active }))}
      字典释义={字典释义}
      部门选项={部门选项}
      只读ids={只读ids}
      只读能转ids={只读能转ids}
      只能看={企 && 只读角色(me, 删权限org)}
      // 企业版「非原负责人均可领取」（10-26 定稿）：这一页公海里原负责人是我的，领取按钮灰着（接口也拦，pool-actions.ts 领取）
      原负责人领不回ids={原负责人领不回ids}
      // 企业版批量转给别人时可选的转让原因（字典「转让原因」，10-27）；别的版本空 = 不问
      转让原因={{ 选项: 转让选项, 自己: me.id }}
      // 批量转让框里「指定分配 / 自动分配」（客户 11-17）：市场成员、规则开着、自动分配他能用才递；勾的里有没有暂不分配的，框打开时再问
      {...(可自动分配 ? { 自动分配预看: 批量客户自动分配预看, 批量自动分配客户: 批量客户自动分配 } : {})}
      本月新增={sp.createdWithin === "本月"}
      直接推荐={直接推荐}
      本批={sp.batch ? { 几位: total } : null}
      公海数={公海总数}
      客户数={非公海总数}
      /*
        第一个页签叫「我的 / 团队客户」：和数据限定同一个来源——读的我() 有值 = 团队业务员、团队没开互看（lib/team-scope.ts，
        按中转名单对出来的本机角色；开了互看列表就是全队的，叫「团队」），读团队() 有 = 进了团队（.team.json）。都是缓存 / 读文件，不多查库
      */
      客户页签={客户页签归属({ 业务员: !!业务员, 在团队: !!读团队() })}
      公海里匹配={公海里匹配}
      公海里隐藏={公海里隐藏}
      aiEnabled={aiEnabled}
      旧职位={[...new Set(旧职位)]} 胶囊负责人={组织 ? users.filter((u) => 回显可见(组织, me.id, u.id, 按组织看开着)).map((u) => u.id) : undefined}
      国家们={用着的国家.filter(Boolean)}
      项目概况={项目概况}
      最近一句={最近一句}
      抬头节点={抬头节点}
      {...(仅项目行 ? { 仅项目行: 仅项目行.行们, 仅项目超了: 仅项目行.超了 } : {})}
      三态标={三态标}
      项目看板={按项目}
      客户范围={范围 ? { 值: 范围, 默认: 默认客户范围(有可见项, 名下空), 选项: 客户范围选项(有可见项), 待跟数: 范围 === "due" ? await prisma.customer.count({ where: await 客户筛选条件({ scope: "due" }) }) : undefined } : undefined}
      市场视图={市场角色}
      // 阶段 / 进程命中的客户太多、点不了名（customer-list-projects.ts 点名上限）：和筛选同一份请求内缓存，不另查
      阶段太多={阶段太多}
      看板体={看板}
      出口叫法={组织规则?.阶段.出口叫法}
    />
  );
  // 交接条走插槽（交接条=），有没有交接页根都是同一个 CustomersView：以前没交接直接回视图、有交接换成 Fragment，提交转让后根节点一变视图被重挂
  return 视图;
}
