/**
 * 企业版统一公海的取数（2026-10-29，P7）：客户公海 + 项目公海一次取齐，拼成 公海行，筛排分页在 unified-pool.ts。
 * 规矩（一行是什么、属性、入池原因、快捷）见 unified-pool.ts 开头。
 *
 * 量：先三句取行（客户、进公海那一行、公海项目），再取定属性的项目和放回留痕；项目名 / 当前进程、原负责人、客户可见只为这一页的行查（搜关键词、按来源筛时才为全部行查，见 全取），
 * 不按行再查，30 人同时开也就这么多。
 * 客户行（公海全量导入后 6.6 万位）在库里筛、数、分页（11-14，unified-pool-sql.ts，读公海页_库里分页）；项目行、渠道名单的行量小，照旧全取在内存里筛排。
 * 11-14 以前各取最近入池的 2000 条（公海取上限），更早入池的搜不到、也不进各池的数
 *
 * 客户的项目、项目的留痕不用 select 关联带（11-02）：关联加载内部是 外键 IN (所有父行)，公海过 999 行就超 SQLite 的参数上限，
 * Prisma 要拆批；范围层给关联补的 看得到的项目 带 pooledAt: { not: null }，否定条件没法拆，受限身份一开就 P2029（总管理不限定所以不报）。
 * 单独查、用关联条件框范围，不拼大 IN；范围层给顶层查询加的条件和原来给关联加的是同一句，口径不变
 *
 * 客户行的公海属性按名下全部项目算，不过范围层（11-02）：属性是客户本身的事，谁看都一样。受限身份看不到项目时不能当成「没有项目」落到线索池（11-11 前是「其他」）。
 * 项目名、当前进程还是按各人看得到的项目，这句不放开；「没有项目」显示 线索-潜客培育 也按全部项目认（真没有才写，看不到的写「—」）
 * 项目行一律客户池；同一位客户的几行在 筛排 里并成一行（并客户池），补这一页 按里面每个项目补完再并
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部, 现在的公海回避 } from "@/lib/team-scope";
import { 包含模式, 客户名索引式 } from "@/lib/search-keyword";
import { 别线数SQL, 取别线一段SQL, type 别线切分, 分组数SQL, 取一段SQL, 拆排序, 合并前于, 键毫秒, 按快捷分组数SQL, 按快捷分组数含隐SQL, 非线索分组数SQL, 排掉分组数SQL, 有词对上SQL, 合分组, 减分组, 要隐藏历史, type 客户行筛 } from "./unified-pool-sql";
import { 跟进范围算 } from "./pool-follow-filter";
import { 缓存分组数, 计数存活毫秒 } from "./pool-count-cache";
import { 库里有历史隐藏标记 } from "./history-hide";
import { 按主键取没删的 } from "./soft-delete-core";
import { 公海客户放回人们 } from "@/lib/owner-log-db";
import { 看得到的客户, 露客户, 公海超时收回 } from "@/lib/project/db";
import { 字典of, 本套位置 } from "@/lib/project/nodes";
import { 阶段与进程, 阶段们, 归阶段的结局, 企业版字典 } from "@/lib/project/stage-dict";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 自动掉公海 } from "@/lib/pool-db";
import { 分片 } from "@/lib/sql-chunk";
import { 拦原负责人 } from "./pool-rules";
import { 能看公海小标 } from "./permissions";
import { 创建人算市场成员 } from "./creator-market";
import { 公海按线开着 } from "./pool-by-line-switch";
import { 公海别线的, 公海操作限线 } from "./pool-line-guard";
import { 别线公海客户们 } from "./pool-line-view";
import { 权限组织 } from "./org";
import { 原负责人回避, 回避豁免, 一批id数 } from "@/lib/project/pool-owner";
import type { Prisma } from "@/generated/prisma";
import { 公海名单条件, 公海名单候选, type 公海名单筛 } from "@/lib/project/list";
import { 统计起算条件 } from "@/lib/enterprise/stats-start";
import {
  客户定状态, 客户公海属性, 进程显示项目, 进程格, 客户入池类, 项目入池类, 入池原因文字, 归到快捷, 筛排, 并客户池, 没项目进程, 项目行属性,
  规整公海属性, 是快捷, 规整排序, 公海词们, 默认排序,
  type 公海行, type 公海筛选, type 入池类, type 公海属性, type 快捷,
} from "./unified-pool";

import { 客户显名 } from "./customer-title";
import { 号码型名打码, 名字数字串, 公海分段名中, 名整号SQL } from "@/lib/pool-phone-mask";
import { 后售项目们 } from "@/lib/project/after-sale";
import { 还在冷却 } from "@/lib/enterprise/pool-cooldown";
/**
 * 改前（11-14 以前）客户公海、项目公海各最多取这么多（按入池时间新的在前），更早入池的搜不到、也不进各池的数。
 * 现在不再截：客户行在库里筛、数、分页（unified-pool-sql.ts），项目行、渠道名单的行量小，全取。只留给 tests/helpers 里改前的写法对拍用
 */
export const 公海取上限 = 2000;

type 项目片 = { id: string; createdAt: Date; name: string; phase: string; node: string; result: string | null };
type 字典 = ReturnType<typeof 字典of>;

/** 后售培育（P-界面-63）：判成后售的项目 id（after-sale.ts 后售项目们，一批一次判，不逐行查） */
type 后售集 = ReadonlySet<string>;

/** 一个项目的 阶段 / 节点 / 结局（老节点名、老结局名换成本套叫法；有结局的阶段按结局归；判成后售的潜客培育写后售培育） */
function 位置(p: 项目片, 字典: 字典, 后售们: 后售集) {
  const x = 阶段与进程(本套位置(p, 字典), 字典, 后售们.has(p.id));
  return { 阶段: x.阶段, 节点: x.进程, 结局: x.结局 };
}

/**
 * 「当前进程」那一格 + 鼠标停上去的明细（U-公海-04）：写名下最新创建的那个项目（进程显示项目，11-11 跟进；和归池用的项目故意不同），
 * 「阶段-节点」（11-01 用户：「应该是阶段+进程名。例如线索-潜客培育」），有结局再带结局；名下不止一个项目时明细列出每个项目。
 * 范围照旧（11-02）：传进来的是各人看得到的项目，进程格按看得到的里最新的那个；属性另按全部项目算（归池）
 */
function 进程们(projects: readonly 项目片[], 字典: 字典, 后售们: 后售集) {
  const 定 = 客户定状态(projects);
  const 显示 = 进程显示项目(projects);
  const 进程 = 显示 ? 进程格(定.属性, 位置(显示, 字典, 后售们)) : null;
  const 进程明细 = projects.length > 1
    ? projects.map((p) => { const x = 位置(p, 字典, 后售们); return `${p.name}：${进程格(定.属性, x)}`; }).join("；")
    : null;
  return { 属性: 定.属性, 进程, 进程明细 };
}

type 客户的项目 = { customerId: string; id: string; name: string; phase: string; node: string; result: string | null; createdAt: Date };

/** 客户名下、各人看得到的项目（走带限定的客户端），按创建先后：项目名、当前进程、定状态的那个都认这个顺序 */
function 查客户的项目(where: Prisma.ProjectWhereInput): Promise<客户的项目[]> {
  return prisma.project.findMany({
    where,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { customerId: true, id: true, name: true, phase: true, node: true, result: true, createdAt: true },
  });
}

function 按客户分<P extends { customerId: string }>(们: readonly P[]): Map<string, P[]> {
  const 出 = new Map<string, P[]>();
  for (const p of 们) {
    const 有 = 出.get(p.customerId);
    if (有) 有.push(p);
    else 出.set(p.customerId, [p]);
  }
  return 出;
}

const 池要的 = { customerId: true, userId: true, reason: true, at: true, phoneIncomplete: true } satisfies Prisma.CustomerPoolSelect;

/** 客户行里要「各人看得到的项目」才拼得出的四格。没项目 = 名下一个项目都没有（按全部项目认，不按看得到的）：进程写 线索-潜客培育（11-11） */
function 客户项目格(名下: readonly 客户的项目[], 字典: 字典, 没项目: boolean, 后售们: 后售集) {
  const 进 = 进程们(名下, 字典, 后售们);
  return {
    projectId: 名下.length === 1 ? 名下[0].id : null,
    项目名: 名下.length ? 名下.map((p) => p.name).join("、") : null,
    进程: 没项目 ? 没项目进程 : 进.进程, 进程明细: 进.进程明细,
  };
}

/** 用顿号连着的几段名字，各自认号码型。搜索在打码之前用原值比，这里只给送去页面的那一页。 */
function 分段名(s: string): string {
  return s.split("、").map((段) => 号码型名打码(段)).join("、");
}

/** 进程明细是「项目名：阶段」，多段用分号隔开。只打项目名那截。 */
function 进程明细打码(s: string): string {
  return s.split("；").map((段) => {
    const i = 段.indexOf("：");
    if (i < 0) return 号码型名打码(段);
    return `${号码型名打码(段.slice(0, i))}：${段.slice(i + 1)}`;
  }).join("；");
}

/** 这一页要画出来的名字。筛、搜已经用过原值，这里再打，同客户名两边一起打，对得上。 */
function 公海展示行(r: 公海行): 公海行 {
  return {
    ...r,
    客户名: r.客户名 ? 分段名(r.客户名) : r.客户名,
    ...(r.客户简称 !== undefined ? { 客户简称: 号码型名打码(r.客户简称) } : {}),
    项目名: r.项目名 ? 分段名(r.项目名) : r.项目名,
    进程明细: r.进程明细 ? 进程明细打码(r.进程明细) : r.进程明细,
    ...(r.子 ? { 子: r.子.map(公海展示行) } : {}),
  };
}

