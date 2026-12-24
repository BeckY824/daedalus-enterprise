/**
 * 建议成交价（T-1056）：存价、比价、低价附同意。现值在 EntProjectFinance，每次改价 / 低价在 EntPriceLog 留一行。
 * 价只从这里出：别的列表、导出、搜索、首页 AI 都不读这两张表；操作日志里不写数。
 */
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 读低价办法 } from "./settings";
import { 看全部, 凭证写 } from "@/lib/team-scope";
import { 是币种 } from "@/lib/currency";
import { 读组织 } from "@/lib/enterprise/org";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 能办 } from "@/lib/enterprise/finance-people";
import { notify } from "@/lib/enterprise/notify";
import { 存附件, 附件文件 } from "@/lib/attachments";
import { 是图片, 规整文件名, 超限说明, 每条最多 } from "@/lib/attachment-rules";
import fs from "node:fs";
import { 财务名单们 } from "../finance-required-db";
import { 财务板块开着 } from "./switch";
import { 按身份写 } from "./write";
import { 改价记录们 } from "./price-read";
import { 能看建议价, 比价, 币种不同话, 不能低于话, type 低价办法, type 比价步 } from "./price-rules";

export const 不能看建议价话 = "只有项目负责人、财务和系统管理员能看、能改建议成交价";

type 比价库 = Pick<Prisma.TransactionClient, "entProjectFinance" | "entPriceLog" | "setting">;

async function 比一下(db: 比价库, projectId: string, 成交: { amount: number | null | undefined; currency: string }) {
  const f = await db.entProjectFinance.findUnique({ where: { projectId }, select: { suggestedPrice: true, suggestedCurrency: true, priceAt: true } });
  if (f?.suggestedPrice == null || !f.suggestedCurrency) return { 结果: "不用比" as const };
  const 同意们 = await db.entPriceLog.findMany({ where: { projectId, kind: "低价" }, select: { price: true, currency: true, dealAmount: true, createdAt: true } });
  return 比价({ price: f.suggestedPrice, currency: f.suggestedCurrency, priceAt: f.priceAt }, 成交, 同意们, await 读低价办法(db));
}

/**
 * 所有改成交金额的写入口都问这一句（改项目、录合同、对账导入、首页 AI、接口直接调都经过它们）：回拦截话 = 别写，null = 放行。
 * 话里不带价。调用方要先判过这个人能写这张单，不然能拿它探价
 */
export async function 查低价(db: 比价库, projectId: string, 成交: { amount: number | null | undefined; currency: string }): Promise<string | null> {
  if (!财务板块开着()) return null;
  const r = await 比一下(db, projectId, 成交);
  return r.结果 === "低" ? r.拦 : null;
}

type 项目钱 = { amount: number; currency: string; contractAmount?: number | null; contractCurrency?: string | null };
/** 改项目那一路：这次动了预计成交金额或项目上那格合同金额才比；清成空 / 0 = 没填，不比 */
export async function 改项目低价话(db: 比价库, projectId: string, 变了: readonly string[], 新: 项目钱): Promise<string | null> {
  if (!财务板块开着()) return null;
  if ((变了.includes("amount") || 变了.includes("currency")) && 新.amount > 0) {
    const 话 = await 查低价(db, projectId, 新);
    if (话) return 话;
  }
  if ((变了.includes("contractAmount") || 变了.includes("contractCurrency")) && 新.contractAmount != null && 新.contractAmount > 0) {
    return 查低价(db, projectId, { amount: 新.contractAmount, currency: 新.contractCurrency || 新.currency });
  }
  return null;
}

export type 建议价页 =
  | { 能看: false; 已附同意: boolean }
  | {
      能看: true; 价: { price: number; currency: string; quotedBy: string } | null; 成交: { amount: number; currency: string };
      提示: string | null; 办法: 低价办法;
      记录: { id: string; kind: string; moment: string | null; price: number | null; currency: string | null; quotedBy: string | null; dealAmount: number | null; reason: string | null; createdAt: string; 图: string[] }[];
    };

