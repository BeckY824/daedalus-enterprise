/**
 * 导入名单撞上同事的老客户：那几行整行跳过，给负责人发一条站内通知（T-1433）。
 * 落库提交之后整次只跑一回（分段导入在最后一趟按整份表算），同一位负责人合成一条。只读客户，不改任何字段、不建沟通 / 线索。
 * 设置 → 导入那边（hit-report.ts，T-1554）认人和发通知也用这里的两个函数。
 */
import { 分段查 } from "@/lib/sql-chunk";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 同阿里条件, 同微信条件, 同邮箱条件 } from "@/lib/email-dedupe";
import { 撞已有客户 } from "@/lib/enterprise-import/clean";
import { 名键, 归档号键 } from "@/lib/biz-core/name-key";
import type { 导入查重索引 } from "@/lib/enterprise-import/dedup";
import type { 一行 } from "@/lib/import/plan";
import { 号键 } from "@/lib/phone";
import { 是占位号 } from "@/lib/placeholder-phone";
import { notify } from "@/lib/enterprise/notify";
import { 读组织 } from "@/lib/biz-core/org";
import { 离职直属上级 } from "@/lib/project-core/org-core";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 全称或显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 北京日 } from "@/lib/biz-core/cn-workday";

export const 导入撞客户通知种类 = "导入撞客户";
const 一行字数 = 300;
const 正文列几位 = 10;
/** 通知正文存 2000 字，列多位时每位分着用 */
const 正文总字数 = 1700;

/** 一位被撞上的老客户：凭什么一样、名单里头一行写的来源和备注、撞它的行号 */
export type 撞上 = { 依据: string; 来源?: string | null; 备注?: string | null; 行号: number[] };
type 查重表 = Parameters<typeof 撞已有客户>[0];

/** 这个名字和这些号撞上哪几位：先按号取全部，没有再按名（同名不同号的不算）。只给已经判了撞的行用；直接取键，不遍历整张表 */
export function 撞的哪几位(查重: 查重表, 名: string, 号们: readonly (string | null | undefined)[]): { ids: string[]; 依据: string } | null {
  const 按号 = new Set<string>();
  for (const 段 of 号们.flatMap((v) => String(v ?? "").split(/[,，;；/、\n]+/))) {
    if (是占位号(段)) continue;
    const k = 归档号键(段);
    for (const id of (k ? 查重.归档号?.get(k) : undefined) ?? (段.trim() ? 查重.客户号.get(号键(段.trim())) : undefined) ?? []) 按号.add(id);
  }
  if (按号.size) return { ids: [...按号], 依据: "号码一样" };
  const 按名 = 名 ? (查重.客户名.get(名键(名)) ?? []).filter((id) => 撞已有客户({ 客户名: new Map([[名键(名), [id]]]), 客户号: 查重.客户号, 归档号: 查重.归档号 }, 名, 号们)) : [];
  return 按名.length ? { ids: 按名, 依据: "名字一样，请核对是不是同一家" } : null;
}

/** 这一行撞上哪几位已有客户、凭什么一样。和整行跳过用的是同一套查重（查已有客户） */
async function 撞到谁(查重: 导入查重索引, r: 一行, 本批: ReadonlySet<string>): Promise<{ ids: string[]; 依据: string } | null> {
  const 名 = r.值.name ?? "";
  const 号们 = [r.值.phone, r.值.whatsapp, ...(r.另号 ?? [])];
  // 号和名字只算真撞上的行：排好 已经拿同一份索引比过、标了 撞已有
  const 中 = r.撞已有 ? 撞的哪几位(查重, 名, 号们) : null;
  if (中) return 中;
  // 没电话的行（外贸）按邮箱 / 微信 / 阿里 ID 认
  const { phone, email, wechat, alibabaId } = r.值;
  if (phone || !(email || wechat || alibabaId)) return null;
  const where = email ? await 同邮箱条件(prisma, email) : wechat ? await 同微信条件(prisma, wechat) : await 同阿里条件(prisma, alibabaId!);
  const ids = (await 看全部(async () => prisma.customer.findMany({ where, select: { id: true } }))).map((c) => c.id).filter((id) => !本批.has(id));
  return ids.length ? { ids, 依据: email ? "邮箱一样" : wechat ? "微信一样" : "阿里 ID 一样" } : null;
}