/** 项目行里要「我看不看得到这位客户」才定得下的两格：客户不露就不写名字，来源也只认项目自己选的 */
function 项目客户格(露: boolean, p: { customerId: string; channelId: string | null; customer: { name: string; shortName: string | null; customerNo: number | null; channelId: string | null } }) {
  return {
    // 全称选填（11-19）：没全称叫显名（简称 → 客户编号）；空串会被页面当「领取后可见」
    客户名: 露 ? 客户显名({ id: p.customerId, ...p.customer }) : null,
    ...(露 && p.customer.shortName ? { 客户简称: p.customer.shortName } : {}),
    ...(露 && p.customer.customerNo ? { 客户编号: p.customer.customerNo } : {}),
    来源id: p.channelId ?? (露 ? p.customer.channelId : null),
  };
}

/**
 * 筛、数、排要用到的先不取全：只有这一页才用得上的（11-10，代码体检 P1）留给 补这一页。
 *   - 客户的项目：项目名只有按关键词搜才参加筛，当前进程、点进去的项目不参加 → 没搜关键词就只取这一页客户的
 *   - 客户可见：项目行的客户名（关键词）、来源（按来源筛）才看 → 两样都没筛就只查这一页的
 *   - 原负责人是我（客户行）：不参加筛排，永远只查这一页的
 * 属性、入池方式、三种排序、来源（客户行）每一行都要，照旧全取；这些是算出来的（看名下全部项目的阶段和结局、入池说明的写法），
 * 库里筛不出一样的结果，仍在内存里筛、数、排
 */
type 全取 = { 客户的项目: boolean; 客户可见: boolean;
  /** 客户行在不在骨架里取：读公海页 没名单时客户行改在库里分页（读客户行一页），骨架只取项目行；渠道名单照旧全取 */
  不取客户?: boolean;
  /** 带「导入后未沟通即放回」小标（E-604 三）：只有能看小标的人才取（读公海页 选.看小标）；不取就一行都不带 */
  小标?: boolean;
  /** 渠道名单（11-11）：只取挂着这些公海项目的客户 / 这些公海项目（名单的条件，见 读公海页），名单之外的公海行一行不取 */
  只要?: Prisma.ProjectWhereInput };

const 客户要的 = { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true, lastFollowAt: true, createdAt: true, poolInvalidAt: true, poolReturns: true, channelId: true } satisfies Prisma.CustomerSelect;
type 客户片 = Prisma.CustomerGetPayload<{ select: typeof 客户要的 }>;
type 池片 = Prisma.CustomerPoolGetPayload<{ select: typeof 池要的 }>;

/** 定属性用的项目：名下全部项目，不过范围层（属性是客户本身的事，谁看都一样；11-02） */
function 定属性的项目(where: Prisma.ProjectWhereInput) {
  return 看全部(() => prisma.project.findMany({ where, select: { customerId: true, phase: true, result: true } }));
}

/**
 * 公海客户里落商机池、订单池的是哪几位（11-18，历史沟通分析回填前置）：在库里按客户聚合，只回这两池的客户 id，
 * 不再把公海客户名下全部项目（回填后 6 万多个）读进内存再逐位 客户公海属性。口径同 归池（unified-pool.ts，M-公海-08 从低往高）：
 *   有没结束的项目 → 取没结束里阶段最低的；都结束了 → 取结局所在阶段最低的；线索 → 线索池（不回），商机 → 商机池，订单 / 认不出的阶段 → 订单池。
 * 结局所在阶段 按各阶段的出口结局（含旧名，归阶段的结局）拼进 CASE，认不出的结局退回看 phase（同 阶段与进程）。
 * 名下项目不过范围层（属性是客户本身的事），回收站里的项目不算（同 定属性的项目 走软删扩展）。历史分析回填的照算：分析定的节点 / 结局就是要它落池
 */
async function 公海客户属性名单(): Promise<{ 商机: string[]; 订单: string[] }> {
  const 阶段位 = (列: string) => `CASE ${列} WHEN '线索' THEN 0 WHEN '商机' THEN 1 WHEN '订单' THEN 2 ELSE 3 END`;
  // 各阶段的结局（含库里的旧名，stage-dict.ts 归阶段的结局，同 项目所在阶段 的认法）；认不出的结局退回看 phase
  const 分支们: string[] = [];
  const 值: string[] = [];
  阶段们.forEach((阶段, 位) => {
    for (const r of 归阶段的结局(企业版字典, 阶段)) { 分支们.push(`WHEN ? THEN ${位}`); 值.push(r); }
  });
  const 结局位 = 分支们.length ? `CASE p."result" ${分支们.join(" ")} ELSE ${阶段位(`p."phase"`)} END` : 阶段位(`p."phase"`);
  // 名单人人一样（不看谁在问）：进短时缓存（写过库就作废），30 人一起翻公海时 3 秒里只现算一次（改前每请求一次，~90 ms）
  const 句体 = (用索引: boolean) => `SELECT p."customerId" AS id, COALESCE(MIN(CASE WHEN p."result" IS NULL THEN ${阶段位(`p."phase"`)} END), MIN(CASE WHEN p."result" IS NOT NULL THEN ${结局位} END)) AS 位
     FROM "Project" p${用索引 ? ' INDEXED BY "Project_cust_stage_idx"' : ""} JOIN "CustomerPool" cp ON cp."customerId" = p."customerId"
     WHERE p."deletedAt" IS NULL
     GROUP BY p."customerId"
     HAVING 位 >= 1`;
  // 顺 Project_cust_stage_idx（客户 + 阶段 + 结局）扫（EXPLAIN 是 SCAN USING INDEX，不是覆盖索引，仍要回表取 deletedAt 等，~25 ms；没统计信息的 SQLite 不会自己选它，改前整表扫项目 ~95 ms）；
  // 库里还没有这条索引（没跑迁移的老库、测试库）退回原写法（每进程打一次 warn，免得悄悄变慢）
  const 取 = async () => {
    try { return await defaultClient.$queryRawUnsafe<{ id: string; 位: number | bigint }[]>(句体(true), ...值); }
    catch (e) { if (!/no such index/i.test(String(e))) throw e; 只警告一次("属性名单", e); return defaultClient.$queryRawUnsafe<{ id: string; 位: number | bigint }[]>(句体(false), ...值); }
  };
  const 行们 = await 缓存分组数(句体(false), 值, 取);
  const 商机: string[] = [], 订单: string[] = [];
  for (const x of 行们) (Number(x.位) === 1 ? 商机 : 订单).push(x.id);
  return { 商机, 订单 };
}

/**
 * 这些客户里哪几位名下有项目带「导入后未沟通即放回」小标（poolTagAt = pooledAt，回收站里的不算；同 unified-pool-sql.ts 导入未沟通SQL）。
 * 按客户 id 点名、分批，走 Project_customerId 索引
 */
