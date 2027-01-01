/**
 * AI 建议卡确认只落一次库（T-1361）：客户端交来卡号（对话键 + 卡片编号），业务事务里记一行 EntAiCardOnce（userId + key 唯一）。
 * 记上了 = 写成了（同一个事务）；没写成不留记号；撤销成功删记号。没交卡号（老卡、飞书入口）什么都不做。
 * 写法照 feishu-write-mark.ts：记号走进程内异步上下文。
 */
import type { 分配方向 } from "@/lib/biz-core/customer-region";
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 新功能开着 } from "@/lib/capability";
import { 全进程一份, 全进程上下文 } from "@/lib/process-als";
import { 出卡留底功能键, 记撤销, 记确认 } from "@/lib/biz-core/ai-card-trace";

type 卡记号 = { 用户id: string; key: string; 摘要: string; /** 原话段号（T-1431） */ 段号?: string; /** 行纹和段批（T-1674，chat-segment.ts） */ 行纹?: string[]; 段批?: string; /** 确认时交来的整张卡：出卡留底用（T-1672） */ 交?: object; /** 确认选项，出卡留底取其中几项 */ 附?: { 初稿?: unknown; 来源?: unknown } };
export const 卡写记号 = 全进程上下文<卡记号>("AI卡记号");
/** 带卡记号 写之前在同一事务里先跑的核对，抛错就不写（plan-same-time.ts 用） */
export const 写前核 = 全进程上下文<(tx: Prisma.TransactionClient) => Promise<void>>("AI卡写前核");
/** 记录 = 写成的那条记录的 id（包 1 记号里叫「跟进」，读时认回来）；进程 = 记成的是项目进程；种类不带 = 沟通；额 = 回款记下时的币种和金额 */
export type 写到 = { 记录: string; 客户: string; 项目?: string; 进程?: boolean; 种类?: "回款" | "项目" | "线索" | "计划" | "改档"; 额?: string; /** 写成项目下一步的计划卡：方式和时刻（T-1578 认同一件用） */ 方式?: string; 刻?: string; /** 建客户卡建出的主要联系人（T-1369）：回包丢了再点，凭它补传名片原图 */ 联系人?: string; /** 建客户卡：建好后还要走的分配（自动 / 公海 / 定时） */ 分配?: 待分 };
export type 待分 = { i: number; 名: string; 项目名: string; 业务线: string | null; 定时: { at: string; 接手人: string | null } | null; 方向?: 分配方向 };

/** 这次建项目有没有要走的分配；没有（指定 / 自持 / 暂不分配）不带 */
export function 带分配<方 extends 待分["方向"]>(分配: { i: number; 名: string } | null, 项目名: string, 业务线: string | null | undefined, 定时: { at: Date; 接手人: string | null } | null, 方向?: 方): { 分配?: 待分 } {
  if (!分配 || !(分配.i === 1 || 分配.i === 2 || 定时)) return {};
  return { 分配: { i: 分配.i, 名: 分配.名, 项目名, 业务线: 业务线 ?? null, 定时: 定时 ? { at: 定时.at.toISOString(), 接手人: 定时.接手人 } : null, ...(方向 ? { 方向 } : {}) } };
}
export type 记下的卡 = 写到 & { 段号?: string; 行纹?: string[]; 段批?: string; 摘要: string; /** 整张卡走完后补记：撤销凭据 */ 撤销?: unknown };

export const 卡摘要 = (卡: object): string => createHash("sha256").update(JSON.stringify({ ...卡, 现值: undefined })).digest("hex");

type 记事务 = { entAiCardOnce: { create: (a: { data: { userId: string; key: string; result: string; at: Date } }) => Promise<unknown> } };
/** 在业务写入的事务里调。撞唯一键（别处已写成）抛错，业务整笔回滚 */
export async function 记卡记号(tx: 记事务, 用户id: string, 到: 写到): Promise<void> {
  const 记 = 卡写记号.getStore();
  if (!记 || 记.用户id !== 用户id) return;
  await tx.entAiCardOnce.create({ data: { userId: 用户id, key: 记.key, result: JSON.stringify({ ...到, 摘要: 记.摘要, ...(记.段号 ? { 段号: 记.段号, 行纹: 记.行纹, 段批: 记.段批 } : {}) } satisfies 记下的卡), at: new Date() } });
  if (记.交) await 记确认(tx as unknown as Prisma.TransactionClient, 用户id, 记.key.replace(/:1$/, ""), 记.交, 记.附);
}

