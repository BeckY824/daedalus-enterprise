/**
 * 企业版导入：客户那几个号（电话列、WhatsApp 列多认出的 待写.另号）写之前再查一次有没有别的客户占着（T-0982 审后修；号码全公司唯一 P-全局-09）。
 * 和手工录入那一路（contact-dedupe.ts 全公司查号 / 跨类查 + 还没收尾的待补行）同一个比法，但一段只查一组，不逐行查库。
 * 同一段里前面几行刚占上的号，由调用方写完一行就 占上，后面的行也看得见
 */
import type { Prisma } from "@/generated/prisma";
import { 按原值比的种类SQL, 跨类SQL, 跨类键 } from "../enterprise/contact-dedupe";
import { 有邮箱SQL } from "../enterprise/contact-dedupe-contact";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 号键变体 } from "@/lib/biz-core/customer-v2";
import { 清微信 } from "@/lib/biz-core/contact-format";
import { 号键SQL } from "@/lib/biz-core/phone-dedupe";
import { 公海打码号, 公海名打码 } from "../pool-phone-mask";
import { 分段查, 分片 } from "../sql-chunk";
import type { 待写 } from "./types";
import type { 值表 } from "./values";

/** 号的 跨类键 → 占着它的在用客户 id */
export type 占用表 = Map<string, Set<string>>;

/** 一次查几个号：参数个数压在 SQLite 上限以内 */
const 每组 = 200;
const 占位 = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/** 联系人主表上放号的三格和叫法 */
const 联系人号格名 = [["phone", "电话"], ["email", "邮箱"], ["wechat", "微信"]] as const;
/** 导入时要查占用的格：客户行只有电话和自己的微信（T-1060；邮箱只在恢复时查，见 revert-taken.ts） */
const 客户号格名 = [["wechat", "微信"]] as const;
/** 联系人这一格的号：清洗上线前导的批次、记下的冲突里微信号是原文，比号、写回之前先清（同 clean.ts 的 清微信） */
export const 清号 = (格: string, 号: unknown): string => {
  const s = String(号 ?? "");
  return (格 === "wechat" && s ? 清微信(s).值 : s).trim();
};
/** 这条客户 / 联系人要写的号：电话列（含从 WhatsApp 列放进电话的）在前，另号在后；联系人的邮箱、微信，客户行的微信也算（导入入口只有企业版开，这里不再判版本） */
export const 客户的号们 = (w: Pick<待写, "实体" | "值" | "另号">): string[] => {
  const 格们: readonly string[] = w.实体 === "customer" ? ["phone", "wechat"] : w.实体 === "contact" ? 联系人号格名.map(([格]) => 格) : [];
  return 格们.length ? [...格们.map((格) => 清号(格, w.值[格])), ...(w.另号 ?? [])].filter(Boolean) : [];
};

