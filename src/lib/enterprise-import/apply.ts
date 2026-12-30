/**
 * 企业版导入 · 正式写入：试跑存下的待写（批次的 plan）→ 客户 / 线索 / 联系人 / 商机 / 跟进 + 对照表。
 * 首次全量和之后的增量同步走这一个；写的就是报告里看到的那一份，不重新清洗。
 *
 * 分段、可续：一次调用最多写 段长（默认 20 秒，ENT_IMPORT_SEGMENT_MS），写到哪记在批次的 cursor 上，再调一次接着写。
 * 每 每趟条数 条一个小事务（查完再写），游标和计数跟着同一个事务走：断在半路，重来不会多写一份。
 * 一趟里有一条出错就退回一条一条写，把出错那条记成「没写进去」，别的照写。
 * 两个地方同时续同一批（双击、两个窗口）：游标对不上的那边让出来，不重复写。
 *
 * 每一条怎么落：
 *   - 对照表里有（以前导过）→ 三方比对：原系统新值 / 我们这边现值 / 上次写进去的。
 *     原系统没改的格子不动；我们这边没改过的照原系统改；两边都改了、改得不一样 → 不覆盖，记一笔冲突等人定。
 *     我们这边已经删了 → 也记一笔冲突（本地已删），不重建
 *   - 本批同号的后一条（并入）→ 不另建，只记一条对照指向前一条写出来的那位
 *   - 没导过、我们这边有同号客户（试跑时没有、写之前才冒出来的）→ 这一条不导，不连上、不补空（M-导入-24 / 29，归档和普通导入一样）
 *   - 否则新建；赢单 / 输单带上结单日期（看板按它算月份），跟进写完给客户补「最近跟进」
 * 负责人对不上在职的业务员（离职、被改成管理员）：退回上次的负责人 → 默认负责人 → 都没有就不落到任何真人（11-02，见 落值）：
 * 已有的记录负责人不动；新建的客户挂占位账号「（无负责人）」进客户公海，项目没负责人进项目公海，跟进和老商机挂占位账号，线索空着
 *
 * P8（10-29）：客户简称 / 地址四格 / 分配方式、联系人性别 / 生日 / 爱好 / 地址照三方比对，但只在表里给了才比（空的不算冲突）；
 * 来源对上的渠道只补空、归属没定的才挂，不记冲突；客户 / 联系人的号同时记进 ContactMethod 子表（照 P5 记号码）
 *
 * 企业版客户没有电话（E-260，11-24 客户「客户没有电话这一说法」）：客户主表电话存空串，原系统交来的客户电话落到主联系人（见 号码待补）。
 * 对照表里照旧记原系统的客户电话（三方比对靠它认原系统改没改号）；导入记录里客户那一行记库里真写的（电话空），撤回比对才对得上
 */
import { 客户跨线问题 } from "@/lib/enterprise/owner-same-line"; import { 留真号 } from "./mask-cells";
import { 导入新建别线问题 } from "@/lib/enterprise/owner-same-line-new";
import { 客户分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { recordAudit, type Actor } from "../audit";
import { 查完再写 } from "../check-then-write";
import { 写外贸档案 } from "../customer-extra-db";
import { 同号条件, 分机留存起 } from "../phone-dedupe";
import { 看全部 } from "../team-scope";
import { 记号码, 号码库类型, 全公司查号, 跨类键, type 验好的号 } from "../enterprise/contact-dedupe";
import { 导入号落主联系人, 不是同步来的 } from "../enterprise/primary-contact-number";
import { 客户名拆人名 } from "../enterprise/contact-name-from-customer";
import { 验号码 } from "../enterprise/contact-format";
import { 客户附加列, 客户新列, 联系人新列 } from "./clean";
import { 外贸缺号话 } from "./wa-phone";
import { 号占用, 号被占没加话, 号删过话, 写过的号键, 记另号, 被占, 占上, 拦联系人号, 拦客户号, type 占用表 } from "./wa-taken"; import { 联系人留下了 } from "./revert-contact";
import { 客户类型未定 } from "./mapping";
import { 成交钱键 as 项目成交钱列 } from "../project/profile-rules";
import { 来源名, type 来源, type 实体, type 映射, type 待写 } from "./types";
import { 读项目, 建项目, 改项目, 导入不换项目客户话, 导入跟进随项目话, 订单金额锁住, 跳过位置格, 是项目, 无主入池理由, 无主项目进公海 } from "./project-target"; import { 并判死 } from "./verdict-skip";
import { 规, 写不进, type 值表, type 标量 } from "./values";
import { 要挂项目的类型 } from "@/lib/project/follow-needs-project-text";
import { 无负责人占位邮箱, 是历史创建人账号 } from "../pool";
import { 无负责人占位Id } from "../no-owner-db";
import { 同号标题, 同号只记备注 } from "../enterprise/same-number-collab";
import { 公海无负责人 } from "../project/pool-owner";
import { 线索建项目 } from "../project/from-lead";
import { 沟通没对上项目话, 沟通客户在公海话 } from "./left-text";
import { 记出公海待补, 回公海收回培育, 补待补的, 导入沟通挂潜客培育, 沟通补建数, 沟通项目跟着客户, 客户在公海 } from "./nurture-rows";
import { 带走并记下在事务里, 还带过来的活, 还项目, type 带走的 } from "../carry-over-db";
import { 记换负责人, 记客户放回人, 删被撤的换负责人记录, 公海前负责人 } from "../owner-log-db";
import { 还待分配状态 } from "../enterprise/market-transfer";
import { 收集后重算, 项目变了 } from "../enterprise/assign-write";
import { 不接收的负责人们, 导入落暂停话, type 导入不接收种 } from "../enterprise/receive-pause";
import { 归一分配落库 } from "../enterprise/assign-five-db";
import { 读锁定名表, 锁定类, type 锁定名表 } from "../enterprise/assign-derive";
import { 撤回项目公海 } from "../enterprise/pool-undo";
import { 系统 } from "../project/timeout";
import { 导入分配方式 } from "../project/proj-fields";
import { 企业版只用项目 } from "../enterprise/project-only";
import { 有规矩 } from "@/lib/house-rules";
import { 导入订单金额已锁话 } from "../project/settle-words"; import { 记当时负责人 } from "./channel-owner";
import { 导入移交没了结话 } from "../enterprise/transfer-recheck";
import { 跳过合同格 } from "./contract-cell-skip";
import { 导入分配方式已锁话 } from "../enterprise/assign-lock";
import { 负责人被异议拦, 换负责人碰上移交 } from "./owner-blocks";
import { 对照被项目合并改指, 对照已随合并话 } from "../enterprise/project-merge-guard";
import { 是项目线 } from "../enterprise/assign-line";
import { 公海客户要先领取, 公海客户先领取说 } from "../enterprise/pool-customer-guard";
import { 负责人口径 } from "../owners";
import { 客户状态自动, 项目变了重算 } from "../enterprise/cust-status-auto-db";
import { 企业版字典, 本套名 } from "../project/stage-dict";
import { 记首次有效 } from "../enterprise/tri-state-db";
import { 带客户编号 } from "@/lib/customer-no"; import { hasVisibleText } from "../form-validation";
import { 换人带走键, 读换人带走, type 换人带走 } from "./carry-mark";
import { 金额没写标记, 是金额没写标记, 金额没写指纹 } from "./amount-mark";
import { 落主渠道来源 } from "./main-channel-source"; import { 导入业务拒绝, 核对表批次话 } from "./refuse";
import { 清历史隐藏标记 } from "@/lib/enterprise/history-hide";
import { 记主客户挂靠 } from "@/lib/enterprise/contact-main-link";

type Tx = Prisma.TransactionClient;
type 结果 = "新建" | "更新" | "跳过" | "冲突";

/** 每类拿来比对、记进对照表的格子（落库的列名；客户的外贸几格、商机的结单日期在附表里） */
export const 比对字段: Record<实体, readonly string[]> = {
  customer: ["name", "phone", "salesOwnerId", "followStatus", "custStatus", "customerType", "remark", ...客户附加列, ...客户新列, "channelId"],
  lead: ["name", "contact", "phone", "email", "industry", "source", "status", "ownerId", "remark"],
  contact: ["name", "position", "phone", "email", "wechat", "isPrimary", "remark", "customerId", ...联系人新列],
  opportunity: ["name", "amount", "stage", "status", "probability", "expectedDealAt", "closedAt", "ownerId", "remark", "customerId", ...项目成交钱列],
  followup: ["type", "title", "content", "status", "occurredAt", "ownerId", "customerId", "opportunityId", "projectId"],
};
const 负责人列: Record<实体, string> = { customer: "salesOwnerId", lead: "ownerId", contact: "", opportunity: "ownerId", followup: "ownerId" };
/**
 * 企业版的新几格和渠道（P8）、项目的成交需求 / 合同金额 / 定金金额（迁移 097）：原系统认得出才带这一格（清洗时逐格留空），没带 = 这次不碰，不算原系统清空了、也不算冲突。
 * 渠道只补空：我们这边已经挂了渠道 / 定了归属的不动、不记冲突（归属固化）
 */
const 只补的格 = new Set<string>([...客户新列, ...联系人新列, "channelId", ...项目成交钱列]);

const 段长 = () => Number(process.env.ENT_IMPORT_SEGMENT_MS) || 20_000;
const 每趟条数 = 25;
/** note 里最多留多少条「没写进去」的明细 */
export const 失败上限 = 200;

export type 失败明细 = { 实体: 实体; 外部ID: string; 行号?: number; 出处?: string; 原因: string; 锁位数?: number; 锁编号们?: string[]; /** 明细记满后判死的合并条：这一批的总数 */ 判死数?: number };
/** 锁定客户的分配方式没改（导入分配方式已锁话）合并成的那一条：位数 + 前几个编号，不占 失败上限 的名额（一批里锁定的客户可能成百上千位） */
const 锁条编号数 = 10;
const 是锁合并条 = (x: 失败明细) => x.锁位数 !== undefined;
/** 明细满了没有（合并条不算）：别的原因记到 失败上限 条为止 */
const 明细满了 = (们: 失败明细[]) => 们.filter((x) => !是锁合并条(x)).length >= 失败上限;
export type 补建数 = { 项目: number; 沟通: number };
export type 写入结果 = {
  补建?: 补建数; // 对不上项目的沟通：建了几个培育项目、挂了几条（T-0668）；没有不带
  状态: string;
  完了: boolean;
  总数: number;
  写到: number;
  新建: number;
  更新: number;
  跳过: number;
  冲突: number;
  失败: number;
};

/** 别的地方正在写这一批：游标被挪过了 */
class 让位 extends Error {}

export type 现场 = {
  /** 1215A-06：这一段写之前读到的「此刻不接收的负责人」；新建行落到他们名下 = 这一行写不进（记进失败明细），以写的这一刻为准 */
  不接收?: ReadonlyMap<string, 导入不接收种>;
  /** 这一段里客户的号（电话列、WhatsApp 列多认出的），写之前在事务里查到被谁占着（wa-taken.ts，一段一次） */
  号占用?: 占用表;
  /** 正在写的这一行刚占上的号：整行写成了才并进 号占用（预演里写不进的行会单独退掉） */
  刚占?: { 号: string; id: string }[];
  批次Id: string;
  源: 来源;
  m: 映射;
  /** 能当负责人的人（企业版按业务角色，同试跑报告的候选，lib/owners 负责人口径） */
  可任: Set<string>;
  /** 导入的人：无主项目的创建人、节点日志和进公海留痕记他（项目负责人是空的） */
  操作人: string;
  分机起: Date | null;
  现在: string;
  /** 企业版只用项目：商机行建成项目、跟进挂项目（映射.项目） */
  项目?: boolean;
  /** 企业版新建的客户、项目落哪条业务线（映射.业务线；同步用的老映射没选过 = 暂不分配）。非企业版 = undefined，不写 */
  业务线?: string;
  /** 企业版项目模式：无主客户换上负责人出公海时，名下零项目的补一个潜客培育项目（M-公海-14，见 改）。事务外读好 */
  补培育?: boolean;
};

const J = (v: unknown) => JSON.stringify(v);
function 解<T>(s: string | null | undefined, 缺: T): T {
  if (!s) return 缺;
  try {
    return JSON.parse(s) as T;
  } catch {
    return 缺;
  }
}

const 同 = (a: 标量, b: 标量) => a === b;
const 空 = (v: unknown) => 规(v) === null;
const 日 = (v: 标量): Date | null => (v ? new Date(String(v)) : null);
const 串 = (v: 标量): string | null => (v === null ? null : String(v));

function 计数(): Record<结果, number> {
  return { 新建: 0, 更新: 0, 跳过: 0, 冲突: 0 };
}

/* ───────────────────────── 读现值 / 写 ───────────────────────── */

/** 我们这边这条记录现在的样子（比对字段那几格）；删了 = null */
export async function 读现值(tx: Tx, e: 实体, id: string): Promise<值表 | null> {
  if (e === "customer") {
    const c = await tx.customer.findUnique({
      where: { id },
      select: {
        name: true,
        phone: true,
        salesOwnerId: true,
        followStatus: true,
        custStatus: true,
        customerType: true,
        remark: true,
        extra: true,
        shortName: true,
        addrCountry: true,
        addrProvince: true,
        addrCity: true,
        addrDistrict: true,
        assignWay: true,
        archiveTier: true,
        channelId: true,
      },
    });
    if (!c) return null;
    const { extra, ...主 } = c;
    return 规整({ ...主, ...Object.fromEntries(客户附加列.map((k) => [k, extra?.[k] ?? null])) });
  }
  if (e === "lead") {
    const l = await tx.lead.findUnique({
      where: { id },
      select: { name: true, contact: true, phone: true, email: true, industry: true, source: true, status: true, ownerId: true, remark: true },
    });
    return l ? 规整(l) : null;
  }
  if (e === "contact") {
    const c = await tx.contact.findUnique({
      where: { id },
      select: {
        name: true,
        position: true,
        phone: true,
        email: true,
        wechat: true,
        isPrimary: true,
        remark: true,
        customerId: true,
        gender: true,
        birthday: true,
        hobby: true,
        address: true,
      },
    });
    return c ? 规整(c) : null;
  }
  if (e === "opportunity") {
    const o = await tx.opportunity.findUnique({
      where: { id },
      select: {
        name: true,
        amount: true,
        stage: true,
        status: true,
        probability: true,
        expectedDealAt: true,
        ownerId: true,
        remark: true,
        customerId: true,
        closed: { select: { closedAt: true } },
      },
    });
    if (!o) return 读项目(tx, id);
    const { closed, ...主 } = o;
    return 规整({ ...主, closedAt: o.status === "OPEN" ? null : (closed?.closedAt ?? null) });
  }
  const f = await tx.followUp.findUnique({
    where: { id },
    select: {
      type: true,
      title: true,
      content: true,
      status: true,
      occurredAt: true,
      ownerId: true,
      customerId: true,
      opportunityId: true,
      projectNode: { select: { projectId: true } },
    },
  });
  if (!f) return null;
  const { projectNode, ...主 } = f;
  return 规整({ ...主, projectId: projectNode?.projectId ?? null });
}

function 规整(o: Record<string, unknown>): 值表 {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, 规(v)]));
}

