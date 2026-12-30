import { scheduleValue } from "@/lib/schedule-date";
import { 负责人显示名 } from "@/lib/pool";
import { prisma, defaultClient } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { dayjs } from "@/lib/utils";
import { 公海脱敏, 公海脱敏文字, 公海文字打码, 公海名打码, type 号码出口, type 微信出口 } from "@/lib/enterprise/phone-mask";
import { 带币种, 签约金额, 签约合计, 签约币种 } from "@/lib/money-db";
import { 客户关键词条件, 客户关键词SQL, 客户id集合, 客户号码条件, 号码藏着, 搜索词 } from "@/lib/search-keyword";
import { 读的我, 有市场只读, 现在的公海回避, 现在的条线建的客户, 现在的创建人客户, 现在的组员客户, 现在的组员本人, 看全部 } from "@/lib/team-scope";
import { requireUser } from "@/lib/auth";
import { 项目阶段客户条件, 项目名另比 } from "@/lib/project/customer-list-projects";
import { 取档案 } from "@/lib/customer-extra-db";
import { 多选条件, 多选键们, 档案条件, 等级条件, 规整多选 } from "./multi-filters";
import { 读多选 } from "@/lib/multi-value";
import { 读团队 } from "@/lib/sync/client"; import { 部门里的人 } from "@/lib/sync/dept-policy";
import { 有规矩 } from "@/lib/house-rules";
import { 客户额外条目们 } from "./extra-filters";
import { 取编号条件 } from "./extra-filter-sql";
import { 解析额外筛选, 写额外筛选, 额外筛选条件 } from "@/lib/extra-filters";
import { 分配方式字典全部名 } from "@/lib/enterprise/dict";
import { 主联系人号码选, 主联系人姓名, 主联系人联系方式, 客户电话 } from "@/lib/enterprise/primary-contact-phone";
import { 创建时间段 } from "@/lib/custom-date-range";
import { 将回公海条件 } from "./recycle-within";
import { 三态筛选条件, 三态界面开着 } from "@/lib/enterprise/tri-state-list";
import { 是三态筛选值 } from "@/lib/enterprise/tri-state-label";
import { 按主键取没删的 } from "@/lib/enterprise/soft-delete-core"; import { 星SQL, 星筛选, type 星条件键 } from "@/lib/customer-star-filter";
import { 是客户范围 } from "@/lib/enterprise/customer-scope"; import { 待跟客户ids } from "@/lib/enterprise/customer-due";
import { 仅项目筛选口径 as 登记的条件 } from "@/lib/enterprise/project-only-customers"; import { 待补名条件 } from "@/lib/enterprise/name-todo";
import { 看得到的范围SQL } from "@/lib/scope-sql";
import { 分段查 } from "@/lib/sql-chunk";
import { 组员客户编号, 并入留下客户 } from "@/lib/enterprise/visibility";
import { 公海按线开着 } from "@/lib/enterprise/pool-by-line-switch";
import { 非别线公海客户条件 } from "@/lib/enterprise/pool-line-view";
import { 来源筛选条件, 来源筛选SQL } from "@/lib/enterprise/customer-source-filter";

/**
 * 客户列表的查询条件、取哪些字段、怎么变成一行——列表页和「导出」共用这一份（2026-10-02 排查）。
 * 原来导出拿的是当前这一页的 rows（默认 20 条），文件名却像整张表；拆出来以后导出按同样的条件取全部。
 */

export type 客户条件 = 星条件键 & {
  keyword?: string;
  grade?: string;
  followStatus?: string;
  decisionStatus?: string;
  /** 客户状态（企业版字典 custStatus，10-28） */
  custStatus?: string;
  /** 客户类型（企业版字典 custType，2026-10-29 P13，迁移 092） */
  customerType?: string;
  /** 归档档位（企业版，M-导入-23 / X-63）：A1 / A2 / B / C / D / E，Customer.archiveTier */
  archiveTier?: string;
  salesOwnerId?: string;
  channelOwnerId?: string;
  createdWithin?: string;
  directOf?: string;
  batch?: string;
  /**
   * 「1」= 「公海」页签：只看公海里的（第 6 块）。
   * 不是「1」= 「客户」页签：**不含**公海里的（2026-10-13：公海和自己的分开摆）；子集入口例外，见 在看子集
   */
  pool?: string;
  /** 外贸档案的国家 / 来源（2026-10-05） */
  country?: string;
  source?: string;
  /** 客户等级（2026-10-16）：A / B / C / D，或「未分级」= 没填的 */
  level?: string;
  /** 团队版部门（1b，2026-10-23）：负责人在这个部门（连下级）里的。没有部门数据（个人版、老云端）时不筛 */
  dept?: string;
  /**
   * 客户来源（企业版，11-06）：建档时选的渠道 Customer.channelId。放 AND：directOf 单键也用 channelId，不能互相盖。
   * F-049（11-25）多认「未填」（主渠道和渠道触点都空）和「触点:公司资源」这类（按渠道触点），见 lib/enterprise/customer-source-filter.ts
   */
  channelId?: string;
  /** 创建（入库）时间（11-11）：两个日历日 YYYY-MM-DD，两头都算，北京日界线（custom-date-range.ts 创建时间段）；只给一头就只限那头 */
  createdFrom?: string;
  createdTo?: string;
  /** 「更多筛选」里按字段类型筛的那批（1214A-filt，extra-filters.ts）：一个参数装全部，看不到的字段这里当没写 */
  xf?: string;
  /** 「手机号」筛选（11-11）：只比号码，口径见 lib/search-keyword.ts 客户号码SQL */
  phone?: string;
  /**
   * 「全部阶段」「全部进程」（企业版项目模式，11-12 客户详情合并第 3 批）：名下有一个我能看的项目在这个阶段 / 进程上。
   * 认法同项目页（list.ts 阶段进程条件）；别的版本不认
   */
  phase?: string;
  node?: string;
  /** 「全部回收状态」（客户三态开着才认，P-界面-19 ①，构想页 C2）：沉睡 / 待回收 / 暂缓回收中 / 不计时，见 lib/enterprise/tri-state-list.ts 三态筛选条件 */
  triState?: string;
  /** 「超过 N 天没跟进」（员工反馈 1I，11-16，提醒的临时替代）：正整数天数，口径见 久未跟进条件 */
  idleDays?: string;
  namePending?: string; recycleWithin?: string; // 「名称待补」开头（值「1」，T-1457）；3 天内回公海（1215A-16，口径见 recycle-within.ts，回收没开当没筛）
  /**
   * 「范围」（客户 11-18 第 12 题，lib/enterprise/customer-scope.ts）：mine 我负责的 / joined 我参与的 / visible 我可见的（= 不收窄）。
   * 这里只认地址上写明的值、不补默认——默认看角色，客户页（page.tsx）、看板列底（board-actions.ts）先补好再传；企业版才认
   */
  scope?: string;
};