async function 带小标的客户(ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  for (let i = 0; i < ids.length; i += 一批id数) {
    const 行 = await prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT DISTINCT q."customerId" AS id FROM "Project" q WHERE q."customerId" IN (SELECT value FROM json_each(?)) AND q."poolTagAt" IS NOT NULL AND q."poolTagAt" = q."pooledAt" AND q."deletedAt" IS NULL`,
      JSON.stringify(ids.slice(i, i + 一批id数)),
    );
    for (const r of 行) 出.add(r.id);
  }
  return 出;
}

/** 一行客户行（骨架、库里分页两条路同一个拼法）。没全取的项目格先按「一个项目都看不到」摆，补这一页 再填 */
function 拼客户行(me: { id: string }, c: 客户片, pool: 池片, 看得到的项目: readonly 客户的项目[], 字典: 字典, 没项目: boolean, 全部项目: readonly { phase: string; result: string | null }[], 拦: boolean, 后售们: 后售集): 公海行 {
  const 原类 = 客户入池类(pool);
  const 类: 入池类 = c.poolInvalidAt ? "无效" : 原类;
  return {
    id: `c:${c.id}`, 种: "客户", customerId: c.id,
    客户名: 客户显名(c),
    ...(c.shortName ? { 客户简称: c.shortName } : {}),
    ...(c.customerNo ? { 客户编号: c.customerNo } : {}),
    ...客户项目格(看得到的项目, 字典, 没项目, 后售们),
    属性: 客户公海属性(全部项目),
    最后跟进: c.lastFollowAt?.toISOString() ?? null,
    入池时间: pool.at.toISOString(),
    创建时间: c.createdAt.toISOString(),
    类, 累计: c.poolReturns, 入池原因: 入池原因文字(原类, pool.reason), 快捷: 归到快捷({ 类, 累计: c.poolReturns }),
    // 原负责人是我认 Customer.poolPrevOwnerId（E-417 包 2），只查这一页的客户，补这一页 再认；不再看负责人是不是我
    原负责人是我: false,
    来源id: c.channelId,
    ...(pool.phoneIncomplete ? { 号码不全: true } : {}),
  };
}

/** 退回慢路径时每进程只打一次 warn（只带错误消息，不带数据），免得悄悄变慢又没人知道 */
const 已警告 = new Set<string>();
function 只警告一次(哪处: string, e: unknown) {
  if (已警告.has(哪处)) return;
  已警告.add(哪处);
  console.warn(`[公海提速] ${哪处} 退回慢路径：${e instanceof Error ? e.message : String(e)}`);
}

/** 项目公海里的项目（在公海、没删、客户不在客户公海）的 id；只是候选，真正的范围、回避仍由带限定的 findMany 说了算。圈不出来（出错）返回 null，调用方整句照旧 */
async function 项目公海候选(): Promise<string[] | null> {
  const 句 = `SELECT p.id AS id FROM "Project" p INDEXED BY "Project_hide_cover_idx" WHERE p."pooledAt" IS NOT NULL AND p."deletedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM "CustomerPool" cp WHERE cp."customerId" = p."customerId")`;
  try {
    return (await 缓存分组数(句, [], () => defaultClient.$queryRawUnsafe<{ id: string }[]>(句))).map((r) => r.id);
  } catch (e) {
    只警告一次("项目公海候选", e);
    return null;
  }
}

type 放回留痕 = { projectId: string; userId: string; reason: string | null; fromOwnerId: string | null };
async function 放回留痕们(ids: readonly string[]): Promise<放回留痕[]> {
  const 出: 放回留痕[] = [];
  for (const 段 of 分片(ids, 一批id数)) {
    出.push(...(await prisma.projectNodeLog.findMany({
      where: { kind: "pool-release", projectId: { in: 段 } },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      select: { projectId: true, userId: true, reason: true, fromOwnerId: true },
    })));
  }
  // 分批后各批内部有序；同一项目只在一批里，最近放回按项目取第一条，顺序不受影响
  return 出;
}

/**
 * 取全量公海行（还没筛）。先跑一遍两种自动回收（同客户页 / 项目页：先收再列），收不动不挡列表。
 * 全取 里没要的那几格先空着（客户行的 项目名 / 进程 / 进程明细 / projectId、项目行的 客户名 / 来源id、客户行的 原负责人是我 先空着、由补这一页按客户列填），
 * 筛排之后由 补这一页 填；没补过的行不能往外给
 */
async function 读公海骨架(me: { id: string; name: string; role?: string }, 全取: 全取) {
  await Promise.all([
    自动掉公海(me).catch((e) => console.error("[自动掉公海] 扫的时候出错，这次先不掉", e)),
    公海超时收回(me).catch((e) => console.error("[超时回收] 扫的时候出错，这次先不收", e)),
  ]);
  const [查到客户, 池们, 项目们, 规则] = await Promise.all([
    // 带限定的客户端：公海里的客户人人看得到（限定层说了算，这里不另写）
    全取.不取客户 ? [] : prisma.customer.findMany({
      where: { pool: { isNot: null }, ...(全取.只要 ? { projects: { some: 全取.只要 } } : {}) },
      orderBy: { pool: { at: "desc" } },
      select: 客户要的,
    }),
    // 进公海那一行单独取、不用 select 关联带（11-10）：关联加载是 客户 id IN (上面所有行)，一千多位时比取行本身还慢。
    // 同一个带限定的客户端、同样按入池时间新的在前取，就是上面那些客户的；对不上的（两句之间刚进公海的）下面按 id 补
    全取.不取客户 ? [] : prisma.customerPool.findMany({ ...(全取.只要 ? { where: { customer: { projects: { some: 全取.只要 } } } } : {}), orderBy: { at: "desc" }, select: 池要的 }),
    // 项目公海里、客户不在客户公海的：客户在客户公海的那些已经算在客户行里（领客户即领项目）
    // 候选先在 Project_hide_cover_idx 上圈出来（项目公海里的项目只有几个到几百个，圈候选 ~30 ms，缓存 3 秒、写过库作废）；
    // 圈出的不多（≤ 一批id数）就点名取（带限定的 where 一句不少，只是不再让 SQLite 顺 deletedAt 索引扫 8.4 万个项目连三次客户 / 公海，~125 ms）；多了照旧整句
    项目公海候选().then((候选) => prisma.project.findMany({
      where: { pooledAt: { not: null }, customer: { pool: null }, ...(候选 && 候选.length <= 一批id数 ? { id: { in: 候选 } } : {}), ...(全取.只要 ? { AND: [全取.只要] } : {}) },
      orderBy: { pooledAt: "desc" },
      select: {
        id: true, name: true, phase: true, node: true, result: true, pooledAt: true, poolTagAt: true, ownerId: true, poolPrevOwnerId: true, creatorId: true, customerId: true, createdAt: true, channelId: true,
        customer: { select: { name: true, shortName: true, customerNo: true, lastFollowAt: true, poolReturns: true, channelId: true } },
      },
    })),
    生效组织规则(),
  ]);
  const 池of = new Map(池们.map((p) => [p.customerId, p]));
  const 没对上 = 查到客户.filter((c) => !池of.has(c.id)).map((c) => c.id);
  for (let i = 0; i < 没对上.length; i += 一批id数) {
    for (const p of await prisma.customerPool.findMany({ where: { customerId: { in: 没对上.slice(i, i + 一批id数) } }, select: 池要的 })) 池of.set(p.customerId, p);
  }
  // 两句之间这行被别人领走就没有进公海那一行了（11-03 测试 B2-8：整页 500），跳过这行
  const 客户们 = 查到客户.flatMap((c) => { const pool = 池of.get(c.id); return pool ? [{ ...c, pool }] : []; });
  const 字典 = 字典of(true, 规则.阶段.出口叫法);
  // 不再截（11-14）：框 = 公海全部
  const 框客户 = { customer: { pool: { isNot: null } } } satisfies Prisma.ProjectWhereInput;
  const 客户的项目P = 全取.客户的项目 && 客户们.length ? 查客户的项目(框客户) : null;
  const [客户的项目们, 定属性的项目们, 留痕们, 可见, 后售们] = await Promise.all([
    客户的项目P,
    客户们.length ? 定属性的项目(框客户) : [],
    // 只取上面这些项目的放回留痕（用处就是 最近放回.get(项目 id)）：按 projectId 点名走 ProjectNodeLog_projectId_at_idx；
    // 改前按 kind 扫全部放回留痕（6.7 万行）再连项目 / 客户 / 公海，~135 ms。分批同 一批id数
    项目们.length ? 放回留痕们(项目们.map((p) => p.id)) : [],
    全取.客户可见 ? 看得到的客户(项目们.map((p) => p.customerId)) : null,
    // 后售培育：骨架里要写进程的项目（客户行名下的、项目行）一次判完；接在 客户的项目 那句后面，和别的几句并着跑
    Promise.resolve(客户的项目P).then((cs) => 后售项目们([...(cs ?? []), ...项目们])),
  ]);
  const 项目of客户 = 客户的项目们 ? 按客户分(客户的项目们) : null;
  const 全部项目of客户 = 按客户分(定属性的项目们);
  // 名下一个项目都没有的（按全部项目认，不按各人看得到的）：归线索池、进程写 线索-潜客培育
  const 没项目客户 = new Set(客户们.filter((c) => !全部项目of客户.has(c.id)).map((c) => c.id));
  // 每个项目最近一条放回：入池类、入池原因认它；fromOwnerId 就是原负责人 = 最后一次进公海前的负责人
  // （11-01 C-01 起企业版进公海清负责人，只在留痕里，同 lib/project/pool-owner.ts 历史负责人们）
  const 最近放回 = new Map<string, (typeof 留痕们)[number]>();
  for (const l of 留痕们) if (!最近放回.has(l.projectId)) 最近放回.set(l.projectId, l);
  const 拦 = 拦原负责人();
  // 原负责人看不到公海里的这个项目（总管理 / 管理员不算）。认 Project.poolPrevOwnerId（E-417 包 2），入池类 / 入池原因仍认上面最近一条放回留痕
  const 回避 = 原负责人回避() && !(await 回避豁免(me));

  const 带标客户 = 全取.小标 && 客户们.length ? await 带小标的客户(客户们.map((c) => c.id)) : new Set<string>();
  const 客户行: 公海行[] = 客户们.map((c) => ({ ...拼客户行(me, c, c.pool, 项目of客户?.get(c.id) ?? [], 字典, 没项目客户.has(c.id), 全部项目of客户.get(c.id) ?? [], 拦, 后售们), ...(带标客户.has(c.id) ? { 导入未沟通: true } : {}) }));
  // 市场成员创建人自己建的、自己放回的：回避只拦领、不拦看（E-855 / E-857，同 pool-owner.ts 不回避条件）
  const 创建豁免 = 回避 && 创建人算市场成员(await 权限组织(), me.id);
  const 现在 = new Date();
  const 留下的项目 = 项目们.filter((p) => !(回避 && p.poolPrevOwnerId === me.id && 还在冷却(p.pooledAt, 现在) && !(创建豁免 && p.creatorId === me.id)));
  const 项目行: 公海行[] = 留下的项目.map((p) => {
    const 留痕 = 最近放回.get(p.id) ?? null;
    const 类 = 项目入池类(留痕);
    const 累计 = p.customer.poolReturns;
    const 进 = 进程们([p], 字典, 后售们);
    return {
      id: `p:${p.id}`, 种: "项目", customerId: p.customerId, projectId: p.id,
      // 没全取可见的先按「客户不露」摆，补这一页 再填
      ...项目客户格(!!可见 && 露客户(me, p, 可见), p),
      项目名: p.name,
      进程: 进.进程, 进程明细: null,
      属性: 项目行属性,
      ...(全取.小标 && p.poolTagAt && p.pooledAt && p.poolTagAt.getTime() === p.pooledAt.getTime() ? { 导入未沟通: true } : {}),
      最后跟进: p.customer.lastFollowAt?.toISOString() ?? null,
      入池时间: p.pooledAt!.toISOString(),
      创建时间: p.createdAt.toISOString(),
      类, 累计, 入池原因: 入池原因文字(类, 留痕?.reason), 快捷: 归到快捷({ 类, 累计 }),
      // 项目公海原负责人一律领不回（企业版看规则，别的版本本来就不能）
      // 列没记（老数据没留痕）、ownerId 还挂着的，照旧按 ownerId 认，同改前
      原负责人是我: (p.poolPrevOwnerId || p.ownerId) === me.id && 还在冷却(p.pooledAt, 现在),
    };
  });
  return {
    行: [...客户行, ...项目行],
    截断: false,
    // 补这一页 要的
    字典, 框客户, 拦, 没项目客户,
    有客户的项目: !!项目of客户 || !客户们.length,
    有客户可见: !!可见,
    公海项目: new Map(留下的项目.map((p) => [p.id, p])),
  };
}

/**
 * 把筛排之后切出来的这一页补全（骨架里没全取的那几格）：只为这一页的客户 / 项目查，不为公海全部查。
 * 查的条件和全取时是同一句、只是范围换成这一页的行：项目照样走带限定的客户端、按创建先后；原负责人照样包 看全部
 */
/**
 * 这些客户里哪几位有电话（E-628 三，公海列表「有无电话」一列）：联系人电话、联系方式子表里手机 / 座机 / WhatsApp / 传真、外贸档案 WhatsApp、
 * 客户自己的老电话格，任一有值就算有。号码本身不出库，只回 id；按客户 id 点名分批（一页最多 100 位），回收站里的联系人不算
 */
export async function 客户有电话们(ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  for (let i = 0; i < ids.length; i += 一批id数) {
    const 批 = JSON.stringify(ids.slice(i, i + 一批id数));
    const 行 = await prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT customerId AS id FROM "Contact" WHERE customerId IN (SELECT value FROM json_each(?)) AND deletedAt IS NULL AND phone IS NOT NULL AND TRIM(phone) <> ''
       UNION SELECT m.customerId FROM "ContactMethod" m LEFT JOIN "Contact" c ON c.id = m.contactId
         WHERE m.customerId IN (SELECT value FROM json_each(?)) AND m.kind IN ('phone','landline','whatsapp','fax') AND TRIM(m.value) <> '' AND (m.contactId IS NULL OR c.deletedAt IS NULL)
       UNION SELECT customerId FROM "CustomerExtra" WHERE customerId IN (SELECT value FROM json_each(?)) AND whatsapp IS NOT NULL AND TRIM(whatsapp) <> ''
       UNION SELECT id FROM "Customer" WHERE id IN (SELECT value FROM json_each(?)) AND TRIM(phone) <> ''`,
      批, 批, 批, 批,
    );
    for (const r of 行) 出.add(r.id);
  }
  return 出;
}

async function 补这一页(me: { id: string }, 骨: Awaited<ReturnType<typeof 读公海骨架>>, 页: 公海行[]): Promise<公海行[]> {
  const 客户ids = 页.filter((r) => r.种 === "客户").map((r) => r.customerId);
  // 客户池并出来的那行：按里面每个项目补
  const 页里的项目 = 页.flatMap((r) => (r.种 === "项目" ? r.子 ?? [r] : [])).flatMap((r) => (r.projectId ? [骨.公海项目.get(r.projectId)!] : []));
  const [名下们, 我放走的, 可见, 有电话们] = await Promise.all([
    骨.有客户的项目 || !客户ids.length
      ? null
      // 一页的客户按 id 点名；一页大过 一批id数（只有测试、导出这类一次要全部的）照旧按公海全部框，不拼过长的名单
      : 查客户的项目(客户ids.length <= 一批id数 ? { customerId: { in: 客户ids } } : 骨.框客户).then(按客户分),
    // 客户进公海清负责人后（M-公海-03）原负责人在历史记录里；管理员不回避、看得到这一行，按钮照样要灰
    骨.拦 && 客户ids.length ? 公海客户放回人们(prisma, [me.id], 客户ids) : new Map<string, string>(),
    骨.有客户可见 || !页里的项目.length ? null : 看得到的客户(页里的项目.map((p) => p.customerId)),
    // 公海列表「有无电话」（不出号码，只回 id），和上面三句同时取
    客户有电话们(客户ids),
  ]);
  // 后售培育：这一页客户名下的项目一次判完
  const 后售们 = 名下们 ? await 后售项目们([...名下们.values()].flat()) : new Set<string>();
  const 补项目 = (r: 公海行): 公海行 => {
    const p = 可见 && r.projectId ? 骨.公海项目.get(r.projectId) : undefined;
    return p ? { ...r, ...项目客户格(露客户(me, p, 可见!), p) } : r;
  };
  return 页.map((r) => {
    if (r.种 === "客户") {
      return {
        ...r,
        ...(名下们 ? 客户项目格(名下们.get(r.customerId) ?? [], 骨.字典, 骨.没项目客户.has(r.customerId), 后售们) : {}),
        原负责人是我: r.原负责人是我 || 我放走的.has(r.customerId),
        有电话: 有电话们.has(r.customerId),
      };
    }
    return r.子 ? 并客户池(r.子.map(补项目)) : 补项目(r);
  });
}


/**
 * 公海按业务线（1212A-64）：开关开着、这个人限在某条线时回切分条件（线、外贸成员们、我），否则 null = 一个字不变。
 * 判线同 pool-line-view.ts / pool-line-guard.ts（公海操作限线）
 */
export async function 别线切分of(me: { id: string; role?: string }): Promise<Omit<别线切分, "模式"> | null> {
  if (!(await 公海按线开着())) return null;
  const org = await 权限组织();
  const 线 = 公海操作限线(me, org);
  if (!线 || !org) return null;
  // 缓存键：本线计数 / 分组的 SQL 参数里带本人 id，缓存就按人一份。没有以负责人 / 组员身份沾到公海客户的人，「自己负责 / 自己是组员」两支恒假，
  // 切分里不带本人 id（SQL 不写那两支），同一条线的人共用一份缓存；有的人仍单独一份（1212A-64b）
  // 判法拆成两路各走各的索引（1214A-poolid：原来一句 OR 让 SQLite 顺公海客户逐位扫，开着开关时这一步占首屏 ~280 ms）：
  // ① 自己负责的公海客户（Customer_salesOwnerId_idx）；② 自己是已加入组员的、没删项目的客户（ProjectMember_userId_idx）里有没有在公海的。结果与原来的 OR 一致
  const 沾到 = await 看全部(async () => {
    if (await prisma.customer.findFirst({ where: { pool: { isNot: null }, salesOwnerId: me.id }, select: { id: true } })) return true;
    const 组员项目 = await prisma.projectMember.findMany({ where: { userId: me.id, inviteStatus: "JOINED", project: { deletedAt: null } }, select: { project: { select: { customerId: true } } } });
    const 客户ids = [...new Set(组员项目.map((m) => m.project.customerId))];
    for (const 段 of 分片(客户ids, 一批id数)) {
      if (await prisma.customer.findFirst({ where: { id: { in: 段 }, pool: { isNot: null } }, select: { id: true } })) return true;
    }
    return false;
  });
  return { 线, 外贸们: [...org.成员].filter(([, m]) => m.line === "外贸").map(([id]) => id), 我: 沾到 ? me.id : null };
}

/** 别线行出去的样子：只留编号、名字（项目行再留项目名），别的格占位同一个值；页面按 别线 不摆领取 / 分配 / 勾选 */
export function 别线行(r: 公海行): 公海行 {
  return {
    id: r.id, 种: r.种, customerId: r.customerId, projectId: r.projectId,
    客户名: r.客户名,
    ...(r.客户简称 !== undefined ? { 客户简称: r.客户简称 } : {}),
    ...(r.客户编号 !== undefined ? { 客户编号: r.客户编号 } : {}),
    项目名: r.种 === "项目" ? r.项目名 : null,
    进程: null, 进程明细: null, 属性: "线索池", 最后跟进: null, 入池时间: "", 创建时间: "", 类: "主动退回", 累计: 0, 入池原因: "—", 快捷: null, 原负责人是我: false, 别线: true,
  };
}

/** 别线行按名字固定顺序（同名按行 id），不随用户选的排序变 */
const 按名排 = (a: 公海行, b: 公海行) => ((a.客户名 ?? a.项目名 ?? "") < (b.客户名 ?? b.项目名 ?? "") ? -1 : (a.客户名 ?? a.项目名 ?? "") > (b.客户名 ?? b.项目名 ?? "") ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * 内存里这批公海行（项目行、渠道名单的行，量小）哪些是别线：客户行认 别线公海客户们（已含自己负责 / 组员照显），项目行认 公海别线的 再减自己是组员的。
 * 返回行 id 的集合
 */
async function 别线行ids(me: { id: string; role?: string }, 行: readonly 公海行[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 客户行 = 行.filter((r) => r.种 === "客户");
  if (客户行.length) {
    const 别 = await 别线公海客户们(me, 客户行.map((r) => r.customerId), new Set(客户行.map((r) => r.customerId)));
    for (const r of 客户行) if (别.has(r.customerId)) 出.add(r.id);
  }
  const 项目行 = 行.filter((r) => r.种 === "项目" && r.projectId);
  if (项目行.length) {
    const org = await 权限组织();
    const ids = 项目行.map((r) => r.projectId!);
    const 别项目 = new Set((await 公海别线的(prisma, me, org, { 项目: ids })).项目.map((x) => x.id));
    const 组员 = new Set<string>();
    if (别项目.size) {
      for (const 段 of 分片([...别项目], 一批id数)) {
        for (const m of await 看全部(() => prisma.projectMember.findMany({ where: { userId: me.id, inviteStatus: "JOINED", projectId: { in: 段 } }, select: { projectId: true } }))) 组员.add(m.projectId);
      }
    }
    for (const r of 项目行) if (别项目.has(r.projectId!) && !组员.has(r.projectId!)) 出.add(r.id);
  }
  return 出;
}

/** 这次查询用了字段筛选 / 快捷 / 按字段排序：别线行整个不出（只按名字搜、没筛没排才照出名字，不能用别的字段反推）。号码不全、小标是服务端先清掉再判的 */
const 用了字段 = (sp: 公海筛选, 跟进: unknown, 名单: boolean) =>
  名单 || !!(规整公海属性(sp.属性) || 是快捷(sp.快捷) || sp.来源 || sp.号码不全 === "1" || sp.导入未沟通 === "1" || 跟进 || 规整排序(sp.排序) !== 默认排序);

/**
 * 页面用：取骨架 → 筛排 → 切这一页 → 补这一页。
 * 每翻一页不再把公海全部的项目名、当前进程、原负责人、客户可见都取一遍；筛、数、排的口径和原来逐条一致
 * （tests/ent-unified-pool-paging.test.ts 拿改前的写法逐个筛选组合、逐页对）
 */
/**
 * 选.数号码不全（客户三态开着才给，三态界面 B 组 C14）：顺带数「号码不全 N」按钮上的 N =
 * 在现在这些筛选上再点「号码不全」会列出几行（同一份全量行在内存里再筛一遍，不多查库；客户池并行、取上限的框、渠道名单拆行都同列表）
 */
type 公海页选 = { 数号码不全?: boolean; 看小标?: boolean };
type 身 = { id: string; name: string; role?: string };
export async function 读公海页(me: 身, sp0: 公海筛选, page: number, pageSize: number, 名单?: 公海名单筛, 选0: 公海页选 = {}) {
  const r = await 读公海页内(me, sp0, page, pageSize, 名单, 选0);
  return r as Exclude<typeof r, { 先出: true }>;
}

/**
 * 公海页先出行（1214A-06）：没名单、这一页放得满时，先返回这一页的行，各种数放进 计数（Promise，失败给 null）后到；
 * 放不满（最后一页、页码过头、要补别线行）时和 读公海页 一样等数齐再返回（没有 先出 这一格）。口径同 读公海页，两者逐字段对账
 */
export function 读公海页先出行(me: 身, sp0: 公海筛选, page: number, pageSize: number, 名单?: 公海名单筛, 选0: 公海页选 = {}) {
  return 读公海页内(me, sp0, page, pageSize, 名单, { ...选0, 先出行: true });
}

async function 读公海页内(me: 身, sp0: 公海筛选, page: number, pageSize: number, 名单?: 公海名单筛, 选0: 公海页选 & { 先出行?: boolean } = {}) {
  // 小标权限服务端再判一遍（和页面同一个 能看公海小标）：页面传了 看小标 也要过这道
  const 选 = { ...选0, 看小标: !!选0.看小标 && 能看公海小标(me, await 权限组织()) };
  // 「导入后未沟通即放回」小标和它的筛选只给销售管理、总管理、系统管理员（E-604 三，页面按权限传 选.看小标）：别人带了筛选参数也忽略
  const sp: 公海筛选 = 选.看小标 || !sp0.导入未沟通 ? sp0 : { ...sp0, 导入未沟通: "" };
  // 渠道名单（渠道页「另 M 条在公海」点进来，11-11）：按项目一条一行，和渠道页数的是同一句（list.ts 公海名单条件）
  // 按创建时间筛（11-11，渠道看板 TOP5 点进来带时间段）也走名单：时间是项目的创建时间，客户行按项目拆开才数得对
  const 基候选 = 名单 ? 公海名单候选(名单) : null;
  // 数据页点进来（ss=1，启用了数据核算起始时间才带）：和数据页「公海」那个数同一个起算条件
  const 起算 = 基候选 && 名单?.ss === "1" ? await 统计起算条件() : undefined;
  const 候选 = 基候选 && 起算 ? { AND: [基候选, 起算] } : 基候选;
  const 名单条件 = 候选 ? await 公海名单条件(me, 候选) : null;
  // 没名单（公海页平常的样子）：客户行在库里筛、数、分页（11-14），见 读公海页_库里分页
  if (!名单条件) return 读公海页_库里分页(me, sp, page, pageSize, 选);
  const 骨 = await 读公海骨架(me, { 客户的项目: true, 客户可见: true, 只要: 名单条件, 小标: !!选.看小标 });
  const 全部行0 = await 按名单展开(骨, 名单条件);
  // 公海按业务线（1212A-64）：渠道名单本身就是筛选，别线行整个不出；本线数照旧、别线数写 0
  const 切 = await 别线切分of(me);
  const 别ids = 切 ? await 别线行ids(me, 全部行0) : new Set<string>();
  const 全部行 = 切 ? 全部行0.filter((r) => !别ids.has(r.id)) : 全部行0;
  // 名单按项目一条一行（和渠道页对数），客户池不并
  const { 行, 快捷数, 属性数 } = 筛排(全部行, sp, { 按项目: true });
  const 页数 = Math.max(1, Math.ceil(行.length / pageSize));
  const 当前页 = Math.min(Math.max(1, page), 页数);
  const 这页 = await 补这一页(me, 骨, 行.slice((当前页 - 1) * pageSize, 当前页 * pageSize));
  // 不数时不带这一格（和改前的返回逐字段一样）
  const 号码不全数 = !选.数号码不全 ? undefined : sp.号码不全 === "1" ? 行.length : 筛排(全部行, { ...sp, 号码不全: "1" }, { 按项目: true }).行.length;
  // 总数里几位客户、几个项目（审核 11-18 统计 P2-2：页脚写清单位）
  const 分项 = { 客户: 行.filter((r) => r.种 === "客户").length, 项目: 行.filter((r) => r.种 !== "客户").length };
  return { 行: 这页.map(公海展示行), 总数: 行.length, 分项, 当前页, 快捷数, 属性数, 截断: 骨.截断, 库里有: 骨.行.length > 0, ...(号码不全数 === undefined ? {} : { 号码不全数 }), ...(切 ? { 本线数: 行.length, 别线数: 0 } : {}) };
}

/**
 * 客户页搜不到时的「公海里有 N 位匹配 ›」（E-797 第 1 条 A）：N = 点过去的公海页（/pool?keyword=…）上的总数，同一个 读公海页，
 * 可见范围、原负责人回避、历史导入隐藏、客户 + 项目行并法都是公海页那套，不另写一份；
 * 公海页只认客户名、简称、编号、项目名，搜号码不中——号码在公海里本来就打码，搜号码时这里数 0、不出提示
 */
export async function 公海页能搜到几位(me: { id: string; name: string; role?: string }, keyword: string | undefined): Promise<{ 总数: number; 隐藏数: number }> {
  const 页 = await 读公海页(me, { keyword: (keyword ?? "").trim() }, 1, 1);
  return { 总数: 页.总数, 隐藏数: "隐藏历史数" in 页 ? 页.隐藏历史数 : 0 };
}

/**
 * 原负责人回避掉的公海客户（这个人看不到的那几位）。公海客户人人看得到（team-scope 可见客户 第三条），限定层只可能因为回避把公海客户挡掉：
 * 先不过范围层把「可能被回避的」圈出来（回避名单上的、名单过上限时按客户的 poolPrevOwnerId 列认的），再用带限定的客户端问一遍哪几位看得到，剩下的就是回避掉的。
 * 不另写一遍回避的规矩，限定层怎么挡这里就怎么排
 */
async function 回避掉的公海客户(): Promise<string[]> {
  const 避 = await 现在的公海回避(defaultClient);
  if (!避) return [];
  const 圈 = await 看全部(() => prisma.customer.findMany({
    where: {
      pool: { isNot: null },
      OR: 避.客户 === null
        // 名单过上限：按客户列圈（和 team-scope 回避客户条件 同一口径，E-417 包 2）
        ? [{ poolPrevOwnerId: 避.本人, ...(避.冷却起点 ? { pool: { is: { at: { gte: 避.冷却起点 } } } } : {}) }]
        : [{ id: { in: 避.客户.length ? 避.客户 : ["__无"] } }],
    },
    select: { id: true },
  }));
  const ids = 圈.map((c) => c.id);
  const 看得到 = new Set<string>();
  for (const 段 of 分片(ids, 一批id数)) {
    // 按主键问（第四轮 11-14，同 读公海页_库里分页 取这一页的资料）
    for (const c of await 按主键取没删的(() => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, deletedAt: true } }))) 看得到.add(c.id);
  }
  return ids.filter((id) => !看得到.has(id));
}

type 分组行 = { 属性: string; 快捷: string | null; 不全: number | bigint | null; n: number | bigint };

/** 项目名对上的候选客户超过这个数，退回按公海全部项目比（候选太多时点名取不划算） */
export const 候选上限 = 4000;

/**
 * 每个词各一份「项目名对上的客户 id」（读公海页_库里分页 用）。口径同改前：客户名下各人看得到的项目按创建先后用「、」连起来，每段按 公海分段名中 比。
 * 改前把公海客户名下全部项目读进内存再比（~500 ms，与词无关）；现在先用 Project 表 GLOB 取候选客户（超集：词的包含模式比整个项目名；
 * 号码型词另认整号相等、含「、」的名字也进来，因为「、」连起来的每一段各自认号码型；号码型名字只含数字和分隔符，先用「有数字、没字母汉字」挡掉绝大多数再算整号），只对候选客户经限定层取项目、再按改前的写法比，结果一样。
 */
async function 各词项目名对上(词们: readonly { 词: string }[], 框客户: Prisma.ProjectWhereInput): Promise<string[][]> {
  const 候选 = new Set<string>();
  for (const w of 词们) {
    const 整 = 名字数字串(w.词) || null;
    const 整句 = 整 ? 名整号SQL(`q."name"`, 整) : null;
    const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT DISTINCT q."customerId" AS id FROM "Project" q WHERE (q."name" GLOB ?${整句 ? ` OR (q."name" GLOB '*[0-9０-９]*' AND (q."name" GLOB '*、*' OR (q."name" NOT GLOB '*[A-Za-z一-鿿]*' AND ${整句.sql})))` : ""}) AND EXISTS (SELECT 1 FROM "CustomerPool" p WHERE p."customerId" = q."customerId")`,
      包含模式(w.词, true), ...(整句 ? 整句.values : []),
    );
    for (const r of rows) 候选.add(r.id);
    if (候选.size > 候选上限) break;
  }
  let 们: 客户的项目[];
  if (候选.size > 候选上限) 们 = await 查客户的项目(框客户);
  else {
    const ids = [...候选];
    们 = [];
    for (const 段 of 分片(ids, 一批id数)) 们.push(...(await 查客户的项目({ ...框客户, customerId: { in: 段 } })));
  }
  const 名们 = [...按客户分(们)].map(([id, ps]) => [id, ps.map((p) => p.name).join("、")] as const);
  return 词们.map((w) => 名们.filter(([, 名]) => 公海分段名中(名, w.词)).map(([id]) => id));
}

