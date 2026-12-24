/**
 * 企业版导入：WhatsApp 列多认出的号（待写.另号）写之前再查一次有没有别的客户占着（T-0982 审后修；号码全公司唯一 P-全局-09）。
 * 和主号那一路（contact-dedupe.ts 全公司查号 / 跨类查 + 还没收尾的待补行）同一个比法，但一段只查一组，不逐行查库
 */
import type { Prisma } from "@/generated/prisma";
import { 按原值比的种类SQL, 跨类SQL, 跨类键 } from "../enterprise/contact-dedupe";
import { 号键变体 } from "../enterprise/customer-v2";
import { 号键SQL } from "../phone-dedupe";
import type { 待写 } from "./types";

/** 号的 跨类键 → 占着它的在用客户 id */
export type 占用表 = ReadonlyMap<string, ReadonlySet<string>>;

/** 一次查几个号：参数个数压在 SQLite 上限以内 */
const 每组 = 200;
const 占位 = (n: number) => Array.from({ length: n }, () => "?").join(", ");

export async function 另号占用(tx: Prisma.TransactionClient, 段: readonly 待写[], 待补: { entity: string; kind: string }): Promise<占用表> {
  const 键们 = [...new Set(段.flatMap((w) => (w.实体 === "customer" && !w.没变 ? (w.另号 ?? []) : [])).map((x) => 跨类键(x).键).filter(Boolean))];
  const 出 = new Map<string, Set<string>>();
  if (!键们.length) return 出;
  const 要 = new Set(键们);
  const 记 = (v: string | null | undefined, customerId: string) => {
    const 键 = v ? 跨类键(v).键 : "";
    if (!要.has(键)) return;
    const 有 = 出.get(键);
    if (有) 有.add(customerId);
    else 出.set(键, new Set([customerId]));
  };
  for (let i = 0; i < 键们.length; i += 每组) {
    const 组 = 键们.slice(i, i + 每组);
    const 变体 = 组.flatMap(号键变体);
    const 号键们 = [...变体, ...变体.map((x) => `00${x}`)];
    const 原样们 = [...号键们, ...变体.map((x) => `+${x}`)];
    for (const r of await tx.contactMethod.findMany({
      where: { numberKey: { in: 原样们 }, kind: { not: "telegram" }, NOT: { kind: { startsWith: "custom:" } } },
      select: { customerId: true, numberKey: true },
    })) 记(r.numberKey, r.customerId);
    for (const r of await tx.$queryRawUnsafe<{ customerId: string; value: string }[]>(
      `SELECT "customerId", "value" FROM "ContactMethod" WHERE ${按原值比的种类SQL} AND ${号键SQL('"value"')} IN (${占位(号键们.length)})`, ...号键们)) 记(r.value, r.customerId);
    const 人 = await tx.$queryRawUnsafe<{ id: string }[]>(跨类SQL.联系人号键(号键们.length, 原样们.length), ...号键们, ...原样们, ...号键们);
    if (人.length) for (const r of await tx.contact.findMany({ where: { id: { in: 人.map((x) => x.id) }, deletedAt: null }, select: { customerId: true, phone: true, wechat: true } })) {
      记(r.phone, r.customerId);
      记(r.wechat, r.customerId);
    }
    const 档 = [
      ...(await tx.$queryRawUnsafe<{ id: string }[]>(跨类SQL.档案原样(原样们.length), ...原样们, ...原样们, ...原样们)),
      ...(await tx.$queryRawUnsafe<{ id: string }[]>(跨类SQL.档案号键(号键们.length), ...号键们, ...号键们)),
    ];
    if (档.length) for (const r of await tx.customerExtra.findMany({ where: { customerId: { in: 档.map((x) => x.id) } }, select: { customerId: true, email: true, wechat: true, whatsapp: true, alibabaId: true } }))
      for (const v of [r.email, r.wechat, r.whatsapp, r.alibabaId]) 记(v, r.customerId);
    // 别的行、别的批次刚建的客户，号还没落到联系人（targetId = 跨类键）
    for (const r of await tx.entImportRow.findMany({ where: { ...待补, targetId: { in: 组 } }, select: { externalId: true, targetId: true } })) 记(r.targetId, r.externalId);
  }
  // 回收站里的不算（同主号那一路）
  const 在用 = new Set((await tx.customer.findMany({ where: { id: { in: [...new Set([...出.values()].flatMap((s) => [...s]))] }, deletedAt: null }, select: { id: true } })).map((c) => c.id));
  for (const [键, ids] of 出) {
    for (const id of ids) if (!在用.has(id)) ids.delete(id);
    if (!ids.size) 出.delete(键);
  }
  return 出;
}

/** 这个号被别的客户占着吗（除了 = 更新时排除自己） */
export function 被占(表: 占用表 | undefined, 号: string, 除了?: string): boolean {
  return [...(表?.get(跨类键(号).键) ?? [])].some((id) => id !== 除了);
}