/** 卡片用。关着、项目看不到 = null；看不了价的人只拿到「已附同意」一个是否 */
export async function 读建议价(me: 谁, projectId: string): Promise<建议价页 | null> {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  const 看得见 = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
  const p = await 看全部(() => prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { ownerId: true, pooledAt: true, amount: true, currency: true } }));
  if (!p || (!看得见 && !能办("财务", me, org))) return null;
  const 读出 = await 改价记录们(projectId, me, org);
  if (!能看建议价(me, p, org) || !读出?.全) return { 能看: false, 已附同意: !!读出?.已附同意 };
  const [f, 办法] = await Promise.all([
    看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId }, select: { suggestedPrice: true, suggestedCurrency: true, quotedBy: true } })),
    读低价办法(),
  ]);
  const 价 = f?.suggestedPrice != null && f.suggestedCurrency ? { price: f.suggestedPrice, currency: f.suggestedCurrency, quotedBy: f.quotedBy ?? "" } : null;
  const r = 价 && p.amount > 0 ? await 看全部(() => 比一下(prisma, projectId, p)) : null;
  return {
    能看: true, 价, 成交: { amount: p.amount, currency: p.currency }, 办法,
    提示: r?.结果 === "币种不同" ? 币种不同话 : r?.结果 === "低" ? r.拦 : null,
    记录: 读出.记录们.map(({ byUserId: _, createdAt, 截图, ...x }) => ({ ...x, createdAt: createdAt.toISOString(), 图: 截图 })).reverse(),
  };
}

type 结果 = { ok: true } | { ok: false; error: string };
const 拒 = (error: string): 结果 => ({ ok: false, error });
type 操作人 = 谁 & { name: string };

/** 能看价的人才能写；返回项目。财务 / 系统管理员改别人的单走 按身份写 */
async function 开头(me: 操作人, projectId: unknown) {
  if (!财务板块开着()) return 拒("财务板块没打开");
  const org = await 读组织();
  const p = await 看全部(() => prisma.project.findFirst({ where: { id: String(projectId ?? ""), deletedAt: null }, select: { id: true, name: true, ownerId: true, pooledAt: true } }));
  if (!p || !能看建议价(me, p, org)) return 拒(不能看建议价话);
  const 写 = <T,>(fn: () => Promise<T>) => (能办("财务", me, org) ? 按身份写("财务", me, org, fn) : fn());
  return { p, org, 写 };
}

const 记日志 = (tx: Pick<Prisma.TransactionClient, "auditLog">, me: 操作人, p: { id: string; name: string }, action: string, 摘要: string) =>
  tx.auditLog.create({ data: { userId: me.id, userName: me.name, action, entity: "Project", entityId: p.id, summary: `${摘要}（${p.name}）`, detail: JSON.stringify({ 金额: "已隐藏" }) } });

const 正数 = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null);

export async function 存建议价(me: 操作人, projectId: string, x: { price?: unknown; currency?: unknown; quotedBy?: unknown }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  const price = 正数(x?.price);
  if (price == null) return 拒("建议成交价要大于 0");
  if (!是币种(x.currency)) return 拒("币种不认得");
  const quotedBy = typeof x.quotedBy === "string" ? x.quotedBy.trim().slice(0, 50) : "";
  if (!quotedBy) return 拒("写一下这个价是谁报的");
  const currency = x.currency, { p } = 头;
  return 头.写(() => prisma.$transaction(async (tx) => {
    const 旧 = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { suggestedPrice: true, suggestedCurrency: true, quotedBy: true } });
    if (旧 && 旧.suggestedPrice === price && 旧.suggestedCurrency === currency && 旧.quotedBy === quotedBy) return { ok: true as const };
    const 值 = { suggestedPrice: price, suggestedCurrency: currency, quotedBy, priceById: me.id, priceAt: 现在 };
    await tx.entProjectFinance.upsert({ where: { projectId: p.id }, create: { projectId: p.id, ...值 }, update: 值 });
    await tx.entPriceLog.create({ data: { projectId: p.id, kind: "改价", price, currency, quotedBy, byUserId: me.id, createdAt: 现在 } });
    await 记日志(tx, me, p, "price-set", "改了建议成交价");
    return { ok: true as const };
  }));
}

export type 同意图 = { name: string; mime: string; 字节: Uint8Array };
const 满了话 = `一个项目最多挂 ${每条最多} 个附件，先删掉几个不要的`;
/** 单张不超过 20 MB、只收图片：回拒绝话，null = 收 */
function 图不收(f: 同意图): string | null {
  const 名 = 规整文件名(f.name);
  if (!是图片(f.mime) || !f.字节.byteLength) return `「${名}」不是图片，这里只收图片`;
  return 超限说明(名, f.字节.byteLength);
}