/** 「范围」那一层条件：mine = 负责人是我；joined = 负责人不是我、我是名下项目的组员（同 组员客户编号）或创建人；visible / 没带 = 不收窄（限定层照旧管） */
export async function 客户范围条件(scope: string | undefined, userId?: string): Promise<Prisma.CustomerWhereInput | null> {
  if (!有规矩("客户") || !是客户范围(scope) || scope === "visible") return null;
  const me = userId ?? (await requireUser()).id;
  if (scope === "mine") return { salesOwnerId: me };
  if (scope === "due") return 客户id集合(await 待跟客户ids(me));
  // 组员客户 500 个一批拼成 OR（客户id集合，同 32C）：一句 IN 带全过 999 位时受限身份会报 P2029。创建人只读（E-602）的客户也算「我参与的」
  const 创建 = await 现在的创建人客户(defaultClient);
  // 没有名单的（市场成员、过上限、没开按组织看）按关联写，不写这段市场成员自己建的就不在任何一项里
  const 创建段: Prisma.CustomerWhereInput = 创建?.length ? 客户id集合(创建) : { creator: { userId: me }, pool: { is: null } };
  const 并入 = await 并入留下客户(defaultClient, [me]); // 自己建的被合并走后留下的也算我创建的（P-看-05）
  const 并入段: Prisma.CustomerWhereInput[] = 并入.length ? [{ AND: [客户id集合(并入), { pool: { is: null } }] }] : [];
  return { AND: [{ salesOwnerId: { not: me } }, { OR: [客户id集合(await 组员客户编号(defaultClient, [me])), 创建段, ...并入段] }] };
}

/** 「超过 N 天没跟进」认的天数：1–3650 的整数；别的（地址栏手改的、0、小数）当没筛 */
export function 久未跟进天数(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,4}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= 3650 ? n : null;
}

/**
 * 「超过 N 天没跟进」（1I）：最近跟进（Customer.lastFollowAt，记沟通时随手写的那一格）早于「今天往前数 N 天的 0 点」；
 * 从没跟进过的按建档时间算（同 lib/pool-db.ts 按天扫、M-公海-29「没有跟进记录的按建档日」）——昨天刚建、还没来得及跟的不算。
 * 北京日界线：今天 11-16、N = 30，10-16 及更早跟进过的算，10-17 跟进过的不算。
 * 只收窄这个人本来看得到的那些（条件并进 AND，范围由限定层管），不碰公海这一层
 */
export function 久未跟进条件(raw: string | undefined, 今: Date = new Date()): Prisma.CustomerWhereInput | null {
  const n = 久未跟进天数(raw);
  if (n == null) return null;
  const 截止 = dayjs(今).startOf("day").subtract(n, "day").toDate();
  return { OR: [{ lastFollowAt: { lt: 截止 } }, { lastFollowAt: null, createdAt: { lt: 截止 } }] };
}

/**
 * 部门筛选：销售或渠道负责人在这个部门里的（两人分在两个部门时两边都算，和云端隔离一个口径）。
 * 选的是默认一级部门时，负责人都不在团队里的（已离队、本机老账号）也算进来
 */
function 部门条件(dept: string | undefined): Prisma.CustomerWhereInput | null {
  const 编制 = dept ? 读团队()?.编制 : undefined;
  if (!dept || !编制?.部门.some((d) => d.id === dept)) return null;
  const 圈 = 部门里的人(编制, dept);
  const 号 = (xs: string[]) => xs.map((a) => `acct_${a}`);
  const 全员 = 号(圈.全员);
  return {
    OR: [
      { salesOwnerId: { in: 号(圈.人) } },
      { channelOwnerId: { in: 号(圈.人) } },
      ...(圈.含无主
        ? [{ salesOwnerId: { notIn: 全员 }, OR: [{ channelOwnerId: null }, { channelOwnerId: { notIn: 全员 } }] }]
        : []),
    ],
  };
}

/**
 * 三种「从一个数走进来」的子集：导入「看这一批」、数据页「本月新增」、渠道页「直接推荐」。
 * 那几个数本来就把公海里的算在内，点进来要对得上——子集里不分页签，公海里的照样列出来（带 pool=1 才只看公海）。
 * 列表页据此不摆「客户 / 公海」页签。
 */
export function 在看子集(sp: Pick<客户条件, "batch" | "createdWithin" | "directOf">): boolean {
  return Boolean(sp.batch || sp.directOf || sp.createdWithin === "本月");
}

/**
 * 公海这一层：「公海」页签只要公海里的；子集里不分；其余（「客户」页签）不含公海里的。
 * 企业版子集里也不含公海（11-04 用户：个人客户页只显示负责人非空的，公海只在公海页里看）
 */
function 公海条件(sp: 客户条件): Prisma.CustomerWhereInput {
  if (sp.pool === "1") return { pool: { isNot: null } };
  if (在看子集(sp) && !有规矩("客户")) return {};
  return { pool: { is: null } };
}

/**
 * 这份条件除了页签本身什么都没筛：给「客户」/「公海」两个字之一，筛了别的给 null。
 * 列表页拿它省一次 count——没筛时列表总数就是页签上的数（lib/pool-db.ts 客户页签数），不用再数一遍
 */
export function 只按页签(where: Prisma.CustomerWhereInput): "非公海" | "公海" | null {
  const { AND, pool, ...别的 } = where;
  if (Object.keys(别的).length) return null;
  if (!Array.isArray(AND) || AND.some((x) => Object.keys(x).length)) return null;
  if (pool && "is" in pool && pool.is === null && Object.keys(pool).length === 1) return "非公海";
  if (pool && "isNot" in pool && pool.isNot === null && Object.keys(pool).length === 1) return "公海";
  return null;
}

