/**
 * 统一公海的客户行在库里筛、数、分页（2026-11-14，8.5 万客户提速 + 修「公海只在最近入池的 2000 条里找」）。
 *
 * 原来客户公海、项目公海各取最近入池的 2000 条，在内存里筛、数、排（unified-pool.ts 筛排）：全量导入后公海 6.6 万位，
 * 更早入池的搜不到，各池数量、快捷数也只数这 2000 条；取这 2000 条两句各 150–400 ms（30 人时）。
 * 现在客户行（一位公海客户一行，永远不并）在库里按同一套口径筛、按 (属性, 快捷, 号码不全) 分组数、按页取；
 * 项目行（项目公海里客户不在客户公海的，量小）照旧在内存里走 筛排，两边相加、按同一个排序键合起来切页（unified-pool-db.ts 读公海页）。
 *
 * 口径逐条对着 unified-pool.ts，那边改了这边要跟（tests/ent-unified-pool-paging.test.ts 拿改前的内存写法逐个身份、逐个筛选组合、逐页对拍）：
 *   - 属性：按名下全部项目算（归池），只有名下有项目的客户才可能不是线索池——这几位在内存里用 客户公海属性 算好，名单进 SQL
 *   - 快捷：客户入池类 + 标无效 + 第几次 → 归到快捷，写成一句 CASE（自动理由、离职理由、多次退回起 都从 unified-pool.ts 取，不另写）
 *   - 关键词：客户名、简称在库里比、像编号的按客户编号精确比（GLOB，单个字符的大小写等价，同客户列表搜索）；项目名（各人看得到的项目，「、」连起来）在内存里比，对上的客户 id 进 SQL
 *   - 排序：入池时间 / 最后跟进 / 创建时间倒序，空的排最后，同一刻按行 id（c:客户 id）正序——和 筛排 的 取 + 比id 一样
 *   - 可见范围：公海客户人人看得到（team-scope 可见客户 第三条），只差原负责人回避（P-公海-04）；回避掉的那几位由带限定的客户端认出来，按 id 排掉
 */
import { 自动理由 } from "@/lib/pool";
import { 名整号SQL, 是号码名SQL } from "@/lib/pool-phone-mask";
import type { 跟进范围 } from "./pool-follow-filter";
import type { 业务线 } from "@/lib/role-policy";
import { 三种业务线 } from "@/lib/biz-core/assign-line";
import { 多次退回起, 快捷们, type 快捷, type 公海属性 } from "./unified-pool"; import { 离职理由们 } from "@/lib/biz-core/leave-reasons";

/** SQL 字符串字面（只给代码里的常量用；用户输入一律走参数） */
const 字面 = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** 「N 天没跟进，自动放进公海」里 N 后面那一截（同 客户入池类 认的 /^\d+ 天没跟进，自动放进公海$/） */
const 自动尾 = 自动理由(0).replace(/^0/, "");
const 尾长 = [...自动尾].length;
const 是自动理由SQL = `(length(p."reason") > ${尾长} AND substr(p."reason", -${尾长}) = ${字面(自动尾)} AND ltrim(substr(p."reason", 1, length(p."reason") - ${尾长}), '0123456789') = '')`;
const 第几次SQL = `max(1, coalesce(c."poolReturns", 0))`;
const 次档 = ["首次退回", "二次退回", "三次退回"] as const;

/**
 * 客户行的快捷（= 归到快捷({ 类: 标了无效 ? 无效 : 客户入池类(pool), 累计: poolReturns })）。离职交接的不落任何快捷（NULL）。
 * 客户入池类：离职理由 → 离职交接；没有操作人（空也算）或自动理由 → 超时回收；其余主动退回，按第几次分档
 */
export const 快捷SQL = `CASE
  WHEN c."poolInvalidAt" IS NOT NULL THEN ${字面("无效客户")}
  WHEN p."reason" IN (${离职理由们.map(字面).join(", ")}) THEN NULL
  WHEN p."userId" IS NULL OR p."userId" = '' OR ${是自动理由SQL} THEN ${字面("超时回收")}
  WHEN ${第几次SQL} >= ${多次退回起} THEN ${字面("多次退回")}
  ${次档.map((k, i) => `WHEN ${第几次SQL} = ${i + 1} THEN ${字面(k)}`).join("\n  ")}
  ELSE ${字面("多次退回")}
END`;

/** 客户行的属性：名下有项目、算出来不是线索池的几位按名单认，其余线索池（含一个项目都没有的） */
export const 属性SQL = `CASE
  WHEN c.id IN (SELECT value FROM json_each(?)) THEN ${字面("商机池")}
  WHEN c.id IN (SELECT value FROM json_each(?)) THEN ${字面("订单池")}
  ELSE ${字面("线索池")}
END`;

/** 客户名下有项目带小标：poolTagAt = pooledAt 才算现在带着（被领走再进公海 pooledAt 变了，自动失效），回收站里的项目不算 */
export const 导入未沟通SQL = `c.id IN (SELECT q."customerId" FROM "Project" q WHERE q."poolTagAt" IS NOT NULL AND q."poolTagAt" = q."pooledAt" AND q."deletedAt" IS NULL)`;

