/**
 * 飞书选人卡的两条候选补充（T-0488，只出候选、绝不直写；直写总闸不动）：
 *  1. 二字名客户单独出现在聊天里（名下有「苏衍」，聊天只说到苏衍）：列进候选；整个落在更长的名字里（「苏衍商贸」）的那一处不算点到。
 *  2. 记住昵称：同一个发送人、同一个对方昵称，以前「由人点选并写成功」的客户，下次排候选第一位，按钮写「上次选的」。
 *     人点的 / 系统直写的怎么分：直写那一步在写之前把入站行的 draftJson.原因 记成 直写预写原因（feishu-direct 用同一个常量），
 *     人点的行（选人卡、写前确认、待挑页）的原因是别的话；所以「原因非空且不等于直写预写原因」才算人点的。
 *  3. 聊天开始前后 24 小时内本人新建的客户（T-0513 · 231B B2）：列进候选、排在原有候选前面、按钮写「聊天那天新建·」，只当候选、不标「最像」、不直写。
 */
import { 读客户, 读沟通原文 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 比对键, 规整昵称, 宽松键, 称呼或部门名, 推我方昵称含两人 } from "@/packs/feishu/lib/feishu-who";
import type { 微信条 } from "@/lib/enterprise/wechat-zip";

const prisma = 包库("飞书");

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
    const 批 = await 读客户("飞书").customer.findMany({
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
export function 唯一对方键(条: Pick<微信条, "谁">[] | null | undefined, 我键: string, 我方网名: ReadonlySet<string>, 含我名的我方: ReadonlySet<string> = new Set()): string | null {
  const 出 = new Set<string>();
  for (const t of 条 ?? []) {
    const 键 = 比对键(规整昵称(t.谁));
    if (键 && (键 === 我键 || 含我名的我方.has(键))) continue;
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
 * 首次就能分清我方（T-0520 乙 A3）：昵称里含发送人系统姓名（两字以上），且不是本人名下客户 / 联系人的同名 → 当我方网名。
 * 只用在候选和确认卡的「上次选的」判断里，不放宽直写。
 */
export async function 含我名的我方键们(我id: string, 我名: string, 条: Pick<微信条, "谁">[] | null | undefined): Promise<Set<string>> {
  const 我键 = 比对键(我名).replace(/\s+/g, "");
  const 出 = new Set<string>();
  if ([...我键].length < 2) return 出;
  // 聊天里已有与本人系统姓名完全相同的昵称：那就是我方，别的含名昵称不再当我方（T-0521 9）
  if ((条 ?? []).some((t) => 比对键(规整昵称(t.谁)) === 我键)) return 出;
  const 原名们 = new Map<string, string>();
  for (const t of 条 ?? []) {
    const 原 = 规整昵称(t.谁), 键 = 比对键(原);
    if (键 && 键 !== 我键 && 键.replace(/\s+/g, "").includes(我键)) 原名们.set(键, 原);
  }
  if (!原名们.size) return 出;
  const 写法们 = [...new Set([...原名们.values(), ...原名们.keys()])];
  const 同名们 = await 分段查(写法们, (段) => 读客户("飞书").customer.findMany({ where: { salesOwnerId: 我id, deletedAt: null, OR: [{ name: { in: 段 } }, { shortName: { in: 段 } }, { contacts: { some: { deletedAt: null, name: { in: 段 } } } }] }, select: { name: true, shortName: true, contacts: { where: { deletedAt: null }, select: { name: true }, take: 50 } } }));
  const 本人名键 = new Set(同名们.flatMap((c) => [c.name, c.shortName ?? "", ...c.contacts.map((x) => x.name)]).map((n) => 比对键(n)));
  for (const 键 of 原名们.keys()) if (!本人名键.has(键)) 出.add(键);
  return 出;
}

export type 上次选的结果 = {
  /** 按最近在前；仍归本人、没删、不在公海 */
  客户们: string[];
  /** 以前选过的不同客户有几位（算掉「不是这位」否认过的；过滤前） */
  选过几位: number;
  /** 对方昵称原文（给确认卡写「上次「某昵称」选的是这位」） */
  昵称: string | null;
};
const 没有: 上次选的结果 = { 客户们: [], 选过几位: 0, 昵称: null };
/** 行上记的「不是这位」否认过的客户 id（点「不是这位」时记在草稿里） */
export function 读否认们(draftJson: string | null): string[] {
  try {
    const v = (JSON.parse(draftJson ?? "null") as { 否认?: unknown } | null)?.否认;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * 这位发送人以前对同一个对方昵称「人点选并写成功」的客户，最近一次在前，按现在的权限再过滤（带范围的 prisma 看不到、已删 / 已合并（合并即停用）、已不归这位发送人负责、在公海的都不出；管理者挑过别人名下的客户暂不记）。
 * 点过「不是这位」再另挑的：被否认的那位不再算，以最新一次人点的为准。
 * 当前聊天分得清是哪一位对方才查；旧聊天用同一个判法（见 唯一对方键）。
 * 只取这个人最近 `记忆取数上限` 条已写入的，一次查询；撤销过的（状态已不是已写入）不算。
 */
export async function 上次选的详(入: { 发送人号: string; 我: { id: string; name: string }; 条: 微信条[] | null }): Promise<上次选的结果> {
  if (!入.发送人号 || !入.条?.length) return 没有;
  const 我键 = 比对键(入.我.name);
  const 网名 = await 推我方昵称含两人(入.发送人号).catch(() => new Set<string>());
  const 含名 = await 含我名的我方键们(入.我.id, 入.我.name, 入.条).catch(() => new Set<string>());
  const 键 = 唯一对方键(入.条, 我键, 网名, 含名);
  if (!键) return 没有;
  const 行们0 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 入.发送人号, status: "confirmed", followUpId: { not: null }, customerId: { not: null } },
    orderBy: { receivedAt: "desc" },
    take: 记忆取数上限,
    select: { draftJson: true, customerId: true, followUpId: true, receivedAt: true },
  });
  // 在系统里直接删掉的那条跟进，对应的「上次选的」不再算数（followUp 已删就跳过）
  const 在的跟进 = new Set((await 分段查(行们0.map((r) => r.followUpId as string), (段) => 读沟通原文("飞书").followUp.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true } }))).map((f) => f.id));
  // 点了「不是这位」后没写成 / 被忽略的行：否认也要记住（只记否认，不算选过）
  const 否认行们 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 入.发送人号, status: { in: ["draft", "discarded", "seen", "failed"] }, draftJson: { contains: "\"否认\"" } },
    orderBy: { receivedAt: "desc" },
    take: 记忆取数上限,
    select: { draftJson: true, customerId: true, followUpId: true, receivedAt: true },
  });
  const 行们 = [...行们0.filter((r) => r.followUpId && 在的跟进.has(r.followUpId)).map((r) => ({ ...r, 选过: true })), ...否认行们.map((r) => ({ ...r, 选过: false }))].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());
  const 按序: string[] = [];
  const 否认 = new Set<string>();
  for (const r of 行们) {
    if (r.选过 && !是人点的(r.draftJson)) continue;
    if (唯一对方键(读卡片态(r.draftJson)?.条, 我键, 网名, 含名) !== 键) continue;
    if (r.选过 && r.customerId && !否认.has(r.customerId) && !按序.includes(r.customerId)) 按序.push(r.customerId);
    for (const x of 读否认们(r.draftJson)) 否认.add(x);
  }
  if (!按序.length) return 没有;
  const 在 = await 分段查(按序, (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 }, deletedAt: null, salesOwnerId: 入.我.id }, select: { id: true } }));
  const 海 = await 在公海的客户们(在.map((c) => c.id)).catch(() => new Set<string>());
  const 在集 = new Set(在.map((c) => c.id).filter((i) => !海.has(i)));
  const 原昵称 = 规整昵称((入.条.find((t) => 比对键(规整昵称(t.谁)) === 键)?.谁) ?? "");
  return { 客户们: 按序.filter((i) => 在集.has(i)), 选过几位: 按序.length, 昵称: 原昵称 || null };
}
export async function 上次选的客户们(入: Parameters<typeof 上次选的详>[0]): Promise<string[]> {
  return (await 上次选的详(入)).客户们;
}