const 挂图 = async (tx: Prisma.TransactionClient, me: 操作人, projectId: string, priceLogId: string, 图: 同意图) =>
  (await 存附件(tx as unknown as PrismaClient, { 挂在: { projectId, priceLogId } as unknown as { projectId: string }, name: 规整文件名(图.name), mime: 图.mime, 字节: 图.字节, userId: me.id })).id;

/** 低于建议价：写原因、附定价人同意的截图，记一行、通知财务（通知里不写价）。之后再保存金额就放行 */
export async function 附同意(
  me: 操作人, projectId: string,
  x: { moment?: unknown; amount?: unknown; currency?: unknown; reason?: unknown; 图: 同意图[] }, 现在: Date = new Date(),
): Promise<结果 & { 记录号?: string }> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  const { p, org } = 头;
  const moment: 比价步 | null = x.moment === "填预计金额" || x.moment === "签合同" ? x.moment : null;
  if (!moment) return 拒("是哪一步低于建议成交价？");
  const amount = 正数(x.amount);
  if (amount == null) return 拒("成交金额要大于 0");
  if (!是币种(x.currency)) return 拒("币种不认得");
  const currency = x.currency;
  const reason = typeof x.reason === "string" ? x.reason.trim().slice(0, 500) : "";
  if (!reason) return 拒("写一下为什么低于建议成交价");
  if (!x.图.length) return 拒("附上定价人同意的截图");
  const 不收 = x.图.map(图不收).find(Boolean);
  if (不收) return 拒(不收);
  const 存了: string[] = [];
  let 记录号 = "";
  try {
    const r = await 头.写(() => 凭证写(() => prisma.$transaction(async (tx) => {
      const f = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { suggestedPrice: true, suggestedCurrency: true, quotedBy: true } });
      if (f?.suggestedPrice == null) return 拒("还没填建议成交价，不用附");
      if (f.suggestedCurrency !== currency) return 拒(币种不同话);
      if (Math.round(amount * 100) >= Math.round(f.suggestedPrice * 100)) return 拒("没有低于建议成交价，不用附");
      if ((await 读低价办法(tx)) === "一律不能低于") return 拒(不能低于话);
      if ((await tx.attachment.count({ where: { projectId: p.id } })) + x.图.length > 每条最多) return 拒(满了话);
      const log = await tx.entPriceLog.create({ data: { projectId: p.id, kind: "低价", moment, price: f.suggestedPrice, currency, quotedBy: f.quotedBy, dealAmount: amount, reason, byUserId: me.id, createdAt: 现在 } });
      记录号 = log.id;
      for (const 图 of x.图) 存了.push(await 挂图(tx, me, p.id, log.id, 图));
      await 记日志(tx, me, p, "price-low", "低于建议成交价，附了同意截图");
      return { ok: true as const };
    })));
    if (!r.ok) return r;
  } catch (e) {
    for (const id of 存了) fs.rmSync(附件文件(id), { force: true });
    throw e;
  }
  await 通知财务(org, p, moment, 记录号);
  return { ok: true, 记录号 };
}

/** 一次传好几张：首张走 附同意 建记录，后面的逐张补进同一条。只能补自己建的那条 */
export async function 补同意图(me: 操作人, projectId: string, 记录号: string, 图: 同意图): Promise<结果 & { 记录号?: string }> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  const { p } = 头;
  const 不收 = 图不收(图);
  if (不收) return 拒(不收);
  return 头.写(() => 凭证写(() => prisma.$transaction(async (tx) => {
    const log = await tx.entPriceLog.findFirst({ where: { id: 记录号, projectId: p.id, kind: "低价", byUserId: me.id }, select: { id: true } });
    if (!log) return 拒("这条同意记录找不到了，刷新看看");
    if ((await tx.attachment.count({ where: { projectId: p.id } })) >= 每条最多) return 拒(满了话);
    await 挂图(tx, me, p.id, log.id, 图);
    return { ok: true as const, 记录号: log.id };
  })));
}

async function 通知财务(org: 组织 | null, p: { id: string; name: string }, moment: 比价步, 记录号: string) {
  try {
    await notify((await 财务名单们(prisma, org)).map((x) => x.id), {
      kind: "财务待办",
      title: `项目「${p.name}」低于建议成交价继续（${moment}）`,
      body: "负责人写了原因、附了同意截图，请到项目页查看。",
      link: `/projects/${p.id}`,
      key: `price-low:${记录号}`,
    });
  } catch (e) {
    console.warn("[建议成交价] 通知财务没发出：", e);
  }
}