/**
 * 历史导入项目默认隐藏（E-679，Project.historyHideAt，迁移 20261203000000）：客户被隐藏 = 名下没删的项目里至少有一个带标记，且没删的项目没有一个「不满足隐藏条件」。
 * 项目满足隐藏条件 = 在公海（pooledAt 非空）且 pooledAt <= historyHideAt 且（客户 lastFollowAt 空或 <= historyHideAt）。
 * 领走（pooledAt 清空）、再进公海（pooledAt 变大）、补跟进（lastFollowAt 变大，或清标记帮手 history-hide.ts 直接清）、领取补的新项目（没标记）都让客户不再被隐藏。
 * 整集写法（被隐藏SQL，全公海数数用）：「有项目带标记且没有不满足条件的项目」一趟走覆盖索引（Project_hide_cover_idx，按客户分组、不回表、不建临时表）得出被隐藏的客户集，
 * 再减掉「客户 lastFollowAt 晚于自己项目标记」的客户；后者先用 Customer.lastFollowAt 索引按「晚于库里最早标记」取出几位（正常 0–几位）再对项目，不再对每个带标记的项目回客户表（原来 175 ms 的大头）。
 * 逐位写法（被隐藏逐位SQL，取一页 / 名单上几位用）：对每位客户在 Project_customerId_idx 上探它名下的项目，不物化整集；一页只走几百位，名单只有几十上千位。
 * 两种写法口径完全一样（tests/ent-pool-history-hide-sql.test.ts 对拍）；客户 0 项目不在集里 = 不隐藏；
 * 逐位里「客户 lastFollowAt 晚于项目标记」对每个没删的项目都判，没标记的项目本来就已经让客户不被隐藏，结果同整集
 */
export const 被隐藏SQL = `(c.id IN (SELECT q."customerId" FROM "Project" q INDEXED BY "Project_hide_cover_idx" WHERE q."deletedAt" IS NULL GROUP BY q."customerId"
    HAVING MAX(q."historyHideAt" IS NOT NULL) = 1 AND MAX(q."historyHideAt" IS NULL OR q."pooledAt" IS NULL OR q."pooledAt" > q."historyHideAt") = 0)
  AND c.id NOT IN (SELECT q."customerId" FROM "Customer" k CROSS JOIN "Project" q WHERE k."lastFollowAt" > (SELECT MIN(m."historyHideAt") FROM "Project" m WHERE m."historyHideAt" IS NOT NULL AND m."deletedAt" IS NULL)
    AND q."customerId" = k.id AND q."deletedAt" IS NULL AND q."historyHideAt" IS NOT NULL AND k."lastFollowAt" > q."historyHideAt"))`;
export const 被隐藏逐位SQL = `(EXISTS (SELECT 1 FROM "Project" q WHERE q."customerId" = c.id AND q."deletedAt" IS NULL AND q."historyHideAt" IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM "Project" q WHERE q."customerId" = c.id AND q."deletedAt" IS NULL AND (q."historyHideAt" IS NULL OR q."pooledAt" IS NULL OR q."pooledAt" > q."historyHideAt" OR c."lastFollowAt" > q."historyHideAt")))`;

/**
 * 「公海按业务线」开着、这个人限在某条线时的本线 / 别线切分（1212A-64）。判法逐条对着 pool-line-view.ts 别线公海客户们（Prisma 条件 客户属线条件 / 客户说不清线 / 自己负责 / 组员的客户），
 * 写成 SQL 让别线段也在库里分页、不把名单拉进内存（tests/ent-pool-by-line-list.test.ts 拿 别线公海客户们 逐位对拍）。
 * 模式「本线」= 非别线（现有各组数、页签、快捷都只数这一段），「别线」= 只给名字的那一段
 */
export type 别线切分 = {
  模式: "本线" | "别线"; 线: 业务线; 外贸们: readonly string[];
  /** 本人 id；null = 这个人没有以负责人 / 组员身份沾到任何公海客户，「自己负责 / 自己是组员」两支恒假、整句不带本人 id（缓存键按业务线共用，1212A-64b） */
  我: string | null;
};