function 拣(v: 值表, 键: readonly string[]): 值表 {
  return Object.fromEntries(键.filter((k) => k in v).map((k) => [k, v[k]]));
}

/* ───────────────────────── 渠道 / 号码子表（P8） ───────────────────────── */

/** 这位客户的归属还没定：渠道、业绩归属、推荐人都空着，才能照原系统的来源挂上渠道 */
async function 可挂渠道(tx: Tx, id: string): Promise<boolean> {
  const c = await tx.customer.findUnique({
    where: { id },
    select: { channelId: true, attributionChannelId: true, attributionCustomerId: true, referrerCustomerId: true },
  });
  return !!c && !c.channelId && !c.attributionChannelId && !c.attributionCustomerId && !c.referrerCustomerId;
}

/**
 * 挂渠道 = 渠道直接推荐（同建档向导选渠道）：渠道、业绩归属渠道都是它，渠道负责人跟着渠道走。
 * null = 三格一起清掉（撤回补上的渠道）
 */
async function 渠道格(tx: Tx, cid: string | null) {
  if (!cid) return { channelId: null, attributionChannelId: null, channelOwnerId: null };
  const ch = await tx.channel.findUnique({ where: { id: cid }, select: { channelOwnerId: true } });
  if (!ch) throw new 写不进("要挂的渠道不在了");
  return { channelId: cid, attributionChannelId: cid, channelOwnerId: ch.channelOwnerId };
}

type 号格 = "手机号" | "邮箱" | "微信";
/** 联系人主表上的号 → 子表里的类型 */
const 联系人号格: readonly (readonly ["phone" | "email" | "wechat", 号格])[] = [
  ["phone", "手机号"],
  ["email", "邮箱"],
  ["wechat", "微信"],
];

/** 一格号码验成子表那一行；空的、验不过的（座机、格式不对）不进子表，主表照存原样 */
function 验成(类型: 号格, 原: unknown): 验好的号 | null {
  if (原 === null || 原 === undefined || 原 === "") return null;
  const r = 验号码(类型, String(原));
  return r.ok && r.键 ? { 类型: r.类型, 值: r.值, 键: r.键 } : null;
}

/** 客户的号记进子表（建档 / 建回时）：同 P5 建档，挂在客户本人上（contactId 空） */
export async function 记客户号(tx: Tx, customerId: string, phone: unknown): Promise<void> {
  const 号 = 验成("手机号", phone);
  if (号) await 记号码(tx, { 刚建的: customerId }, null, 号);
}

/** 联系人的电话 / 邮箱 / 微信记进子表、挂上这位联系人（同号已有一行就挂上它，不另加） */
export async function 记联系人号(tx: Tx, customerId: string, contactId: string, v: Record<string, unknown>): Promise<void> {
  for (const [列, 类型] of 联系人号格) {
    const 号 = 验成(类型, v[列]);
    // 导入、撤回都是调用方明说不限范围的（看全部）
    if (号) await 看全部(() => 记号码(tx, { 已有: customerId }, contactId, 号));
  }
}

/** 客户本人的号（主表 phone，导入只认手机号）：这一行是不是它 */
async function 是本人号(tx: Tx, customerId: string, kind: string, 键: string): Promise<boolean> {
  if (kind !== 号码库类型.手机号) return false;
  const c = await tx.customer.findUnique({ where: { id: customerId }, select: { phone: true } });
  return !!c && 验成("手机号", c.phone)?.键 === 键;
}

/** 联系人名下这一类的旧号摘掉：和客户本人号是同一行的只摘掉联系人，别的整行删 */
async function 摘号(tx: Tx, customerId: string, contactId: string, kind: string, 键: string): Promise<void> {
  const 行 = await tx.contactMethod.findFirst({ where: { customerId, contactId, kind, numberKey: 键 }, select: { id: true } });
  if (!行) return;
  if (await 是本人号(tx, customerId, kind, 键)) await tx.contactMethod.update({ where: { id: 行.id }, data: { contactId: null } });
  else await tx.contactMethod.delete({ where: { id: 行.id } });
}

/** 联系人要删之前（撤回）：名下的号全摘掉，不在客户上留一行没人认的号（和回收站清理、彻底删除、移出同一份，lib/enterprise/contact-number-detach.ts） */
export { 摘联系人号 } from "../enterprise/contact-number-detach";

/**
 * 没有负责人时挂的占位账号（11-02，常量和说明在 lib/pool.ts，取 id 在 lib/no-owner-db.ts）：停用、不能登录，
 * 所以进不了 可任，也不会被候选名单选中。在事务里取、不存在现场上：预演会回滚，存下来下一条就连不上了
 */
export { 无负责人占位Id };

const 是占位账号 = async (tx: Tx, id: string) =>
  (await tx.user.findUnique({ where: { email: 无负责人占位邮箱 }, select: { id: true } }))?.id === id;

/**
 * 挂占位账号的客户进客户公海。放进去的人记占位账号、不记导入的人：userId 非空才不算成超时回收（入池原因那一格写 无主入池理由），
 * 记导入的人的话，他能在公海页「撤销放回」，客户就挂着占位账号出了公海
 */
const 无主客户入池 = (占位: string, customerId: string, 现在: string) => ({ customerId, userId: 占位, reason: 无主入池理由, at: new Date(现在) });

/** 刚建的客户负责人不在 可任 里 = 落值 挂了占位账号：进公海 */
export async function 无主客户进公海(tx: Tx, 现: 现场, customerId: string, v: 值表): Promise<void> {
  const 负责人 = String(v.salesOwnerId ?? "");
  if (!现.可任.has(负责人)) await tx.customerPool.create({ data: 无主客户入池(负责人, customerId, 现.现在) });
}

/**
 * 新建一条，返回 id。值已经过 落值（负责人认过、父记录换成我们的 id、日期是 ISO）。项目 = 商机行建成项目；操作人 = 无主项目记的那个人；
 * 原始行 = 原系统那一行（商机行建成项目时按它定分配方式，M-导入-01，proj-fields.ts 导入分配方式）
 */
export async function 建(tx: Tx, e: 实体, v: 值表, 现在: string, 项目?: boolean, 业务线?: string, 操作人?: string, 原始行?: unknown, 贡献人?: string, 批次Id?: string): Promise<string> {
  if (e === "customer") {
    const c = await tx.customer.create({
      data: await 带客户编号(tx, {
        // 全称可以空（P-抬头-16）：清洗时没带这一格，落空串，不补名
        // 只有空白 / 零宽字符的当没填（和 saveCustomer 同一条 hasVisibleText）
        name: hasVisibleText(串(v.name ?? null)) ? 串(v.name ?? null)! : "",
        // 企业版客户没有电话：存空串，号由调用方记成待补、整批写完落到主联系人（号码待补）
        phone: 有规矩("导入") ? "" : (串(v.phone) ?? ""),
        salesOwnerId: String(v.salesOwnerId),
        followStatus: 串(v.followStatus) ?? "待跟进",
        custStatus: 串(v.custStatus ?? null),
        customerType: 串(v.customerType ?? null),
        remark: 串(v.remark),
        ...Object.fromEntries(客户新列.map((k) => [k, 串(v[k] ?? null)])),
        ...(v.channelId ? await 渠道格(tx, String(v.channelId)) : {}),
        ...(业务线 ? { bizLine: 业务线 } : {}),
      }),
      select: { id: true },
    });
    // 刚建出来的不用推版本（同大批导入）
    await 写外贸档案(tx, c.id, Object.fromEntries(客户附加列.filter((k) => !空(v[k])).map((k) => [k, String(v[k])])), false);
    // 号记进联系方式子表（同 P5 建档：客户本人的号 contactId 空）；座机 / 格式不对的不进。企业版客户没有号，不记
    if (!有规矩("导入")) await 记客户号(tx, c.id, v.phone);
    return c.id;
  }
  if (e === "lead") {
    const l = await tx.lead.create({
      data: {
        name: String(v.name),
        contact: 串(v.contact),
        phone: 串(v.phone),
        email: 串(v.email),
        industry: 串(v.industry),
        source: 串(v.source ?? null) ?? "其他",
        status: 串(v.status) ?? "待跟进",
        ownerId: 串(v.ownerId),
        remark: 串(v.remark),
      },
      select: { id: true },
    });
    return l.id;
  }
  if (e === "contact") {
    const c = await tx.contact.create({
      data: {
        name: String(v.name),
        position: 串(v.position),
        phone: 串(v.phone),
        email: 串(v.email),
        wechat: 串(v.wechat),
        isPrimary: v.isPrimary === true,
        remark: 串(v.remark),
        customerId: String(v.customerId),
        // 贡献人（P-挂靠-03）：原表创建人对上在职账号记他（贡献人），对不上 / 离职 / 没这一列记导入账号；操作人没给（老调用方）不记
        ...(贡献人 || 操作人 ? { createdById: 贡献人 || 操作人 } : {}),
        ...Object.fromEntries(联系人新列.map((k) => [k, 串(v[k] ?? null)])),
      },
      select: { id: true },
    });
    await 记主客户挂靠(tx, c.id, String(v.customerId)); // 主客户挂靠行（T-0445）
    await 记联系人号(tx, String(v.customerId), c.id, v);
    return c.id;
  }
  if (e === "opportunity" && 项目) return 建项目(tx, v, 现在, 业务线, 操作人, 导入分配方式(原始行));
  if (e === "opportunity") {
    const status = 串(v.status) ?? "OPEN";
    const o = await tx.opportunity.create({
      data: {
        name: String(v.name),
        amount: Number(v.amount ?? 0),
        stage: String(v.stage),
        status,
        probability: Number(v.probability ?? 0),
        expectedDealAt: 日(v.expectedDealAt),
        remark: 串(v.remark),
        customerId: String(v.customerId),
        ownerId: String(v.ownerId),
        activityAt: new Date(现在),
      },
      select: { id: true },
    });
    // 结单日期用原系统的（看板「本月赢单」按它算），不是导入这一天
    if (status !== "OPEN") await tx.opportunityClose.create({ data: { opportunityId: o.id, closedAt: 日(v.closedAt) ?? new Date(现在) } });
    return o.id;
  }
  // 企业版沟通必须挂项目（11-17 客户定）：没对上项目（没给，或给了项目、写的这一刻却找不到）的，挂这位客户的潜客培育项目，没有就建（T-0668，nurture-rows.ts 导入沟通挂潜客培育）；客户不在 / 在公海的不导、写明原因（待办 / 提醒照导）。挂到的项目写回 v，导入记录、撤回比对认它
  let 挂到 = v.projectId ? await 项目节点(tx, String(v.projectId)) : null;
  if (!挂到 && 项目 && 要挂项目的类型(String(v.type))) {
    挂到 = 批次Id ? await 导入沟通挂潜客培育(tx, 批次Id, String(v.customerId), 操作人) : null;
    if (!挂到 && (await 客户在公海(tx, String(v.customerId)))) throw new 写不进(沟通客户在公海话);
    if (!挂到) throw new 写不进(沟通没对上项目话);
    v.projectId = 挂到.projectId;
  }
  // 标题照导、不拦「同号再次录入」开头的（same-number-mark.ts）：导入是搬旧系统原样数据、整批可撤回，逐行拦会让整批说不清；
  // 旧系统里正好这么写的，三态、最近跟进会把它当系统留痕排除——这种写法只有本系统写，旧数据里撞上的概率可忽略
  const f = await tx.followUp.create({
    data: {
      type: String(v.type),
      title: String(v.title),
      content: String(v.content ?? ""),
      status: 串(v.status) ?? "已完成",
      occurredAt: 日(v.occurredAt) ?? new Date(现在),
      ownerId: String(v.ownerId),
      customerId: String(v.customerId),
      opportunityId: 串(v.opportunityId),
    },
    select: { id: true },
  });
  if (挂到) await 挂上(tx, f.id, 挂到);
  return f.id;
}

/** 项目在不在、现在停在哪个节点 */
async function 项目节点(tx: Tx, projectId: string): Promise<{ projectId: string; node: string } | null> {
  const p = await tx.project.findUnique({ where: { id: projectId }, select: { node: true } });
  return p ? { projectId, node: p.node } : null;
}