/** 阶段 / 进程筛选：按谁能看哪些项目算。给了 userId（AI 助手经 MCP）按那个人；不给 = 当前登录的人 */
async function 项目筛选条件(sp: 客户条件, userId?: string): Promise<Prisma.CustomerWhereInput | null> {
  if (!有规矩("客户") || (!sp.phase && !sp.node)) return null;
  const me = await 按谁算项目(userId);
  if (!me) return { id: { in: [] } };
  return 项目阶段客户条件(me, sp);
}

/** 按谁算「我能看的项目」：给了 userId（AI 助手经 MCP）按那个人；不给 = 当前登录的人 */
async function 按谁算项目(userId?: string) {
  return userId
    ? await 看全部(() => prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } }))
    : await requireUser();
}

/**
 * 同 客户关键词条件（当前登录的人），编号名单只留我看得到的客户（11-26 看板 + 宽关键词提速）：
 * 范围是 scope-sql.ts 看得到的（和 Prisma 限定层 客户读条件 同一个口径，tests/scope-sql.test.ts 逐身份对拍；不限定、市场只读、回避名单过上限 = null，不收窄）。
 * 回收站里的客户照旧留着（OR deletedAt 非空）：那句 SQL 只认没删的，老路的名单不管删没删，收窄不能比老路少。
 * 名单只是上界：用的地方（看板 lib/project/list.ts 按客户）照旧再并 客户读条件，可见范围就是老路那一份
 */