/** 非别线（本线 / 说不清线 / 自己负责 / 自己是组员）的 SQL。bizLine 一律 COALESCE，免得 NULL 让 NOT 整句变 NULL */
export function 非别线SQL(b: Pick<别线切分, "线" | "外贸们" | "我">): { sql: string; 值: unknown[] } {
  const 外 = JSON.stringify([...b.外贸们]);
  const 未填 = `(c."bizLine" IS NULL OR c."bizLine" NOT IN (${三种业务线.map(字面).join(", ")}))`;
  const 曾属外贸 = `EXISTS (SELECT 1 FROM "CustomerOwnerLog" o WHERE o."customerId" = c.id AND o."kind" = 'pool-release' AND o."fromOwnerId" IN (SELECT value FROM json_each(?)))`;
  const 没进过 = `NOT EXISTS (SELECT 1 FROM "CustomerOwnerLog" o WHERE o."customerId" = c.id AND o."kind" = 'pool-release')`;
  const 本线 = b.线 === "外贸"
    ? { sql: `(COALESCE(c."bizLine", '') = ? OR (${未填} AND c."salesOwnerId" IN (SELECT value FROM json_each(?))) OR (${未填} AND ${曾属外贸}))`, 值: [b.线, 外, 外] }
    : { sql: `(COALESCE(c."bizLine", '') = ? OR (${未填} AND c."salesOwnerId" NOT IN (SELECT value FROM json_each(?)) AND NOT ${曾属外贸}))`, 值: [b.线, 外, 外] };
  const 组员 = `EXISTS (SELECT 1 FROM "Project" q JOIN "ProjectMember" m ON m."projectId" = q.id WHERE q."customerId" = c.id AND q."deletedAt" IS NULL AND m."userId" = ? AND m."inviteStatus" = 'JOINED')`;
  if (b.我 === null) return { sql: `(${本线.sql} OR (${未填} AND ${没进过}))`, 值: 本线.值 };
  return { sql: `(${本线.sql} OR (${未填} AND ${没进过}) OR c."salesOwnerId" = ? OR ${组员})`, 值: [...本线.值, b.我, b.我] };
}

export type 客户行筛 = {
  /** 本线 / 别线切分（1212A-64）：没给 = 不切（开关关着、不限线的人），SQL 与以前逐字一样 */
  别线?: 别线切分;
  /** 显示历史导入（hist=1）：默认不带 = 隐藏被隐藏的客户；带不带关键词都一样（E-829），开了才含 */
  显示历史导入?: boolean;
  /** 属性名单：商机池、订单池的客户 id（其余线索池） */
  商机: readonly string[];
  订单: readonly string[];
  /** 回避掉、这个人看不到的公海客户 */
  排掉: readonly string[];
  /**
   * 关键词拆成的词（23D，unified-pool.ts 公海词们），每个词都要中（AND），一个词里客户名、简称、编号、项目名哪格中都算（OR）；没关键词不带（或空数组）。
   * 每个词：客户名比的 GLOB 式子（search-keyword 包含模式）+ 项目名对上的客户 id。
   * 索引式：同一个词在三字索引里比客户名的 MATCH 式（search-keyword 客户名索引式，迁移 141；词短于 3 字、带大小写的字、没跑迁移时是 null）。
   * 有索引式的词挑一个（最长的）从「名字对上的 ∪ 项目对上的」名单出发（同 从名单），不再顺着 6.7 万位公海表逐位 GLOB；别的词在名单上的几位里逐位比。结果一样。
   * 简称（11-17 客户抬头 PR-0）用同一个 名 式子比：GLOB 那条路比本行那一格，名单那条路按迁移 145 的部分索引扫有简称的几位（search-keyword 简称SQL）
   */
  词?: readonly 一个词[];
  来源?: string;
  号码不全?: boolean;
  /** 最后一条跟进时间（E-679 阶段 3，pool-follow-filter.ts）：c."lastFollowAt" 区间（毫秒，含两头）或「从没跟进」（空）；和属性 / 快捷 / 回避 / 关键词 / 隐藏都是 AND */
  跟进?: 跟进范围 | null;
  /** 只看名下有项目带「导入后未沟通即放回」小标的（E-604 三）：EXISTS(Project poolTagAt = pooledAt)，走 Project_customerId / poolTagAt 索引 */
  导入未沟通?: boolean;
  /** 认领评级只看这一级（T-1176）。名字要打码的由调用方并进 排掉，不然筛得出来就猜得到级 */
  评级?: "A" | "B" | "C";
  /** 看的人全打码：没有一位给他看级，按级筛一行不出 */
  评级不给?: boolean;
};

/** 客户行筛 里的一个词 */
export type 一个词 = {
  名: string;
  项目对上: readonly string[];
  索引式?: string | null;
  /** 这个词像客户编号时的号（search-keyword 客户编号）：按唯一索引精确比，两条路都带 */
  编号?: number | null;
  /** 词本身去分隔后是至少 7 位数字时的数字串。公海里号码型名字只跟它整段相等（E-772）；没有就是片段，号码型名字不中 */
  整号?: string | null;
};

/** 这次查询要不要排掉被隐藏的历史导入客户：没开「显示历史导入」就排（E-829：带不带关键词都一样） */
export const 要隐藏历史 = (筛: Pick<客户行筛, "显示历史导入">) => !筛.显示历史导入;

/**
 * FROM + WHERE（别名 p = CustomerPool、c = Customer），属性 / 快捷两个表达式另给。
 * 从名单出发（第四轮 11-14，拆开数用）：只看名单上的几位，FROM 改成 名单 j → 公海表 → 客户表，逐位走主键，不扫公海表；名单的 ? 排在最前
 */