/** 跟进挂到项目当前所在的节点上（同项目页「记一笔沟通」）；库里存着旧节点名的按企业版的新名记（10-31 改名，写入一律新名） */
async function 挂上(tx: Tx, followUpId: string, 到: { projectId: string; node: string }): Promise<void> {
  await tx.followUpProject.create({ data: { followUpId, projectId: 到.projectId, node: 本套名(到.node, 企业版字典) } });
}

/** 改已有跟进挂的项目：项目还在才挂（改的是已有的那条，项目不在了照原来的规矩不挂） */
async function 挂项目(tx: Tx, followUpId: string, projectId: string): Promise<void> {
  const 到 = await 项目节点(tx, projectId);
  if (到) await 挂上(tx, followUpId, 到);
}

/**
 * 批：这一笔改动记在哪一批（导入 / 同步 / 冲突处理那一批，整批撤回 / 恢复时是被撤的那一批），无主客户出入公海时的潜客培育项目跟着它（nurture-rows.ts）：
 *   - 出公海（占位账号换成真负责人、公海那行真删了）且 补培育（企业版项目模式，调用方事务外判好）：记一行待补，
 *     整批行都处理完调用方再 补待补的（同一批的商机行建了项目就不再多补，M-公海-14）
 *   - 回公海（改回占位账号）：这一批补过的潜客培育没动过就删，动过的留下、名字放进 批.留下培育（调用方列进撤回结果，P-撤销-01）
 */
export type 改的批 = {
  批次Id: string; 补培育: boolean; 留下培育?: { 名: string; 有低价: boolean }[]; /** 回公海时删掉的补建潜客培育项目个数（撤回结果里说） */ 撤掉培育?: number; /** 要写回的项目已删、改挂了培育项目的沟通条数 */ 改挂沟通?: number;
  /** 谁导的 / 谁撤的：客户换负责人记录、补的潜客培育记他；没给记系统 */
  操作人?: string;
  /** 回填：这一笔改了客户负责人时带走了哪些（改 写进来），调用方记进导入记录的 before（换人带走键），撤回按它原样带回 */
  换人带走?: 换人带走;
  /**
   * 这一笔是撤回导入时把负责人改回去：带走 = 导入那一步记下的（null = 老记录没记，只改负责人、删掉那条换人记录，活一样不搬——
   * 那时的导入本来就没带活）。不给 = 正常导入 / 同步 / 恢复，照转让带活
   */
  撤回?: { 带走: 换人带走 | null };
  /** 1212A-70i：这一笔是整批撤回导入在把改过的格子改回去：把负责人还给原来那位是还原，不判跨业务线（撤销不拦，同撤销自动分配）；导入 / 同步 / 冲突处理照判 */
  撤回导入?: true;
  /** 撤回改回沟通客户时：这个项目本批后面是不是会退回这位客户（老批次改过项目的所属客户，T-0668） */
  项目一起退?: (projectId: string, 客户: string) => Promise<boolean>;
  /** T-0935：撤回到一半客户因移交留下，把同一趟撤回里刚退掉的项目改回撤之前的样子：负责人本来就是 TA，不当成新换人，「只能销售当负责人」也不判 */
  改回撤前?: true;
  /** 1213A-B4：这一笔是撤回 / 恢复在把导入写过的格子照原样写回：客户分配方式不再看锁（锁只拦「再导入」去盖锁定的值） */
  还原写?: true;
  /** 回填（T-0710）：客户分配方式归不进五种、这一格没写，调用方拿这句列进「留下」 */
  分配留下?: string; 渠道留下?: string;
  /** 撤回：合同金额那两格被拦住没改回（T-1056），这句列进「留下」 */
  合同没改回?: string;
};

export { 换人带走键, 读换人带走, type 换人带走 };
const 空带走 = (): 带走的 => ({ 计划: [], 待办: [], 商机: [], 项目: [], 公海项目: [] });

/**
 * 导入 / 同步 / 冲突处理 / 撤回改了客户负责人（客户已经改成 新）：
 *   - 换到占位账号 = 回客户公海：只记一行进公海（pool-release，同 pool-link.ts 客户进公海清负责人），活留在原负责人名下（M-公海-03）；
 *   - 别的：带走并记下在事务里（carry-over-db.ts，同批量转让、公海领取）——记换负责人、名下没做完的计划待办和项目跟着走；
 *     从占位账号出公海的记 pool-assign，真人换真人记 assign。市场转销售那一支（org）导入不走：原系统里定的负责人，不另算转客户。
 * 不发通知（导入一批几千条，事务里也不能发）。操作人没给记系统
 */
async function 导入换客户负责人(tx: Tx, customerId: string, 旧: string, 新: string, 批?: 改的批): Promise<void> {
  const 谁 = 批?.操作人 || 系统.id;
  if (批?.撤回) return 撤回导入换的负责人(tx, customerId, 旧, 新, 批.撤回.带走, 谁);
  if (await 是占位账号(tx, 新)) {
    // E-978 第 5 条 / E-926 二：这行留痕直接带导入理由，冷却名单读留痕时排除（导入放进公海不受冷却）；一次写入，不再先写再查再改
    await 记换负责人(tx, [{ customerId, from: 旧, to: 新 }], 谁, "pool-release", new Map([[customerId, { 原因: 无主入池理由, 最近跟进: null, 重复咨询: null }]]));
    // E-462 / E-978：导入放进公海的一律不写放回人列（导入账号不是「原负责人」，写了回避会把它封死；E-978 第 5 条：导入放进公海不受 90 天冷却限制）；留痕照留
    await 记客户放回人(tx, [{ id: customerId, 从: null }]);
    if (批) 批.换人带走 = { 从: 旧, 到: 新, 带走: 空带走() };
    return;
  }
  // 活原来在谁名下：公海客户挂占位账号，活在进公海前那位名下（带走一位 同样这么认），撤回按它还
  const 从 = 有规矩("导入") ? await 公海前负责人(tx, customerId, 旧) : 旧;
  const { 记下 } = await 带走并记下在事务里(tx, [{ customerId, 旧 }], 新, 谁, (await 是占位账号(tx, 旧)) ? "pool-assign" : "assign");
  if (批) 批.换人带走 = { 从, 到: 新, 带走: 记下 };
}

/**
 * 撤回导入时把客户负责人从 现（导入换上的）改回 原（客户已经改好）：只带回导入那一步带走的（记录.带走），
 * 接手人原本就有的项目、待办不动（11-18）。撤回方先核过带走的那些都还是带过去时的样子（带过来对不上），对不上整条不撤。
 *   - 那条换人记录删掉、不另记（同客户页撤销转让，P-撤销-01）；导入那一步是回公海的（pool-release）同样删那条
 *   - 计划、待办：还在 现 名下、没做完的还给 从；待分配状态、项目按 还待分配状态 / 还项目 还；一起从线索公海带来的放回公海（放不回的留下）
 *   - 没有记录（这次改动之前的老导入）：只删换人记录，活一样不搬
 */
async function 撤回导入换的负责人(tx: Tx, customerId: string, 现: string, 原: string, 记录: 换人带走 | null, 谁: string): Promise<void> {
  const 那条 = await tx.customerOwnerLog.findFirst({ where: { customerId, fromOwnerId: 原, toOwnerId: 现 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, kind: true } });
  if (那条?.kind === "pool-release") await tx.customerOwnerLog.delete({ where: { id: 那条.id } });
  else if (那条) await 删被撤的换负责人记录(tx, customerId, 原, 现, 谁);
  const 带 = 记录?.带走;
  if (!带) return;
  const 还给 = 记录.从;
  await 还带过来的活(tx, 带, customerId, 现, 还给);
  await 还待分配状态(tx, 带, customerId, 现);
  await 还项目(tx, 带.项目, customerId, 现, 还给, 谁);
  for (const id of 带.公海项目 ?? []) await 撤回项目公海(tx, id, 现, 谁);
}

/** 这一行的某一格因规矩没写（行里别的格照写）：记进这一批「没写进去的」明细（batch.note），满了不再记 */
export async function 记没写的格(tx: Tx, 批次Id: string, w: { 实体: 实体; 外部ID: string; 行号?: number; 出处?: string }, 原因: string): Promise<void> {
  const 批 = await tx.entImportBatch.findUnique({ where: { id: 批次Id }, select: { note: true } });
  if (!批) return;
  const 们 = 解<失败明细[]>(批.note, []);
  // 分配方式被锁（审后修 3）：合并成一条——写明共多少位 + 前 10 个编号，不一位一条、不占 200 条名额
  if (原因 === 导入分配方式已锁话) {
    const 旧 = 们.find(是锁合并条);
    const 位数 = (旧?.锁位数 ?? 0) + 1;
    const 编号们 = [...(旧?.锁编号们 ?? [])];
    if (编号们.length < 锁条编号数) 编号们.push(w.外部ID);
    const 条: 失败明细 = {
      实体: w.实体, 外部ID: "多位客户", 原因: `${导入分配方式已锁话}：共 ${位数} 位，前 ${编号们.length} 个编号 ${编号们.join("、")}${位数 > 编号们.length ? " 等" : ""}`,
      锁位数: 位数, 锁编号们: 编号们,
    };
    if (旧) 们.splice(们.indexOf(旧), 1, 条); else 们.push(条);
    await tx.entImportBatch.update({ where: { id: 批次Id }, data: { note: J(们) } });
    return;
  }
  if (!明细满了(们)) 们.push({ 实体: w.实体, 外部ID: w.外部ID, 行号: w.行号, 出处: w.出处, 原因 });
  else if (!并判死(们, w.实体, 原因)) return;
  await tx.entImportBatch.update({ where: { id: 批次Id }, data: { note: J(们) } });
}

/** 这一行因转让异议待裁定没写：记进这一批「没写进去的」明细（batch.note），满了不再记 */
export async function 记被异议拦的行(tx: Tx, 批次Id: string, w: { 实体: 实体; 外部ID: string; 行号?: number; 出处?: string }, 话: string): Promise<void> {
  const 批 = await tx.entImportBatch.findUnique({ where: { id: 批次Id }, select: { note: true } });
  if (!批) return;
  const 们 = 解<失败明细[]>(批.note, []);
  if (明细满了(们)) return;
  们.push({ 实体: w.实体, 外部ID: w.外部ID, 行号: w.行号, 出处: w.出处, 原因: `没改负责人，整行跳过：${话}（裁定后再导一次）` });
  await tx.entImportBatch.update({ where: { id: 批次Id }, data: { note: J(们) } });
}

/** 同一个事务里只读一次字典的锁定名（导入一趟几千行逐行判，不逐行查字典）；只在现值有内容时才读 */
const 名表缓 = new WeakMap<object, Promise<锁定名表>>();
export async function 锁定名们(tx: Tx): Promise<锁定名表> {
  let p = 名表缓.get(tx);
  if (!p) { p = 读锁定名表(tx); 名表缓.set(tx, p); }
  return p;
}

/** 客户分配方式是锁定的：现值是公海捞取 / 个人自持（字典现名或原名，设置里改名后仍认），或 assignLock 有值（人工锁定、存量标记） */
export async function 分配方式被锁(tx: Tx, id: string, 现值: unknown): Promise<boolean> {
  const 现 = 现值 == null ? "" : String(现值).trim();
  if (现 !== "" && 锁定类(现, await 锁定名们(tx))) return true;
  const 锁 = (await tx.customer.findUnique({ where: { id }, select: { assignLock: true } }))?.assignLock;
  return !!锁 && String(锁).trim() !== "";
}

/**
 * 导入 / 定冲突要写客户的分配方式，但这位客户锁定了：从这次要写的里去掉这一格（改动、before 一起去；「上次已写」留旧值，原系统值没落地就不当成已同步）。
 * 我们这边改过的也一样（冲 里这一格不再记成「我们改过的不覆盖」的冲突：锁着，采用原系统也写不进去，留着只会反复冒）。
 * 去掉了回 true，调用方写一句说明进「没写进去的」。不是客户、这次没碰这一格、没锁 = false，什么都不动
 */
export async function 去掉锁定的分配方式(tx: Tx, e: 实体, id: string, 改动: 值表, before: 值表, 冲: object, 现值: 值表, 上次: 值表, 新上次: 值表): Promise<boolean> {
  if (e !== "customer" || !("assignWay" in 改动 || "assignWay" in 冲) || !(await 分配方式被锁(tx, id, 现值.assignWay))) return false;
  delete 改动.assignWay;
  delete before.assignWay;
  delete (冲 as Record<string, unknown>).assignWay;
  if ("assignWay" in 上次) 新上次.assignWay = 上次.assignWay;
  else delete 新上次.assignWay;
  return true;
}