export async function 号占用(tx: Prisma.TransactionClient, 段: readonly Pick<待写, "实体" | "值" | "另号" | "没变">[], 待补: { entity: string; kind: string }): Promise<占用表> {
  const 键们 = [...new Set(段.flatMap((w) => (w.没变 ? [] : 客户的号们(w))).map((x) => 跨类键(x).键).filter(Boolean))];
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
  for (const 组 of 分片(键们, 每组)) {
    const 变体 = 组.flatMap(号键变体);
    const 号键们 = [...变体, ...变体.map((x) => `00${x}`)];
    const 原样们 = [...号键们, ...变体.map((x) => `+${x}`)];
    const 子表 = await 分段查(原样们, (批) => tx.contactMethod.findMany({ where: { numberKey: { in: 批 }, kind: { not: "telegram" }, NOT: { kind: { startsWith: "custom:" } } }, select: { customerId: true, numberKey: true } }));
    for (const r of 子表) 记(r.numberKey, r.customerId);
    for (const r of await tx.$queryRawUnsafe<{ customerId: string; value: string }[]>(
      `SELECT "customerId", "value" FROM "ContactMethod" WHERE ${按原值比的种类SQL} AND ${号键SQL('"value"')} IN (${占位(号键们.length)})`, ...号键们)) 记(r.value, r.customerId);
    const 人 = await tx.$queryRawUnsafe<{ id: string }[]>(跨类SQL.联系人号键(号键们.length, 原样们.length), ...号键们, ...原样们, ...号键们);
    for (const r of await 分段查(人.map((x) => x.id), (批) => tx.contact.findMany({ where: { id: { in: 批 }, deletedAt: null }, select: { customerId: true, phone: true, wechat: true } }))) {
      记(r.phone, r.customerId);
      记(r.wechat, r.customerId);
    }
    // 联系人邮箱格（子表没有那一行的老数据也认，同手工录入）：只有带 @ 的键才查
    const 邮箱们 = 组.filter((x) => x.includes("@"));
    if (邮箱们.length) {
      const 有 = await tx.$queryRawUnsafe<{ customerId: string; email: string }[]>(
        `SELECT "customerId", "email" FROM "Contact" WHERE ${有邮箱SQL}lower(trim("email")) IN (${占位(邮箱们.length)}) AND "deletedAt" IS NULL`, ...邮箱们);
      for (const r of 有) 记(r.email, r.customerId);
    }
    const 档 = [
      ...(await tx.$queryRawUnsafe<{ id: string }[]>(跨类SQL.档案原样(原样们.length), ...原样们, ...原样们, ...原样们)),
      ...(await tx.$queryRawUnsafe<{ id: string }[]>(跨类SQL.档案号键(号键们.length), ...号键们, ...号键们)),
    ];
    for (const r of await 分段查(档.map((x) => x.id), (批) => tx.customerExtra.findMany({ where: { customerId: { in: 批 } }, select: { customerId: true, email: true, wechat: true, whatsapp: true, alibabaId: true } })))
      for (const v of [r.email, r.wechat, r.whatsapp, r.alibabaId]) 记(v, r.customerId);
    // 别的行、别的批次刚建的客户，号还没落到联系人（targetId = 跨类键）
    for (const r of await tx.entImportRow.findMany({ where: { ...待补, targetId: { in: 组 } }, select: { externalId: true, targetId: true } })) 记(r.targetId, r.externalId);
  }
  // 回收站里的不算（同主号那一路）
  const 在用 = new Set((await 分段查([...new Set([...出.values()].flatMap((s) => [...s]))], (批) => tx.customer.findMany({ where: { id: { in: 批 }, deletedAt: null }, select: { id: true } }))).map((c) => c.id));
  for (const [键, ids] of 出) {
    for (const id of ids) if (!在用.has(id)) ids.delete(id);
    if (!ids.size) 出.delete(键);
  }
  return 出;
}

/** 占着这个号的别家；自己（除了）本来就有这个号的不算被占（写进去也是「已有」，不会多出来） */
export function 占着的(表: 占用表 | undefined, 号: string, 除了?: string): string[] {
  const ids = 表?.get(跨类键(号).键);
  return !ids || (除了 && ids.has(除了)) ? [] : [...ids];
}
export const 被占 = (表: 占用表 | undefined, 号: string, 除了?: string): boolean => 占着的(表, 号, 除了).length > 0;

/** 这几个号刚写到这家：后面的行再要同一个号就算撞 */
export function 占上(表: 占用表 | undefined, 号们: readonly string[], customerId: string): void {
  for (const 号 of 号们) {
    const 键 = 跨类键(号).键;
    if (!表 || !键) continue;
    const 有 = 表.get(键);
    if (有) 有.add(customerId);
    else 表.set(键, new Set([customerId]));
  }
}

/** 更新已有客户时，这个号没加的那句 */
export const 号被占没加话 = (号: string) => `号码「${号}」已经是别的客户的号码，没加到这一家；别的格照常导入`;