export function 底(筛: 客户行筛, 从名单?: "名单" | "两个名单", 逐位?: boolean): { sql: string; 值: unknown[] } {
  const 段: string[] = [`c.id = p."customerId"`, `c."deletedAt" IS NULL`];
  const 值: unknown[] = [];
  if (从名单) 段.unshift(`p."customerId" = j.id`);
  if (筛.排掉.length) {
    段.push(`c.id NOT IN (SELECT value FROM json_each(?))`);
    值.push(JSON.stringify(筛.排掉));
  }
  if (筛.别线) {
    const x = 非别线SQL(筛.别线);
    段.push(筛.别线.模式 === "本线" ? x.sql : `NOT ${x.sql}`);
    值.push(...x.值);
  }
  const 词们 = 筛.词 ?? [];
  // 从哪个词的名单出发：有索引式的词里挑最长的（三字索引上越长越窄）；从名单数（拆开数）时不挑
  const 名单词 = 从名单 ? undefined : 词们.filter((w) => w.索引式).sort((a, b) => b.索引式!.length - a.索引式!.length)[0];
  for (const w of 词们) {
    if (w === 名单词) continue;
    const 号 = w.编号 ?? null;
    const 整 = w.整号 || null;
    // 这一页全是客户公海：号码型名字只认整号，正常名字照旧包含
    const 一列 = (列: string) => {
      const 含 = `(${列} GLOB ? AND NOT ${是号码名SQL(列)})`;
      if (!整) return { sql: 含, 值: [w.名] };
      const 整段 = 名整号SQL(列, 整);
      return { sql: `(${含} OR ${整段.sql})`, 值: [w.名, ...整段.values] };
    };
    const 全称 = 一列(`c."name"`);
    const 简称 = 一列(`c."shortName"`);
    段.push(`(${全称.sql} OR ${简称.sql}${号 !== null ? ` OR c."customerNo" = ?` : ""} OR c.id IN (SELECT value FROM json_each(?)))`);
    值.push(...全称.值, ...简称.值, ...(号 !== null ? [号] : []), JSON.stringify(w.项目对上));
  }
  if (筛.来源) {
    段.push(`c."channelId" = ?`);
    值.push(筛.来源);
  }
  if (筛.号码不全) 段.push(`p."phoneIncomplete" = 1`);
  if (筛.导入未沟通) 段.push(导入未沟通SQL);
  if (筛.跟进) {
    if (筛.跟进.从没) 段.push(`c."lastFollowAt" IS NULL`);
    if (筛.跟进.起 !== undefined) { 段.push(`c."lastFollowAt" >= ?`); 值.push(筛.跟进.起); }
    if (筛.跟进.止 !== undefined) { 段.push(`c."lastFollowAt" <= ?`); 值.push(筛.跟进.止); }
  }
  if (筛.评级 && 筛.评级不给) 段.push("0");
  else if (筛.评级) {
    段.push(`EXISTS (SELECT 1 FROM "CustomerPoolRating" r WHERE r."customerId" = c.id AND r."grade" = ?)`);
    值.push(筛.评级);
  }
  if (要隐藏历史(筛)) 段.push(`NOT ${从名单 || 逐位 ? 被隐藏逐位SQL : 被隐藏SQL}`);
  // CROSS JOIN 定死从公海表出发：没有统计信息时 SQLite 以为 deletedAt IS NULL 很能筛，会从客户表的 deletedAt 索引出发、8.5 万位逐个回公海表找，
  // 按入池时间取一页也得整表排（32 ms）；从公海表的 (at DESC, customerId) 索引顺着取，一页 0.1 ms
  if (名单词) {
    // 名字对上的（三字索引，排除号码型片段）∪ 简称对上的 ∪ 号码型整号 ∪ 编号对上的 ∪ 项目名对上的，UNION 去重；名单的 ? 排在最前
    const 号 = 名单词.编号 ?? null;
    const 整 = 名单词.整号 || null;
    const 名号 = 整 ? 名整号SQL('x."name"', 整) : null;
    const 简号 = 整 ? 名整号SQL('x."shortName"', 整) : null;
    值.unshift(名单词.索引式!, 名单词.名, ...(名号 && 简号 ? [...名号.values, ...简号.values] : []), ...(号 !== null ? [号] : []), JSON.stringify(名单词.项目对上));
    段.unshift(`p."customerId" = j.id`);
    const 整号句 = 名号 && 简号
      ? ` UNION SELECT x.id FROM "Customer" x WHERE ${名号.sql} UNION SELECT x.id FROM "Customer" x WHERE x."shortName" IS NOT NULL AND ${简号.sql}`
      : "";
    const j = `(SELECT s.cid AS id FROM "CustomerSearch" s JOIN "Customer" x ON x.id = s.cid WHERE "CustomerSearch" MATCH ? AND NOT ${是号码名SQL('x."name"')} UNION SELECT x.id FROM "Customer" x WHERE x."shortName" IS NOT NULL AND x."shortName" GLOB ? AND NOT ${是号码名SQL('x."shortName"')}${整号句}${号 !== null ? ` UNION SELECT x.id FROM "Customer" x WHERE x."customerNo" = ?` : ""} UNION SELECT value FROM json_each(?))`;
    return { sql: `FROM ${j} j CROSS JOIN "CustomerPool" p CROSS JOIN "Customer" c WHERE ${段.join(" AND ")}`, 值 };
  }
  if (从名单) {
    // 去重：同一位在名单里出现两次也只数一次（同 IN 的口径）
    const j = 从名单 === "名单" ? `(SELECT DISTINCT value AS id FROM json_each(?))` : `(SELECT value AS id FROM json_each(?) UNION SELECT value FROM json_each(?))`;
    return { sql: `FROM ${j} j CROSS JOIN "CustomerPool" p CROSS JOIN "Customer" c WHERE ${段.join(" AND ")}`, 值 };
  }
  return { sql: `FROM "CustomerPool" p CROSS JOIN "Customer" c WHERE ${段.join(" AND ")}`, 值 };
}