/** 改已有记录的这几格。现值 = 改之前读到的（商机结单要看原来的状态）。批 见 改的批 */
export async function 改(tx: Tx, e: 实体, id: string, 改动: 值表, 现值: 值表, 现在: string, 批?: 改的批): Promise<void> {
  const 有 = (k: string) => k in 改动;
  if (e === "customer") {
    const data: Prisma.CustomerUncheckedUpdateInput = {};
    let 出了公海 = false;
    if (有("name")) data.name = String(改动.name);
    // 企业版客户没有电话：这一格不写（原系统改了号由 对照 / 定冲突记成待补落到主联系人，不走这里）
    if (有("phone") && !有规矩("导入")) data.phone = 串(改动.phone) ?? "";
    if (有("salesOwnerId")) {
      data.salesOwnerId = String(改动.salesOwnerId);
      // T-0226：导入改已分出客户的负责人，新负责人只能是销售（占位账号 = 回公海，不在此列；只拦改，库里原有违规行不动）
      if (!(await 是占位账号(tx, data.salesOwnerId))) {
        const 非销售 = await 客户分出后只能销售(data.salesOwnerId, [id], tx);
        if (非销售) throw new 写不进(非销售);
        // 1212A-70：导入改负责人也不跨业务线（没改负责人的行不进这里）；撤回导入是还原，不判（1212A-70i）
        const 跨线 = 批?.撤回导入 ? null : await 客户跨线问题(data.salesOwnerId, [id], tx);
        if (跨线) throw new 写不进(跨线);
      }
      // 无主客户后来有了负责人（指定默认负责人后再导）就出公海；撤回、采用原系统改回占位账号就回公海。别的原因进公海的不碰
      if (await 是占位账号(tx, data.salesOwnerId)) {
        await tx.customerPool.upsert({ where: { customerId: id }, update: {}, create: 无主客户入池(data.salesOwnerId, id, 现在) });
        // 回公海：这一批补过的潜客培育按原样收回（负责人还没改，认改之前那位）
        if (批 && 现值.salesOwnerId && !(await 是占位账号(tx, String(现值.salesOwnerId)))) {
          const 留 = await 回公海收回培育(tx, 批.批次Id, id, String(现值.salesOwnerId));
          if (留.留下.length) (批.留下培育 ??= []).push(...留.留下);
          批.撤掉培育 = (批.撤掉培育 ?? 0) + 留.删了;
        }
      } else 出了公海 = (await tx.customerPool.deleteMany({ where: { customerId: id, reason: 无主入池理由 } })).count > 0;
    }
    if (有("followStatus")) data.followStatus = 串(改动.followStatus) ?? "待跟进";
    if (有("custStatus")) data.custStatus = 串(改动.custStatus);
    if (有("customerType")) data.customerType = 串(改动.customerType);
    if (有("remark")) data.remark = 串(改动.remark);
    for (const k of 客户新列) {
      if (!有(k)) continue;
      // 1213A-B4（审查 M2）：再导入不盖锁定的分配方式（公海捞取 / 个人自持 / 人工锁定，标记有值也算）；撤回、恢复照原样写回，不看锁
      if (k === "assignWay" && !批?.撤回导入 && !批?.还原写 && (await 分配方式被锁(tx, id, 现值.assignWay))) {
        delete 改动[k]; // 没写就别记进导入记录：记了的话撤回以为写过（整行撤不回），撤了再恢复还会把锁定的值盖掉
        continue;
      }
      if (k === "assignWay") {
        // T-0710：落库前归一成五值（撤回 / 恢复是整格原样写回，可能是旧值）；归不进的留现值、不记成写过。改动 里换成真写下的值，调用方据它记账
        const 归 = await 归一分配落库(串(改动[k]), tx);
        if (!归.ok) {
          delete 改动[k];
          if (批) 批.分配留下 = "原来的分配方式不在五种里，没写回，保留现在的值";
          continue;
        }
        if (归.值 !== 串(改动[k])) 改动[k] = 归.值;
      }
      data[k] = 串(改动[k]);
    }
    if (有("channelId")) Object.assign(data, await 渠道格(tx, 串(改动.channelId)));
    const 主改 = Object.keys(data).length > 0;
    if (主改) await tx.customer.update({ where: { id }, data });
    if (主改 && "assignWay" in data) await 项目变了(tx, [id]); // 1213A-B4：表里改了客户分配方式，名下项目有值的以项目为准
    // 换了负责人：走共用的换负责人（11-18 复盘第 5 类：原来只改这一格，不留换人记录、名下项目和待办不跟着走），和改写同一个事务
    const 旧负责人 = 串(现值.salesOwnerId ?? null);
    if (data.salesOwnerId && 旧负责人 && data.salesOwnerId !== 旧负责人) await 导入换客户负责人(tx, id, 旧负责人, String(data.salesOwnerId), 批);
    // 出公海：先记待补，整批处理完再补（补的时候项目负责人认客户那时的负责人）
    if (出了公海 && 批?.补培育) await 记出公海待补(tx, 批.批次Id, id);
    if (有("phone") && !有规矩("导入") && 串(改动.phone) !== 串(现值.phone ?? null)) {
      // 换了号：子表里客户本人的旧号删掉（联系人也挂着的那行留给联系人），新号记上
      const 旧 = 验成("手机号", 现值.phone);
      if (旧) await tx.contactMethod.deleteMany({ where: { customerId: id, contactId: null, kind: 号码库类型.手机号, numberKey: 旧.键 } });
      const 新 = 验成("手机号", 改动.phone);
      if (新) await 看全部(() => 记号码(tx, { 已有: id }, null, 新));
    }
    const 档案 = Object.fromEntries(客户附加列.filter(有).map((k) => [k, 串(改动[k])]));
    // 主表改过了 updatedAt 已经往前走；只改档案时让它推一下版本（撤销靠 updatedAt 认人改过没有）
    await 写外贸档案(tx, id, 档案, !主改);
    return;
  }
  if (e === "lead") {
    const data: Prisma.LeadUncheckedUpdateInput = {};
    for (const k of ["name", "source", "status"] as const) if (有(k)) data[k] = String(改动[k]);
    for (const k of ["contact", "phone", "email", "industry", "ownerId", "remark"] as const) if (有(k)) data[k] = 串(改动[k]);
    await tx.lead.update({ where: { id }, data });
    return;
  }
  if (e === "contact") {
    const data: Prisma.ContactUncheckedUpdateInput = {};
    for (const k of ["name", "customerId"] as const) if (有(k)) data[k] = String(改动[k]);
    for (const k of ["position", "phone", "email", "wechat", "remark", ...联系人新列] as const) if (有(k)) data[k] = 串(改动[k]);
    if (有("isPrimary")) data.isPrimary = 改动.isPrimary === true;
    await tx.contact.update({ where: { id }, data });
    // 号改了：子表里这位名下的旧号摘掉、新号挂上（改所属客户的不搬号：导入同步不会改联系人的所属客户）
    const customerId = String(现值.customerId);
    for (const [列, 类型] of 联系人号格) {
      if (!有(列) || 串(改动[列]) === 串(现值[列] ?? null)) continue;
      const 旧 = 验成(类型, 现值[列]);
      if (旧) await 摘号(tx, customerId, id, 号码库类型[类型], 旧.键);
      const 新 = 验成(类型, 改动[列]);
      if (新) await 看全部(() => 记号码(tx, { 已有: customerId }, id, 新));
    }
    return;
  }
  if (e === "opportunity" && (await 是项目(tx, id))) return 改项目(tx, id, 改动, 现值, 现在, 批?.操作人, !!批?.撤回导入, !!批?.撤回导入 || !!批?.还原写, !!批?.改回撤前);
  if (e === "opportunity") {
    const data: Prisma.OpportunityUncheckedUpdateInput = {};
    for (const k of ["name", "stage", "status", "ownerId", "customerId"] as const) if (有(k)) data[k] = String(改动[k]);
    if (有("amount")) data.amount = Number(改动.amount ?? 0);
    if (有("probability")) data.probability = Number(改动.probability ?? 0);
    if (有("expectedDealAt")) data.expectedDealAt = 日(改动.expectedDealAt);
    if (有("remark")) data.remark = 串(改动.remark);
    if (Object.keys(data).length) await tx.opportunity.update({ where: { id }, data });
    // 结单那张附表照商机页 记结单 的规矩走
    const 原状态 = 串(现值.status) ?? "OPEN";
    const 新状态 = 有("status") ? (串(改动.status) ?? "OPEN") : 原状态;
    if (原状态 === "WON" && 新状态 !== "WON") await tx.contractWin.deleteMany({ where: { opportunityId: id } });
    if (新状态 === "OPEN") {
      if (原状态 !== "OPEN") await tx.opportunityClose.deleteMany({ where: { opportunityId: id } });
    } else if (新状态 !== 原状态 || 有("closedAt")) {
      const closedAt = 日(有("closedAt") ? 改动.closedAt : 现值.closedAt) ?? new Date(现在);
      await tx.opportunityClose.upsert({ where: { opportunityId: id }, create: { opportunityId: id, closedAt }, update: { closedAt } });
    }
    return;
  }
  if (批) await 沟通项目跟着客户(tx, 改动, 现值, 批); // 项目跟着沟通的客户走（T-0668）
  const data: Prisma.FollowUpUncheckedUpdateInput = {};
  // 标题照导、不拦「同号再次录入」开头的，也不挡改同号留痕的标题（same-number-mark.ts）：理由同上面 建 那里——搬旧系统原样数据、整批可撤回，
  // 逐行拦会让整批说不清；这种写法只有本系统写，旧数据里撞上的概率可忽略
  for (const k of ["type", "title", "content", "status", "ownerId", "customerId"] as const) if (有(k)) data[k] = String(改动[k] ?? "");
  if (有("occurredAt")) data.occurredAt = 日(改动.occurredAt) ?? new Date(现在);
  if (有("opportunityId")) data.opportunityId = 串(改动.opportunityId);
  await tx.followUp.update({ where: { id }, data });
  // 原来无效、这次导入改成有效：记首次有效时刻（客户三态额度判「实时」用，同客户详情改沟通）
  if (有("content")) await 记首次有效(tx, id, 串(现值.content ?? null), String(改动.content ?? ""), new Date(现在));
  if (有("projectId") && 串(改动.projectId) !== 串(现值.projectId ?? null)) {
    await tx.followUpProject.deleteMany({ where: { followUpId: id } });
    if (改动.projectId) await 挂项目(tx, id, String(改动.projectId));
  }
}

/* ───────────────────────── 一条 ───────────────────────── */

export const 引用键 = (源: 来源, entity: string, externalId: string) => ({ source_entity_externalId: { source: 源, entity, externalId } });

/** 父记录：本批的外部 ID → 对照表；我们这边的 id → 还在不在 */
async function 认父(tx: Tx, 源: 来源, e: "customer" | "opportunity", 父: { 外部ID: string } | { 本地ID: string }): Promise<string | null> {
  const id = "本地ID" in 父 ? 父.本地ID : (await tx.entExternalRef.findUnique({ where: 引用键(源, e, 父.外部ID), select: { targetId: true } }))?.targetId;
  if (!id) return null;
  const 在 =
    e === "customer"
      ? await tx.customer.findUnique({ where: { id }, select: { id: true } })
      : ((await tx.opportunity.findUnique({ where: { id }, select: { customerId: true } })) ?? (await tx.project.findUnique({ where: { id }, select: { customerId: true } })));
  return 在 ? id : null;
}

/**
 * 待写 → 这次要落的值（比对字段那几格，规整过）。
 * 上次 / 现值 用来补原系统没给的：负责人对不上退回上次的；结单日期、跟进时间没给就沿用，免得每次同步都改成「今天」
 */
export async function 落值(tx: Tx, 现: 现场, w: 待写, 上次: 值表 | null, 现值: 值表 | null): Promise<值表> {
  const v: 值表 = { ...w.值 };
  const 主 = 负责人列[w.实体];
  if (主 && !现.可任.has(String(v[主] ?? ""))) {
    const 退 = [上次?.[主], 现.m.默认负责人Id].find((x): x is string => typeof x === "string" && 现.可任.has(x));
    if (退) v[主] = 退;
    // 11-02：没人可退也不替人挑（原来退给导入的人）。已有的记录不动：有上次就当原系统这格没改（三方比对跳过），连已有客户、并入的记现在那位（不算冲突）
    else if (现值) v[主] = 上次 ? (上次[主] ?? null) : (现值[主] ?? null);
    // 新建 / 建回：外键必填的挂占位账号，记进对照表的也是它，下次才比得上；线索和项目的负责人可以空
    else v[主] = w.实体 === "lead" || (w.实体 === "opportunity" && 现.项目) ? null : await 无负责人占位Id(tx);
  }
  if (w.父客户) {
    const id = await 认父(tx, 现.源, "customer", w.父客户);
    if (!id) throw new 写不进("所属客户不在了（没写进去，或我们这边已删）");
    v.customerId = id;
  }
  if (w.实体 === "followup") {
    // 商机找不到不算错：清洗时已经提醒过，跟进照挂在客户下面
    let oid = w.父商机 ? await 认父(tx, 现.源, "opportunity", w.父商机) : null;
    // 父商机建成了项目：跟进挂项目（商机那格留空）；库里已有、没挂在这个项目上的跟进，和项目不是同一位客户就不挂
    const 项 = oid ? await tx.project.findUnique({ where: { id: oid }, select: { customerId: true } }) : null;
    if (oid) {
      const o = 项 ?? (await tx.opportunity.findUnique({ where: { id: oid }, select: { customerId: true } }));
      // T-0767：新跟进、已经挂在这个项目上的，客户跟项目走——导入不改项目的客户，也不把跟进落到 / 摘到另一位客户名下（新跟进换了客户的写说明，说明跟进随项目）
      if (项 && (!现值 || 现值.projectId === oid)) v.customerId = 项.customerId;
      if (o?.customerId !== v.customerId) oid = null;
    }
    v.opportunityId = 项 ? null : oid;
    v.projectId = 项 ? oid : null;
    if (空(v.occurredAt)) v.occurredAt = 上次?.occurredAt ?? 现值?.occurredAt ?? 现.现在;
  }
  if (w.实体 === "opportunity") {
    if (v.status === "OPEN") v.closedAt = null;
    else if (空(v.closedAt)) v.closedAt = 上次?.closedAt ?? 现值?.closedAt ?? 现.现在;
  }
  if (w.实体 === "customer" && 空(v.phone)) v.phone = "";
  // 试跑之后渠道被删了：这次不挂（来源文字照存在外贸档案里）
  if (w.实体 === "customer" && v.channelId && !(await tx.channel.findUnique({ where: { id: String(v.channelId) }, select: { id: true } }))) delete v.channelId;
  return 规整(拣(v, 比对字段[w.实体]));
}

