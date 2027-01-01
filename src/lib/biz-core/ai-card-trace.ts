/**
 * 麦麦出卡留底（T-1672）：首页出的每张卡记原样，确认 / 忽略时记结果和人改了哪几格。
 * 内部记录，页面不读。开关 ai-card-trace 默认关，关着一行不写。
 * 记不上不能挡出卡和写入：全部吞掉，日志只写错误名（卡内容不许进日志）。
 */
import { prisma } from "@/lib/prisma";
import { PrismaClient, type Prisma } from "@/generated/prisma";
import { 日志档, 藏值 } from "@/lib/prisma-log-mask";
import { 新功能开着 } from "@/lib/capability";
import { 线索号码行 } from "@/lib/biz-core/lead-contact-rows";
import { 分段写 } from "@/lib/sql-chunk";
import { 系统补格 } from "@/lib/biz-core/ai-card-filled";

export const 出卡留底功能键 = "ai-card-trace";

type 留底库 = Pick<Prisma.TransactionClient, "entAiCardTrace">;
type 格们 = Record<string, unknown>;

/** 卡上这几格不是人能改的内容（或是系统带的、提交时才有的），不参与比对 */
const 不比 = new Set(["id", "卡号", "段号", "行纹", "段批", "记过", "现值", "reason", "候选", "换自", "customerName", "targetName", "手写门槛", "录音", "走申请", "留样", "待确认"]);

/**
 * 事务外的留底走单独一条连接，等写锁最多 1 秒：主连接只有一条、等锁 15 秒，留底排在上面会拖住出卡和后面的查询。
 * 用到才建，开关关着一条都不开。
 */
const 全 = globalThis as unknown as { __留底连接?: PrismaClient };
function 旁路(): PrismaClient {
  const url = process.env.DATABASE_URL;
  if (!url?.startsWith("file:")) return prisma;
  const [库文件] = url.split("?");
  return (全.__留底连接 ??= 藏值(new PrismaClient({ datasourceUrl: `${库文件}?connection_limit=1&socket_timeout=1`, log: 日志档() })));
}
export async function 关留底连接(): Promise<void> {
  const x = 全.__留底连接;
  全.__留底连接 = undefined;
  await x?.$disconnect();
}

const 记错 = (在: string, e: unknown) => console.error(`[ai-card-trace] ${在}失败：${e instanceof Error ? e.name : "未知错误"}`);
/** 化成可比的样子：空串、null、空数组、空格子丢掉；对象键排序；带时分的日期串按时刻比 */
function 化形(v: unknown): unknown {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "string") {
    const 时 = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(v) ? Date.parse(v) : NaN;
    return Number.isNaN(时) ? v : { 时刻: 时 };
  }
  if (typeof v !== "object") return v;
  if (Array.isArray(v)) {
    const 项 = v.map(化形).filter((x) => x !== undefined);
    return 项.length ? 项 : undefined;
  }
  const 格 = Object.keys(v).sort().flatMap((k) => {
    const x = 化形((v as 格们)[k]);
    return x === undefined ? [] : [[k, x] as const];
  });
  return 格.length ? Object.fromEntries(格) : undefined;
}
const 归一 = (v: unknown) => JSON.stringify(化形(v) ?? null);

export function 逐格比(原: 格们, 交: 格们): Record<string, { 原: unknown; 新: unknown }> {
  const 改了: Record<string, { 原: unknown; 新: unknown }> = {};
  for (const k of new Set([...Object.keys(原), ...Object.keys(交)])) {
    if (!不比.has(k) && 归一(原[k]) !== 归一(交[k])) 改了[k] = { 原: 原[k] ?? null, 新: 交[k] ?? null };
  }
  return 改了;
}

function 收初稿(v: unknown): 格们 {
  if (!v || typeof v !== "object") return {};
  return Object.fromEntries(系统补格.flatMap((k) => {
    const x = (v as 格们)[k];
    return (typeof x === "string" && x.length <= 256) || Number.isFinite(x) ? [[k, x] as const] : [];
  }));
}
/** 建客户卡的电话、微信、邮箱几格和「联系方式」几行是同一回事，两边都化成几行再比 */
function 化卡(卡: 格们): 格们 {
  if (卡.kind !== "add_lead") return 卡;
  const 余 = { ...卡, 联系方式: 线索号码行(卡 as Parameters<typeof 线索号码行>[0]) };
  for (const k of ["phone", "wechat", "email", "whatsapp"]) delete (余 as 格们)[k];
  return 余;
}
/** 没有不同记空串 */
const 落串 = (差: object) => (Object.keys(差).length ? JSON.stringify(差) : "");