/** 带整号的词里，有哪个词在公海客户里一位都对不上（各词 AND，一个词没人就一位都没有）。只按词比，不带名单 / 回避 / 隐藏 / 来源（那些只会更少） */
async function 整号词没人对上(筛: 客户行筛): Promise<boolean> {
  for (const w of (筛.词 ?? []).filter((x) => x.整号)) {
    const q = 有词对上SQL(w);
    if (!(await prisma.$queryRawUnsafe<{ x: number }[]>(q.sql, ...q.值)).length) return true;
  }
  return false;
}

/** 带关键词的：整句现数（人人的词不同，缓存不上） */
function 现数分组(筛: 客户行筛): Promise<分组行[]> {
  const q = 分组数SQL(筛);
  return prisma.$queryRawUnsafe<分组行[]>(q.sql, ...q.值);
}

/**
 * 没关键词的：拆开数（第四轮 11-14，unified-pool-sql.ts 按快捷分组数SQL 上面那段），每一份进短时缓存（pool-count-cache.ts：键是整句 + 参数，写过库就作废）。
 * 全部那份不带回避的人，30 人共用一个键，3 秒里只现数一次（同一刻没命中的一起等同一个）；回避的人另减自己排掉的那几位（几十上百位，走主键）
 */
export async function 拆开数分组(筛: 客户行筛): Promise<分组行[]> {
  const 按快捷 = 按快捷分组数SQL(筛);
  const 非线索 = 非线索分组数SQL(筛);
  const 全部 = 缓存分组数(`${按快捷.sql}\n;\n${非线索.sql}`, [...按快捷.值, ...非线索.值], async () => {
    const [a, b] = await Promise.all([
      prisma.$queryRawUnsafe<Omit<分组行, "属性">[]>(按快捷.sql, ...按快捷.值),
      筛.商机.length || 筛.订单.length ? prisma.$queryRawUnsafe<分组行[]>(非线索.sql, ...非线索.值) : [],
    ]);
    return 合分组(a, b);
  }, 计数存活毫秒);
  if (!筛.排掉.length) return 全部;
  const 排 = 排掉分组数SQL(筛);
  const [全, 掉] = await Promise.all([全部, 缓存分组数(排.sql, 排.值, () => prisma.$queryRawUnsafe<分组行[]>(排.sql, ...排.值), 计数存活毫秒)]);
  return 减分组(全, 掉);
}