async function 写一条(tx: Tx, 现: 现场, w: 待写): Promise<结果> {
  现.刚占 = [];
  const r = await 写这一条(tx, 现, w);
  for (const x of 现.刚占) 占上(现.号占用, [x.号], x.id);
  return r;
}

async function 写这一条(tx: Tx, 现: 现场, w: 待写): Promise<结果> {
  const ref = await tx.entExternalRef.findUnique({ where: 引用键(现.源, w.实体, w.外部ID) });
  if (!ref && !w.并入 && 现.不接收 && w.实体 !== "contact" && w.实体 !== "followup") {
    // 1215A-06 归档导入接「接收关」：新增的客户 / 线索 / 项目落到此刻不接收的人名下 = 写不进（试跑后、写之前才暂停的也拦在这里）
    const 种 = 现.不接收.get(String((w.实体 === "customer" ? w.值.salesOwnerId : w.值.ownerId) ?? ""));
    if (种) throw new 写不进(`${导入落暂停话(种)}，这一条没写；请改对负责人后再导`);
  }
  if (w.并入) {
    const 主 = await tx.entExternalRef.findUnique({ where: 引用键(现.源, w.实体, w.并入), select: { targetId: true } });
    if (!主) throw new 写不进(`要并进的「${w.并入}」没写进去`);
    if (!ref) return 并入(tx, 现, w, 主.targetId);
    if (ref.targetId === 主.targetId) {
      // 指纹没变就不碰：不然 updatedAt 一动，再导一遍也算「改了库」
      if (ref.fingerprint !== w.指纹) await tx.entExternalRef.update({ where: { id: ref.id }, data: { fingerprint: w.指纹, raw: J(w.原始) } });
      return "跳过";
    }
  }
  if (ref) return 对照(tx, 现, w, ref);
  // 没导过的客户撞了我们这边的号：不连、不补空，这一条不导（M-导入-24 / 29）。
  // 试跑时撞的清洗已经跳过了，这里管试跑之后才冒出来的同号客户；老批次里还记着「同号」目标的也一样不导
  if (w.实体 === "customer" && (w.目标?.方式 === "同号" || (w.另号 ?? []).some((x) => 被占(现.号占用, x)) || (await 有同号客户(tx, 现, String(w.值.phone ?? ""))))) return "跳过";
  return 新建(tx, 现, w);
}

/** 写之前在事务里再查一次这个号有没有客户（一位、几位都算撞） */
async function 有同号客户(tx: Tx, 现: 现场, phone: string): Promise<boolean> {
  if (!phone) return false;
  if (有规矩("导入")) return (await 联系人号码撞的客户(tx, phone)).length > 0;
  return Boolean(await tx.customer.findFirst({ where: await 同号条件(tx, phone, 现.分机起), select: { id: true } }));
}

/** 线索落项目用：写之前在事务里认这个号的客户。只认唯一的那位，多位同号照新建 */
async function 再认同号(tx: Tx, 现: 现场, phone: string): Promise<string | null> {
  if (!phone) return null;
  if (有规矩("导入")) {
    const ids = await 联系人号码撞的客户(tx, phone);
    return ids.length === 1 ? ids[0] : null;
  }
  const 有 = await tx.customer.findMany({ where: await 同号条件(tx, phone, 现.分机起), select: { id: true }, take: 2 });
  return 有.length === 1 ? 有[0].id : null;
}

/**
 * 企业版认「同一客户」的号（E-260）：客户没有电话，不比客户电话格，比联系人号码——联系人主表、联系方式子表、跨类全公司查
 * （contact-dedupe.ts 全公司查号，同手工录入、线索转客户的查重）。格式验不过的号（座机这类）按原样比联系人电话格和跨类。
 * 再加上还记着待补的客户（审查单 A-1）：本批前面刚建的客户，号要等整批写完才落到主联系人，这时联系人上还查不到——
 * 按号键（待补行的 targetId）把它们也算进来，和库里撞到的合并后再数「唯一一位」。
 * 不只认本批：别的批次写到一半（还没收尾）记着的待补行也算，那位客户也是带着这个号建的。
 * 并发两批：每一行都在 查完再写 的写事务里查（SQLite 写事务串行），别的批次已经提交的待补行 / 收尾落好的联系人号都看得见；
 * 收尾落号和删待补行在同一个小事务里，中间没有两边都查不到的空档。
 * 部署前就记下、还没收尾的老待补行 targetId 是客户 id（不是号键），认不到——只影响部署那一刻写到一半的批次，收尾照旧落号。
 * 回收站里的客户不算（这条路另有回收站里的提示）
 */
async function 联系人号码撞的客户(tx: Tx, phone: string): Promise<string[]> {
  const r = 验号码("手机号", phone);
  const ids = new Set(await 全公司查号(tx, "手机号", r.ok ? r.值 : phone, r.ok ? r.键 : ""));
  const 键 = 待补键(phone);
  if (键) for (const p of await tx.entImportRow.findMany({ where: { entity: 号码行, targetId: 键, kind: 号码待补种 }, select: { externalId: true } })) ids.add(p.externalId);
  if (!ids.size) return [];
  return (await tx.customer.findMany({ where: { id: { in: [...ids] } }, select: { id: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map((c) => c.id);
}

/** 新跟进表里写的客户和项目现在的客户不是一位、跟项目走了的（落值）：记进「没写进去的」（T-0767） */
export async function 说明跟进随项目(tx: Tx, 现: 现场, w: 待写, v: 值表): Promise<void> {
  if (w.实体 !== "followup" || !v.projectId || !w.父客户) return;
  if ((await 认父(tx, 现.源, "customer", w.父客户)) !== v.customerId) await 记没写的格(tx, 现.批次Id, w, 导入跟进随项目话);
}

async function 新建(tx: Tx, 现: 现场, w: 待写): Promise<结果> {
  // 外贸要有手机号（E-1588）：只有 WhatsApp 用户名、或号认不出的不新建，原因逐行进「没写进去的」；内贸、暂不分配照旧
  if (现.业务线 === "外贸" && w.外贸缺号) throw new 写不进(`${外贸缺号话[w.外贸缺号]}，这一条没导`);
  const v = await 落值(tx, 现, w, null, null);
  const 创建人 = w.创建人 && 现.可任.has(w.创建人) ? w.创建人 : undefined;
  // 1212A-70（E-1246-回）：导入按表里的负责人判——销售、销售管理、条线总管理名下不能新建别线的客户 / 项目（这批的业务线是暂不分配 / 同线 / 占位账号的不拦）
  if (现.业务线) {
    const 负责 = w.实体 === "customer" ? 串(v.salesOwnerId ?? null) : (w.实体 === "opportunity" || w.实体 === "lead") && 现.项目 ? 串(v.ownerId ?? null) : null;
    const 别线 = 负责 ? await 导入新建别线问题(负责, 现.业务线, w.实体 === "customer" ? "客户" : "项目") : null;
    if (别线) throw new 写不进(别线);
  }
  // 联系人的号被别家占着：那格留空、写明，指纹记标记，让出来后同一份表再导能补上
  const 去掉格 = (格: string) => { v[格] = null; };
  const 说 = (话: string) => 记没写的格(tx, 现.批次Id, w, 话);
  // 客户还没建出来：占上的号等建完和电话一起记
  const 号没写 = w.实体 === "contact" ? await 拦联系人号(现, v, String(v.customerId), 去掉格, 说) : w.实体 === "customer" && (await 拦客户号({ 号占用: 现.号占用, 刚占: [] }, v, "", 去掉格, 说));
  const id = await 建(tx, w.实体, v, 现.现在, 现.项目, 现.业务线, 现.操作人, w.原始, 创建人, 现.批次Id);
  await tx.entExternalRef.create({
    data: { source: 现.源, entity: w.实体, externalId: w.外部ID, targetId: id, fingerprint: 号没写 ? 金额没写标记(w.指纹) : w.指纹, written: J(记另号(v, w.另号)), raw: J(w.原始), batchId: 现.批次Id },
  });
  await tx.entImportRow.create({ data: { batchId: 现.批次Id, entity: w.实体, externalId: w.外部ID, targetId: id, kind: "create", before: J(await 记当时负责人(tx, v.channelId)), written: J(库里样(w.实体, v)) } });
  await 说明跟进随项目(tx, 现, w, v);
  if (w.实体 === "customer") {
    await 无主客户进公海(tx, 现, id, v);
    await 号码待补(tx, 现.批次Id, id, v.phone, true, 创建人);
    for (const 号 of w.另号 ?? []) await 号码待补(tx, 现.批次Id, id, 号, true, 创建人);
    现.刚占?.push(...[串(v.phone ?? null) ?? "", 串(v.wechat ?? null) ?? "", ...(w.另号 ?? [])].map((号) => ({ 号, id })));
  }
  if (w.实体 === "lead" && 现.项目) await 线索落项目(tx, 现, w, id, v);
  return "新建";
}

/** 导入记录里记库里真写成的样子：企业版客户电话存空串（对照表照旧记原系统的号，三方比对用） */
export function 库里样(e: 实体, v: 值表): 值表 {
  return e === "customer" && 有规矩("导入") ? { ...v, phone: null } : v;
}

/* ───────────────────────── 企业版客户电话落主联系人（E-260） ───────────────────────── */

/**
 * 导入记录里这几种行（entity = 号码行）：
 *   - kind = pending：原系统交来的客户电话，等整批写完落到主联系人（同一批后面的联系人行可能正是那位主联系人，逐行落会多建一位）；
 *     externalId = 客户，targetId = 号的 跨类键（待补键），written = { 号 }；
 *   - kind = create：落的时候主联系人电话格已有别的号、号记进了联系方式子表挂在他身上（targetId = 联系人，externalId = 客户，written = 那个号）。
 * 落成新建主联系人、补了他电话格 / 备注的，照联系人那一类记（externalId 加 号码带出 前缀），整批撤回、恢复按联系人逐行退、建回
 */
export const 号码行 = "contact-number";
const 号码待补种 = "pending";
export const 待补行 = { entity: 号码行, kind: 号码待补种 };
export const 号码带出 = (customerId: string) => `号码:${customerId}`;

/**
 * 待补行的 targetId 记号的 跨类键（和 验号码 的键同一个空间；格式验不过的号去空白转小写）：
 * 写之前认同号（联系人号码撞的客户）和同一位去重都走 (entity, targetId) 索引，不逐行扫这一批的待补行（审查单 A-1 / A-9）
 */
const 待补键 = (号: string): string => 跨类键(号).键;

/**
 * 原系统交来（或改成）这个客户电话：企业版记一行待补；同一批同一位同一个号只记一次。非企业版、空号不记。
 * 刚建 = 这位客户这一趟才新建（新建、冲突里新建那一支）：还不会有他的待补行，不查（审查单 A-9）
 */
export async function 号码待补(tx: Tx, 批次Id: string, customerId: string, phone: unknown, 刚建 = false, 创建人?: string): Promise<void> {
  const 号 = 串(规(phone))?.trim();
  if (!有规矩("导入") || !号) return;
  const 键 = 待补键(号) || 号;
  if (!刚建 && (await tx.entImportRow.findFirst({ where: { entity: 号码行, targetId: 键, batchId: 批次Id, kind: 号码待补种, externalId: customerId }, select: { id: true } }))) return;
  await tx.entImportRow.create({ data: { batchId: 批次Id, entity: 号码行, kind: 号码待补种, externalId: customerId, targetId: 键, written: J({ 号, ...(创建人 ? { 创建人 } : {}) }) } });
}

/**
 * 把这一批待补的客户电话落到主联系人（primary-contact-number.ts 导入号落主联系人：已有不重复、没联系人新建、只补空、没对上的进子表 / 备注，
 * 哪儿都不能写的记进这一批「没写进去的」明细）。
 * 原系统同步来的联系人（对照表连着）电话格不补、号进子表：补了下次同步那一格会算我们这边改过、记冲突。
 * 最多 = 这一趟处理几行（收尾分几个小事务补，不攥着写锁）；返回还有没有没补的
 */
export async function 补号码待补的(tx: Tx, 批次Id: string, 最多?: number, 操作人?: string): Promise<boolean> {
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: 号码行, kind: 号码待补种 }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], ...(最多 ? { take: 最多 } : {}) });
  const 记 = (data: Omit<Prisma.EntImportRowUncheckedCreateInput, "batchId">) => tx.entImportRow.create({ data: { batchId: 批次Id, ...data } });
  for (const r of 行们) {
    const customerId = r.externalId;
    const 待 = 解<{ 号?: string; 创建人?: string }>(r.written, {});
    const 号 = String(待.号 ?? "");
    const c = await tx.customer.findUnique({ where: { id: customerId }, select: { name: true } });
    const 落 = c
      ? await 导入号落主联系人(tx, customerId, 号, c.name, 不是同步来的(tx), 待.创建人 || 操作人)
      : ({ 怎么: "已有" } as const);
    const externalId = 号码带出(customerId);
    if (落.怎么 === "新建") {
      await 记({ entity: "contact", externalId, targetId: 落.contactId, kind: "create", written: J(await 读现值(tx, "contact", 落.contactId)) });
    } else if (落.怎么 === "补主表" || 落.怎么 === "进备注") {
      const 格 = 落.怎么 === "补主表" ? "phone" : "remark";
      const 现 = await 读现值(tx, "contact", 落.contactId);
      await 记({ entity: "contact", externalId, targetId: 落.contactId, kind: "update", before: J({ [格]: 规(落.原) }), written: J({ [格]: 现?.[格] ?? null }) });
    } else if (落.怎么 === "没处落") {
      // 号验不过、主联系人是原系统同步来的：他的电话格、备注和客户备注都在同步比对格里，哪儿都不写（复审 5），
      // 记进这一批「没写进去的」明细（批次列表展开能看），叫人到联系人卡上补；客户那一行照样写进去了，不算失败行
      await 记没处落的号(tx, 批次Id, customerId, c?.name ?? "", 落.号);
    } else if (落.怎么 === "进子表") {
      await 记({ entity: 号码行, externalId: customerId, targetId: 落.contactId, kind: "create", written: J(落.号) });
    }
    await tx.entImportRow.delete({ where: { id: r.id } });
  }
  return !!最多 && 行们.length === 最多;
}

