/**
 * 一个名字在库里到底在哪张表。
 *
 * **「找一个人」原来只有 `search_customers` 一条路。** 客户表搜空之后模型手上一条线索都没有，
 * 只能反过来问人：「你给个更完整的姓名或公司名，我再查一次」——而那个人可能就好好地
 * 躺在渠道表里。2026-09-19 报上来的：首页问「明杰哥的电话是多少」，明杰哥是一个渠道，
 * 客户库里当然没有，于是连问两次都是「没找到」。
 *
 * 页面上下文（lib/enterprise/ai-context-page.ts）只在渠道页上盖住了这个洞——首页没有页面上下文，
 * 而首页正是这个 agent 的主场。所以修在工具层：**搜空这件事本身要带上答案。**
 *
 * 不是给模型一句「你去别处看看」的提示，而是直接把别处那几条记录连电话一起给它：
 * 一次工具调用就够，不用第二次往返，也不依赖模型愿不愿意跟进那句提示。
 *
 * 只查有人名、且人会问「他电话多少」的四张表。商机、合同不查——那不是人。
 */
import type { Prisma } from "@/generated/prisma"; import { 记不打, 记客户, 名字打码器, 说不清 } from "@/lib/enterprise/name-mask";
import { 按线找客户 } from "../enterprise/pool-line-search";
import { 教练用户where, 业务角色名们, 名册范围话 } from "./coach-people";
import { prisma } from "../prisma";
import { 负责人显示名, 无负责人占位邮箱, 非历史创建人账号 } from "@/lib/pool";
import { 包含模式, 号码片段, 号码藏着, 整号键们, 客户关键词条件, 客户号码条件, 线索关键词条件, 子表号码联系人SQL } from "@/lib/search-keyword";
import { 号键SQL } from "@/lib/phone-dedupe";
import { 按市管仅, 池内SQL, 池外SQL } from "@/lib/search-pool-sql";
import { 渠道启用 } from "@/lib/enterprise/channel-main-core";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 主联系人号码选, 客户电话 } from "@/lib/enterprise/primary-contact-phone";
import { 公海脱敏, 公海名打码, 微信脱敏器 } from "@/lib/enterprise/phone-mask";
import { 公海打码文字, 名字数字串 } from "@/lib/pool-phone-mask";
import { 别线公海只给名, 别线公海客户条件, 非别线公海客户条件 } from "@/lib/enterprise/pool-line-view";
import { 公海按线开着 } from "@/lib/enterprise/pool-by-line-switch";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 分段查 } from "@/lib/sql-chunk";

/** 一张表里的命中 */
export type 别处命中 = {
  表: string;
  条数: number;
  /** 前几条，带电话（已过脱敏器）。给模型直接作答用 */
  记录: Record<string, unknown>[];
  /** 要更多 / 要详情时该用哪个工具 */
  怎么查: string;
};

const 每表最多 = 5;
/** 开关「公海按业务线」开着时先多取再按线滤、滤完才留 每表最多 条（别线占满前 5 条会把本线的挤掉，E-494 r10）；关着取数与原来一样 */
const 开着多取 = 4;

/**
 * 问的是不是一段号码（批次 20a）：只有数字、空格、横杠、括号、+，去掉明写的 +86 / 0086 后至少 4 位数字。
 * 是就给那串数字（拿去按号键包含比），不是给 null。3 位太短，谁的号里都有
 */
export function 像号码(q: string): string | null {
  const p = 号码片段(q.trim());
  return p && p.length >= 4 ? p : null;
}

/**
 * 按号码找时，各张表里号键（去空格、横杠、括号、+，全角转半角）包含这串数字的行 id（批次 20a）。
 * 裸 SQL 只取 id，行照旧经 prisma 限定层取，可见范围不放宽；每张最多先取 200 个候选。
 * 联系人连号码子表（ContactMethod 的手机号 / WhatsApp / 座机）一起比：老 Contact.phone 只存一个号，多出来的号只在子表里
 */