async function 看得到的关键词条件(raw: unknown, 另比: Parameters<typeof 客户关键词SQL>[3]): Promise<Prisma.CustomerWhereInput> {
  const w = await 客户关键词SQL(raw, false, undefined, 另比);
  if (!w) return {};
  const 范围 = await 看得到的范围SQL();
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT c.id FROM "Customer" c WHERE ${w.sql}${范围 ? ` AND ((${范围.where}) OR c."deletedAt" IS NOT NULL)` : ""}`,
    ...w.values, ...(范围?.参数 ?? []),
  );
  return 客户id集合(rows.map((r) => r.id));
}

/** pool=1 且「公海按业务线」开着、这个人限在某条线时的「非别线公海客户」条件，否则 null（开关关着先判，不多读一次登录用户） */
export async function 公海页签非别线条件(userId?: string): Promise<Prisma.CustomerWhereInput | null> {
  if (!(await 公海按线开着())) return null;
  return 非别线公海客户条件(userId ?? (await requireUser()));
}

/** 「更多筛选」这个人能用的条目：电话按他的权限给不给，要用到才读 */
const 额外条目of = async (xf: string, userId?: string) =>
  客户额外条目们({
    企业版: 有规矩("客户"), 看得到电话: xf.includes("hasphone") && !(await 号码藏着(userId)), 取编号条件,
    分配方式名们: xf.includes("assignway") ? await 分配方式字典全部名() : undefined,
  });

/** xf 里只留这个人认得的项。页面拿它回显；按筛选全选、导出时交来的和它对不上 = 有认不出的条件，拒绝（见 认得的条件） */
export async function 认得的xf(xf: unknown, userId?: string): Promise<string> {
  return typeof xf === "string" && xf ? 写额外筛选(解析额外筛选(xf, await 额外条目of(xf, userId))) : "";
}

/**
 * 前端传回来的整份条件（跨页全选 actions.ts、导出 export-action.ts 共用）：只收登记过的键和字符串 / 数字 / 布尔。
 * 有认不出的（没登记的键、对象数组、xf 里看不懂或看不到的项、电话藏着还带手机号）回 null，调用方整个拒绝：
 * 丢掉它照做，会比页面上多选、多导出人来（T-0171）
 */
export async function 认得的条件(条件: unknown, userId: string): Promise<客户条件 | null> {
  const 干净: Record<string, string> = {};
  for (const [k, v] of Object.entries(条件 && typeof 条件 === "object" ? 条件 : {})) {
    if (v === undefined || v === null || v === "") continue;
    if (!Object.hasOwn(登记的条件, k) || !["string", "number", "boolean"].includes(typeof v)) return null;
    干净[k] = String(v);
  }
  if (干净.xf && 干净.xf !== (await 认得的xf(干净.xf, userId))) return null;
  // 可多选的几项同理：有一个值认不出（或超过上限）就整个拒绝，不按剩下的照做（T-0795）
  if (多选键们.some((k) => 干净[k] && 干净[k] !== 规整多选(k, 干净[k]))) return null;
  return 干净.phone && (await 号码藏着(userId)) ? null : 干净 as 客户条件; // 电话藏着时手机号筛选不生效，照做就成了整份名单（T-0801）
}

export async function 客户筛选条件(
  sp: 客户条件,
  /** 关键词按谁的字段权限搜（电话藏着就不按号码匹配）；不给 = 当前登录的人。AI 助手经 MCP 调时没有 cookie，要传 */
  userId?: string,
  /**
   * 关键词的编号名单先按我看得到的客户收窄（客户页看板，board-query.ts，11-26）：看板拿这份条件再并上 客户读条件（lib/project/list.ts），
   * 看不到的客户本来就不出；收窄只为名单短。只认当前登录的人（userId 不给时）
   */
  关键词按范围 = false,
): Promise<Prisma.CustomerWhereInput> {
  // 这一批导入动过的人。撤销过的批次不算（那些人已经删了 / 还原了）；撞号只记备注的客户没被动过，也不算
  const 本批 = sp.batch
    ? await prisma.importRow.findMany({
        where: { batchId: sp.batch, kind: { not: "same-number" }, batch: { revertedAt: null } },
        select: { customerId: true },
      })
    : null;

  // 关键词还比我能看的项目的名字（2F，lib/project/customer-list-projects.ts 项目名另比）
  const keyword = 关键词按范围 && !userId
    ? await 看得到的关键词条件(sp.keyword, 项目名另比(() => 按谁算项目()))
    : await 客户关键词条件(sp.keyword, false, userId, 项目名另比(() => 按谁算项目(userId)));

  const 等级 = 等级条件(sp.level);
  const 部门 = 部门条件(sp.dept);
  // 放 AND：「本月新增」子集也写 createdAt，两条都要算
  const 建于 = 创建时间段(sp.createdFrom, sp.createdTo);
  const 号码 = await 客户号码条件(sp.phone, userId);
  const 按项目 = await 项目筛选条件(sp, userId);
  // 没带 triState 不读规则（三态关着、没筛时不多一条查询）
  const 三态 = sp.triState ? await 三态筛选条件(sp.triState) : null;
  const 久未跟进 = 久未跟进条件(sp.idleDays);
  const 将回公海 = await 将回公海条件(sp.recycleWithin, userId);
  // 按字段类型筛（xf）：没带不读字段权限；带了按「这个人看得到的字段」换条件，看不到的当没写
  const 企 = 有规矩("客户");
  const 额外 = 企 && typeof sp.xf === "string" && sp.xf ? await 额外筛选条件(sp.xf, await 额外条目of(sp.xf, userId)) : [];
  // 企业版国家（1C，11-16）按客户地址里的国家（Customer.addrCountry，列表「国家」一列显示的就是它）；别的版本照旧按外贸档案的国家（CustomerExtra.country）
  const 国家 = 企 ? 多选条件("addrCountry", sp.country) : null;
  // 客户状态只有企业版认；开关关着地址栏带了也当没带
  const 状态 = 企 ? 多选条件("custStatus", sp.custStatus) : null;
  const 全星 = sp.star === "1" && sp.pool !== "1", 范围 = await 客户范围条件(全星 ? undefined : sp.scope, userId), 带公海 = 全星 || (!!范围 && sp.scope === "due" && sp.pool !== "1"); // 只看星标（不按范围收）和「我待跟的」：公海里的也算
  // 企业版国家走 addrCountry，外贸档案那一层只剩来源
  const 档案 = 档案条件(企 ? undefined : sp.country, sp.source);
  // 客户来源只有企业版认（开关关着地址栏带了也当没带）；「未填」「触点:…」和渠道 id 三种，口径同快路径（关键词分页）
  const 来源 = 企 ? 来源筛选条件(sp.channelId) : null;
  // 公海按业务线（1212A-64b）：公海页签（pool=1）和只看星标（全星）里别线公海客户整行不出，列表、看板、导出同走这份条件。开关关着、不限线的人 = null，条件逐字不变
  const 别线收 = sp.pool === "1" || 带公海 ? await 公海页签非别线条件(userId) : null;
  const 条件: Prisma.CustomerWhereInput = {
    AND: [keyword, ...(await 星筛选(sp, userId)), ...(别线收 ? [别线收] : []), ...(范围 ? [范围] : []), ...(久未跟进 ? [久未跟进] : []), ...(将回公海 ? [将回公海] : []), ...(sp.namePending === "1" ? [待补名条件] : []), ...(国家 ? [国家] : []), ...(按项目 ? [按项目] : []), ...(三态 ? [三态] : []), ...(本批 ? [客户id集合(本批.map(r => r.customerId))] : []), ...(等级 ? [等级] : []), ...(部门 ? [部门] : []), ...(建于 ? [{ createdAt: 建于 }] : []), ...(号码 ? [号码] : []), ...(来源 ? [来源] : []), ...(状态 ? [状态] : []), ...(档案 ? [档案] : [])],
    ...(sp.grade ? { grade: sp.grade } : {}),
    ...(sp.followStatus ? { followStatus: sp.followStatus } : {}),
    ...(sp.decisionStatus ? { decisionStatus: sp.decisionStatus } : {}),
    ...(sp.customerType && 有规矩("客户") ? { customerType: sp.customerType } : {}),
    ...(sp.archiveTier && 有规矩("客户") ? { archiveTier: sp.archiveTier } : {}),
    ...(sp.salesOwnerId ? { salesOwnerId: sp.salesOwnerId } : {}),
    ...(sp.channelOwnerId ? { channelOwnerId: sp.channelOwnerId } : {}),
    ...(sp.createdWithin === "本月"
      ? { createdAt: { gte: dayjs().startOf("month").toDate() } }
      : {}),
    /*
    渠道页「直接推荐 5 人」点进来：渠道对得上、且没有上游学员，和 渠道汇总() 的 directCustomers 一个口径。
    原来链接用 keyword=渠道名，而关键词不搜渠道，点进去基本是 0 条（2026-10-01 排查 C1）
  */
    ...(sp.directOf
      ? { channelId: sp.directOf, referrerCustomerId: null }
      : {}),
    ...(带公海 ? {} : 公海条件(sp)),
  };
  // 额外条件排在最后：SQLite 按次序判，先用便宜的（页签、负责人）把行滤少，再逐行查联系人、档案
  return 额外.length ? { AND: [条件, ...额外] } : 条件;
}

export const 客户行字段 = {
  id: true,
  name: true,
  phone: true,
  school: true,
  grade: true,
  major: true,
  followStatus: true,
  decisionStatus: true,
  custStatus: true,
  // 企业版客户改版（定稿 P5，迁移 072）：简称、地址、分配方式。别的版本这几格都是空
  shortName: true,
  // 客户编号（迁移 146，11-17 客户抬头 PR-1）：列表固定一列
  customerNo: true,
  addrCountry: true,
  addrProvince: true,
  addrCity: true,
  addrDistrict: true,
  addrDetail: true,
  assignWay: true,
  customerType: true,
  customerAttr: true,
  expectedSignAt: true,
  expectedSignOn: true,
  lastFollowAt: true,
  remark: true,
  referrerCustomerId: true,
  // 列表可选列「业务线」「归档档位」（F-068）：成客户行里换了列用的键，不顶 CustomerRow.bizLine / archiveTier（那两格有值编辑表单会按必填判）
  bizLine: true,
  archiveTier: true,
  channelId: true,
  // 渠道触点（P-渠道-08）：主渠道空、只挂触点的客户，列表「客户来源」一列和导出写「公司资源（触点）」（F-049）
  touchpoint: true,
  salesOwnerId: true,
  channelOwnerId: true,
  updatedAt: true,
  createdAt: true,
  salesOwner: { select: { name: true } },
  channelOwner: { select: { name: true } },
  channel: { select: { name: true } },
  referrerCustomer: { select: { name: true } },
  attributionChannel: { select: { name: true } },
  attributionCustomer: { select: { id: true, name: true } },
  contracts: { select: { amount: true, ...带币种.签约 } },
  pool: { select: { reason: true } },
  extra: true,
  // 企业版客户没有电话（E-260）：「联系电话」取主联系人的第一个号
  contacts: 主联系人号码选,
} satisfies Prisma.CustomerSelect;

type 取到的行 = Prisma.CustomerGetPayload<{ select: typeof 客户行字段 }>;

/** 按签约金额排的两种（全范围算金额再排，见 客户金额分页） */
export type 金额排序 = "amount-asc" | "amount-desc";

/**
 * 客户列表的排序（地址栏 sort）→ Prisma 的 orderBy；按金额排的给「金额」（另走 客户金额分页）。
 * 列表页（page.tsx）和详情页「上一条 / 下一条」（E-332，adjacent.ts）共用这一份，两边的顺序才一样。
 * 带关键词的快路（关键词分页）只接默认排序，那条 SQL 的序（createdAt DESC, id DESC）和这里默认的一样
 */
export function 客户排序(sort: string | undefined): { 金额: 金额排序 } | { 转入: 转入排序 } | Prisma.CustomerOrderByWithRelationInput[] {
  if (sort === "amount-asc" || sort === "amount-desc") return { 金额: sort };
  if (sort === "in-asc" || sort === "in-desc") return { 转入: sort };
  if (sort === "level-asc" || sort === "level-desc") return [{ extra: { level: { sort: sort === "level-asc" ? "asc" : "desc", nulls: "last" } } }, { createdAt: "desc" }, { id: "desc" }];
  if (sort === "follow-asc") return [{ lastFollowAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }, { id: "asc" }];
  if (sort === "follow-desc") return [{ lastFollowAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }];
  if (sort === "created-asc") return [{ createdAt: "asc" }, { id: "asc" }];
  if (sort === "no-asc" || sort === "no-desc") return [{ customerNo: { sort: sort === "no-asc" ? "asc" : "desc", nulls: "last" } }, { id: sort === "no-asc" ? "asc" : "desc" }];
  return [{ createdAt: "desc" }, { id: "desc" }];
}

/** 排好的一页 id → 客户行（按 ids 的顺序）；金额、转入时间两种全范围排序共用 */
export async function 按排好的ids取行(where: Prisma.CustomerWhereInput, ids: string[]): Promise<取到的行[]> {
  const rows = await prisma.customer.findMany({ where: { AND: [where, { id: { in: ids } }] }, select: 客户行字段 });
  const positions = new Map(ids.map((id, index) => [id, index]));
  return rows.sort((a, b) => positions.get(a.id)! - positions.get(b.id)!);
}

/** 按转入时间排的两种（in-asc 最早转入的在前 / in-desc 最近转入的在前；全范围算完再排，见 客户转入分页） */
export type 转入排序 = "in-asc" | "in-desc";

/**
 * 转入时间（12-09）= 负责人最近一次变成「现在这位」的时间。来源是 CustomerOwnerLog（换负责人的唯一留痕，
 * 改负责人 / 批量分配 / 转让 / 移交确认 / 公海领取 / 公海分配 / 成员停用转交 / 自动分配 / 撤销都走 记换负责人 写它）：
 * 取 toOwnerId = 当前负责人、kind 不是 pool-release（进公海时 to 是占位账号）的最新一条；一次都没换过的（建档时就是他）退回建档时间。
 * 公海里的客户（Customer.pool 有行）没有负责人，不给。
 */
export async function 取转入时间(客户们: readonly { id: string; salesOwnerId: string; createdAt: Date; 在公海?: boolean }[]): Promise<Map<string, Date | null>> {
  const 出 = new Map<string, Date | null>();
  const 要 = 客户们.filter((c) => !c.在公海);
  for (const c of 客户们) if (c.在公海) 出.set(c.id, null);
  if (!要.length) return 出;
  const 负责人 = new Map(要.map((c) => [c.id, c.salesOwnerId]));
  const 记 = await 分段查(要.map((c) => c.id), (段) => prisma.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: { not: "pool-release" }, toOwnerId: { not: null } }, select: { customerId: true, toOwnerId: true, at: true }, orderBy: [{ at: "desc" }, { id: "desc" }] }));
  const 最近 = new Map<string, Date>();
  for (const r of 记) if (r.toOwnerId === 负责人.get(r.customerId) && !最近.has(r.customerId)) 最近.set(r.customerId, r.at);
  for (const c of 要) 出.set(c.id, 最近.get(c.id) ?? c.createdAt);
  return 出;
}

/**
 * 按转入时间排好的全部 id（同一刻按建档新的在前、再按 id 倒序）。公海里的客户没有转入时间，排最后、之间按 id 倒序。
 * 排序在库里一句 SQL 做完（每位客户一个相关子查询取 CustomerOwnerLog 里 toOwnerId = 当前负责人 且 kind <> pool-release 的最大 at，
 * 走 (customerId, toOwnerId, at) 索引；没有就退回建档时间），可见范围复用 看得到的范围SQL 先收窄；
 * 筛选条件（Prisma where，翻不成 SQL）另用一句只取 id 的查询得到名单，按库里排好的次序取交集。共 2 句查询，和客户数无关（原来按 1000 一批约 250 句）
 */
export async function 转入排序ids(where: Prisma.CustomerWhereInput, order: 转入排序): Promise<string[]> {
  const 范围 = await 看得到的范围SQL();
  const 向 = order === "in-asc" ? "ASC" : "DESC";
  const [排好, 名单] = await Promise.all([
    prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT c.id FROM "Customer" c LEFT JOIN "CustomerPool" pl ON pl."customerId" = c.id${范围 ? ` WHERE ${范围.where}` : ""}
       ORDER BY (pl."customerId" IS NOT NULL) ASC,
         CASE WHEN pl."customerId" IS NULL THEN COALESCE((SELECT MAX(l."at") FROM "CustomerOwnerLog" l WHERE l."customerId" = c.id AND l."toOwnerId" = c."salesOwnerId" AND l."kind" <> 'pool-release'), c."createdAt") END ${向},
         CASE WHEN pl."customerId" IS NULL THEN c."createdAt" END DESC, c.id DESC`,
      ...(范围?.参数 ?? []),
    ),
    prisma.customer.findMany({ where, select: { id: true } }),
  ]);
  const 要 = new Set(名单.map((r) => r.id));
  const 出: string[] = [];
  for (const r of 排好) if (要.delete(r.id)) 出.push(r.id);
  // 库里那句范围没收进来的（如回收站视图里的已删客户）接在最后，id 倒序
  return [...出, ...[...要].sort().reverse()];
}

