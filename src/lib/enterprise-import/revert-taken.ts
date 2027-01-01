/**
 * 撤回后再恢复：写回之前查号有没有被别家占着（号码全公司唯一 P-全局-09，T-0982）。电话、邮箱、微信、客户行的 WhatsApp 都查，自己这家占着的不算。
 * 被占的那格不写回并写明（客户行的邮箱例外：照写回，只写明和谁相同）；导入记录、对照行跟着实写的记，对照行指纹打「有格没写」标记，号让出来后再导能补上
 */
import type { Prisma } from "@/generated/prisma";
import { 记号码, 跨类键, type 验好的号 } from "../enterprise/contact-dedupe";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 看全部 } from "../team-scope";
import { 分段查 } from "../sql-chunk";
import { 号码行, 待补行 } from "./apply";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 打码 } from "./sample-mask";
import { 金额没写标记, 金额没写指纹 } from "./amount-mark";
import { 解 } from "./revert-parts";
import { 号占用, 占着的, 占上, 清号, 另号键, 记另号, type 占用表 } from "./wa-taken";
import type { 值表 } from "./values";

type Tx = Prisma.TransactionClient;
type 回收行 = Prisma.EntTrashGetPayload<object>;
type 记的行 = Prisma.EntImportRowGetPayload<object>;
type 引用行 = Prisma.EntExternalRefGetPayload<object>;

/** 表 = 这一段要写回的号被谁占着；话 = 正在恢复的这一条哪几格没写回 */
export type 号查 = { 表: 占用表; 话: string[] };

/** 客户的后三格在外贸档案那一行（T-1060）：建回时在快照的 extra 里，改回时和电话平铺 */
const 号格 = { customer: [["phone", "号码"], ["email", "邮箱"], ["wechat", "微信"], ["whatsapp", "WhatsApp"]], contact: [["phone", "电话"], ["email", "邮箱"], ["wechat", "微信"]] } as const;
const 带池显名列 = { ...显名列, pool: { select: { customerId: true } } } as const;
/** 占着它的那家可能在公海，原因里不带原号：微信留头 2 位，电话、邮箱同样例打码 */
const 藏号 = (叫法: string, 号: string) => (叫法 === "微信" ? `${号.slice(0, 2)}***` : 打码(号));
const 没写回话 = (叫法: string, 号: string) => `${叫法}「${藏号(叫法, 号)}」已经是别的客户的号码，恢复时没写回；别的照常恢复`;

/** 这一段回收区要写回的号一次查完：建回的取快照，改回的取当时写进去的 */
export async function 段占用(tx: Tx, 段: readonly 回收行[]): Promise<占用表> {
  const 行们 = await 分段查(段.flatMap((t) => (t.rowId ? [t.rowId] : [])), (批) => tx.entImportRow.findMany({ where: { id: { in: 批 } }, select: { id: true, kind: true, written: true } }));
  const 行表 = new Map(行们.map((r) => [r.id, r]));
  return 号占用(tx, 段.flatMap((t) => {
    const r = t.rowId ? 行表.get(t.rowId) : null;
    if (!r || (t.entity !== "customer" && t.entity !== "contact")) return [];
    const 值 = 解<值表>(r.kind === "create" ? t.data : r.written, {});
    const 档 = r.kind === "create" ? (值 as { extra?: 值表 | null }).extra : 值;
    const 另号 = t.entity === "customer" ? 号格.customer.flatMap(([格]) => (格 === "phone" ? [] : [清号(格, 档?.[格])])).filter(Boolean) : [];
    return [{ 实体: t.entity, 值, 另号 }];
  }), 待补行);
}

/** 对照行「上次已写」里去掉这个号（电话、另号）；返回动没动 */
function 去号(written: 值表, 号: string): { 值: 值表; 动了: boolean } {
  const 键 = 跨类键(号).键;
  const 同 = (x: unknown) => !!x && 跨类键(String(x)).键 === 键;
  const 另 = 解<string[]>(String(written[另号键] ?? ""), []);
  const 余另 = 另.filter((x) => !同(x));
  const 去电话 = 同(written.phone);
  if (!去电话 && 余另.length === 另.length) return { 值: written, 动了: false };
  const 值 = 记另号(written, 余另);
  if (去电话) delete 值.phone;
  return { 值, 动了: true };
}
const 打标记 = (指纹: string) => (指纹.startsWith(金额没写指纹) ? 指纹 : 金额没写标记(指纹));

/** 这家客户的号没记回：客户那条对照行也不算写过 */
async function 客户对照去号(tx: Tx, customerId: string, 号: string): Promise<void> {
  for (const ref of await tx.entExternalRef.findMany({ where: { entity: "customer", targetId: customerId } })) {
    const 出 = 去号(解<值表>(ref.written, {}), 号);
    if (出.动了) await tx.entExternalRef.update({ where: { id: ref.id }, data: { written: JSON.stringify(出.值), fingerprint: 打标记(ref.fingerprint) } });
  }
}