/**
 * 默认隐藏生效时（没开开关、没关键词）的拆开数：默认各组 + 被隐藏的客户数一趟出（大的那句按快捷只扫一遍公海、带「隐」一列，30 人共用一个缓存键），
 * 商机 / 订单名单、回避的人那几位各按「默认」「开关打开」两个口径分别数（几十到几千位，逐位判隐藏，几毫秒）。
 * 默认各组与 拆开数分组(筛) 逐组一样，被隐藏数 = 开关打开的合计 − 默认的合计（口径同「同一套筛选下开关打开多出来的」）
 */
export async function 拆开数分组带隐(筛: 客户行筛): Promise<{ 默认: 分组行[]; 隐藏数: number }> {
  const 全筛: 客户行筛 = { ...筛, 显示历史导入: true };
  const 大 = 按快捷分组数含隐SQL(筛);
  const 有非线索 = 筛.商机.length > 0 || 筛.订单.length > 0;
  const 非默认 = 非线索分组数SQL(筛), 非全 = 非线索分组数SQL(全筛);
  const 取 = <T>(q: { sql: string; 值: unknown[] }) => 缓存分组数(q.sql, q.值, () => prisma.$queryRawUnsafe<T[]>(q.sql, ...q.值), 计数存活毫秒);
  const [大行, 非默认行, 非全行] = await Promise.all([
    取<{ 快捷: string | null; 不全: number | bigint | null; 隐: number | bigint | null; n: number | bigint }>(大),
    有非线索 ? 取<分组行>(非默认) : [],
    有非线索 ? 取<分组行>(非全) : [],
  ]);
  const 默认大 = 大行.filter((r) => Number(r.隐 ?? 0) === 0).map(({ 快捷, 不全, n }) => ({ 快捷, 不全, n }));
  // 全：同一 (快捷, 不全) 的「隐」两份加起来（合分组按键覆盖，不能带两行同键）
  const 全大 = [...大行.reduce((m, { 快捷, 不全, n }) => {
    const k = JSON.stringify([快捷, 不全 === null ? null : Number(不全)]);
    const 旧 = m.get(k);
    return m.set(k, 旧 ? { ...旧, n: Number(旧.n) + Number(n) } : { 快捷, 不全, n: Number(n) });
  }, new Map<string, { 快捷: string | null; 不全: number | bigint | null; n: number | bigint }>()).values()];
  let 默认 = 合分组(默认大, 非默认行 as 分组行[]);
  let 全 = 合分组(全大, 非全行 as 分组行[]);
  if (筛.排掉.length) {
    const [掉默认, 掉全] = await Promise.all([取<分组行>(排掉分组数SQL(筛)), 取<分组行>(排掉分组数SQL(全筛))]);
    默认 = 减分组(默认, 掉默认);
    全 = 减分组(全, 掉全);
  }
  const 合 = (xs: readonly 分组行[]) => xs.reduce((a, g) => a + Number(g.n), 0);
  return { 默认, 隐藏数: Math.max(0, 合(全) - 合(默认)) };
}