/** 联系人的这一格没写的那句 */
export const 联系人号被占话 = (叫法: string, 号: string) => `${叫法}「${号}」已经是别的客户的号码，没写到这位联系人身上；别的格照常导入`;
/** 客户行自己的微信没写的那句 */
export const 客户号被占话 = (叫法: string, 号: string) => `${叫法}「${号}」已经是别的客户的号码，没写到这家客户身上；别的格照常导入`;
type 写现场 = { 号占用?: 占用表; 刚占?: { 号: string; id: string }[] };
/**
 * 要写的号格里被别家占着的：逐格 去掉、说一句，返回有没有；没被占的记成这家的。
 * 自己这家（customerId，还没建出来的给空串）占着的不算。现 = 写的现场：有 刚占 的整行写成了才算占上，没有的当场占上（定冲突，一个事务到底）
 */
async function 拦号格(格们: readonly (readonly [string, string])[], 话: (叫法: string, 号: string) => string, 现: 写现场, 值: Readonly<值表>, customerId: string, 去掉: (格: string) => void, 说: (话: string) => Promise<void>): Promise<boolean> {
  let 有 = false;
  for (const [格, 叫法] of 格们) {
    const 号 = String(值[格] ?? "").trim();
    if (!号) continue;
    if (被占(现.号占用, 号, customerId)) {
      去掉(格);
      await 说(话(叫法, 号));
      有 = true;
    } else if (现.刚占) 现.刚占.push({ 号, id: customerId });
    else 占上(现.号占用, [号], customerId);
  }
  return 有;
}
type 拦参 = [现: 写现场, 值: Readonly<值表>, customerId: string, 去掉: (格: string) => void, 说: (话: string) => Promise<void>];
/** 联系人要写的三格（电话 / 邮箱 / 微信） */
export const 拦联系人号 = (...参: 拦参) => 拦号格(联系人号格名, 联系人号被占话, ...参);
/** 客户行自己的微信（外贸档案那格） */
export const 拦客户号 = (...参: 拦参) => 拦号格(客户号格名, 客户号被占话, ...参);

/**
 * 对照行「上次已写」里记另号的那一键（值 = 号的 JSON 数组，不是字段，三方比对不看它）。
 * 上次写过的号这次原系统没改就不再加：人在我们这边删掉的不会自己加回来。被占没加上的不记，下次再试
 */
export const 另号键 = "@另号";
/** 上次写进去过的号（电话列的、另号）的 跨类键 */
export function 写过的号键(上次: Readonly<值表>): Set<string> {
  let 另: string[] = [];
  try { 另 = JSON.parse(String(上次[另号键] ?? "[]")) as string[]; } catch { /* 读不出来当没记过 */ }
  return new Set([String(上次.phone ?? ""), ...另].filter(Boolean).map((x) => 跨类键(x).键));
}
/** 把这次写进去的另号记进「上次已写」；一个都没有就去掉这一键 */
export function 记另号(written: 值表, 号们: readonly string[] | undefined): 值表 {
  const { [另号键]: _, ...余 } = written;
  return 号们?.length ? { ...余, [另号键]: JSON.stringify(号们) } : 余;
}
/** 以前写过、这家现在没有了的那句 */
export const 号删过话 = (号: string) => `号码「${号}」以前导入过，后来在系统里去掉了，没加回来；要用请到联系人卡上加`;

type 占着的人 = { 名: string; 公海: boolean };
/** 撞到的是谁：名字表里还没有的才查，一次查完 */
export async function 补占着的名(tx: Prisma.TransactionClient, 名表: Map<string, 占着的人>, ids: readonly string[]): Promise<void> {
  const 缺 = [...new Set(ids)].filter((id) => !名表.has(id));
  for (const c of await 分段查(缺, (批) => tx.customer.findMany({ where: { id: { in: 批 } }, select: { ...显名列, pool: { select: { customerId: true } } } }))) 名表.set(c.id, { 名: 客户显名(c), 公海: !!c.pool });
}
/** 建回已删客户时撞了号的那句：公海客户的名字、号码照公海那套打码 */
export function 建回撞号话(号: string, 人们: readonly (占着的人 | undefined)[]): string {
  const 公海 = 人们.some((x) => x?.公海);
  const 名们 = 人们.flatMap((x) => (x ? [`「${公海名打码(x.名, x.公海)}」`] : []));
  return `号码 ${公海 ? 公海打码号(号) : 号} 和客户${名们.join("、")}撞了，没建回来`;
}