/**
 * 写回之前拦：被别家占着的格，建回的从快照置空（值 = 快照），改回的从要写的里去掉（值 = 写回）。
 * 原对照 只有改回那一支传（对照行那格退回写之前的值）。row、存的对照 就地改，调用方照着往下写。
 * 没清过的老微信号先清：要写回的、导入记录、对照行一起换成干净的（只换一处，再撤会说「又改过」）
 */
export async function 恢复拦号(tx: Tx, 查: 号查 | undefined, e: string, customerId: string, 值: Record<string, unknown>, row: 记的行, 存的对照: 引用行 | null, 改回?: { 原对照: 引用行 | null }): Promise<void> {
  if (!查 || (e !== "customer" && e !== "contact")) return;
  const 实写 = 解<值表>(row.written, {});
  let 对照值 = 解<值表>(存的对照?.written ?? null, {});
  let 有 = false;
  let 清过 = false;
  for (const [格, 叫法] of 号格[e]) {
    const 装 = e === "customer" && 格 !== "phone" && !改回 ? (值.extra as Record<string, unknown> | null | undefined) : 值;
    if (!装) continue;
    const 号 = 清号(格, 装[格]);
    if (!号) continue;
    if (格 === "wechat" && 号 !== 装[格]) {
      装[格] = 号;
      if (格 in 实写) 实写[格] = 号;
      if (格 in 对照值) 对照值[格] = 号;
      清过 = true;
    }
    const 别家 = 占着的(查.表, 号, customerId);
    if (!别家.length) {
      占上(查.表, [号], customerId);
      continue;
    }
    // 客户行的邮箱本来就允许两家共用（正常导入照写）：恢复照原样写回，只写明
    if (e === "customer" && 格 === "email") {
      const c = await tx.customer.findUnique({ where: { id: 别家[0] }, select: 带池显名列 });
      查.话.push(`邮箱「${藏号("邮箱", 号)}」和「${c ? 公海名打码(客户显名(c), !!c.pool) : 别家[0]}」同一个邮箱`);
      continue;
    }
    有 = true;
    查.话.push(没写回话(叫法, 号));
    if (改回) {
      delete 值[格];
      delete 实写[格];
      const 旧 = 解<值表>(改回.原对照?.written ?? null, {});
      if (格 in 旧) 对照值[格] = 旧[格];
      else delete 对照值[格];
    } else {
      装[格] = e === "customer" && 格 === "phone" ? "" : null;
      实写[格] = null;
      对照值[格] = null;
    }
    if (e === "customer") 对照值 = 去号(对照值, 号).值;
    else await 客户对照去号(tx, customerId, 号);
  }
  if (!有 && !清过) return;
  row.written = JSON.stringify(实写);
  await tx.entImportRow.update({ where: { id: row.id }, data: { written: row.written } });
  if (存的对照) Object.assign(存的对照, { written: JSON.stringify(对照值), fingerprint: 有 ? 打标记(存的对照.fingerprint) : 存的对照.fingerprint });
}

/**
 * 撤回后恢复：落号时记进子表的那几个号再记回那位联系人身上（联系人、客户还在才记）。
 * 被别家占着的不记、行留着「撤了」，返回给调用方列进「留下」
 */
export async function 恢复补的子表号(tx: Tx, 批次Id: string) {
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: 号码行, kind: "create", undo: "撤了" } });
  const 表 = await 号占用(tx, 行们.map((r) => ({ 实体: "customer" as const, 值: { phone: 解<验好的号 | null>(r.written, null)?.值 ?? "" } })), 待补行);
  const 留: { 实体: "customer"; 外部ID: string; 名称: string; 原因: string }[] = [];
  for (const r of 行们) {
    const 号 = 解<验好的号 | null>(r.written, null);
    const 人 = await tx.contact.findFirst({ where: { id: r.targetId, customerId: r.externalId, deletedAt: null }, select: { id: true } });
    if (号?.键 && 人) {
      if (占着的(表, 号.值, r.externalId).length) {
        await 客户对照去号(tx, r.externalId, 号.值);
        const c = await tx.customer.findUnique({ where: { id: r.externalId }, select: 带池显名列 });
        留.push({ 实体: "customer", 外部ID: "", 名称: c ? 公海名打码(客户显名(c), !!c.pool) : r.externalId, 原因: 没写回话("号码", 号.值) });
        continue;
      }
      await 看全部(() => 记号码(tx, { 已有: r.externalId }, r.targetId, 号));
      占上(表, [号.值], r.externalId);
    }
    await tx.entImportRow.update({ where: { id: r.id }, data: { undo: null } });
  }
  return 留;
}