const 号码命中的id = (片段: string) => 按市管仅(() => 号码命中的id本体(片段)); // 隔级才看得到的客户（市管建仅）按公海整号算：包内不得切身份
async function 号码命中的id本体(片段: string): Promise<{ 联系人: string[]; 散的: string[]; 渠道: string[] }> {
  const p = 包含模式(片段);
  const 键们 = 整号键们(片段);
  const 取 = async (sql: string, ...v: string[]) => (await prisma.$queryRawUnsafe<{ id: string }[]>(sql, ...v)).map((r) => r.id);
  const [联系人, 散的, 渠道] = await Promise.all([
    取(
      // 两路 UNION，不要写进同一个 OR：OR 会让规划器顺着 deletedAt 把联系人扫一遍（副本库约 160 ms）。
      // 电话格走 Contact_phoneKey2_idx 的 rowid 子查询；子表走 ContactMethod_kind_valueKey2_idx（子表号码联系人SQL）。
      // 公海客户名下只认整号（防片段试探打码号）；不在公海的照旧包含
      `SELECT id FROM (
        SELECT t.id AS id FROM "Contact" t WHERE t."deletedAt" IS NULL AND ${池外SQL('t."customerId"')} AND t.rowid IN (SELECT x.rowid FROM "Contact" x WHERE ${号键SQL('x."phone"')} GLOB ?)
        UNION
        ${子表号码联系人SQL("池外")}
        ${键们.length ? `UNION
        SELECT t.id AS id FROM "Contact" t WHERE t."deletedAt" IS NULL AND ${池内SQL('t."customerId"')} AND t.rowid IN (SELECT x.rowid FROM "Contact" x WHERE ${号键SQL('x."phone"')} IN (${键们.map(() => "?").join(", ")}))
        UNION
        ${子表号码联系人SQL("池内", 键们.length)}` : ""}
      ) WHERE id IS NOT NULL LIMIT 200`,
      p,
      p,
      ...键们,
      ...键们,
    ),
    取(`SELECT id FROM "UnassignedContact" WHERE ${号键SQL('"phone"')} GLOB ? LIMIT 200`, p),
    取(`SELECT id FROM "Channel" WHERE ${号键SQL('"phone"')} GLOB ? LIMIT 200`, p),
  ]);
  return { 联系人, 散的, 渠道 };
}

export type 怎么找 = {
  /** 按号码找（给的是去掉分隔符和国家码后的那串数字）；不给 = 按名字 */
  号码?: string;
  /** 名字只按开头比（模糊找时只剩一个字的姓：「王总」→「王」） */
  开头?: boolean;
  /** 只要名字整串就是这个号码的客户（按号码没找到时再比名字，T-1232）。整串相等才算，片段不认，免得逐位试出打码的号 */
  整号名?: string;
  /** 问的人（号码藏不藏按他算；不走 cookie 的入口必须传） */
  我?: string;
  /** 按客户版号码出口（T-0527）：联系人号码按所属客户走，隔级才看得到的客户一律藏；不给 = 按 号 */
  按客户?: (customerId: string | null | undefined) => <T extends string | null>(p: T) => T;
  /** 联系人对上的别线公海客户连名字也不列（公海页上用，T-0828）；不给 = 照旧只给名 */
  不列别线?: boolean;
};

/**
 * @param 名 用户问的那个词。空串直接返回空
 * @param 号 号码脱敏器（共享工作区打码）。**必须传**，否则会绕开那道闸
 * @param 法 按号码还是按名字、名字是包含还是开头（批次 20a）。不给 = 按名字包含，同原来
 */
