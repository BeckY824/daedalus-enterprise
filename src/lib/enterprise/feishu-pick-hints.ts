/**
 * 飞书选人卡的两条候选补充（T-0488，只出候选、绝不直写；直写总闸不动）：
 *  1. 二字名客户单独出现在聊天里（名下有「苏衍」，聊天只说到苏衍）：列进候选；整个落在更长的名字里（「苏衍商贸」）的那一处不算点到。
 *  2. 记住昵称：同一个发送人、同一个对方昵称，以前「由人点选并写成功」的客户，下次排候选第一位，按钮写「上次选的」。
 *     人点的 / 系统直写的怎么分：直写那一步在写之前把入站行的 draftJson.原因 记成 直写预写原因（feishu-direct 用同一个常量），
 *     人点的行（选人卡、写前确认、待挑页）的原因是别的话；所以「原因非空且不等于直写预写原因」才算人点的。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 在公海的客户们 } from "./phone-mask";
import { 读卡片态 } from "./feishu-card-flow";
import { 比对键, 规整昵称, 宽松键, 称呼或部门名, 推我方昵称 } from "./feishu-who";
import type { 微信条 } from "./wechat-zip";

/** 系统直写写之前记在入站行上的原因；也用来认出「系统直写的」行 */
export const 直写预写原因 = "已认出客户，上一次没写成，请确认后再写";
export const 记忆取数上限 = 100;
export const 候选最多 = 5;
const 宽扫页 = 2000;
const 宽扫最多页 = 10;
const 通用昵称 = new Set(["微信用户", "我", "对方", "用户", "匿名用户", "微信", "未知", "未知用户", "wechat user", "wechatuser", "me", "unknown", "user"]);

/** 能拿来记的昵称键：至少两个字、含字母 / 汉字 / 数字、不是「微信用户」「我」这类通用的 */
export const 可记昵称键 = (键: string): boolean => [...键.replace(/\s+/g, "")].length >= 2 && /[\p{L}\p{N}]/u.test(键) && !通用昵称.has(键.replace(/\s+/g, ""));

/* ───────────── 1. 二字名 ───────────── */

const 出现处 = (文: string, 词: string): number[] => {
  const 起们: number[] = [];
  for (let i = 文.indexOf(词); i >= 0; i = 文.indexOf(词, i + 1)) 起们.push(i);
  return 起们;
};
const 汉字二字 = /^\p{Script=Han}{2}$/u;

/**
 * 本人名下（没删、不在公海）名字恰好是两个汉字的客户（客户名 / 简称 / 联系人名；称呼 / 部门名不算），
 * 在原文里至少有一处没被更长的名字（本人任一客户的、三字以上）整个盖住：{客户id → 点到的词}。没扫全返回 null。
 */
export async function 二字名点到的本人客户(我id: string, 原文: string): Promise<Map<string, string[]> | null> {
  const 文键 = 宽松键(原文);
  const 短: { id: string; 键: string; 词: string }[] = [];
  const 长键们 = new Set<string>();
  let 游标: string | undefined;
  for (let 页 = 0; 页 < 宽扫最多页; 页++) {
    const 批 = await prisma.customer.findMany({
      where: { salesOwnerId: 我id, deletedAt: null },
      select: { id: true, name: true, shortName: true, contacts: { where: { deletedAt: null }, select: { name: true }, take: 50 } },
      orderBy: { id: "asc" },
      take: 宽扫页,
      ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}),
    });
    for (const c of 批) {
      const 名们 = [c.name, c.shortName ?? "", ...c.contacts.filter((x) => !称呼或部门名(x.name)).map((x) => x.name)];
      for (const n of 名们) {
        const k = 宽松键(n);
        if (!k || !文键.includes(k)) continue;
        if (汉字二字.test(k)) { if (!短.some((s) => s.id === c.id && s.键 === k)) 短.push({ id: c.id, 键: k, 词: n }); }
        else if ([...k].length > 2) 长键们.add(k);
      }
    }
    if (批.length < 宽扫页) {
      const 海 = 短.length ? await 在公海的客户们([...new Set(短.map((s) => s.id))]) : new Set<string>();
      const 长处 = [...长键们].map((k) => ({ k, 起们: 出现处(文键, k) }));
      const 出 = new Map<string, string[]>();
      for (const s of 短) {
        if (海.has(s.id)) continue;
        const 露着 = 出现处(文键, s.键).some((起) => !长处.some((l) => l.k.includes(s.键) && l.起们.some((q) => q <= 起 && 起 + s.键.length <= q + l.k.length)));
        if (露着) 出.set(s.id, [...(出.get(s.id) ?? []), s.词]);
      }
      return 出;
    }
    游标 = 批[批.length - 1].id;
  }
  return null;
}

/* ───────────── 2. 记住昵称 ───────────── */