/** 全范围按转入时间排，再取页（同 客户金额分页） */
export async function 客户转入分页(where: Prisma.CustomerWhereInput, order: 转入排序, page: number, pageSize: number): Promise<取到的行[]> {
  const ids = (await 转入排序ids(where, order)).slice((page - 1) * pageSize, page * pageSize);
  if (!ids.length) return [];
  return 按排好的ids取行(where, ids);
}

/** 按金额排好的全部 id（客户金额分页 切页前那一步，详情页上下条也用它） */
export async function 金额排序ids(where: Prisma.CustomerWhereInput, order: 金额排序, currency: string): Promise<string[]> {
  const amounts: { id: string; amount: number; createdAt: number }[] = [];
  let after: string | undefined;
  for (;;) {
    const batch = await prisma.customer.findMany({
      where: after ? { AND: [where, { id: { gt: after } }] } : where,
      orderBy: { id: "asc" }, take: 1000,
      select: { id: true, createdAt: true, contracts: { select: { amount: true, ...带币种.签约 } } },
    });
    for (const row of batch) amounts.push({ id: row.id, createdAt: row.createdAt.getTime(), amount: row.contracts.reduce((sum, c) => sum + (签约币种(c) === currency ? 签约金额(c) : 0), 0) });
    if (batch.length < 1000) break;
    after = batch[batch.length - 1].id;
  }
  const direction = order === "amount-asc" ? 1 : -1;
  amounts.sort((a, b) => direction * (a.amount - b.amount) || b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return amounts.map((row) => row.id);
}

/** 全范围按一种币种排序，再取页。扫描不带档案正文，避免把整库完整行交给浏览器。 */
export async function 客户金额分页(where: Prisma.CustomerWhereInput, order: 金额排序, currency: string, page: number, pageSize: number): Promise<取到的行[]> {
  const ids = (await 金额排序ids(where, order, currency)).slice((page - 1) * pageSize, page * pageSize);
  if (!ids.length) return [];
  return 按排好的ids取行(where, ids);
}

/** 快路径接得住的本表等值筛选（列名固定，值参数绑定） */
// 客户来源（channelId）不在这里：它还认「未填」「触点:…」，单独拼（来源筛选SQL）
const 等值列 = ["grade", "followStatus", "decisionStatus", "customerType", "archiveTier", "salesOwnerId", "channelOwnerId"] as const;
/** 等值列里只有企业版认的（开关关着地址栏带了也当没带） */
const 企业版才筛: readonly string[] = ["customerType", "archiveTier"];

/**
 * 带关键词的列表：总数、钳过的页码和这一页的 id 用一条 SQL 出（P2，2026-10-28）。
 * 原来关键词先查出全部 id、拼成每 500 个一块的 IN（宽词时 10 万个参数），count 和 findMany 各带一遍，
 * 10 万客户搜「138」要 1.6–1.9 s；这样写 60–75 ms（老板）、7–10 ms（业务员）。
 *
 * 范围和 lib/team-scope.ts 的 可见客户(读的我) ∧ 公海条件 是同一个口径，化简后：
 * 「客户」页签 = 我负责（销售或渠道；企业版只认销售负责人，11-04；企业版另加本人进组的项目挂着的客户，同 scope-sql 组员那支）∧ 不在公海；「公海」页签 = 在公海（公海人人看得到，原负责人回避的除外，11-03）；老板只剩页签条件。
 * **那边的可见范围改了，这里要跟着改**（customer-keyword-page.test.ts 拿 Prisma 老路逐页对拍守着）。
 * 这里只给 id，行由调用方经限定层再取一次：范围就算写宽了，也只会多算总数，不会多给行。
 *
 * 接不住的组合（等级、部门、批次、国家来源、本月、直推、阶段进程）返回 null，调用方走老路
 */
export async function 关键词分页(sp: 客户条件, 请求页: number, pageSize: number): Promise<{ total: number; page: number; ids: string[] } | null> {
  // 回收状态筛选只在三态开着、值认得出时才算数（关着地址栏带了 triState 照样走这条快路，11-12）
  if (sp.triState && 是三态筛选值(sp.triState) && (await 三态界面开着())) return null;
  // 「我参与的」要按项目组员挑客户、只看星标要带公海里的（客户筛选条件 的 全星），裸 SQL 不另写一份，走老路
  if (((sp.scope === "joined" || sp.scope === "due") && 有规矩("客户")) || (sp.star === "1" && sp.pool !== "1")) return null;
  if (sp.phase || sp.node || sp.batch || sp.level || sp.dept || sp.createdWithin || sp.directOf || sp.country || sp.source || 创建时间段(sp.createdFrom, sp.createdTo) || 搜索词(sp.phone) || 久未跟进天数(sp.idleDays) || sp.recycleWithin || sp.namePending || sp.xf) return null;
  // 项目名另比同老路（客户筛选条件）：只比我能看的项目
  const kw = await 客户关键词SQL(sp.keyword, false, undefined, 项目名另比(() => 按谁算项目()));
  if (!kw) return null;
  const 公海 = sp.pool === "1";
  // 公海按业务线（1212A-64b）：开着且本人限线时，公海页签要 AND 上「非别线公海客户」，裸 SQL 不另写一份，走老路（客户筛选条件）
  if (公海 && (await 公海页签非别线条件())) return null;
  const 谁 = await 读的我(defaultClient);
  // 回收站里的客户（企业版软删，P9）不进列表：裸 SQL 不过 Prisma 扩展，这里自己带上
  // 关键词走三字索引时 deletedAt 前加 +：从名单出发按主键取，不顺 deletedAt 索引扫全表（见 客户关键词SQL 的 走索引）
  const 段 = [kw.sql, kw.走索引 ? '+c."deletedAt" IS NULL' : 'c."deletedAt" IS NULL'];
  const 值: unknown[] = [...kw.values];
  if (公海) {
    段.push('EXISTS (SELECT 1 FROM "CustomerPool" p WHERE p."customerId" = c.id)');
    // 原负责人回避（11-03）：这个页签全是公海客户，客户列是他的（回避名单）都不算；名单过上限走老路
    const 回避 = await 现在的公海回避(defaultClient);
    if (回避?.客户 === null) return null;
    if (回避) {
      if (回避.客户?.length) {
        段.push(`c.id NOT IN (${回避.客户.map(() => "?").join(", ")})`);
        值.push(...回避.客户);
      }
    }
  } else {
    // 企业版市场成员（10-31）另外看得到他们相关的客户：裸 SQL 只按负责人算不全，走老路（Prisma 限定层带着那一段）
    if (谁 && (await 有市场只读(defaultClient))) return null;
    if (谁) {
      const ids = typeof 谁 === "string" ? [谁] : [...谁];
      const q = ids.map(() => "?").join(", ");
      // 企业版不认渠道负责人（11-04，同 team-scope 可见客户）
      if (有规矩("客户")) {
        // 项目组员（V3.5.1）：本人进的组挂着的客户也算（11-24 ②只认本人），同 scope-sql 看得到的 / team-scope 限定条件的组员那支。
        // 原来这里只按负责人算，组员的客户带关键词搜不出、不带又看得到（11-24 审查）
        const 组员 = await 组员客户段();
        // 条线总管理按「创建人在本线」多看得到的客户（P-看-18，同 scope-sql 看得到的）：算好的编号名单；过上限时上面 有市场只读 已走老路
        const 线建 = (await 现在的条线建的客户(defaultClient)) ?? [];
        // 创建人只读（E-602，同 scope-sql 看得到的）：算好的编号名单；过上限时上面 有市场只读 已走老路
        const 创建 = (await 现在的创建人客户(defaultClient)) ?? [];
        const 线建sql = (线建.length ? ` OR c.id IN (${线建.map(() => "?").join(", ")})` : "") + (创建.length ? ` OR c.id IN (${创建.map(() => "?").join(", ")})` : "");
        段.push(`(c."salesOwnerId" IN (${q})${组员.sql}${线建sql})`);
        值.push(...ids, ...组员.参数, ...线建, ...创建);
        // 带了 OR：deletedAt 前加 +，不然没统计信息的 SQLite 嫌 OR 贵、改顺 deletedAt 索引扫整表（同 scope-sql 名下那句）
        if (组员.sql || 线建sql) 段[1] = '+c."deletedAt" IS NULL';
      } else { 段.push(`(c."salesOwnerId" IN (${q}) OR c."channelOwnerId" IN (${q}))`); 值.push(...ids, ...ids); }
    }
    段.push('NOT EXISTS (SELECT 1 FROM "CustomerPool" p WHERE p."customerId" = c.id)');
  }
  for (const col of 等值列) if (sp[col] && (!企业版才筛.includes(col) || 有规矩("客户"))) { 段.push(`c."${col}" = ?`); 值.push(sp[col]); }
  // 客户状态可多选（企业版才认）
  const 企 = 有规矩("客户");
  const 状态们 = 企 ? 读多选(sp.custStatus) : [];
  if (状态们.length) { 段.push(`c."custStatus" IN (${状态们.map(() => "?").join(", ")})`); 值.push(...状态们); }
  // 客户来源（企业版才认，同 客户筛选条件）
  const 来源 = 企 ? 来源筛选SQL(sp.channelId) : null;
  if (来源) { 段.push(`(${来源.sql})`); 值.push(...来源.values); }
  // 「我负责的」（同 客户范围条件 的 mine）
  if (sp.scope === "mine" && 有规矩("客户")) { 段.push('c."salesOwnerId" = ?'); 值.push((await requireUser()).id); }
  const 星 = await 星SQL(sp); 段.push(...星.段); 值.push(...星.值);
  // a 放每页条数和请求页，下面的 ? 按出现顺序绑定；页码钳在 SQL 里做（越界页回最后一页，0 条回第 1 页），和 page.tsx 原来的公式一样。
  // m 必须 MATERIALIZED：不然 SQLite 会把它内联两次，扫两遍；关键词命中一次扫完记下来，数和排序都在 m 上做
  const rows = await prisma.$queryRawUnsafe<{ total: number | bigint; id: string | null }[]>(
    `WITH a(sz, pg) AS (SELECT ?, ?),
m AS MATERIALIZED (SELECT c.id, c."createdAt"${星.列} FROM "Customer" c WHERE ${段.join(" AND ")}),
n AS (SELECT COUNT(*) AS total FROM m)
SELECT n.total AS total, p.id AS id FROM n LEFT JOIN (
  SELECT id, "createdAt"${星.带} FROM m ORDER BY ${星.序}"createdAt" DESC, id DESC
  LIMIT (SELECT sz FROM a) OFFSET (SELECT MAX(0, MIN(pg, (total + sz - 1) / sz) - 1) * sz FROM n, a)
) p ON 1 ORDER BY ${星.出序}p."createdAt" DESC, p.id DESC`,
    pageSize, 请求页, ...星.列值, ...值,
  );
  const total = Number(rows[0]?.total ?? 0);
  const page = Math.min(请求页, Math.max(1, Math.ceil(total / pageSize)));
  return { total, page, ids: rows.flatMap((r) => (r.id ? [r.id] : [])) };
}

/**
 * 关键词快路「客户」页签要并进去的组员那一段（` OR c.id IN (…)`），和 scope-sql.ts 看得到的 的组员同一个口径：
 * 范围里算好的编号名单（现在的组员客户，只认本人进的组）；名单过上限（null）退回子查询，组员条件认 现在的组员本人；不是组员不加
 */
async function 组员客户段(): Promise<{ sql: string; 参数: string[] }> {
  const 名单 = await 现在的组员客户(defaultClient);
  if (名单 === undefined || (名单 && !名单.length)) return { sql: "", 参数: [] };
  if (名单) return { sql: ` OR c.id IN (${名单.map(() => "?").join(", ")})`, 参数: 名单 };
  const 人 = await 现在的组员本人(defaultClient);
  const 人们 = 人 === null ? [] : typeof 人 === "string" ? [人] : [...人];
  return {
    sql: ` OR c.id IN (SELECT p."customerId" FROM "Project" p JOIN "ProjectMember" m ON m."projectId" = p.id WHERE m."userId" IN (${人们.map(() => "?").join(", ") || "''"}) AND m."inviteStatus" = 'JOINED' AND p."deletedAt" IS NULL)`,
    参数: 人们,
  };
}

/** 按给定的 id 顺序取行（经限定层）。关键词快路径用 */
export async function 按序取客户行(ids: string[]): Promise<取到的行[]> {
  if (!ids.length) return [];
  // 按主键取（第四轮 11-14）：带着 deletedAt IS NULL 时 SQLite 放着主键不走、顺 deletedAt 索引扫 8.5 万位，见 按主键取没删的
  const 行 = await 按主键取没删的(() => prisma.customer.findMany({ where: { id: { in: ids } }, select: { ...客户行字段, deletedAt: true } }));
  const 位 = new Map(ids.map((id, i) => [id, i]));
  return 行.sort((a, b) => 位.get(a.id)! - 位.get(b.id)!);
}

export function 成客户行(r: 取到的行, 号: (p: string) => string) {
  return {
    id: r.id,
    name: r.name,
    // 企业版客户没有电话（E-260）：取主联系人的第一个号，脱敏器照旧套上
    phone: 号(客户电话(r)),
    school: r.school,
    grade: r.grade,
    major: r.major,
    followStatus: r.followStatus,
    decisionStatus: r.decisionStatus,
    custStatus: r.custStatus,
    shortName: r.shortName,
    customerNo: r.customerNo,
    addrCountry: r.addrCountry,
    addrProvince: r.addrProvince,
    addrCity: r.addrCity,
    addrDistrict: r.addrDistrict,
    addrDetail: r.addrDetail,
    assignWay: r.assignWay,
    customerType: r.customerType,
    customerAttr: r.customerAttr,
    expectedSignAt: scheduleValue(r.expectedSignAt, r.expectedSignOn),
    lastFollowAt: r.lastFollowAt?.toISOString() ?? null,
    remark: r.remark,
    referrerCustomerId: r.referrerCustomerId,
    channelId: r.channelId,
    channelName: r.channel?.name ?? null,
    touchpoint: r.touchpoint,
    // 推荐人可能是渠道，也可能是已有学员
    referrerName: r.referrerCustomer?.name ?? r.channel?.name ?? null,
    // 列表可选列（F-068，企业版，默认收着）：联系人 = 主联系人姓名；介绍人 = 只取已有客户的名字（不兜渠道名）；业务线、归档档位原样
    colContactName: 主联系人姓名(r.contacts) || null,
    // 邮箱、微信：号码都挪到主联系人上（P-全局-10 / E-260），取主联系人的第一个，取不到退回客户档案
    colEmail: 主联系人联系方式(r.contacts, "email") || r.extra?.email || null,
    colWechat: 主联系人联系方式(r.contacts, "wechat") || r.extra?.wechat || null,
    colBizLine: r.bizLine,
    colReferrerName: r.referrerCustomer?.name ?? null,
    colArchiveTier: r.archiveTier,
    // 渠道归属：往上两代的计算结果
    attributionName: r.attributionChannel?.name ?? r.attributionCustomer?.name ?? null,
    attributionCustomerId: r.attributionChannel ? null : (r.attributionCustomer?.id ?? null), // 归属是客户的：名字按那位打码（T-1099）
    channelOwnerId: r.channelOwnerId,
    channelOwnerName: r.channelOwner?.name ?? null,
    salesOwnerId: r.salesOwnerId,
    salesOwnerName: 负责人显示名(r.salesOwner.name),
    signedAmount: r.contracts.reduce((s, c) => s + 签约金额(c), 0),
    signedTotals: 签约合计(r.contracts),
    /** 在公海里：负责人那一格写「公海（原 X）」，行上能领取。null = 不在 */
    pool: r.pool ? { reason: r.pool.reason } : null,
    /** 外贸档案：国家、WhatsApp、微信、邮箱、来源（2026-10-05） */
    // WhatsApp 也是号码：共享试用区和电话一样打码
    extra: (() => { const x = 取档案(r.extra); return { ...x, whatsapp: x.whatsapp && 号(x.whatsapp) }; })(),
    // 并发闸门：编辑框拿它作为「我看到的是哪一版」
    updatedAt: r.updatedAt.toISOString(),
    /** 创建（入库）时间（11-11 列表可选列「创建时间」） */
    createdAt: r.createdAt.toISOString(),
  };
}

export type 客户行 = ReturnType<typeof 成客户行>;

/**
 * 客户列表页上的一行（29Q，11-20）：列表「联系电话」一列显示服务端给的号、带一键复制，
 * 所以要藏的号在这里就打好码，浏览器拿不到原号：
 *   - 号码脱敏器（销售教练、字段权限里电话「看不到」的角色）照旧，见 成客户行 的 号；
 *   - 公海里的客户照旧打码（用户 11-20 定「不显示」）：电话和 WhatsApp 都是号码，都打；领到手、不在公海了才显示完整号码。
 * 导出也走这里（见 export-action.ts） */
export function 成列表行(r: 取到的行, 号: (p: string) => string, 微?: 微信出口): 客户行 {
  const 打微 = (行: 客户行): 客户行 => (微 ? { ...行, colWechat: 微(行.colWechat), extra: { ...行.extra, wechat: 微(行.extra.wechat) } } : 行); // 微信两格过微信出口（T-1421），导出的行也从这里出
  // 公海里的客户（E-628 三）：号码在服务端打公海码（手机前 3 后 4、座机只留区号），微信、邮箱只留前 2 位，领回才看全；
  // 藏的角色照旧先藏（公海脱敏 藏优先）。成客户行 里电话、WhatsApp 都过传进去的 号，所以这里换一个公海的出口就行
  if (!r.pool) return 打微(成客户行(r, 号));
  const 公 = 公海脱敏(号 as 号码出口, true) as (p: string) => string;
  const 行 = 打微(成客户行(r, 公));
  const 字 = 公海脱敏文字(true);
  // 备注里写的号码也打公海码；名字整串是号码的按公海名打码，正常名字不动
  return {
    ...行,
    name: 公海名打码(行.name, true),
    shortName: 行.shortName == null ? 行.shortName : 公海名打码(行.shortName, true),
    remark: 公海文字打码(行.remark, true),
    // 联系人姓名、介绍人是人名 / 客户名：同客户名一个打法；邮箱、微信只留前 2 位（F-068）
    // 原有的 referrerName（客户名或渠道名）同样可能是号码型名字，公海行一并打码
    referrerName: 行.referrerName == null ? null : 公海名打码(行.referrerName, true),
    colContactName: 行.colContactName == null ? null : 公海名打码(行.colContactName, true),
    colEmail: 字(行.colEmail) || null,
    colWechat: 字(行.colWechat) || null,
    colReferrerName: 行.colReferrerName == null ? null : 公海名打码(行.colReferrerName, true),
    extra: { ...行.extra, wechat: 字(行.extra.wechat), email: 字(行.extra.email), alibabaId: 字(行.extra.alibabaId) },
  };
}