export async function 名字在别处(名: string, 号: (p: string | null) => string | null, 法: 怎么找 = {}): Promise<别处命中[]> {
  const q = 名.trim();
  if (!q) return [];
  const 名条件 = 法.开头 ? { startsWith: q } : { contains: q };
  // 按号码找：电话字段对这个人藏着（字段权限）时一条都不比，免得从号码试出是谁（同 Y27）
  const 片段 = 法.号码 ?? null;
  if (片段 && (await 号码藏着(法.我))) return [];
  const 号中 = 片段 ? await 号码命中的id(片段) : null;
  const 线索条件 = 片段 ? await 线索关键词条件(片段, 法.我) : { OR: [{ name: 名条件 }, { contact: 名条件 }] };

  // 开关开着：已转成别线公海客户的线索不回联系人和电话（同 query_records 线索表）；关着 / 没给问的人 = null，照旧
  const 非别 = 法.我 ? await 非别线公海客户条件(法.我) : null;
  const 线索where = 非别 ? { AND: [线索条件, { OR: [{ customerId: null }, { customer: { is: 非别 } }] }] } : 线索条件;

  const 联系人倍数 = 法.我 && (await 公海按线开着()) ? 开着多取 : 1;
  const 联系人where = 号中 ? { id: { in: 号中.联系人 } } : { name: 名条件 };
  const 取联系人 = (where: Prisma.ContactWhereInput, take: number) => prisma.contact.findMany({
    where,
    take,
    select: { name: true, phone: true, position: true, wechat: true, customerId: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } },
  });
  // 限线的人：本线、别线分两句取。别线公海客户的联系人只在按号码（整号）找时带出客户名，按联系人姓名当没找到（T-1153）
  const 别条件 = 非别 && 号中 ? await 别线公海客户条件(法.我!) : null;
  const 联系人们 = 非别
    ? Promise.all([取联系人({ AND: [联系人where, { customer: { is: 非别 } }] }, 每表最多), 别条件 ? 取联系人({ AND: [联系人where, { customer: { is: 别条件 } }] }, 每表最多 * 联系人倍数) : []]).then((两批) => 两批.flat())
    : 取联系人(联系人where, 每表最多 * 联系人倍数);
  const [渠道, 联系人, 散的, 线索, 成员] = await Promise.all([
    prisma.channel.findMany({
      where: 号中 ? { id: { in: 号中.渠道 } } : { name: 名条件 },
      take: 每表最多,
      select: { id: true, name: true, phone: true, active: true, remark: true, main: { select: { active: true } }, channelOwner: { select: { name: true } } },
    }),
    联系人们,
    // 从客户上移出、人留着的那些（未归属）。不查的话 AI 会说「库里没有这个人」，其实人在联系人页里
    prisma.unassignedContact.findMany({
      where: 号中 ? { id: { in: 号中.散的 } } : { name: 名条件 },
      take: 每表最多,
      select: { name: true, phone: true, position: true, wechat: true, fromCustomerId: true, fromCustomerName: true },
    }),
    prisma.lead.findMany({
      // 线索有两个人名字段：线索本身的名称（多半是公司）和它的联系人；按号码时比电话（号键）
      where: 线索where,
      take: 每表最多,
      select: { name: true, contact: true, phone: true, status: true, ownerId: true, customerId: true },
    }),
    // 同事只按名字找：成员不给电话，按号码找到同事等于把私人号码对上了人
    片段
      ? Promise.resolve([] as { id: string; name: string; title: string | null; role: string; active: boolean }[])
      : prisma.user.findMany({
          where: { name: 名条件, email: { not: 无负责人占位邮箱 }, ...非历史创建人账号, ...(法.我 ? await 教练用户where(法.我) : {}) }, // 设了名单的教练只找得到名单里的同事（T-0528）
          take: 每表最多,
          select: { id: true, name: true, title: true, role: true, active: true },
        }),
  ]);

  const out: 别处命中[] = [];
  // 开关「公海按业务线」开着：别线公海客户的联系人不回人名、职位、号码，只回客户名（P-公海-21）；关着 / 没给问的人 = 空集，照旧
  const 别线 = 法.我 ? await 别线公海只给名(法.我, 联系人.map((c) => c.customerId)) : new Set<string>();
  const 别线客户行 = [...new Map(联系人.filter((c) => 别线.has(c.customerId) && c.customer).map((c) => [c.customerId, c.customer!])).entries()]
    .map(([id, c]) => ({ id, 姓名: 公海名打码(客户显名(c), true), 归属: "公海" }))
    .slice(0, 每表最多);
  if (别线客户行.length && !法.不列别线) out.push({ 表: "客户", 条数: 别线客户行.length, 记录: 别线客户行, 怎么查: `get_customer（id=…）；别线公海客户只给客户名` });
  // 名字在造行时就按各行的客户（渠道按渠道）打好：搜空时 summary 直接拼这些行（T-1099）。认不出是谁的从严打
  const 打 = await 名字打码器(法.我);
  if (渠道.length)
    out.push({
      表: "渠道",
      条数: 渠道.length,
      // 备注里的号不因渠道是自己的就放开
      记录: 渠道.map((c) => 记客户({ 名称: 打.名(c.name, c.id), 电话: 号(c.phone), 渠道负责人: c.channelOwner?.name ?? "未指定", 状态: 渠道启用(c) ? "在用" : "已停用", 备注: 打.名(c.remark ?? null) }, c.id)),
      怎么查: `list_channels（keyword="${q}"）`,
    });
  const 联系人可给 = 联系人.filter((c) => !别线.has(c.customerId)).slice(0, 每表最多);
  const 微 = await 微信脱敏器(法.我);
  if (联系人可给.length || 散的.length)
    out.push({
      表: "联系人",
      条数: 联系人可给.length + 散的.length,
      记录: [
        // 带上所属客户的 id：人问的多半是「这个人是哪家的、谁在跟」，拿它直接 get_customer（批次 20a 跨联系人查）
        ...联系人可给.map((c) => ({ 姓名: 打.名(c.name, c.customerId), 电话: 公海脱敏(法.按客户?.(c.customerId) ?? 号, !!c.customer?.pool)(c.phone), 职位: c.position ?? null, 微信: !!c.customer?.pool && c.wechat ? 公海打码文字(微(c.customerId)(c.wechat)) : 微(c.customerId)(c.wechat) ?? null, 属于: c.customer ? 打.名(公海名打码(客户显名(c.customer), !!c.customer.pool), c.customerId) : null, 客户id: c.customerId })),
        ...散的.map((c) => {
          const 客 = c.fromCustomerId ?? 说不清;
          return 记客户({
            姓名: 打.名(c.name, 客), 电话: 号(c.phone), 职位: c.position ?? null, 微信: 微(null)(c.wechat) ?? null,
            属于: c.fromCustomerName ? `未归属（原来在${打.名(c.fromCustomerName, 客)}下面）` : "未归属",
          }, 客);
        }),
      ],
      怎么查: `属于哪位客户、谁在跟：用 客户id 调 get_customer；更多联系人用 query_records（表=联系人）`,
    });
  if (线索.length)
    out.push({
      表: "线索",
      条数: 线索.length,
      记录: 线索.map((l) => {
        // 自己的线索给全（纯教练照打）；挂了客户的按那位客户认
        const 行 = (客: string | null) => ({ 线索: 客 ? 打.名(l.name, 客) : l.name, 联系人: 客 ? 打.名(l.contact, 客) : l.contact, 电话: 号(l.phone), 状态: l.status, ...(l.customerId ? { 客户id: l.customerId } : {}) });
        if (!打.全藏 && 法.我 && !l.customerId && l.ownerId === 法.我) return 记不打(行(null));
        const 客 = l.customerId ?? 说不清;
        return 记客户(行(客), 客);
      }),
      怎么查: `list_leads（keyword="${q}"）`,
    });
  const 成员org = 成员.length ? await 权限组织() : null; // 不是企业版 = null
  const 范围话 = 法.我 && 成员org ? 名册范围话(成员org, 法.我) : null;
  if (成员.length)
    out.push({
      表: "团队成员",
      条数: 成员.length,
      ...(范围话 ? { 范围: 范围话 } : {}),
      // 成员不给电话：那是同事的私人号码，不是客户资料
      记录: 成员.map((u) => 记不打({ 姓名: u.name, 职务: u.title ?? null, ...(成员org ? { 业务角色: 业务角色名们(成员org, u.id) } : { 角色: u.role }), 状态: u.active ? "在职" : "已停用" })), // 同事姓名不打
      怎么查: `list_users（keyword="${q}"）`,
    });
  return out;
}