const 属性值 = (筛: 客户行筛) => [JSON.stringify(筛.商机), JSON.stringify(筛.订单)];

/** 按 (属性, 快捷, 号码不全) 分组数：页签上的各池数、快捷按钮上的数、总数、号码不全数都从这一张表加出来 */
export function 分组数SQL(筛: 客户行筛): { sql: string; 值: unknown[] } {
  const d = 底(筛);
  return {
    sql: `SELECT ${属性SQL} AS "属性", ${快捷SQL} AS "快捷", (p."phoneIncomplete" = 1) AS "不全", COUNT(*) AS n ${d.sql} GROUP BY 1, 2, 3`,
    值: [...属性值(筛), ...d.值],
  };
}

/**
 * 带关键词、默认隐藏生效时的各组数，一句出两份（1216 关键词提速）：同一套筛选只扫一遍，每组带「隐」一列（逐位写法，名单 / 关键词筛完只剩几位到几千位，不物化整集）；
 * 默认各组 = 隐 = 0 的行，被隐藏数 = 隐 = 1 的合计。口径同「默认、开关打开各数一遍再相减」（tests/ent-pool-kw-count.test.ts 对拍）
 */
export function 分组数含隐SQL(筛: 客户行筛): { sql: string; 值: unknown[] } {
  const d = 底({ ...筛, 显示历史导入: true });
  return {
    sql: `SELECT ${属性SQL} AS "属性", ${快捷SQL} AS "快捷", (p."phoneIncomplete" = 1) AS "不全", ${被隐藏逐位SQL} AS "隐", COUNT(*) AS n ${d.sql} GROUP BY 1, 2, 3, 4`,
    值: [...属性值(筛), ...d.值],
  };
}

/**
 * 分组数拆开数（第四轮 11-14）：分组数SQL(筛) = 全部 − 排掉的那几位，全部 = 线索池那几组（按快捷分） + 商机 / 订单名单上的几位。
 *   - 按快捷：公海全部（不排回避的）只按 (快捷, 号码不全) 分组，不算属性那句 CASE：人人一样（属性名单、回避都不在里面），短时缓存里 30 人共用一份
 *   - 非线索：商机 / 订单名单上的几位（一两千位）从名单出发按 (属性, 快捷, 号码不全) 分组，逐位走主键，几毫秒
 *   - 排掉的：这个人回避掉的那几位，同样从名单出发分组，再从上面两份里减掉
 * 回避的人原来每人一个缓存键（排掉不同），每人每 3 秒现数一遍整句（中位 68 ms）；拆开后整句只按筛选（来源 / 号码不全）分键，回避的人只多一句小的。
 * 合起来和分组数SQL逐组一样（tests/perf-85k-round4.test.ts 对拍）；数到 0 的组不出（GROUP BY 本来就不出空组）
 */
export function 按快捷分组数SQL(筛: 客户行筛): { sql: string; 值: unknown[] } {
  const d = 底({ ...筛, 排掉: [] });
  return { sql: `SELECT ${快捷SQL} AS "快捷", (p."phoneIncomplete" = 1) AS "不全", COUNT(*) AS n ${d.sql} GROUP BY 1, 2`, 值: d.值 };
}

/**
 * 按快捷分组数 + 「被隐藏」一列（默认隐藏生效时用）：一趟扫公海同时出「隐=0 现在默认看得到的」和「隐=1 被隐藏的」两份，
 * 默认各组数 = 隐=0 的行，开关打开各组数 = 两份相加，「已隐藏 N 位」= 隐=1 的合计；不再为被隐藏数另扫一遍整集。回避的人另减自己排掉的几位，同 拆开数分组
 */
export function 按快捷分组数含隐SQL(筛: 客户行筛): { sql: string; 值: unknown[] } {
  const d = 底({ ...筛, 排掉: [], 显示历史导入: true });
  return { sql: `SELECT ${快捷SQL} AS "快捷", (p."phoneIncomplete" = 1) AS "不全", ${被隐藏SQL} AS "隐", COUNT(*) AS n ${d.sql} GROUP BY 1, 2, 3`, 值: d.值 };
}