/** 原来不开事务的单笔写：带卡号时包一个事务、和记号一起成；没带卡号照原样写。计划卡另在事务里先核同一时刻排过没有（T-1578） */
export function 带卡记号<T>(用户id: string, 写: (db: Prisma.TransactionClient) => Promise<T>, 到: (行: T) => 写到): Promise<T> {
  const 核 = 写前核.getStore();
  if (!卡写记号.getStore() && !核) return 写(prisma);
  return prisma.$transaction(async (tx) => {
    await 核?.(tx);
    const 行 = await 写(tx);
    await 记卡记号(tx, 用户id, 到(行));
    return 行;
  });
}
/** 同一张卡顺带写的第二笔不再记号（撞唯一键会被回滚） */
export const 第二笔 = <T>(是: unknown, 做: () => T): T => (是 ? 卡写记号.exit(做) : 做());
/** 改状态卡的记号按「客户 + 哪一格」认，撤销时照着删 */
export const 状态记录 = (客户: string, 格: string) => `状态:${客户}:${格}`;

/** 分配走完单独记一步（步号 2）；记不上只是再点时会照库里的现状再核一次 */
export async function 记分配完(用户id: string, key: string | undefined = 卡写记号.getStore()?.key): Promise<void> {
  if (!key) return;
  try {
    await prisma.entAiCardOnce.create({ data: { userId: 用户id, key: key.replace(/:1$/, ":2"), result: "{}", at: new Date() } });
  } catch { /* 已经记过 */ }
}
export const 分配走完了 = async (userId: string, key: string): Promise<boolean> => !!(await prisma.entAiCardOnce.findUnique({ where: { userId_key: { userId, key: key.replace(/:1$/, ":2") } }, select: { id: true } }));

/** 按人过滤：别人拿这个卡号查不到 */
export async function 读卡记号(userId: string, key: string): Promise<记下的卡 | null> {
  const 行 = await prisma.entAiCardOnce.findUnique({ where: { userId_key: { userId, key } }, select: { result: true } });
  if (!行) return null;
  const { 跟进, ...上 } = JSON.parse(行.result) as 记下的卡 & { 跟进?: string };
  return { ...上, 记录: 上.记录 ?? 跟进! };
}

/** 写成后把撤销凭据补进去；补不上只是再点时没有「撤销」键 */
export async function 补卡撤销(userId: string, key: string, 撤销: unknown): Promise<void> {
  try {
    const 上 = await 读卡记号(userId, key);
    if (上) await prisma.entAiCardOnce.update({ where: { userId_key: { userId, key } }, data: { result: JSON.stringify({ ...上, 撤销 }) } });
  } catch { /* 不影响已经写成的 */ }
}

/**
 * 删记号照原来一句删；开着留底才另查、删成后走单独连接标「撤销」，标不上不影响撤销（撤的东西这时已经提交了）。
 * 改状态卡按「客户 + 哪一格」找，同一格可能有几张卡的记号：开着留底时只删撤的那一张、只标它，别张的记号留着，轮到它撤时还认得出。
 * 撤的是哪张：凭据里的号 → 确认那条留痕 → 卡号；没有号（老凭据）认最近那条。
 */