/**
 * 按名字把**这个库里所有长着人名的表**找一遍：客户、渠道、联系人、线索、团队成员。
 *
 * 这是 `find_person` 工具的身子。为什么非要有这么一个工具：
 * `search_customers` 是「找**客户**」，不是「找人」。而人问「明杰哥的电话是多少」时，
 * 他不知道也不关心明杰哥在这套系统里被登记成了客户、渠道还是联系人——
 * 那是我们的表结构，不是他的问题。
 *
 * 没有这个工具的时候，模型每次都在十一个工具里挑一个最像的：这一次挑了
 * `search_customers`，下一次挑了 `list_users`（还把「李老师」截成「李」去搜团队成员）。
 * 挑错不报错，只是答「没找到」，而那个人好好地躺在另一张表里。
 */
/** 叫：存储值 → 这家的叫法（外贸「已签约」显示成「已下单」，2026-10-06 G.3 实测模型照抄了原值） */
/** 我：问的人。给了就每位客户标归属（我负责的 / 同事或下属负责的 / 公海，P-看-03） */
export async function 找人(名: string, 号: (p: string | null) => string | null, 叫: (v: string) => string = (v) => v, 我?: string, 按客户?: 怎么找["按客户"]): Promise<别处命中[]> {
  return (await 找人详(名, 号, 叫, 我, 按客户)).命中;
}