/** 商机 / 订单名单上的几位（不排回避的）按 (属性, 快捷, 号码不全) 分组 */
export function 非线索分组数SQL(筛: 客户行筛): { sql: string; 值: unknown[] } {
  const d = 底({ ...筛, 排掉: [] }, "两个名单");
  return {
    sql: `SELECT ${属性SQL} AS "属性", ${快捷SQL} AS "快捷", (p."phoneIncomplete" = 1) AS "不全", COUNT(*) AS n ${d.sql} GROUP BY 1, 2, 3`,
    值: [...属性值(筛), ...属性值(筛), ...d.值],
  };
}

/** 公海里有没有客户对得上这一个词（只按词比，不带名单 / 回避 / 隐藏 / 来源 / 跟进；那些只会更少，这里没有就是真没有） */
export function 有词对上SQL(词: 一个词): { sql: string; 值: unknown[] } {
  const d = 底({ 商机: [], 订单: [], 排掉: [], 词: [词], 显示历史导入: true });
  return { sql: `SELECT 1 AS x ${d.sql} LIMIT 1`, 值: d.值 };
}

/** 排掉的那几位（这个人回避掉的）按 (属性, 快捷, 号码不全) 分组 */
export function 排掉分组数SQL(筛: 客户行筛): { sql: string; 值: unknown[] } {
  const d = 底({ ...筛, 排掉: [] }, "名单");
  return {
    sql: `SELECT ${属性SQL} AS "属性", ${快捷SQL} AS "快捷", (p."phoneIncomplete" = 1) AS "不全", COUNT(*) AS n ${d.sql} GROUP BY 1, 2, 3`,
    值: [...属性值(筛), JSON.stringify(筛.排掉), ...d.值],
  };
}

type 一组 = { 属性: string; 快捷: string | null; 不全: number | bigint | null; n: number | bigint };
type 按快捷一组 = Omit<一组, "属性">;
const 不全值 = (x: number | bigint | null) => (x === null || x === undefined ? null : Number(x));
const 组键 = (属性: string, 快捷: string | null, 不全: number | bigint | null) => JSON.stringify([属性, 快捷, 不全值(不全)]);

/** 全部 = 非线索那几组 + 线索池（按快捷分的减掉非线索那几位） */
export function 合分组(按快捷: readonly 按快捷一组[], 非线索: readonly 一组[]): 一组[] {
  const 出 = new Map<string, 一组>();
  for (const g of 按快捷) 出.set(组键("线索池", g.快捷, g.不全), { 属性: "线索池", 快捷: g.快捷, 不全: 不全值(g.不全), n: Number(g.n) });
  for (const g of 非线索) {
    出.set(组键(g.属性, g.快捷, g.不全), { 属性: g.属性, 快捷: g.快捷, 不全: 不全值(g.不全), n: Number(g.n) });
    const 线 = 出.get(组键("线索池", g.快捷, g.不全));
    if (线) 线.n = Number(线.n) - Number(g.n);
  }
  return [...出.values()].filter((g) => Number(g.n) > 0);
}

/** 全部 − 排掉的 */
export function 减分组(全部: readonly 一组[], 排掉: readonly 一组[]): 一组[] {
  const 减 = new Map(排掉.map((g) => [组键(g.属性, g.快捷, g.不全), Number(g.n)]));
  return 全部.map((g) => ({ ...g, n: Number(g.n) - (减.get(组键(g.属性, g.快捷, g.不全)) ?? 0) })).filter((g) => g.n > 0);
}

export type 排序键 = "pooled" | "follow" | "created" | "rating";
/** 排序值（地址栏 sort，已过 规整排序 白名单）→ 键 + 升降：键-asc = 旧的在前（12-09 表头箭头） */
export const 拆排序 = (v: string): { 键: 排序键; 升: boolean } => ({ 键: v.replace(/-asc$/, "") as 排序键, 升: v.endsWith("-asc") });
/**
 * 库里取的客户段和内存里的项目行合并时的先后（读公海页_库里分页 用，和 筛排 同序）：键 = 毫秒（没有时间 = 负无穷）。
 * 降序大的在前；升序小的在前，但没有时间的仍排最后；同刻比行 id
 */
export function 合并前于(排序: string): (k1: number, id1: string, k2: number, id2: string) => boolean {
  const 拆 = 拆排序(排序);
  // 评级的键在 SQL 里已经把升降算进数里了，两个方向都是大的在前
  const 升 = 拆.键 !== "rating" && 拆.升;
  const 先 = (a: number, b: number) => (升 ? (a === Number.NEGATIVE_INFINITY ? false : b === Number.NEGATIVE_INFINITY ? true : a < b) : a > b);
  return (k1, id1, k2, id2) => 先(k1, k2) || (!先(k2, k1) && id1 < id2);
}
const 键列: Record<Exclude<排序键, "rating">, string> = { pooled: `p."at"`, follow: `c."lastFollowAt"`, created: `c."createdAt"` };

/**
 * 按评级排的键：名次 × 1e10 + 入池秒数，固定大的在前。名次 = 级的底数 + 分（升序时级和分都反过来），
 * 没评级的、打码名单上的是 0，两个方向都在最后
 */