/** 客户电话没处落（导入号落主联系人 返回 没处落）：记进这一批的「没写进去的」明细（batch.note，同写不进的行），满了不再记 */
async function 记没处落的号(tx: Tx, 批次Id: string, customerId: string, 客户名: string, 号: string): Promise<void> {
  const 批 = await tx.entImportBatch.findUnique({ where: { id: 批次Id }, select: { note: true, source: true } });
  if (!批) return;
  const 们 = 解<失败明细[]>(批.note, []);
  if (明细满了(们)) return;
  const ref = await tx.entExternalRef.findFirst({ where: { source: 批.source, entity: "customer", targetId: customerId }, select: { externalId: true } });
  const 叫 = 客户名.trim() ? `客户「${客户名.trim()}」` : "这位客户";
  们.push({
    实体: "customer",
    外部ID: ref?.externalId ?? customerId,
    原因: `${叫}的电话「${号}」格式认不出，主联系人是原系统同步来的（他的电话格、备注和客户备注都不改，改了下次同步会记冲突）：这个号没记进系统，请到客户详情的联系人卡上补`,
  });
  await tx.entImportBatch.update({ where: { id: 批次Id }, data: { note: J(们) } });
}

/** 整批撤回：落号时记进子表的那几个号摘掉（还挂在那位联系人身上、他电话格不是这个号的才摘）。联系人、客户那几类已经逐行退过 */
export async function 撤回补的子表号(tx: Tx, 批次Id: string): Promise<void> {
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: 号码行, kind: "create", undo: null } });
  for (const r of 行们) { if (await 联系人留下了(tx, r.targetId, 批次Id)) continue;
    const 号 = 解<验好的号 | null>(r.written, null);
    if (号?.键) {
      const 人 = await tx.contact.findUnique({ where: { id: r.targetId }, select: { phone: true } });
      if (!人 || 验成("手机号", 人.phone)?.键 !== 号.键) {
        await tx.contactMethod.deleteMany({ where: { customerId: r.externalId, contactId: r.targetId, kind: 号码库类型.手机号, numberKey: 号.键 } });
      }
    }
    await tx.entImportRow.update({ where: { id: r.id }, data: { undo: "撤了" } });
  }
}

/** 线索顺手建出来的那几条在导入记录里的 externalId：加前缀，和原系统真的客户 / 联系人 / 商机行的对照键不撞 */
export const 线索带出 = (外部ID: string) => `线索:${外部ID}`;

/**
 * 企业版只用项目：「新线索」页只列线索阶段的项目，老 Lead 表那边看不见（10-28）。
 * 导进来的线索照旧建一行 Lead（对照表连着它，之后同步改的是它），再照线索转化那样建成线索阶段的项目（lib/project/from-lead.ts 线索建项目）：
 *   - 客户：唯一的同号客户就挂它；没有就按线索名新建一位（院校、渠道这些不填，撤回时不会被当成「补过档案」拦住）
 *   - 联系人：新建的客户、线索上有联系人名字才建一位主要联系人，项目挂上它
 *   - 没有首条沟通（原系统没给），项目不带下一步时间；来源线索记这条 Lead
 * 已转化 / 已放弃的线索不建项目（转化过的原系统里另有客户和商机，会照客户、商机行导进来）。
 * 建出来的客户、联系人、项目各记一行导入记录（externalId 加前缀），整批撤回时倒着一起退掉。
 * Lead 行不标已转化、不连客户：标了撤回会被「已经转成客户了」拦住。
 * 线索没负责人（11-02）：新建的客户挂占位账号进客户公海，项目进项目公海；连上的同号客户不动，只有项目进公海。创建人记导入的人。
 * 同号客户在客户公海里、线索有负责人（P-公海-08，同单条转项目）：这一条不导（Lead 行一起退掉），记成没写进去、写原因，先领取再导；
 * 没负责人的照挂：项目也进项目公海，不会建出「项目有人、客户在公海」。
 */
async function 线索落项目(tx: Tx, 现: 现场, w: 待写, leadId: string, v: 值表): Promise<void> {
  if (v.status === "已转化" || v.status === "已放弃") return;
  const 负责人 = 串(v.ownerId);
  const 记 = async (e: 实体, id: string) =>
    tx.entImportRow.create({
      data: { batchId: 现.批次Id, entity: e, externalId: 线索带出(w.外部ID), targetId: id, kind: "create", written: J(await 读现值(tx, e, id)) },
    });
  let customerId = await 再认同号(tx, 现, String(v.phone ?? ""));
  const 公海 = customerId && 负责人 ? await 公海客户要先领取(tx, customerId) : null;
  if (公海) throw new 写不进(`同号${公海客户先领取说(公海.客户名, "导这条线索")}`);
  if (customerId) await 记同号备注(tx, 现, w, customerId, v, 线索带出(w.外部ID));
  let 联系人Id: string | null = null;
  if (!customerId) {
    const 客户负责人 = 负责人 ?? (await 无负责人占位Id(tx));
    customerId = await 建(tx, "customer", { name: v.name, phone: v.phone, salesOwnerId: 客户负责人, followStatus: null, remark: null }, 现.现在, 现.项目, 现.业务线);
    if (!负责人) await 无主客户进公海(tx, 现, customerId, { salesOwnerId: 客户负责人 });
    await 记("customer", customerId);
    // 企业版客户没有电话（E-260）：线索的号落到主联系人——写了联系人名字用它，没写按线索名拆人名（拆不出留空）。
    // 这位客户是刚建的、本批别的行挂不上它（对照键加了前缀），当场建，不用等整批写完
    if (!空(v.contact) || (有规矩("导入") && !空(v.phone))) {
      const 名 = 空(v.contact) ? 客户名拆人名(串(v.name ?? null)) : v.contact;
      联系人Id = await 建(tx, "contact", { name: 名, position: null, phone: v.phone, email: v.email, wechat: null, isPrimary: true, remark: null, customerId }, 现.现在, undefined, undefined, 现.操作人);
      await 记("contact", 联系人Id);
    }
  }
  // 拆分项目的创建人（E-1107 第 18 题、E-1111 第 7 题）：一条线索拆成客户 + 项目，项目创建人取拆出（或连上）那位客户的创建人（CustomerCreator）；
  // 客户没记创建人（导入的客户不写这一行）才照旧记负责人 / 导入的人。只管以后新导的，存量改写另走（T-0302）
  // E-1194：客户创建人是历史创建人账号（原表标离职、只用来显示姓名的停用账号）时不拿来当项目创建人，照旧记负责人 / 导入的人
  const 创建行 = (await tx.customerCreator.findUnique({ where: { customerId }, select: { userId: true } }))?.userId ?? null;
  const 客户创建人 = 创建行 && !是历史创建人账号((await tx.user.findUnique({ where: { id: 创建行 }, select: { email: true } }))?.email) ? 创建行 : null;
  const 项目Id = await 线索建项目(tx, { 线索名: String(v.name), leadId, customerId, ownerId: 负责人 ?? 公海无负责人, creatorId: 客户创建人 ?? 负责人 ?? 现.操作人, 记录人Id: 负责人 ?? 现.操作人, 联系人Id, 分配方式: 导入分配方式(w.原始) });
  if (!负责人) await 无主项目进公海(tx, 项目Id, 现.操作人, 现.现在);
  // 导入标记（E-577）：只写 importedAt；importTodo（历史待补 / 待认领）只在一次性回填里定，新导入 / 同步的一律留空
  await tx.project.update({ where: { id: 项目Id }, data: { bizLine: 现.业务线 || undefined, importedAt: new Date() } });
  await 记("opportunity", 项目Id);
}

/** 导入撞到有人在跟的客户：在已有项目写一条醒目备注和来源（不发邀请）。记一行导入记录，整批撤回一起退 */
async function 记同号备注(tx: Tx, 现: 现场, w: 待写, customerId: string, v: 值表, externalId: string): Promise<void> {
  const 号 = 验号码("手机号", String(v.phone ?? ""));
  if (!号.ok) return;
  const id = await 同号只记备注(tx, { customerId, 操作人: 现.操作人, 号, 入口: 来源名[现.源], 渠道id: 串(v.channelId ?? null), 来源: 串(v.source ?? null) });
  if (id) await tx.entImportRow.create({ data: { batchId: 现.批次Id, entity: "followup", externalId, targetId: id, kind: "create", written: J(await 读现值(tx, "followup", id)) } });
}

/**
 * 本批同号的后一条：不写记录，只记一条对照指向前一条那位，子记录挂它也能挂上。
 * 对照里记它自己这次的值：之后它在原系统里改了，和那位的现值三方比对，不一样就记冲突，不会和前一条来回覆盖
 */
async function 并入(tx: Tx, 现: 现场, w: 待写, 目标: string): Promise<结果> {
  const v = await 落值(tx, 现, w, null, await 读现值(tx, w.实体, 目标));
  await tx.entExternalRef.create({
    data: { source: 现.源, entity: w.实体, externalId: w.外部ID, targetId: 目标, fingerprint: w.指纹, written: J(v), raw: J(w.原始), batchId: 现.批次Id },
  });
  await tx.entImportRow.create({ data: { batchId: 现.批次Id, entity: w.实体, externalId: w.外部ID, targetId: 目标, kind: "update", before: J({}), written: J({}) } });
  return "跳过";
}

export { 金额没写标记, 是金额没写标记, 金额没写指纹 };

type 引用行 = Prisma.EntExternalRefGetPayload<object>;