export type 找人结果 = {
  命中: 别处命中[];
  /** 按号码找的（去掉分隔符和国家码之后那串数字） */
  号码?: string;
  /** 原样没找到、按这个变体模糊找到的（「王总」→「王」，「某某有限公司」→「某某」） */
  模糊?: { 用的词: string; 开头: boolean };
  /** 问的是号码，但这个人的电话字段是藏着的：没按号码比 */
  号码藏着?: true;
};

/**
 * 一个名字的几种「退一步」的写法（批次 20a：find_person 120 次里 77 次零结果）。原样找不到才按顺序试，命中一种就停：
 *   - 去掉空格和间隔号（「张 三」「Li·Na」）
 *   - 去掉公司后缀（有限公司、集团、Co., Ltd. …）
 *   - 去掉称呼（王总、李老师、陈经理、小李、老王）：剩一个字的姓时只按开头比，免得名字里带这个字的全出来
 * 只是缩小写法，不改字、不猜同音字
 */
export function 名字变体(q: string): { 词: string; 开头: boolean }[] {
  const 出: { 词: string; 开头: boolean }[] = [];
  const 加 = (词: string, 开头 = false) => {
    const w = 词.trim();
    if (w && w !== q && !出.some((x) => x.词 === w)) 出.push({ 词: w, 开头 });
  };
  const 紧 = q.replace(/[\s　·・•]+/g, "");
  加(紧);
  const 去后缀 = 紧
    .replace(/(集团)?(股份)?有限(责任)?公司$|集团$|公司$|工作室$|商行$|厂$/, "")
    .replace(/[,.，]?(co\.?,?ltd\.?|ltd\.?|limited|inc\.?|llc|corp\.?|corporation|company|gmbh)$/i, "");
  if ([...去后缀].length >= 2) 加(去后缀);
  const 去称呼 = 紧
    .replace(/^(小|老|阿)(?=[\u4e00-\u9fff]{1,2}$)/, "")
    .replace(/(总经理|总监|老总|老板|老师|经理|先生|女士|小姐|主任|董事长|姐姐|哥哥|师傅|博士|医生|律师|同学|总|董|哥|姐|姨|叔|工)$/, "");
  if (去称呼 && 去称呼 !== 紧) 加(去称呼, [...去称呼].length === 1);
  return 出;
}