/* ───────────── 3. 建档时间对聊天开始时刻 ───────────── */

export const 建档理由标 = "聊天那天新建·";
export const 建档窗口毫秒 = 24 * 3600_000;
export const 建档理由话 = "带「聊天那天新建」的是聊天开始前后 24 小时内你新建的，只供参考";
/** 微信里「加上好友」的系统话：有就以那一条的时刻为聊天开始，没有就用首条有时刻的消息 */
const 加好友话 = /我通过了你的朋友验证请求|你已添加了|以上是打招呼的内容|现在(我们)?可以开始聊天了/;
/** 「2000-03-05 09:05」（微信包里的北京时间）→ 时刻；读不出返回 null */
const 读北京时刻 = (s: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec((s ?? "").trim());
  if (!m) return null;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+08:00`);
  return Number.isNaN(t) ? null : t;
};
/** 这段聊天的开始时刻：有加好友的话取那一条，否则取第一条读得出时刻的；都没有 null */
export function 聊天开始时刻(条: Pick<微信条, "谁" | "时间" | "文">[] | null | undefined): number | null {
  // 没有昵称的（单条转发）时间是收到那一刻、不是聊天发生的时刻，不用
  const 带时刻 = (条 ?? []).filter((t) => (t.谁 ?? "").trim() !== "").map((t) => ({ 时: 读北京时刻(t.时间), 文: t.文 ?? "" })).filter((x): x is { 时: number; 文: string } => x.时 !== null);
  if (!带时刻.length) return null;
  return (带时刻.find((x) => 加好友话.test(x.文)) ?? 带时刻[0]).时;
}
/**
 * 聊天开始前后 24 小时（含两端）内、本人名下（没删、不在公海）新建的客户：离聊天开始最近的在前，最多 5 位。
 * 只来自本人名下，别人的、公海的不出；聊天读不出时刻返回空。只当候选，不据此直写。
 */
export async function 建档邻近的本人客户(我id: string, 条: Pick<微信条, "谁" | "时间" | "文">[] | null | undefined): Promise<string[]> {
  const 起 = 聊天开始时刻(条);
  if (起 === null) return [];
  // 前后各取离聊天开始最近的 200 条（走 salesOwnerId+deletedAt+createdAt 组合索引），再合并按远近排；窗口内再多也不会把近的截掉
  const 查 = (createdAt: { gte: Date; lte: Date }, 序: "asc" | "desc") =>
    读客户("飞书").customer.findMany({ where: { salesOwnerId: 我id, deletedAt: null, createdAt }, select: { id: true, createdAt: true }, orderBy: [{ createdAt: 序 }, { id: "asc" }], take: 200 });
  const [前, 后] = await Promise.all([查({ gte: new Date(起 - 建档窗口毫秒), lte: new Date(起) }, "desc"), 查({ gte: new Date(起 + 1), lte: new Date(起 + 建档窗口毫秒) }, "asc")]);
  const 们 = [...前, ...后];
  if (!们.length) return [];
  const 海 = await 在公海的客户们(们.map((c) => c.id));
  return 们
    .filter((c) => !海.has(c.id))
    .sort((a, b) => Math.abs(a.createdAt.getTime() - 起) - Math.abs(b.createdAt.getTime() - 起))
    .slice(0, 候选最多)
    .map((c) => c.id);
}
/** 给建档邻近的那几位的按钮字加理由标（按 id 对位置；已带「上次选的·」的不再加） */
export function 标建档(按钮文们: string[], 候选: string[], 建档们: string[] | null | undefined): string[] {
  const 集 = new Set(建档们 ?? []);
  return 按钮文们.map((文, i) => (集.has(候选[i]) && !文.startsWith(上次选的标) && !文.startsWith(建档理由标) ? `${建档理由标}${文}` : 文));
}
/** 从入站行 draftJson 读 建档候选（草稿里额外记的客户 id 们） */
export function 读建档候选(draftJson: string | null): string[] {
  try {
    const v = (JSON.parse(draftJson ?? "null") as { 建档候选?: unknown } | null)?.建档候选;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/* ───────────── 合并候选 / 按钮字 ───────────── */

const 建档占位上限 = 3;
export const 上次选的标 = "上次选的·";
/** 上次选过的（几位都在最前、最近一次排第一）、其次建档邻近的、其余照原顺序、去重，只留前 5；超出的个数另给（文案「还有 N 位没列出」） */
export function 合并候选(上次: string[], 原有: string[], 二字名: string[], 建档: string[] = []): { 列: string[]; 没列出: number; 上次选的: string | null; 建档列: string[] } {
  const 其他 = [...new Set([...原有, ...二字名])].filter((i) => !建档.includes(i));
  // 原有候选不空时，聊天那天新建最多占 3 位，不把名字对上的等挤出前 5；原有为空时可占满
  const 建档用 = 建档.slice(0, 其他.length ? 建档占位上限 : 候选最多);
  const 全 = [...new Set([...上次, ...建档用, ...原有, ...二字名])];
  const 列 = 全.slice(0, 候选最多);
  return { 列, 没列出: Math.max(0, new Set([...全, ...建档]).size - 候选最多), 上次选的: 上次[0] ?? null, 建档列: 建档用.filter((i) => 列.includes(i)) };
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