function 评级键SQL(升: boolean, 打码: readonly string[]): { sql: string; 值: unknown[] } {
  const 名次 = 升 ? `CASE r."grade" WHEN 'C' THEN 3000 WHEN 'B' THEN 2000 ELSE 1000 END + 200 - r."score"` : `CASE r."grade" WHEN 'A' THEN 3000 WHEN 'B' THEN 2000 ELSE 1000 END + r."score"`;
  const 查 = `COALESCE((SELECT ${名次} FROM "CustomerPoolRating" r WHERE r."customerId" = c.id), 0)`;
  return {
    sql: `(${打码.length ? `CASE WHEN c.id IN (SELECT value FROM json_each(?)) THEN 0 ELSE ${查} END` : 查} * 10000000000 + p."at" / 1000)`,
    值: 打码.length ? [JSON.stringify(打码)] : [],
  };
}

/** 评级对这个人藏起来的客户：名单，或「全部」 */
export type 评级打码 = readonly string[] | "全部";

const 公海头 = `FROM "CustomerPool" p CROSS JOIN "Customer" c WHERE `;

/**
 * 按评级排走哪种写法（T-1176，拷贝库上只量取行那一句定的）。
 * 索引写法顺 (grade, score) 取够就停：对得上的越多越快（几毫秒），对得上的很少时要把评级表、公海表走到底，比逐位算键（40–80 ms）慢好几倍。
 * 取行前还不知道有几位对得上，所以只认事先就知道不慢的三种，其余逐位算键：
 *   ① 只看 A 级：A 是顶上一小撮（全库约 1%），最多走完这一段，叠什么条件都行（B 有一成，叠窄条件会变慢，不算）
 *   ② 什么条件都没带（评级可带），翻到哪页都行
 *   ③ 属性 = 线索池、快捷 = 首次退回（公海里的大头），且翻得不深（跳过 1000 位以内；翻到末页会慢两三倍）
 * 来源 / 关键词 / 号码不全 / 导入未沟通 / 跟进、别的属性和快捷，宽窄说不准，都逐位算键
 * 长关键词从名单出发（sql 不以公海表开头），一律逐位算键
 */
function 走评级索引(筛: 客户行筛, sql: string, { 属性, 快捷, 跳过 }: { 属性?: 公海属性 | ""; 快捷?: 快捷 | null; 跳过: number }): boolean {
  if (!sql.startsWith(公海头)) return false;
  if (筛.评级 === "A") return true;
  if (筛.词?.length || 筛.来源 || 筛.号码不全 || 筛.导入未沟通 || 筛.跟进) return false;
  if (!属性 && !快捷) return true;
  return (!属性 || 属性 === "线索池") && (!快捷 || 快捷 === "首次退回") && 跳过 <= 1000;
}

/**
 * 按评级排时：一级一段接起来（UNION ALL 按段序吐行、取够就停），段内顺 (grade, score) 索引走，同分按入池时间新的在前。
 * 最后一段是没评级的和打码名单上的，翻到那里才扫。k 恒 0：有级没级都排在项目行前面
 */
function 按评级索引取(筛: 客户行筛, d: { sql: string; 值: unknown[] }, 升: boolean, 打码: readonly string[], 跳过: number, 取几: number): { sql: string; 值: unknown[] } {
  const 条件 = d.sql.slice(公海头.length);
  const 名单 = 打码.length ? [JSON.stringify(打码)] : [];
  const 段: string[] = [];
  const 值: unknown[] = [];
  for (const 级 of 升 ? ["C", "B", "A"] : ["A", "B", "C"]) {
    if (筛.评级 && 筛.评级 !== 级) continue;
    段.push(`SELECT c.id AS id FROM "CustomerPoolRating" r INDEXED BY "CustomerPoolRating_grade_score_idx" CROSS JOIN "CustomerPool" p CROSS JOIN "Customer" c
      WHERE r."grade" = ? AND p."customerId" = r."customerId"${名单.length ? ` AND r."customerId" NOT IN (SELECT value FROM json_each(?))` : ""} AND ${条件}
      ORDER BY r."score" ${升 ? "ASC" : "DESC"}, p."at" DESC, c.id ASC`);
    值.push(级, ...名单, ...d.值);
  }
  if (!筛.评级) {
    段.push(`SELECT c.id AS id ${d.sql} AND (NOT EXISTS (SELECT 1 FROM "CustomerPoolRating" r WHERE r."customerId" = c.id)${名单.length ? ` OR c.id IN (SELECT value FROM json_each(?))` : ""})
      ORDER BY p."at" DESC, p."customerId" ASC`);
    值.push(...d.值, ...名单);
  }
  return { sql: `${段.map((s) => `SELECT id, 0 AS k FROM (${s})`).join(" UNION ALL ")} LIMIT ? OFFSET ?`, 值: [...值, 取几, 跳过] };
}

/**
 * 按排序取第 跳过 位起的 取几 位客户行（只要 id 和排序键）。属性 / 快捷筛了才带那一句。
 * 排序同 筛排：键倒序（SQLite 里 NULL 最小，倒序排在最后，同 时(null) = 负无穷）、同键按客户 id 正序
 * （行 id 都是「c:」开头，比行 id 就是比客户 id）。按入池时间排时走 CustomerPool_at_customerId_idx（迁移 137）
 */