/** 客户这一张：名字 / 公司 / 简称 / 编号，像号码的连电话、联系人号码子表（含座机）一起按号键比。电话藏着的不比号码。「手机号」筛选不含座机，这里要含 */
async function 找客户(词: string, 法: 怎么找) {
  const where = 法.号码
    ? await 客户号码条件(法.号码, 法.我, true)
    : 法.开头
      ? { name: { startsWith: 词 } }
      : await 客户关键词条件(词, true, 法.我);
  if (!where) return [];
  const 取 = (w: Prisma.CustomerWhereInput, take: number, orderBy: Prisma.CustomerOrderByWithRelationInput) => prisma.customer.findMany({
    where: w,
    take,
    orderBy,
    // 企业版客户没有电话（E-260）：电话取主联系人的第一个号（客户电话），别的版本照旧客户电话那格
    select: { ...显名列, phone: true, contacts: 主联系人号码选, school: true, grade: true, followStatus: true, salesOwnerId: true, pool: { select: { customerId: true } }, salesOwner: { select: { name: true } } },
  });
  // 本线、别线分两句取，别线同名（同号）再多也挤不掉本线的（T-1153）。按名字找时别线公海客户只认名字，学校等命中不带出；
  // 按号码、按开头找的命中范围不变
  const 线 = 法.我 ? await 按线找客户(法.我, 词, 法.我, { 联系人名: true }) : null;
  if (线) {
    const 取别线 = async () => 法.号码 || 法.开头 ? 取({ AND: [where, 线.别条件] }, 每表最多, { name: "asc" }) : 分段查(await 线.别线({}, 每表最多), (段) => 取({ id: { in: 段 } }, 每表最多, { name: "asc" }));
    return [...(await 取({ AND: [where, 线.非别] }, 每表最多, { lastFollowAt: "desc" })), ...(await 取别线())];
  }
  return 取(where, 每表最多 * (法.我 && (await 公海按线开着()) ? 开着多取 : 1), { lastFollowAt: "desc" });
}

async function 一轮(词: string, 号: (p: string | null) => string | null, 叫: (v: string) => string, 法: 怎么找): Promise<别处命中[]> {
  const [客户查, 其余] = await Promise.all([找客户(词, 法), 法.整号名 ? [] : 名字在别处(词, 号, 法)]);
  const 客户全 = 法.整号名 ? 客户查.filter((c) => 名字数字串(客户显名(c)) === 法.整号名) : 客户查;
  const 我 = 法.我;
  const out: 别处命中[] = [];
  const 别线 = 我 ? await 别线公海只给名(我, 客户全.filter((c) => c.pool).map((c) => c.id)) : new Set<string>();
  // 开关开着时 找客户 多取了：可见的留 每表最多 条、别线只给名的另留 每表最多 条（不让别线占满前 5 条挤掉本线）；关着 别线 为空、取数本来就 ≤ 每表最多，原样不动
  let 可见数 = 0, 别数 = 0;
  const 客户 = 客户全.filter((c) => (别线.has(c.id) ? ++别数 : ++可见数) <= 每表最多);
  // 联系人命中的别线客户那一条（名字在别处 给的「客户」条）并进客户这一条，同一位不重复
  const 联系人带出 = 其余.find((h) => h.表 === "客户");
  const 其余们 = 其余.filter((h) => h !== 联系人带出);
  const 已有 = new Set(客户.map((c) => c.id));
  const 带出记录 = (联系人带出?.记录 ?? []).filter((r) => !已有.has(String(r.id)));
  if (客户.length || 带出记录.length)
    out.push({
      表: "客户",
      条数: 客户.length + 带出记录.length,
      记录: [...客户.map((c) => 别线.has(c.id) ? { id: c.id, 姓名: 公海名打码(客户显名(c), true), 归属: "公海" } : ({ id: c.id, 姓名: 公海名打码(客户显名(c), !!c.pool), [有规矩("麦麦") ? "主联系人电话" : "电话"]: 公海脱敏(法.按客户?.(c.id) ?? 号, !!c.pool)(客户电话(c)), 学校或公司: c.school, 年级或职位: c.grade, 跟进状态: 叫(c.followStatus),
        // 公海里的只写「公海」，不露原负责人（公海页签同样不列）
        负责人: c.pool ? "公海" : 负责人显示名(c.salesOwner.name),
        ...(我 ? { 归属: c.pool ? "公海" : c.salesOwnerId === 我 ? "我负责的" : "同事或下属负责的" } : {}) })), ...带出记录],
      怎么查: `get_customer（id=…）读这一位的完整档案和跟进时间线`,
    });
  return [...out, ...其余们];
}