/**
 * 带关键词、默认隐藏生效时（E-829）：关键词整句现数，默认（排掉被隐藏的）和开关打开各数一遍，被隐藏数 = 两者合计之差（同 拆开数分组带隐 的口径）。
 * 两句各自带回避的人（排掉）、关键词、来源等全部筛选，和公海页同一套
 */
export async function 现数分组带隐(筛: 客户行筛): Promise<{ 默认: 分组行[]; 隐藏数: number }> {
  const [默认, 全] = await Promise.all([现数分组(筛), 现数分组({ ...筛, 显示历史导入: true })]);
  const 合 = (xs: readonly 分组行[]) => xs.reduce((a, g) => a + Number(g.n), 0);
  return { 默认, 隐藏数: Math.max(0, 合(全) - 合(默认)) };
}

/**
 * 公海页（没渠道名单）：客户行在库里、项目行在内存里，口径和 筛排 一样（tests/ent-unified-pool-paging.test.ts 拿改前的内存写法对拍）。
 *   - 客户行：按 (属性, 快捷, 号码不全) 分组数一次，页签数 / 快捷数 / 总数 / 号码不全数都从这张表加；这一页按排序取一段，再按 id 取这一页的资料
 *   - 项目行：照旧取全（量小），筛排 筛、并、排、数
 *   - 两边不相交（客户行的客户在客户公海，项目行的客户不在），数直接相加；行按同一个排序键（时间倒序、同刻比行 id）合起来切这一页：
 *     第 i 位客户行在合起来的第 i + 排在它前面的项目行数 位，所以要切 [起, 起+页大小) 只用取客户行第 起−项目行数 位到 起+页大小 位
 */