/** 以前导过：三方比对，只改原系统改了、我们这边没动过的格子；两边都改了记冲突 */
async function 对照(tx: Tx, 现: 现场, w: 待写, ref: 引用行): Promise<结果> {
  if (ref.fingerprint === w.指纹) return "跳过";
  const 上次 = 解<值表>(ref.written, {});
  const 现值 = await 读现值(tx, w.实体, ref.targetId);
  // 订单阶段金额这次被跳过：指纹也不能记成这次的（不然关开关后同样内容再导，整行按「没变」跳过，金额永远写不进）
  let 金额没写 = false;
  const 记对照 = (written: 值表) =>
    tx.entExternalRef.update({ where: { id: ref.id }, data: { fingerprint: 金额没写 ? 金额没写标记(w.指纹) : w.指纹, written: J(written), raw: J(w.原始), batchId: 现.批次Id } });
  const 记一行 = (before: 值表, written: 值表) =>
    tx.entImportRow.create({
      data: { batchId: 现.批次Id, entity: w.实体, externalId: w.外部ID, targetId: ref.targetId, kind: "update", before: J(before), written: J(written), refBefore: J(ref) },
    });

  // 合并客户第二批 2a：这条老商机的对照被项目合并改指到了留下的项目（被并项目原来的商机）。留下项目的值不是这条商机「上次写的」那份，
  // 照三方比对会把它当「我们没动过」覆盖（悄悄结束、转人、换客户，换客户还绕过合并后 30 天的拦）→ 整条记冲突、一格不写，说明写清。
  // 对照行不动（指纹不更新）：撤回合并后对照指回被并的项目，下次同步照常比对；这笔冲突去定时按过时处理、说同一句。
  // 企业版销帮帮导出是最终数据、目前不再重导（不会走到这里），这是防将来接上同步时出错
  if (w.实体 === "opportunity") {
    const 并 = await 对照被项目合并改指(tx, ref.id);
    if (并) {
      const v = await 落值(tx, 现, w, 上次, 现值);
      const 冲: Record<string, { 原系统: 标量; 我们: 标量; 上次: 标量 }> = {};
      for (const k of 比对字段[w.实体]) {
        if ((只补的格.has(k) && !(k in v)) || (w.打码格?.includes(k) && 规(v[k]) === null)) continue; // 打码的号同样不碰（T-1509）
        const n = 规(v[k]);
        const l = 规(上次[k]);
        if (!同(n, l)) 冲[k] = { 原系统: n, 我们: 规(现值?.[k]), 上次: l };
      }
      await 记冲突(tx, 现, w, ref.targetId, { ...冲, [冲突说明键]: 对照已随合并话(并.留下名) }, false);
      await 记一行({}, {});
      return "冲突";
    }
  }

  if (!现值) {
    await 记冲突(tx, 现, w, ref.targetId, {}, true);
    await 记对照(上次);
    await 记一行({}, {});
    return "冲突";
  }

  const v = 留真号(await 落值(tx, 现, w, 上次, 现值), w, 现值, 上次);
  const 改动: 值表 = {};
  const before: 值表 = {};
  const 冲: Record<string, { 原系统: 标量; 我们: 标量; 上次: 标量 }> = {};
  const 新上次: 值表 = { ...上次 };
  /** 号码全公司唯一（P-全局-09）：别家占着的不加到这家，写明；别的格照写，指纹记标记（同金额没写） */
  const 写过 = 写过的号键(上次);
  const 加号 = async (号: string): Promise<boolean> => {
    const 键 = 跨类键(号).键;
    // 上次写过、原系统没改：还在就不用动，人删掉了的不加回来
    if (写过.has(键)) {
      if (!现.号占用?.get(键)?.has(ref.targetId)) await 记没写的格(tx, 现.批次Id, w, 号删过话(号));
      return true;
    }
    if (被占(现.号占用, 号, ref.targetId)) {
      await 记没写的格(tx, 现.批次Id, w, 号被占没加话(号));
      金额没写 = true;
      return false;
    }
    await 号码待补(tx, 现.批次Id, ref.targetId, 号);
    现.刚占?.push({ 号, id: ref.targetId });
    return true;
  };
  for (const k of 比对字段[w.实体]) {
    // 新几格 / 渠道：原系统这次没带就不碰（逐格留空，空值不算冲突）
    if ((只补的格.has(k) && !(k in v)) || (w.打码格?.includes(k) && 规(v[k]) === null)) continue; // 打码的号同样不碰（T-1509）
    // 沟通要挂项目、这次没认出项目（T-0668）：原系统没给过不算清空，现在挂着的（补建的、人改挂的）不比不改
    if (w.实体 === "followup" && k === "projectId" && 现.项目 && !v.projectId && 要挂项目的类型(String(v.type))) continue;
    // 客户全称（P-抬头-16）：原系统这次空着不带这一格，不拿空值清掉我们这边的全称，也不算冲突
    // WhatsApp 那格有东西的企业版不带（号码进手机号、用户名不写）：同样不碰
    if (w.实体 === "customer" && (k === "name" || k === "whatsapp") && !(k in v)) continue;
    // 客户类型：老占位「暂不确认」（10-30 ～ 11-11 落过，对照里、库里都可能还有）三边都当空的看——
    // 脚本 49 把库里的改空之后，原系统再给真类型照「我们没动过」改，不算冲突
    const 规格 = (x: unknown) => (k === "customerType" && 客户类型未定(规(x)) ? null : 规(x));
    const n = 规格(v[k]);
    const l = 规格(上次[k]);
    const c = 规格(现值[k]);
    if (同(n, l) && !(k === "projectId" && n !== null && "customerId" in 改动)) continue; // 原系统没改（换了客户的，这次给的项目照挂）
    if (w.实体 === "customer" && k === "phone" && 有规矩("导入")) {
      // 企业版客户没有电话（E-260）：原系统改了号 / 新给了号，记成待补、整批写完落到主联系人（只补空、同号不重复），客户主表不写、不记冲突；
      // 原系统清空了号，联系人身上的号不动（号码归联系人了，由人管）
      // 号被别家占着的不加：「上次已写」留旧值，那家让出来以后同一份表再导能写进去
      if (n === null || (await 加号(String(n)))) 新上次[k] = n;
      continue;
    }
    if (k === "channelId") {
      // 渠道只补空：我们这边空着、归属也没定才挂；挂了别的渠道不动、不记冲突（归属固化）
      if (c === null && n !== null && (await 可挂渠道(tx, ref.targetId))) {
        改动[k] = n;
        before[k] = c;
      }
      新上次[k] = n;
      continue;
    }
    if (k === "customerType" && n === null && c !== null && !同(c, l)) {
      // 原系统这格空着 / 写的是阶段（11-11 起留空，10-30 ～ 11-11 落过「暂不确认」）：我们这边已经定了类型的不算冲突，不动
      新上次[k] = n;
      continue;
    }
    if ((同(c, l) && !(k === "projectId" && "customerId" in 冲)) || (k === "projectId" && "customerId" in 改动)) {
      // 我们这边没动过：照原系统改
      改动[k] = n;
      before[k] = c;
      新上次[k] = n;
    } else if (同(c, n)) 新上次[k] = n; // 两边改成一样的了
    else 冲[k] = { 原系统: n, 我们: c, 上次: l };
  }
  // 联系人改成的号被别家占着：那格不动，「上次已写」留旧值（同客户的号）
  if (w.实体 === "contact" && (await 拦联系人号(现, 改动, String(现值.customerId), (格) => { delete 改动[格]; delete before[格]; 新上次[格] = 上次[格] ?? null; }, (话) => 记没写的格(tx, 现.批次Id, w, 话)))) 金额没写 = true;
  if (w.实体 === "customer" && (await 拦客户号(现, 改动, ref.targetId, (格) => { delete 改动[格]; delete before[格]; 新上次[格] = 上次[格] ?? null; }, (话) => 记没写的格(tx, 现.批次Id, w, 话)))) 金额没写 = true;
  const 写了的另号: string[] = [];
  if (w.实体 === "customer") for (const 号 of w.另号 ?? []) if (await 加号(号)) 写了的另号.push(号);
  const 批: 改的批 = { 批次Id: 现.批次Id, 补培育: !!现.补培育, 操作人: 现.操作人 };
  // 「财务管理」开着：订单阶段项目的预计成交金额只读（金额第一刀 E-1250 回 2），导入也不改它：这一格跳过、其余格照常，原因进「没写进去的」明细。
  // 真正拦在 project-target.ts 改项目（兜底）；这里先判好才能写说明、也才能把「上次已写」留在旧值：不然关开关后同一个值再导进来会被当成没变而永远写不进
  // 「冲」里的金额也算：我们改过金额、原系统也改了 = 本该记冲突，但金额这一格我们不写（锁着），记了冲突点「采用原系统」也写不进，指纹又对不上，下次同内容再导又记一笔，循环
  if (w.实体 === "opportunity" && ("amount" in 改动 || "amount" in 冲) && (await 是项目(tx, ref.targetId)) && (await 订单金额锁住(tx, ref.targetId))) {
    delete 改动.amount;
    delete before.amount;
    delete 冲.amount;
    if ("amount" in 上次) 新上次.amount = 上次.amount;
    else delete 新上次.amount;
    await 记没写的格(tx, 现.批次Id, w, 导入订单金额已锁话);
    金额没写 = true;
  }
  // T-0767：已有项目的所属客户导入不改（兜底在 project-target.ts 改项目）；「上次已写」留旧值、指纹记标记，没到项目上换之前每次再导都说一遍
  if (w.实体 === "opportunity" && ("customerId" in 改动 || "customerId" in 冲) && (await 是项目(tx, ref.targetId))) {
    delete 改动.customerId;
    delete before.customerId;
    delete 冲.customerId;
    if ("customerId" in 上次) 新上次.customerId = 上次.customerId;
    else delete 新上次.customerId;
    await 记没写的格(tx, 现.批次Id, w, 导入不换项目客户话);
    金额没写 = true;
  }
  // 「多合同」开着、项目已有合同行：合同金额 / 币种导入不写，说明进「没写进去的」（金额第二刀 H）
  if (w.实体 === "opportunity" && (await 跳过合同格(tx, ref.targetId, { 改动, 冲, before, 上次, 新上次 }, (话) => 记没写的格(tx, 现.批次Id, w, 话)))) 金额没写 = true;
  // T-0219：以前进过订单、签约日期空着的项目，导入不改进订单；复核 / 终判判死的线索不改回（T-0962）：阶段、结局不写，说明进「没写进去的」
  if (w.实体 === "opportunity" && (await 跳过位置格(tx, ref.targetId, { 改动, 冲, before, 上次, 新上次 }, (话) => 记没写的格(tx, 现.批次Id, w, 话)))) 金额没写 = true;
  // 1213A-small4 第 6 条：客户分配方式是锁定的（公海捞取 / 个人自持 / 人工锁定）：这一格不写、其余格照写，原因进「没写进去的」明细；「上次已写」留旧值（不当成原系统没改）
  if (await 去掉锁定的分配方式(tx, w.实体, ref.targetId, 改动, before, 冲, 现值, 上次, 新上次)) await 记没写的格(tx, 现.批次Id, w, 导入分配方式已锁话);
  // 1215A-06c：已有的行，原系统这次给的负责人是此刻不接收（暂停 / 回收满 / 本人关了）的人、又和现在的不同 = 不改负责人（其余格照写），记进「没写进去的」；没变的照常更新
  if (现.不接收 && (w.实体 === "customer" || w.实体 === "lead" || w.实体 === "opportunity")) {
    const 键 = w.实体 === "customer" ? "salesOwnerId" : "ownerId";
    const 种 = 键 in 改动 && 串(改动[键] ?? null) !== 串(现值[键] ?? null) ? 现.不接收.get(String(改动[键] ?? "")) : undefined;
    if (种) {
      delete 改动[键];
      delete before[键];
      if (键 in 上次) 新上次[键] = 上次[键]; else delete 新上次[键];
      await 记没写的格(tx, 现.批次Id, w, `负责人没改：${导入落暂停话(种)}，这一行的负责人仍是原来的`); 金额没写 = true; // 1215A-06d：负责人没写进去的行不记完整指纹（同金额没写），那人恢复后同一份表再导能写进去
    }
  }
  // 转让异议待裁定的客户 / 项目不换负责人：整行跳过（对照行不更新，裁定后再导一次照常比对），原因进「没写进去的」明细
  const 拦 = await 负责人被异议拦(tx, w.实体, ref.targetId, 改动, 现值);
  if (拦) {
    await 记被异议拦的行(tx, 现.批次Id, w, 拦);
    return "跳过";
  }
  // T-0926：现负责人自己发起的移交还没了结：负责人不换、其余格照写，「上次已写」留旧值、不记完整指纹（移交了结后同一份表再导能写进去）
  const 移交键 = await 换负责人碰上移交(tx, w.实体, ref.targetId, 改动, 现值);
  if (移交键) {
    delete 改动[移交键];
    delete before[移交键];
    if (移交键 in 上次) 新上次[移交键] = 上次[移交键]; else delete 新上次[移交键];
    await 记没写的格(tx, 现.批次Id, w, 导入移交没了结话);
    金额没写 = true;
  }
  if (Object.keys(改动).length) await 改(tx, w.实体, ref.targetId, 改动, 现值, 现.现在, 批);
  // 换了客户负责人带走了哪些：记进这一行的 before，撤回按它原样带回（不碰接手人原本就有的）
  Object.assign(before, await 记当时负责人(tx, 改动.channelId)); if (批.换人带走) before[换人带走键] = J(批.换人带走); if (w.实体 === "followup" && "projectId" in 改动) { before.projectId ??= 现值.projectId ?? null; 新上次.projectId = 改动.projectId; } // 改挂的也记账
  const 有冲突 = Object.keys(冲).length > 0;
  if (有冲突) await 记冲突(tx, 现, w, ref.targetId, 冲, false);
  await 记对照(w.实体 === "customer" ? 记另号(新上次, 写了的另号) : 新上次);
  await 记一行(before, 改动);
  return 有冲突 ? "冲突" : Object.keys(改动).length ? "更新" : "跳过";
}

/** 冲突 fields 里放说明的那一键（不是字段；值是一句话）：列冲突时拆出来单独给，定冲突时不当字段写 */
export const 冲突说明键 = "_说明";

/** 一条原系统记录最多一笔待定的冲突：已有就换成这次的，不越记越多 */
async function 记冲突(tx: Tx, 现: 现场, w: 待写, targetId: string, fields: object, localDeleted: boolean): Promise<void> {
  const data = { targetId, batchId: 现.批次Id, fields: J(fields), incoming: J(w), localDeleted };
  const 有 = await tx.entConflict.findFirst({ where: { source: 现.源, entity: w.实体, externalId: w.外部ID, status: "待定" }, select: { id: true } });
  if (有) await tx.entConflict.update({ where: { id: 有.id }, data });
  else await tx.entConflict.create({ data: { source: 现.源, entity: w.实体, externalId: w.外部ID, ...data } });
}

/* ───────────────────────── 一批 ───────────────────────── */

const 计数列: Record<结果, "created" | "updated" | "skipped" | "conflicts"> = { 新建: "created", 更新: "updated", 跳过: "skipped", 冲突: "conflicts" };

/** 写之前备好的：谁能当负责人、谁在导入 */
export async function 开现场(批次Id: string, 源: 来源, m: 映射, 用户: Actor): Promise<现场> {
  const 成员 = await prisma.user.findMany({ where: await 负责人口径(), select: { id: true } });
  const 可任 = new Set(成员.map((u) => u.id));
  return {
    批次Id,
    源,
    m,
    可任,
    操作人: 用户.id,
    分机起: await 分机留存起(),
    现在: new Date().toISOString(),
    项目: !!m.项目,
    业务线: m.项目 ? (m.业务线 ?? "暂不分配") : undefined,
    补培育: await 企业版只用项目(),
  };
}
/** 正式导入前定这批的业务线（企业版必选）：只能定还没开始写的批次 */
export async function 定这批业务线(批次Id: string, 业务线: string): Promise<void> {
  if (!是项目线(业务线)) throw new 导入业务拒绝("业务线只能选内贸、外贸或暂不分配");
  const 批 = await prisma.entImportBatch.findUnique({ where: { id: 批次Id }, select: { status: true, mapping: true } });
  if (!批) throw new 导入业务拒绝("找不到这一批");
  if (批.status !== "preview") return;
  const m = 解<映射 | null>(批.mapping, null);
  if (!m) throw new 导入业务拒绝("这一批没有字段映射，请重新试跑");
  await prisma.entImportBatch.updateMany({ where: { id: 批次Id, status: "preview" }, data: { mapping: J({ ...m, 业务线 }) } });
}
/** T-1682：同来源有一批撤回 / 恢复没做完时的拒绝话；没有 = null */
export async function 在撤话(source: string): Promise<string | null> {
  const 旧 = await prisma.entImportBatch.findFirst({ where: { source, status: { in: ["reverting", "restoring"] } }, select: { status: true } });
  return 旧 && (旧.status === "restoring" ? "上一批还在恢复，先点『接着恢复』做完再导" : "上一批还在撤回，先点『接着撤回』做完再导");
}
/**
 * 把一批写进去（或接着写）。preview / applying 才写；写完一趟时间到了就返回，完了 = false 时再调一次。
 * 用户 = 点「正式导入」的人（同步时是开同步的那位），记进操作日志
 */