/**
 * find_person 的身子（批次 20a 起）：
 *   - 给的是号码（「138 1234 5678」「+86-138…」「5678」）：客户电话、联系人电话、联系人号码子表、未归属联系人、线索、渠道一起按号键包含比，
 *     可以只给一段；电话字段藏着的人不按号码比（标 号码藏着）
 *   - 给的是名字：原样包含比；一条都没有再按 名字变体 退一步（标 模糊）
 * 都走限定层，看不到的照样看不到
 */
export async function 找人详(名: string, 号: (p: string | null) => string | null, 叫: (v: string) => string = (v) => v, 我?: string, 按客户?: 怎么找["按客户"]): Promise<找人结果> {
  const q = 名.trim();
  if (!q) return { 命中: [] };
  const 号码 = 像号码(q);
  if (号码) {
    if (await 号码藏着(我)) return { 命中: [], 号码, 号码藏着: true };
    let 命中 = await 一轮(q, 号, 叫, { 号码, 我, 按客户 });
    // 名字本身是一串号码的客户：号码栏对不上时比一次名字。看不到的照样查不到，名字照旧打码
    const 整号名 = 名字数字串(q);
    for (const 词 of !命中.length && 整号名 ? new Set([q, 整号名]) : []) if ((命中 = await 一轮(词, 号, 叫, { 我, 按客户, 整号名 })).length) break;
    return { 命中, 号码 };
  }
  const 原样 = await 一轮(q, 号, 叫, { 我, 按客户 });
  if (原样.length) return { 命中: 原样 };
  for (const v of 名字变体(q)) {
    const 命中 = await 一轮(v.词, 号, 叫, { 我, 按客户, 开头: v.开头 });
    if (命中.length) return { 命中, 模糊: { 用的词: v.词, 开头: v.开头 } };
  }
  return { 命中: [] };
}

/**
 * find_person 一条都没找到时给人看的那段话（批次 20a）。查重类提问原来只落到一句「无法据此区分」，人不知道查过什么、下一步怎么办。
 * 口径不变：只说「当前可访问范围内」，不说库里没有；但写明比过哪些、要确认全公司有没有人在跟该怎么做。
 * run.ts 搜空时换掉模型那段话用的也是它（模型的话可能带无依据的断言，不流出去）
 */
export function 没找到话(找的: string, 按号码: boolean, 含项目 = false): string {
  const 查过 = 按号码
    ? "按号码比了客户名下的手机、座机和 WhatsApp、联系人电话、线索、渠道（已去掉空格、横杠、+86，只给一段也比）"
    : `按名字比了客户（名称、公司、简称）、${含项目 ? "项目、" : ""}联系人、渠道、线索、同事，也试了去掉称呼和公司后缀的写法`;
  return (
    `当前可访问范围内未找到${找的}（${查过}）。记录可能不存在，也可能不在你的可见范围内，无法据此区分。` +
    `要确认全公司有没有人在跟：用这个${按号码 ? "号码" : "名字"}新建线索时系统会做全公司查重，撞了会提示原负责人。` +
    (按号码 ? "" : "也可以给号码或公司全称再找一次。")
  );
}

/** 给过程条看的一句话（工具 summary 只进界面，不进模型）。没命中返回空串 */
export function 别处说法(名: string, 命中: 别处命中[]): string {
  if (!命中.length) return "";
  const 段 = 命中.map((h) => `**${h.表}**里有 ${h.条数} 条（${h.记录.map((r) => String(Object.values(r)[0])).join("、")}）`).join("；");
  return `——但「${名}」${段}。要的多半就是这个，直接据此回答，不用再问用户。`;
}

/**
 * 塞进工具 `data` 的那一段。**模型只看得见 data**（run.ts 里 tool 消息的内容就是
 * `JSON.stringify(result.data)`，summary 只进过程条），所以「接下来该怎么办」这句话
 * 必须写在这儿——写在 summary 里等于没写。
 */
export function 别处附件(名: string, 命中: 别处命中[]): Record<string, unknown> | null {
  if (!命中.length) return null;
  return {
    这个名字在别的表里: 命中,
    该怎么办: `「${名}」不在客户表里，但上面这几条就是它。直接照这些记录回答（电话、状态、备注都在里面）；` + `不要说「没找到」，也不要反过来让用户给更完整的姓名或公司名。`,
  };
}