const 截 = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 带回负责人这次真收到提醒的那些行号（没有就什么都不带）。没有查重索引（不是企业版、分段还没导完）不发；出什么错都不让导入失败 */
export async function 提醒撞上的负责人(入: { 行: readonly 一行[]; 查重: 导入查重索引 | null; batchId: string; 操作人: string }): Promise<{ 已提醒行?: number[] }> {
  const 查重 = 入.查重;
  if (!查重) return {};
  try {
    const 本批 = new Set((await prisma.importRow.findMany({ where: { batchId: 入.batchId, kind: "create" }, select: { customerId: true } })).map((x) => x.customerId));
    const 客户们 = new Map<string, 撞上>();
    for (const r of 入.行) {
      if (r.进不了) continue;
      const 中 = await 撞到谁(查重, r, 本批);
      for (const id of 中?.ids ?? []) {
        const 有 = 客户们.get(id);
        if (有) 有.行号.push(r.行号);
        else 客户们.set(id, { 依据: 中!.依据, 来源: r.值.channelName, 备注: r.值.remark, 行号: [r.行号] });
      }
    }
    const 提醒过 = await 发给负责人们(客户们, 入.操作人);
    return 提醒过.size ? { 已提醒行: [...提醒过] } : {};
  } catch (e) {
    console.warn("[导入提醒负责人] 没发成：", e instanceof Error ? e.message : e);
    return {};
  }
}

/** 客户们 → 按负责人合成一条 → 发。公海、回收站里的不发，停用的给上级，导入人自己不发；打码 = 名字是一串号码的不露整号；带回真发出去的行号 */
export async function 发给负责人们(客户们: ReadonlyMap<string, 撞上>, 操作人: string, 打码 = false): Promise<Set<number>> {
  const 提醒过 = new Set<number>();
  if (!客户们.size) return 提醒过;
  const 档 = await 分段查([...客户们.keys()], (段) => 看全部(async () => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: null, pool: null }, select: { ...显名列, salesOwnerId: true } })));
  const 档of = new Map(档.map((c) => [c.id, c]));
  const 名of = (id: string) => 公海名打码(全称或显名(档of.get(id)!), 打码);
  const org = await 读组织();
  const 按人 = new Map<string, string[]>();
  for (const id of 客户们.keys()) {
    const 主 = 档of.get(id)?.salesOwnerId;
    if (!主 || 主 === 操作人) continue;
    const 上 = org.成员.has(主) ? 主 : 离职直属上级(org, 主);
    // 轮到导入人自己收的不发（含停用负责人的上级就是导入人）
    for (const 人 of (上 ? [上] : 系统管理员们(org)).filter((x) => x !== 操作人)) 按人.set(人, [...(按人.get(人) ?? []), id]);
  }
  for (const [人, ids] of 按人) {
    const 列 = ids.slice(0, 正文列几位);
    const 限 = Math.min(一行字数, Math.floor(正文总字数 / 列.length));
    const 段 = 列.map((id) => {
      const { 依据, 来源, 备注, 行号 } = 客户们.get(id)!;
      const 内容 = [来源 && `来源：${来源}`, 备注 && `备注：${备注}`].filter(Boolean).join("；");
      return [`「${名of(id)}」（${依据}${行号.length > 1 ? `，名单里有 ${行号.length} 行` : ""}）`, 截(内容, 限)].filter(Boolean).join(" ");
    });
    const title = ids.length === 1 ? `导入名单里又出现了你的客户「${名of(ids[0])}」` : `导入名单里又出现了你的客户，共 ${ids.length} 位`;
    const body = 段.join("\n");
    // 同一天同样的内容只发一次
    const key = `导入撞客户:${北京日(new Date())}:${createHash("sha1").update(`${title}\n${body}\n${ids.join()}`).digest("hex").slice(0, 16)}`;
    const 新 = await notify([人], { kind: 导入撞客户通知种类, title, body, link: ids.length === 1 ? `/customers/${ids[0]}` : "/customers", key });
    if (新) for (const id of ids) 客户们.get(id)!.行号.forEach((n) => 提醒过.add(n));
  }
  return 提醒过;
}