/** 出卡时调。记上了的卡打上 留样，浏览器凭它才回报「忽略」；开关关着卡一字不动 */
export async function 记原卡(我: { id: string; 视图由?: unknown }, 卡们: readonly { kind: string; 卡号?: string; 留样?: true }[]): Promise<void> {
  if (我.视图由 || !新功能开着(出卡留底功能键)) return;
  const 有号 = 卡们.filter((卡) => 卡.卡号);
  if (!有号.length) return;
  try {
    await 旁路().entAiCardTrace.createMany({ data: 有号.map((卡) => ({ userId: 我.id, cardNo: 卡.卡号!, kind: 卡.kind, card: JSON.stringify(卡) })) });
    for (const 卡 of 有号) 卡.留样 = true;
  } catch (e) {
    记错("记原卡", e);
  }
}

/** 确认写成时调（有事务的传事务，没有传 null）。按 userId 认卡；没原卡、别人的卡号、已经记过确认，都跳过 */
export async function 记确认(事务: 留底库 | null, userId: string, 卡号: string, 交: object, 附?: { 初稿?: unknown; 来源?: unknown }): Promise<void> {
  if (!新功能开着(出卡留底功能键)) return;
  try {
    const 库 = 事务 ?? 旁路();
    const 行 = await 库.entAiCardTrace.findUnique({ where: { userId_cardNo: { userId, cardNo: 卡号 } }, select: { card: true, result: true } });
    if (!行 || 行.result === "确认") return;
    const 原 = JSON.parse(行.card) as 格们;
    // 比「改了」的底 = 原卡叠上系统补的那几格：人没动过的不算改，人改掉的原值是补的那个
    const 底 = 原.kind === "add_lead" ? { ...原, ...收初稿(附?.初稿) } : 原;
    await 库.entAiCardTrace.updateMany({
      where: { userId, cardNo: 卡号, result: { not: "确认" } },
      data: { result: "确认", confirmMode: 附?.来源 === "粘贴直写" ? "自动" : "人点", changed: 落串(逐格比(化卡(底), 化卡(交 as 格们))), systemFilled: 落串(逐格比(化卡(原), 化卡(底))), decidedAt: new Date() },
    });
  } catch (e) {
    记错("记确认", e);
  }
}

/** 人点了忽略。只记还没有结果的卡 */
export async function 记忽略(userId: string, 卡号: string): Promise<void> {
  if (!新功能开着(出卡留底功能键)) return;
  try {
    await 旁路().entAiCardTrace.updateMany({ where: { userId, cardNo: 卡号, result: "" }, data: { result: "忽略", decidedAt: new Date() } });
  } catch (e) {
    记错("记忽略", e);
  }
}

/** 确认的写入撤掉之后调。再确认会照新的重记 */
export async function 记撤销(userId: string, 卡号们: string[]): Promise<void> {
  if (!卡号们.length || !新功能开着(出卡留底功能键)) return;
  try {
    await 分段写(卡号们, (段) => 旁路().entAiCardTrace.updateMany({ where: { userId, cardNo: { in: 段 }, result: "确认" }, data: { result: "撤销", decidedAt: new Date() } }));
  } catch (e) {
    记错("记撤销", e);
  }
}

/** 只知道卡号开头（飞书卡是「飞书:入站id:」）时：那一种里已确认的记撤销 */
export async function 记撤销按前缀(userId: string, 前缀: string, kind: string): Promise<void> {
  if (!新功能开着(出卡留底功能键)) return;
  try {
    const 行 = await 旁路().entAiCardTrace.findMany({ where: { userId, kind, cardNo: { startsWith: 前缀 }, result: "确认" }, select: { cardNo: true } });
    await 记撤销(userId, 行.map((x) => x.cardNo));
  } catch (e) {
    记错("记撤销按前缀", e);
  }
}