async function 读公海页_库里分页(me: 身, sp: 公海筛选, page: number, pageSize: number, 选: 公海页选 & { 先出行?: boolean }) {
  // 关键词拆成词（23D，同 筛排 的 公海词们）：每个词都要中，各词可中在客户名、简称、编号、项目名不同的格
  const 词们 = 公海词们(sp.keyword);
  const 词 = 词们.length > 0;
  // 项目行（和骨架同一套取法，只是不取客户行；自动回收也在这里先跑）
  const 骨 = await 读公海骨架(me, { 客户的项目: false, 客户可见: !!词 || !!sp.来源, 不取客户: true, 小标: !!选.看小标 });
  // 公海按业务线（1212A-64）：开着且限线才有；项目行先分出别线的（内存里，量小），客户行的别线在库里切
  const 切 = await 别线切分of(me);
  const 别项目ids = 切 ? await 别线行ids(me, 骨.行) : new Set<string>();
  const 本线项目行 = 切 ? 骨.行.filter((r) => !别项目ids.has(r.id)) : 骨.行;
  const 项目筛 = 筛排(本线项目行, sp);
  const 项目不全数 = 0; // 号码不全只打在客户行上，项目行（客户不在客户公海）一行都不会中
  // 客户行的属性：名下全部项目（不过范围层），只有有项目的那几位可能不是线索池
  const 框客户 = { customer: { pool: { isNot: null } } } satisfies Prisma.ProjectWhereInput;
  const [名单, 排掉, 有历史隐藏, 项目名对上] = await Promise.all([
    // 商机 / 订单两池的名单在库里聚合（公海客户属性名单）；这一页客户行的属性、有没有项目，切出这一页后只为这一页查
    公海客户属性名单(),
    回避掉的公海客户(),
    sp.显示历史导入 === "1" ? Promise.resolve(false) : 库里有历史隐藏标记(),
    // 关键词还比项目名：各人看得到的项目、按创建先后用「、」连起来（同 客户项目格 的 项目名）；每个词各一份对上的客户
    词 ? 各词项目名对上(词们, 框客户) : [],
  ]);
  const { 商机, 订单 } = 名单;
  const 跟进 = 跟进范围算(sp);
  const 筛: 客户行筛 = { 商机, 订单, 排掉, ...(切 ? { 别线: { ...切, 模式: "本线" as const } } : {}), ...(词 ? { 词: await Promise.all(词们.map(async (w, i) => ({ 名: 包含模式(w.词, true), 项目对上: 项目名对上[i], 索引式: await 客户名索引式(w.词), 编号: w.号, 整号: 名字数字串(w.词) || null }))) } : {}), ...(sp.来源 ? { 来源: sp.来源 } : {}), ...(sp.号码不全 === "1" ? { 号码不全: true } : {}), ...(sp.导入未沟通 === "1" ? { 导入未沟通: true } : {}), ...(sp.显示历史导入 === "1" || !有历史隐藏 ? { 显示历史导入: true } : {}), ...(跟进 ? { 跟进 } : {}) };
  const 属性 = 规整公海属性(sp.属性);
  const 快捷 = 是快捷(sp.快捷) ? sp.快捷 : null;
  // 别线段（只按名字搜才有，用了字段筛选 / 快捷 / 字段排序整段不出）：别线客户在库里数、按名字分页；别线项目行在内存里按名字排
  const 带别线 = !!切 && !用了字段(sp, 跟进, false);
  // 别线段口径固定 = 默认显示的那份名单（隐藏历史导入）：不随「显示历史导入」（hist=1）变，免得拨开关前后对比能反推哪几位是历史导入（1212A-64b）
  const 别筛: 客户行筛 = { ...筛, 显示历史导入: undefined, 词: 筛.词?.map((w) => ({ ...w, 项目对上: [] })) };
  const 别项目行 = 带别线 ? 筛排(骨.行.filter((r) => 别项目ids.has(r.id)), { keyword: sp.keyword }).行.sort(按名排) : [];
  // 数一数（慢的那一段）：各组数、别线客户数。先出行（1214A-06）时和取这一页的行并行跑，数晚到、不挡行
  const 数一数 = async () => {
    // 默认隐藏生效（没开开关，带不带关键词都一样，E-829）：各组数和「不含已隐藏的 N 位」一趟出；有关键词的整句现数两份（默认、开关打开）
    // 号码型的词（整号）先判库里有没有人对得上：一位都没有就不用跑两遍带 36 万字符名单的整句分组数（组 空、隐藏数 0，和跑出来一样）
    const 没人对上 = 词 && await 整号词没人对上(筛);
    const 带隐 = 没人对上 ? { 默认: [] as 分组行[], 隐藏数: 0 } : 要隐藏历史(筛) ? await (词 ? 现数分组带隐(筛) : 拆开数分组带隐(筛)) : null;
    const 组 = (带隐 ? 带隐.默认 : 没人对上 ? [] : await (词 ? 现数分组(筛) : 拆开数分组(筛))).map((r) => ({ 属性: r.属性 as 公海属性, 快捷: (r.快捷 as 快捷 | null) ?? null, 不全: Number(r.不全 ?? 0) === 1, n: Number(r.n) }));
    const 别客户数 = 带别线
      ? Number((await 缓存分组数(别线数SQL(别筛).sql, 别线数SQL(别筛).值, () => prisma.$queryRawUnsafe<{ n: number | bigint }[]>(别线数SQL(别筛).sql, ...别线数SQL(别筛).值), 计数存活毫秒))[0]?.n ?? 0)
      : 0;
    return { 带隐, 组, 别客户数 };
  };
  const 算数 = ({ 带隐, 组, 别客户数 }: Awaited<ReturnType<typeof 数一数>>) => {
    // 数：属性数在关键词 / 来源 / 号码不全之后；快捷数再在属性之后；总数再在快捷之后（同 筛排）
    const 属性数 = { ...项目筛.属性数 };
    for (const g of 组) {
      属性数.全部 += g.n;
      属性数[g.属性] += g.n;
    }
    const 按属性 = 组.filter((g) => !属性 || g.属性 === 属性);
    const 快捷数 = { ...项目筛.快捷数 };
    for (const g of 按属性) if (g.快捷) 快捷数[g.快捷] += g.n;
    const 客户总数 = 按属性.filter((g) => !快捷 || g.快捷 === 快捷).reduce((a, g) => a + g.n, 0);
    const 本线数 = 客户总数 + 项目筛.行.length;
    const 总数 = 本线数 + 别客户数 + 别项目行.length;
    const 号码不全数 = !选.数号码不全 ? undefined : sp.号码不全 === "1" ? 总数
      : 按属性.filter((g) => g.不全 && (!快捷 || g.快捷 === 快捷)).reduce((a, g) => a + g.n, 0) + 项目不全数;
    // 不含已隐藏的 N 位：只在隐藏生效时（没开开关）有，同一套筛选下比开关打开少的那几位，和各组数一趟出（拆开数分组带隐）
    const 隐藏历史数 = 带隐 ? 带隐.隐藏数 : 0;
    return { 组, 别客户数, 客户总数, 本线数, 总数, 属性数, 快捷数, 号码不全数, 隐藏历史数, 分项: { 客户: 客户总数 + 别客户数, 项目: 项目筛.行.length + 别项目行.length } };
  };
  const 排序 = 规整排序(sp.排序);
  const 取段 = (跳过: number, 取几: number) => {
    const q = 取一段SQL(筛, { 属性, 快捷, 排序, 跳过, 取几 });
    return prisma.$queryRawUnsafe<{ id: string; k: unknown }[]>(q.sql, ...q.值);
  };
  // 先出行：取这一页行的那句先发出去、再起数（1214A-poolid：数的几句和行共用主连接，行那句排在后面时首屏白等约 100–250 ms；先发行，数晚发几毫秒不挡数到齐）
  const 首发 = 选.先出行 ? (() => {
    const 页码 = Math.max(1, Math.floor(page) || 1);
    const 起 = (页码 - 1) * pageSize, 止 = 起 + pageSize;
    const 跳过 = Math.max(0, 起 - 项目筛.行.length);
    return { 页码, 起, 止, 跳过, 段P: Promise.resolve(取段(跳过, 止 - 跳过)) };
  })() : null;
  // 行那句回来之后再起数（先出行时）：数的几句很重，和行同时发会让行排在它们后面
  const 起数 = () => { const p = 数一数().then(算数); p.catch(() => undefined); return p; };
  const 数P = 首发 ? 首发.段P.then(() => undefined, () => undefined).then(起数) : 起数();
  数P.catch(() => undefined);
  // 合起来：比 筛排 的排序（键倒序、同键比行 id），项目行的键照 筛排 的 取
  const { 键: 排序基 } = 拆排序(排序);
  const 项目键 = (r: 公海行) => { const v = 排序基 === "follow" ? r.最后跟进 : 排序基 === "created" ? r.创建时间 : r.入池时间; return v ? new Date(v).getTime() : Number.NEGATIVE_INFINITY; };
  const 前于 = 合并前于(排序);
  const 摆位 = (段: { id: string; k: unknown }[], 起: number, 止: number, 跳过: number) => {
    const 客户段 = 段.map((x) => ({ k: 键毫秒(x.k), id: `c:${x.id}`, customerId: x.id }));
    const 项目段 = 项目筛.行.map((r) => ({ k: 项目键(r), id: r.id, r }));
    const 落位: { 位: number; 客户?: string; 项目?: 公海行 }[] = [];
    客户段.forEach((c, i) => {
      const 位 = 跳过 + i + 项目段.filter((p) => 前于(p.k, p.id, c.k, c.id)).length;
      if (位 >= 起 && 位 < 止) 落位.push({ 位, 客户: c.customerId });
    });
    项目段.forEach((p, j) => {
      const 位 = j + 跳过 + 客户段.filter((c) => 前于(c.k, c.id, p.k, p.id)).length;
      if (位 >= 起 && 位 < 止) 落位.push({ 位, 项目: p.r });
    });
    return 落位.sort((a, b) => a.位 - b.位);
  };
  const 拼页 = async (落位: { 位: number; 客户?: string; 项目?: 公海行 }[], 起: number, 止: number, 本线数: number, 别客户数: number) => {
  // 别线段：接在本线之后；客户（库里按名字分页）在前、项目行（内存按名字）在后
  const 别客户起 = Math.max(0, 起 - 本线数), 别客户止 = Math.min(止 - 本线数, 别客户数);
  const 别客户页 = 别客户止 > 别客户起
    ? await (async () => { const q = 取别线一段SQL(别筛, 别客户起, 别客户止 - 别客户起); return prisma.$queryRawUnsafe<{ id: string; name: string; shortName: string | null; customerNo: number | null }[]>(q.sql, ...q.值); })()
    : [];
  const 别项目起 = Math.max(0, 起 - 本线数 - 别客户数), 别项目止 = Math.max(0, 止 - 本线数 - 别客户数);
  const 别项目页 = 别项目行.slice(别项目起, 别项目止);
  // 这一页的客户行资料：同一个带限定的客户端；两句之间被领走的（没有进公海那一行了）跳过，同骨架。
  // 一页大过 一批id数（测试、一次要全部的）按批取：范围层给回避的人带着否定条件，Prisma 拆不了过 999 个参数的 IN
  const 页客户ids = 落位.flatMap((x) => (x.客户 ? [x.客户] : []));
  const 客户of = new Map<string, Prisma.CustomerGetPayload<{ select: typeof 客户要的 }>>();
  const 池of = new Map<string, Prisma.CustomerPoolGetPayload<{ select: typeof 池要的 }>>();
  for (let i = 0; i < 页客户ids.length; i += 一批id数) {
    const 批 = 页客户ids.slice(i, i + 一批id数);
    const [客户们, 池们] = await Promise.all([
      // 按主键取（第四轮 11-14）：带着 deletedAt IS NULL 时 SQLite 放着主键不走、顺 deletedAt 索引扫 8.5 万位（~10 ms），见 按主键取没删的
      按主键取没删的(() => prisma.customer.findMany({ where: { id: { in: 批 }, pool: { isNot: null } }, select: { ...客户要的, deletedAt: true } })),
      prisma.customerPool.findMany({ where: { customerId: { in: 批 } }, select: 池要的 }),
    ]);
    for (const c of 客户们) 客户of.set(c.id, c);
    for (const p of 池们) 池of.set(p.customerId, p);
  }
  const 拦 = 拦原负责人();
  // 这一页客户的名下全部项目（定属性、没项目客户用）：按批点名，一页大过 一批id数 时也不拼过长的 IN
  const 页项目们: { customerId: string; phase: string; result: string | null }[] = [];
  for (let i = 0; i < 页客户ids.length; i += 一批id数) 页项目们.push(...(await 定属性的项目({ customerId: { in: 页客户ids.slice(i, i + 一批id数) } })));
  const 定属性 = 按客户分(页项目们);
  const 骨这页 = { ...骨, 有客户的项目: false, 没项目客户: new Set(页客户ids.filter((id) => !定属性.has(id))) };
  const 带标 = 选.看小标 ? await 带小标的客户(页客户ids) : new Set<string>();
  const 页行 = 落位.flatMap((x): 公海行[] => {
    if (x.项目) return [x.项目];
    const c = 客户of.get(x.客户!);
    const pool = 池of.get(x.客户!);
    return c && pool ? [{ ...拼客户行(me, c, pool, [], 骨.字典, 骨这页.没项目客户.has(c.id), 定属性.get(c.id) ?? [], 拦, new Set()), ...(带标.has(c.id) ? { 导入未沟通: true } : {}) }] : [];
  });
  const 这页 = await 补这一页(me, 骨这页, [...页行, ...别项目页]);
  const 别客户行 = 别客户页.map((c): 公海行 => 别线行({
    id: `c:${c.id}`, 种: "客户", customerId: c.id, projectId: null, 客户名: 客户显名(c),
    ...(c.shortName ? { 客户简称: c.shortName } : {}), ...(c.customerNo ? { 客户编号: c.customerNo } : {}),
    项目名: null, 进程: null, 进程明细: null, 属性: "线索池", 最后跟进: null, 入池时间: "", 创建时间: "", 类: "主动退回", 累计: 0, 入池原因: "—", 快捷: null, 原负责人是我: false,
  }));
  return [...这页.slice(0, 页行.length), ...别客户行, ...这页.slice(页行.length).map(别线行)];
  };
  // 先出行没走成（放不满）时第一次取到的那一段：夹页后起点没变就直接用，不再查第二遍（可改 3）
  let 首取: { 起: number; 跳过: number; 段: { id: string; k: unknown }[] } | null = null;
  // 先出行（1214A-06）：这一页放得满（落位够一整页）时，当前页就是要的这页、不用等总数夹页，也不会有别线行补位——行立刻出，数字随 计数 到
  if (首发) {
    const { 页码, 起, 止, 跳过 } = 首发;
    const 首段 = await 首发.段P;
    首取 = { 起, 跳过, 段: 首段 };
    const 落位 = 摆位(首段, 起, 止, 跳过);
    if (落位.length >= pageSize) {
      // 本线数传「止」：别线客户段和别线项目段都切成空（先出的页整页都是本线行，别线行排在本线最后，不能在首页露出来，1214A-06 审稿必改 1）
      const 页上 = await 拼页(落位, 起, 止, 止, 0);
      return { 先出: true as const, 行: 页上.map(公海展示行), 当前页: 页码, 有分线: !!切, 有历史隐藏, 计数: 数P.then(({ 总数, 分项, 快捷数, 属性数, 隐藏历史数, 号码不全数, 本线数, 别客户数 }) => ({ 总数, 分项, 快捷数, 属性数, 隐藏历史数, ...(号码不全数 === undefined ? {} : { 号码不全数 }), ...(切 ? { 本线数, 别线数: 别客户数 + 别项目行.length } : {}) })).catch((e) => {
        // 数取失败：页面写「没取到」；服务端记一行（只记错误类型和代码，不带 SQL 和参数）
        console.error("[公海先出行] 数取失败", e instanceof Error ? e.name : typeof e, (e as { code?: unknown })?.code ?? "");
        return null;
      }) };
    }
  }
  const { 组, 别客户数, 客户总数, 本线数, 总数, 属性数, 快捷数, 号码不全数, 隐藏历史数, 分项 } = await 数P;
  const 页数 = Math.max(1, Math.ceil(总数 / pageSize));
  const 当前页 = Math.min(Math.max(1, page), 页数);
  const 起 = (当前页 - 1) * pageSize;
  const 止 = 起 + pageSize;
  // 客户行这一段：合起来的第 起 位之前最多有 项目行数 个项目行，所以客户行从第 起−项目行数 位取到第 止 位就够
  const 跳过 = Math.max(0, 起 - 项目筛.行.length);
  const 段 = 客户总数 > 跳过 ? (首取 && 首取.起 === 起 && 首取.跳过 === 跳过 ? 首取.段 : await 取段(跳过, 止 - 跳过)) : [];
  const 页上 = await 拼页(摆位(段, 起, 止, 跳过), 起, 止, 本线数, 别客户数);
  // 库里有：不看筛选，公海里有没有这个人看得到的行（默认隐藏时 组 少了被隐藏的，空了要另查一次，别误报「公海里还没有」）
  const 库里有 = 骨.行.length > 0 || 别客户数 > 0 || (!词 && !sp.来源 && sp.号码不全 !== "1" && sp.导入未沟通 !== "1" && !跟进 ? 组.length > 0 || (隐藏历史数 > 0) : await 有公海客户(排掉));
  return { 行: 页上.map(公海展示行), 总数, 分项, 当前页, 快捷数, 属性数, 截断: false, 库里有, 隐藏历史数, ...(号码不全数 === undefined ? {} : { 号码不全数 }), ...(切 ? { 本线数, 别线数: 别客户数 + 别项目行.length } : {}) };
}