/**
 * 一段聊天里「那一位对方」的昵称键；拿不准就 null（不记也不查）：
 *  - 去掉发送人自己的系统姓名后，只要有一个昵称不可记（空、单字、纯表情、「微信用户」这类），整段作废——
 *    不然只剩发送人自己的微信网名，会把它当成对方、把不相干的客户标成「上次选的」；
 *  - 剩两个时，再去掉推出来的我方网名，恰好剩一个才算；更多 = 群聊，分不清选的是谁。
 */
export function 唯一对方键(条: Pick<微信条, "谁">[] | null | undefined, 我键: string, 我方网名: ReadonlySet<string>): string | null {
  const 出 = new Set<string>();
  for (const t of 条 ?? []) {
    const 键 = 比对键(规整昵称(t.谁));
    if (键 && 键 === 我键) continue;
    if (!键 || !可记昵称键(键)) return null;
    出.add(键);
  }
  const 剩 = 出.size === 2 ? [...出].filter((k) => !我方网名.has(k)) : [...出];
  return 剩.length === 1 ? 剩[0] : null;
}
/** 入站行是不是「人点选写成功」的：原因非空且不是直写那一步记的 */
export function 是人点的(draftJson: string | null): boolean {
  try {
    const 原因 = (JSON.parse(draftJson ?? "null") as { 原因?: unknown } | null)?.原因;
    return typeof 原因 === "string" && 原因.trim() !== "" && 原因 !== 直写预写原因;
  } catch {
    return false;
  }
}

/**
 * 这位发送人以前对同一个对方昵称「人点选并写成功」的客户，最近一次在前，按现在的权限再过滤（带范围的 prisma 看不到、已删 / 已合并（合并即停用）、已不归这位发送人负责的都不出；管理者挑过别人名下的客户暂不记）。
 * 当前聊天分得清是哪一位对方才查；旧聊天用同一个判法（见 唯一对方键）。
 * 只取这个人最近 `记忆取数上限` 条已写入的，一次查询；撤销过的（状态已不是已写入）不算。
 */
export async function 上次选的客户们(入: { 发送人号: string; 我: { id: string; name: string }; 条: 微信条[] | null }): Promise<string[]> {
  if (!入.发送人号 || !入.条?.length) return [];
  const 我键 = 比对键(入.我.name);
  const 网名 = await 推我方昵称(入.发送人号).catch(() => new Set<string>());
  const 键 = 唯一对方键(入.条, 我键, 网名);
  if (!键) return [];
  const 行们 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 入.发送人号, status: "confirmed", followUpId: { not: null }, customerId: { not: null } },
    orderBy: { receivedAt: "desc" },
    take: 记忆取数上限,
    select: { draftJson: true, customerId: true },
  });
  const 按序: string[] = [];
  for (const r of 行们) {
    if (!是人点的(r.draftJson)) continue;
    if (r.customerId && !按序.includes(r.customerId) && 唯一对方键(读卡片态(r.draftJson)?.条, 我键, 网名) === 键) 按序.push(r.customerId);
  }
  if (!按序.length) return [];
  const 在 = await 分段查(按序, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: null, salesOwnerId: 入.我.id }, select: { id: true } }));
  const 在集 = new Set(在.map((c) => c.id));
  return 按序.filter((i) => 在集.has(i));
}

/* ───────────── 合并候选 / 按钮字 ───────────── */

export const 上次选的标 = "上次选的·";
/** 上次选的排第一、其余照原顺序、去重，只留前 5；超出的个数另给（文案「还有 N 位没列出」） */
export function 合并候选(上次: string[], 原有: string[], 二字名: string[]): { 列: string[]; 没列出: number; 上次选的: string | null } {
  const 全 = [...new Set([...上次.slice(0, 1), ...原有, ...二字名, ...上次.slice(1)])];
  return { 列: 全.slice(0, 候选最多), 没列出: Math.max(0, 全.length - 候选最多), 上次选的: 上次[0] ?? null };
}
export const 没列出话 = (n: number): string => (n > 0 ? `（还有 ${n} 位没列出）` : "");
/** 给「上次选的」那位的按钮字加标（按 id 对位置） */
export function 标上次选的(按钮文们: string[], 候选: string[], 上次选的: string | null | undefined): string[] {
  return 按钮文们.map((文, i) => (上次选的 && 候选[i] === 上次选的 && !文.startsWith(上次选的标) ? `${上次选的标}${文}` : 文));
}
/** 从入站行 draftJson 读 上次选的（草稿里额外记的一个客户 id） */
export function 读上次选的(draftJson: string | null): string | null {
  try {
    const v = (JSON.parse(draftJson ?? "null") as { 上次选的?: unknown } | null)?.上次选的;
    return typeof v === "string" && v ? v : null;
  } catch {
    return null;
  }
}