async function 删记号们(where: Prisma.EntAiCardOnceWhereInput & { userId: string }, 号?: string): Promise<void> {
  if (!新功能开着(出卡留底功能键)) {
    await prisma.entAiCardOnce.deleteMany({ where });
    return;
  }
  let 查错 = false; // 留痕没查出来：照旧删最近那条（能重新写），但不知道撤的是哪张，不标
  const 痕卡 = 号 ? await 留痕卡号(where.userId, 号).catch(() => { 查错 = true; return undefined; }) : undefined;
  // 找到了留痕但上面没卡号：撤的这次不是从带号的卡写的，别张的记号一条不动
  if (痕卡 === null) return;
  const key = 痕卡 ? `${痕卡}:1` : (await prisma.entAiCardOnce.findFirst({ where, select: { key: true }, orderBy: { at: "desc" } }).catch(() => null))?.key;
  const 删 = await prisma.entAiCardOnce.deleteMany({ where: key ? { ...where, key } : where });
  if (key && 删.count && !查错) await 记撤销(where.userId, [key.replace(/:1$/, "")]);
}
/** 确认那条留痕上记的卡号；没这条留痕返回 undefined，有留痕没卡号返回 null */
async function 留痕卡号(userId: string, 号: string): Promise<string | null | undefined> {
  const 痕 = await prisma.auditLog.findFirst({ where: { id: 号, userId, action: "ai_apply" }, select: { detail: true } });
  return 痕 ? 认卡号((JSON.parse(痕.detail ?? "{}") as { 卡号?: unknown }).卡号) : undefined;
}
/** 补画像卡不记记号，撤完凭写入留痕里的卡号去标留底 */
export async function 画像卡撤了(userId: string, u: object): Promise<void> {
  if (!新功能开着(出卡留底功能键)) return;
  try {
    const 行 = await prisma.auditLog.findMany({ where: { userId, action: "ai_apply", detail: { contains: `"撤":${JSON.stringify(撤键(u))}` } }, select: { detail: true }, take: 5 });
    await 记撤销(userId, 行.flatMap((x) => 认卡号((JSON.parse(x.detail ?? "{}") as { 卡号?: unknown }).卡号) ?? []));
  } catch { /* 留底而已，不影响已经撤成的 */ }
}

/** 撤销成功：同一张卡能重新写 */
export async function 删卡记号(userId: string, 记录id: string, 号?: string): Promise<void> {
  await 删记号们({ userId, OR: ["记录", "跟进"].map((格) => ({ result: { contains: `"${格}":${JSON.stringify(记录id)}` } })) }, 号);
}

/** 只删这一张卡的记号（T-1463：记号的记录是项目，按记录删会连同项目的别的卡一起删） */
export async function 删本卡记号(userId: string, key: string): Promise<void> {
  await 删记号们({ userId, key });
}

/** 出卡时发一个随机编号，跟着这张卡走；重新出的卡是新号 */
export const 发卡号 = <T extends object>(卡: T): T & { 卡号: string } => ({ ...卡, 卡号: randomUUID() });
/** 正在确认的这张卡的编号：写进 ai_apply 留痕，重开对话时凭它认写成过（T-1559） */
export const 本次卡号 = 全进程上下文<string>("AI本次卡号");
export const 留痕带号 = (撤销?: object): { 卡号?: string; 撤?: string } => {
  const 卡号 = 本次卡号.getStore();
  return 卡号 ? { 卡号, ...(撤销 ? { 撤: 撤键(撤销) } : {}) } : {};
};
/** 撤销留痕和写入留痕靠它对上：有号的认号，有记录的认记录，改状态认「客户 + 哪一格 + 改成什么」 */
export function 撤键(u: object): string {
  const x = u as { 号?: string; id?: string; customerId?: string; field?: string; 改成?: string };
  return x.号 ?? x.id ?? `${x.customerId}:${x.field}:${x.改成}`;
}
export const 认卡号 = (v: unknown): string | null => (typeof v === "string" && v && v.length <= 200 ? v : null);

/** 同一进程里同一张卡的几次确认排成一队，后到的看得到先到的记号；跨进程靠唯一键 */
const 队 = () => 全进程一份("队@ai-card-once", () => new Map<string, Promise<unknown>>());
export function 排队办<T>(k: string, 做: () => Promise<T>): Promise<T> {
  const 本 = (队().get(k) ?? Promise.resolve()).catch(() => {}).then(做);
  队().set(k, 本);
  void 本.then(() => {}, () => {}).then(() => { if (队().get(k) === 本) 队().delete(k); });
  return 本;
}