/** 公海里有没有这个人看得到的客户（不看筛选） */
async function 有公海客户(排掉: readonly string[]): Promise<boolean> {
  const rows = await prisma.$queryRawUnsafe<{ x: number }[]>(
    `SELECT 1 AS x FROM "CustomerPool" p JOIN "Customer" c ON c.id = p."customerId" WHERE c."deletedAt" IS NULL${排掉.length ? ` AND c.id NOT IN (SELECT value FROM json_each(?))` : ""} LIMIT 1`,
    ...(排掉.length ? [JSON.stringify(排掉)] : []),
  );
  return rows.length > 0;
}

/**
 * 渠道名单：名单里的公海项目一个一行（渠道页数的是项目，条数要对得上）。
 *   - 客户不在客户公海的：就是骨架里那一行项目行
 *   - 客户在客户公海的：骨架里是一行客户行（领客户即领项目），按名单里它名下的项目拆成几行，每行写那一个项目的名字和进程；
 *     领取 / 分配照旧按客户（customerId），id 带上项目以免撞（c:客户:项目）
 * 名单的项目走带限定的客户端取（可见范围、原负责人回避照旧）；骨架里没有对应行的（框外、刚被领走）不列
 */
async function 按名单展开(骨: Awaited<ReturnType<typeof 读公海骨架>>, 名单条件: Prisma.ProjectWhereInput): Promise<公海行[]> {
  const 们 = await prisma.project.findMany({ where: 名单条件, orderBy: [{ pooledAt: "desc" }, { id: "asc" }], select: { id: true, customerId: true, name: true, phase: true, node: true, result: true, createdAt: true } });
  const 项目行of = new Map(骨.行.flatMap((r) => (r.种 === "项目" && r.projectId ? [[r.projectId, r] as const] : [])));
  const 客户行of = new Map(骨.行.flatMap((r) => (r.种 === "客户" ? [[r.customerId, r] as const] : [])));
  const 后售们 = await 后售项目们(们);
  return 们.flatMap((p): 公海行[] => {
    const 项 = 项目行of.get(p.id);
    if (项) return [项];
    const 客 = 客户行of.get(p.customerId);
    if (!客) return [];
    const x = 进程们([p], 骨.字典, 后售们);
    return [{ ...客, id: `c:${p.customerId}:${p.id}`, projectId: p.id, 项目名: p.name, 进程: x.进程, 进程明细: null }];
  });
}