export function 取一段SQL(筛: 客户行筛, 选: { 属性?: 公海属性 | ""; 快捷?: 快捷 | null; 排序: string; 跳过: number; 取几: number; 打码?: 评级打码 }): { sql: string; 值: unknown[] } {
  const d = 底(筛, undefined, true);
  const 加: string[] = [];
  const 值 = [...d.值];
  if (选.属性) {
    加.push(` AND ${属性SQL} = ?`);
    值.push(...属性值(筛), 选.属性);
  }
  if (选.快捷 && (快捷们 as readonly string[]).includes(选.快捷)) {
    加.push(` AND ${快捷SQL} = ?`);
    值.push(选.快捷);
  }
  const { 键: 排序基, 升 } = 拆排序(选.排序);
  if (排序基 === "rating") {
    const 打码 = 选.打码 ?? [];
    // 全打码：全部当未评，只剩入池先后，不传名单、不查评级表
    if (打码 === "全部") return { sql: `SELECT c.id AS id, 0 AS k ${d.sql}${加.join("")} ORDER BY p."at" DESC, p."customerId" ASC LIMIT ? OFFSET ?`, 值: [...值, 选.取几, 选.跳过] };
    if (走评级索引(筛, d.sql, 选)) return 按评级索引取(筛, { sql: d.sql + 加.join(""), 值 }, 升, 打码, 选.跳过, 选.取几);
    const k = 评级键SQL(升, 打码);
    return { sql: `SELECT c.id AS id, ${k.sql} AS k ${d.sql}${加.join("")} ORDER BY k DESC, p."at" DESC, c.id ASC LIMIT ? OFFSET ?`, 值: [...k.值, ...值, 选.取几, 选.跳过] };
  }
  const 键 = 键列[排序基];
  const 向 = 升 ? "ASC" : "DESC";
  // 没有的（NULL，没跟进过）不论升降都排最后：升序时 NULL 在 SQLite 里最小会排最前，先按「是不是空」垫一层
  const 序 = 排序基 === "pooled" ? `p."at" ${向}, p."customerId" ASC` : `${升 ? `(${键} IS NULL), ` : ""}${键} ${向}, c.id ASC`;
  值.push(选.取几, 选.跳过);
  // 按级筛 A / B（全公海里占少数）：从评级表出发，不然人少的那一级要把公海表扫到底；C 是大头，照旧顺公海表取够就停
  if (筛.评级 && 筛.评级 !== "C" && !筛.评级不给 && !筛.词?.length) {
    const 从评级 = d.sql.replace(`FROM "CustomerPool" p CROSS JOIN "Customer" c WHERE `, `FROM "CustomerPoolRating" r INDEXED BY "CustomerPoolRating_grade_score_idx" CROSS JOIN "CustomerPool" p CROSS JOIN "Customer" c WHERE r."grade" = ? AND p."customerId" = r."customerId" AND `);
    return { sql: `SELECT c.id AS id, ${键} AS k ${从评级}${加.join("")} ORDER BY ${序} LIMIT ? OFFSET ?`, 值: [筛.评级, ...值] };
  }
  return { sql: `SELECT c.id AS id, ${键} AS k ${d.sql}${加.join("")} ORDER BY ${序} LIMIT ? OFFSET ?`, 值 };
}

/** 别线段的人数（关键词照筛，别的筛选不带——用了字段筛选别线整段不出，调用方不会来问） */
export function 别线数SQL(筛: 客户行筛): { sql: string; 值: unknown[] } {
  const d = 底({ ...筛, 别线: 筛.别线 && { ...筛.别线, 模式: "别线" } }, undefined, true);
  return { sql: `SELECT COUNT(*) AS n ${d.sql}`, 值: d.值 };
}

/** 别线段按名字固定顺序（同名按 id）取一段：只回 id、名字、简称、编号，别的列一概不取 */
export function 取别线一段SQL(筛: 客户行筛, 跳过: number, 取几: number): { sql: string; 值: unknown[] } {
  const d = 底({ ...筛, 别线: 筛.别线 && { ...筛.别线, 模式: "别线" } }, undefined, true);
  return { sql: `SELECT c.id AS id, c."name" AS name, c."shortName" AS shortName, c."customerNo" AS customerNo ${d.sql} ORDER BY c."name" ASC, c.id ASC LIMIT ? OFFSET ?`, 值: [...d.值, 取几, 跳过] };
}

/** 库里回的时间（整数毫秒；万一是文本也认）→ 毫秒，空 = 负无穷（同 筛排 的 时） */
export function 键毫秒(v: unknown): number {
  if (v === null || v === undefined) return Number.NEGATIVE_INFINITY;
  if (typeof v === "number" || typeof v === "bigint") return Number(v);
  if (v instanceof Date) return v.getTime();
  const n = Number(v);
  return Number.isFinite(n) ? n : new Date(String(v)).getTime();
}