export async function 写一批(批次Id: string, 用户: Actor, opts: { 段长毫秒?: number } = {}): Promise<写入结果> {
  const 开始 = Date.now();
  const 批 = await prisma.entImportBatch.findUnique({ where: { id: 批次Id } });
  if (!批 || 批.kind === "recon") throw new 导入业务拒绝(批 ? 核对表批次话 : "找不到这一批");
  if (批.status === "preview" && 批.kind !== "sync") {
    const 先看 = 解<映射 | null>(批.mapping, null);
    if (先看?.项目 && !是项目线(先看.业务线)) throw new 导入业务拒绝("先选这批的业务线（内贸 / 外贸 / 暂不分配）再正式导入");
  }
  if (批.status === "preview") {
    const 占 = await prisma.entImportBatch.updateMany({ where: { id: 批次Id, status: "preview" }, data: { status: "applying" } });
    // T-1682：判完到这里之间别人可能点了撤回 / 恢复，占上之后再查一次，有就退回去
    const 话 = 占.count ? await 在撤话(批.source) : null;
    if (话) { await prisma.entImportBatch.updateMany({ where: { id: 批次Id, status: "applying" }, data: { status: "preview" } }); throw new 导入业务拒绝(话); }
  } else if (批.status !== "applying") return 结果(批次Id);
  const 计划 = 解<待写[]>(批.plan, []);
  const m = 解<映射 | null>(批.mapping, null);
  if (!m) throw new 导入业务拒绝("这一批没有字段映射，请重新试跑");
  const 现 = await 开现场(批次Id, 批.source as 来源, m, 用户);
  现.不接收 = await 不接收的负责人们(计划.slice(批.cursor).map((w) => (w.实体 === "customer" ? String(w.值.salesOwnerId ?? "") : w.实体 === "contact" || w.实体 === "followup" ? null : String(w.值.ownerId ?? ""))));
  const 失败们 = 解<失败明细[]>(批.note, []);
  await 落主渠道来源(计划.slice(批.cursor), 用户);
  // 每次调用至少写一趟，再看时间：段长再短也不会原地踏步
  const 截止 = 开始 + (opts.段长毫秒 ?? 段长());
  let 游标 = 批.cursor;
  try {
    while (游标 < 计划.length && (游标 === 批.cursor || Date.now() < 截止)) {
      const 段 = 计划.slice(游标, 游标 + 每趟条数);
      try {
        await 一趟(现, 段, 游标);
      } catch (e) {
        if (e instanceof 让位) throw e;
        // 这一趟有一条出错：退回一条一条写，出错的那条记下来，别的照写
        for (let i = 0; i < 段.length; i++) {
          try {
            await 一趟(现, [段[i]], 游标 + i);
          } catch (e1) {
            if (e1 instanceof 让位) throw e1;
            const w = 段[i];
            // 同次调用里前面的行可能已经往 note 里记了（被转让异议拦的行、电话没处落的号）：用库里最新的那份接着记，不拿开头读的旧内存整个盖掉
            const 最新 = await prisma.entImportBatch.findUnique({ where: { id: 批次Id }, select: { note: true } });
            失败们.splice(0, 失败们.length, ...解<失败明细[]>(最新?.note, []));
            if (!明细满了(失败们)) 失败们.push({ 实体: w.实体, 外部ID: w.外部ID, 行号: w.行号, 出处: w.出处, 原因: 原因(e1) });
            const n = await prisma.entImportBatch.updateMany({
              where: { id: 批次Id, cursor: 游标 + i, status: "applying" },
              data: { cursor: { increment: 1 }, failed: { increment: 1 }, note: J(失败们) },
            });
            if (n.count !== 1) throw new 让位();
          }
        }
      }
      游标 += 段.length;
    }
  } catch (e) {
    if (!(e instanceof 让位)) throw e;
    return 结果(批次Id);
  }
  if (游标 >= 计划.length) await 收尾(批次Id, 用户);
  return 结果(批次Id);
}
/** 一个小事务写几条：游标和计数一起进，对不上（别处在写、或已撤回）就整趟让出来 */
async function 一趟(现: 现场, 段: 待写[], 起: number): Promise<void> {
  await 查完再写((tx) =>
    看全部(async () => {
      const 数 = 计数();
      现.号占用 = await 号占用(tx, 段, 待补行);
      await 收集后重算(tx, async () => { for (const w of 段) 数[await 写一条(tx, 现, w)]++; }); // 1213A-B4：一趟里碰过的客户统一重算一次
      const data: Prisma.EntImportBatchUpdateManyMutationInput = { cursor: { increment: 段.length } };
      for (const k of Object.keys(数) as 结果[]) if (数[k]) data[计数列[k]] = { increment: 数[k] };
      const n = await tx.entImportBatch.updateMany({ where: { id: 现.批次Id, cursor: 起, status: "applying" }, data });
      if (n.count !== 1) throw new 让位();
    }),
  );
}

export type 预演计数 = { 新建: number; 更新: number; 跳过: number; 冲突: number; 失败: number };
/** 计划再多就不演，数字按清洗分类给 */
export const 预演上限 = 2000;
/**
 * 预演从第一条写起就占着库的写锁，别处这时要写最多等 busy_timeout（5 秒）就报错。
 * 演到这个时间还没完就停下整个回滚，报告退回按清洗分类给数
 */
export const 预演限时毫秒 = 3000;
class 预演完了 extends Error {
  constructor(readonly 数: Record<实体, 预演计数>) {
    super("预演完了");
  }
}
export class 演太久 extends Error {
  constructor(秒: number, 已演: number, 共: number) {
    super(`演了 ${秒} 秒才到第 ${已演} / ${共} 条，怕挡住别人写库先停了`);
  }
}
/**
 * 试跑时把整份计划按正式导入的写法真写一遍再整个回滚，数出每类会新建 / 更新 / 跳过 / 冲突 / 写不进几条。
 * 光看清洗分类猜不准：「更新」写的时候可能是冲突（我们这边也改过）、也可能是跳过（补空没空可补），
 * 报告给的数就得和写完的数一条不差。每条包一个保存点，出错的那条单独退掉，和正式导入「出错退回一条一条写」一样。
 * 计划太大（> 预演上限）不跑，返回 null；演过 预演限时毫秒 还没完就回滚、抛 演太久。都是免得试跑把库锁太久
 */
export async function 预演(
  源: 来源,
  m: 映射,
  计划: 待写[],
  用户: Actor, 限时 = 预演限时毫秒, 没写?: 失败明细[], // 没写：给了就把演出来的「没写进去的」明细放进去
  补建出?: Partial<补建数>, // 同上，对不上项目的沟通建几个、挂几条
  整行没写?: 失败明细[], // 写不进的行和原因
): Promise<Record<实体, 预演计数> | null> {
  if (计划.length > 预演上限) return null;
  const 底 = await 开现场("", 源, m, 用户);
  const 起 = Date.now();
  try {
    await prisma.$transaction(
      (tx) =>
        看全部(async () => {
          const 批 = await tx.entImportBatch.create({ data: { source: 源, status: "applying", userId: 用户.id }, select: { id: true } });
          const 现: 现场 = { ...底, 批次Id: 批.id, 号占用: await 号占用(tx, 计划, 待补行) };
          const 数 = {} as Record<实体, 预演计数>;
          for (const [i, w] of 计划.entries()) {
            if (Date.now() - 起 > 限时) throw new 演太久(限时 / 1000, i, 计划.length);
            const 格 = (数[w.实体] ??= { 新建: 0, 更新: 0, 跳过: 0, 冲突: 0, 失败: 0 });
            await tx.$executeRawUnsafe("SAVEPOINT ent_pre");
            try {
              格[await 写一条(tx, 现, w)]++;
            } catch (e) {
              await tx.$executeRawUnsafe("ROLLBACK TO ent_pre");
              格.失败++; 整行没写?.push({ 实体: w.实体, 外部ID: w.外部ID, 行号: w.行号, 出处: w.出处, 原因: 原因(e) });
            }
            await tx.$executeRawUnsafe("RELEASE ent_pre");
          }
          没写?.push(...解<失败明细[]>((await tx.entImportBatch.findUnique({ where: { id: 批.id }, select: { note: true } }))?.note ?? null, []));
          if (补建出) Object.assign(补建出, await 沟通补建数(tx, 批.id));
          throw new 预演完了(数);
        }),
      { maxWait: 10_000, timeout: 限时 + 10_000 },
    );
  } catch (e) {
    if (e instanceof 预演完了) return e.数;
    throw e;
  }
  return null;
}

function 原因(e: unknown): string {
  if (e instanceof 写不进) return e.message;
  const msg = e instanceof Error ? e.message : String(e);
  // Prisma 的报错很长，留最后一行就够认出是什么
  return `写库出错：${msg.trim().split("\n").pop()?.slice(0, 200) ?? ""}`;
}
/** 写完：出了公海的零项目客户补潜客培育，给碰过的客户补「最近跟进」，项目动过的客户重算客户状态，批次记 done，记操作日志 */
async function 收尾(批次Id: string, 用户: Actor): Promise<void> {
  // 企业版客户电话落主联系人（E-260）：整批行都写完再落（同一批的联系人行已经建好，补到他身上，不另建一位）；
  // 每 100 位一个小事务，断了下次续写进来接着补（待补行补完就删）
  for (let 还有 = true; 还有; ) 还有 = await 查完再写((tx) => 看全部(() => 补号码待补的(tx, 批次Id, 100, 用户.id)));
  // 整批行都处理完再补（nurture-rows.ts）：同一批的商机行已经建了项目的不再补；没待补的行就是空跑一句。别处已经收过尾 = 待补行已经清掉
  await 查完再写((tx) => 看全部(() => 补待补的(tx, 批次Id, 用户.id)));
  await 项目客户重算状态(批次Id);
  const 跟进 = await prisma.entImportRow.findMany({ where: { batchId: 批次Id, entity: "followup" }, select: { targetId: true } });
  const ids = [...new Set(跟进.map((r) => r.targetId))];
  await 看全部(async () => {
    for (let i = 0; i < ids.length; i += 500) {
      const 组 = await prisma.followUp.groupBy({ by: ["customerId"], where: { id: { in: ids.slice(i, i + 500) }, NOT: { title: { startsWith: 同号标题 } } }, _max: { occurredAt: true } }); // 同号备注不替负责人续最近跟进
      for (const g of 组) {
        const at = g._max.occurredAt;
        if (!at) continue;
        await prisma.customer.updateMany({ where: { id: g.customerId, OR: [{ lastFollowAt: null }, { lastFollowAt: { lt: at } }] }, data: { lastFollowAt: at } });
      }
      await 清历史隐藏标记(prisma, 组.map((g) => g.customerId));
    }
  });
  const n = await prisma.entImportBatch.updateMany({ where: { id: 批次Id, status: "applying" }, data: { status: "done", finishedAt: new Date() } });
  if (n.count !== 1) return; // 别处已经收过尾
  const 批 = (await prisma.entImportBatch.findUnique({ where: { id: 批次Id } }))!;
  const 叫法 = 批.kind === "sync" ? "同步" : "导入";
  await recordAudit({
    user: 用户,
    action: 批.kind === "sync" ? "ent-sync" : "ent-import",
    entity: "EntImportBatch",
    entityId: 批次Id,
    summary: `从${来源名[批.source as 来源] ?? 批.source}${叫法}：新建 ${批.created} 条，更新 ${批.updated} 条，跳过 ${批.skipped} 条，${批.conflicts} 条冲突待定，${批.failed} 条没写进去`,
    detail: { batchId: 批次Id, source: 批.source, kind: 批.kind, created: 批.created, updated: 批.updated, skipped: 批.skipped, conflicts: 批.conflicts, failed: 批.failed },
  });
  for (const p of ["/customers", "/leads", "/projects", "/dashboard"]) revalidatePath(p);
}
/**
 * 企业版客户状态跟着项目算（cust-status-auto-db.ts）：这一批建了 / 改了项目（含线索落的项目），项目现在挂的客户和改之前挂的客户都重算。
 * 只导客户、没碰项目的客户不动（导进来的客户状态原样留着）
 */
async function 项目客户重算状态(批次Id: string): Promise<void> {
  if (!(await 客户状态自动())) return;
  const 行们 = await prisma.entImportRow.findMany({ where: { batchId: 批次Id, entity: "opportunity" }, select: { targetId: true, before: true } });
  if (!行们.length) return;
  const 客户们 = new Set<string>();
  for (const r of 行们) {
    const 原 = r.before ? (JSON.parse(r.before) as 值表).customerId : null;
    if (typeof 原 === "string" && 原) 客户们.add(原);
  }
  const ids = 行们.map((r) => r.targetId);
  for (let i = 0; i < ids.length; i += 500) {
    const 项目们 = await 看全部(() => prisma.project.findMany({ where: { id: { in: ids.slice(i, i + 500) } }, select: { customerId: true } }));
    for (const p of 项目们) 客户们.add(p.customerId);
  }
  await 项目变了重算(客户们);
}

async function 结果(批次Id: string): Promise<写入结果> {
  const b = (await prisma.entImportBatch.findUnique({ where: { id: 批次Id } }))!;
  return {
    状态: b.status,
    完了: b.status === "done",
    总数: b.total,
    写到: b.cursor,
    新建: b.created,
    更新: b.updated,
    跳过: b.skipped,
    冲突: b.conflicts,
    失败: b.failed,
    补建: await 沟通补建数(prisma, 批次Id),
  };
}
