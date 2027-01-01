/**
 * 飞书聊天先由系统按对方昵称定客户，AI 只写要点（T-0487 A）。
 *
 * 真接口对照（12-16）：把聊天原样给 AI 0/8 出跟进卡；让 AI 自己找客户 6/8（会拿我方昵称去搜）；系统先定客户再让 AI 写要点 8/8。
 *  - 昵称：去表情、首尾空白，中间空格并成一个、不删；NFC；比对不分大小写和全半角；
 *  - 「唯一」另要命中的名字与昵称原样相等（只放过表情 / 零宽、首尾空白、英文 A–Z 大小写；NFC 等价算同一写法），重音 / 俄文大小写 / 全半角 / 空格多少不同一律确认卡；对方人数按昵称原样数（带表情和不带的算两个人）；
 *  - 直写前再数一遍（宽松键：再去重音和全部空格）：本人名下、没删、不在公海的客户里，名字 / 简称 / 联系人名与昵称宽松相同的超过一位就不直写、出候选（候选含这几位）；
 *    查法：按 id 游标翻页，每页 2000 位只取 id / 名 / 简称 / 联系人名，最多 10 页；超过 2 万位不直写；只在准备直写时才查，不按客户逐个查；
 *  - 排除我方：系统姓名 + 这位发送人以前成功写入的聊天里每次都出现、又从没对上过客户的昵称（从他自己的入站行推，没有就不猜）；
 *    聊天里只剩一个对方时才许自动定；
 *  - 「唯一」：本人负责、不在公海的客户里，客户名 / 简称 / 联系人名完全同名的只有一位；同事名下或公海里另有同名的不影响；
 *  - 昵称里带完整手机号：按号码认，只认本人看得到的（带范围的 prisma），唯一且不在公海才算；
 *  - 其余给候选（最多 5 位）：本人负责 → 同事 → 公海；同档里完全同名在前、包含在后。
 * 一律走带范围的 prisma：看不到的客户不露、不当候选。纯查询，不写库，不看日期。
 */
import { 读沟通原文, 读客户 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import type { Proposal } from "@/lib/agent/proposals";
import { 分段查 } from "@/lib/sql-chunk";
import { 号码藏着, 客户名或整号 } from "@/lib/search-keyword";
import { 是称呼型名, 原话里的强依据名 } from "@/lib/agent/direct-write";
import { 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import type { Prisma } from "@/generated/prisma";
import { 非别线公海客户条件, 别线公海客户们 } from "@/lib/enterprise/pool-line-view";
import { 市场不分线 } from "@/lib/enterprise/pool-line-search";
import type { 微信条 } from "@/lib/enterprise/wechat-zip";

const prisma = 包库("飞书");

/** 昵称规整（展示 / 搜索用）：去表情、首尾空白，中间空白并成一个空格，NFC */
const 饰们 = /[\p{Extended_Pictographic}\u200B-\u200D\u2060\uFEFF\uFE0F\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}]/gu;
export function 规整昵称(s: string): string {
  return s
    .replace(饰们, "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
}
/** 严格键（「唯一」才认）：只放过去表情 / 零宽 / 肤色 / 国旗、首尾空白、英文 A–Z 大小写；重音、非英文大小写、全半角、空格多少都算不同 */
export const 严格键 = (s: string | null | undefined): string => (s ?? "").normalize("NFC").replace(饰们, "").trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
/** 比对键：规整后再 NFKC（全半角）+ 小写；空格仍只留一个 */
/** 宽松比对键（只在「准备直写」时数人用）：比对键再去掉重音和全部空格；写法再不同也算可能是同一个名字 */
export const 宽松键 = (s: string | null | undefined): string => 比对键(s).normalize("NFD").replace(/\p{M}/gu, "").replace(/[\s\p{Cf}\u115F\u1160\u3164\uFFA0]+/gu, "");
export const 比对键 = (s: string | null | undefined): string => 规整昵称(s ?? "").normalize("NFKC").replace(/\s+/g, " ").toLowerCase();

/** 疑我用：只放过首尾空白和英文 A–Z 大小写（不放过表情 / 零宽：带表情的仍可能是别人） */
const 仅差大小写键 = (s: string): string => s.normalize("NFC").trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
const 最多查昵称 = 5;
const 号码们 = (s: string): string[] => {
  const 去 = s.normalize("NFKC").replace(/[\s\-—–.]/g, "");
  return [...new Set([...去.matchAll(/(?<!\d)1[3-9]\d{9}(?!\d)/g)].map((m) => m[0]))];
};

export type 定客户结果 =
  | { 种: "唯一"; 客户id: string; 客户名: string; 依据: "昵称" | "号码"; 其他候选?: string[]; /** 交给总闸的料：命中的名字（号码依据为空）+ 只靠系统姓名认出的「我方」昵称；没有就不许直写 */ 闸料: 闸料 }
  /** 多人：聊天里不止一位对方、且至少两位在系统里有名字相符的客户（群聊）：调用方不许直写，哪怕 AI 只认出了一位 */
  | { 种: "候选"; 候选: string[]; 多人?: boolean; 对方不全?: boolean; /** 本人名下写法只差一点的不止一位：AI 认出其中一位也不许当唯一，交人挑 */ 写法混淆?: boolean; /** 总闸认出的几位（宽松键同名），排在候选最前 */ 闸候选?: string[] }
  /** 对方不全：聊天里有被丢掉的对方昵称（单字 / 纯表情 / 「我」等），认不全对方是谁：调用方不许让 AI 认出的一位当唯一，改交人挑 */
  | { 种: "不定"; 对方不全?: boolean };

export type 闸料 = { 命中名: string[]; 我方昵称们: string[] };
export type 闸入 = {
  我: { id: string; name: string };
  客户id: string;
  来源: ({ 种: "系统定" } & 闸料) | { 种: "文本"; 原文: string; /** 微信包：只含聊天正文（不含说话人昵称行），查「别的本人客户的强名」用它；不给 = 用原文 */ 扫文?: string };
  /** 「要确认」（人点了才写）：只数同名，不套「本人负责、不在公海」；同事名下 / 公海的客户照出确认卡 */
  确认?: boolean;
};
declare const 过闸牌: unique symbol;
/** 只有 直写总闸 返回得出来的凭据 */
export type 过闸凭据 = { 过: true; readonly [过闸牌]: true };
export type 闸果 = 过闸凭据 | { 过: false; 候选: string[] };
/** 写跟进的凭据：自动写必须带总闸放行的结果，人点的写（卡片按钮 / 待挑页）带「人点」；漏带编译就报错 */
export type 写入凭据 = { 种: "过闸"; 闸: 过闸凭据 } | { 种: "人点" };

export type 定客户入 = {
  条: 微信条[] | null;
  我: { id: string; name: string };
  /** 发送人的飞书号：推「我方昵称」用 */
  发送人号: string;
};

type 客行 = { id: string; name: string; shortName: string | null; phone: string; salesOwnerId: string; contacts: { name: string; phone: string | null }[] };
const 选 = { id: true, name: true, shortName: true, phone: true, salesOwnerId: true, contacts: { where: { deletedAt: null }, select: { name: true, phone: true }, take: 50 } } as const;

const 名们of = (c: 客行): string[] => [c.name, c.shortName ?? "", ...c.contacts.map((x) => x.name)].map(比对键).filter(Boolean);
const 同名 = (c: 客行, 键: string): boolean => 名们of(c).some((n) => n === 键);
const 包含 = (c: 客行, 键: string): boolean => 名们of(c).some((n) => n !== 键 && n.includes(键));

/**
 * 两人聊天里学（只给总结取我方、上次选的用，不给 按昵称定客户 / 直写，免得学错就直写到错客户）：
 * 只看人点写入的行、对应跟进还在、聊天恰好两位说话人（纯表情等清完为空的昵称一出现就不学）、其中恰好一位与那位客户的名 / 简称 / 联系人名相同，另一位记为我方昵称
 */
async function 两人聊天学我方(发送人号: string): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 行们 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 发送人号, status: "confirmed", followUpId: { not: null }, customerId: { not: null } },
    orderBy: { receivedAt: "desc" }, take: 20, select: { draftJson: true, customerId: true, followUpId: true },
  });
  const { 是人点的 } = await import("@/packs/feishu/lib/feishu-pick-hints");
  const 在的跟进 = new Set((await 分段查(行们.map((r) => r.followUpId as string), (段) => 读沟通原文("飞书").followUp.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true } }))).map((f) => f.id));
  const 两人 = 行们.filter((r) => 是人点的(r.draftJson) && 在的跟进.has(r.followUpId as string)).map((r) => {
    const 键们 = (读卡片态(r.draftJson)?.条 ?? []).map((t) => 比对键(t.谁));
    return { 客: r.customerId as string, 有空: 键们.some((k) => !k), 名们: [...new Set(键们.filter(Boolean))] };
  }).filter((x) => !x.有空 && x.名们.length === 2);
  if (!两人.length) return 出;
  const 客们 = await 分段查([...new Set(两人.map((x) => x.客))], (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 } }, select: 选 }));
  for (const x of 两人) {
    const 客 = 客们.find((c) => c.id === x.客);
    const 中 = 客 ? x.名们.filter((n) => 名们of(客).includes(n)) : [];
    if (中.length === 1) 出.add(x.名们.find((n) => n !== 中[0]) as string);
  }
  return 出;
}

/** 这位发送人的「我方昵称」（直写 / 按昵称定客户 用，旧规则）：以前成功写入的聊天（至少两条、且落在两位以上不同客户）里每次都出现、又从没对上过那几位客户的昵称 */
export async function 推我方昵称(发送人号: string): Promise<Set<string>> {
  if (!发送人号) return new Set();
  return 旧推我方昵称(发送人号);
}
/** 旧规则 + 两人聊天里学到的：只给总结取我方、上次选的用，不许给直写 */
export async function 推我方昵称含两人(发送人号: string): Promise<Set<string>> {
  if (!发送人号) return new Set();
  const 学到 = await 两人聊天学我方(发送人号).catch(() => new Set<string>());
  const 旧 = await 旧推我方昵称(发送人号).catch(() => new Set<string>());
  return new Set([...旧, ...学到]);
}
async function 旧推我方昵称(发送人号: string): Promise<Set<string>> {
  const 行们 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 发送人号, status: "confirmed", followUpId: { not: null }, customerId: { not: null } },
    orderBy: { receivedAt: "desc" },
    take: 20,
    select: { draftJson: true, customerId: true },
  });
  const 有条 = 行们.map((r) => ({ 客 : r.customerId as string, 条: 读卡片态(r.draftJson)?.条 ?? null })).filter((x) => x.条 && x.条.length);
  if (有条.length < 2 || new Set(有条.map((x) => x.客)).size < 2) return new Set();
  const 客们 = await 分段查([...new Set(有条.map((x) => x.客))], (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 } }, select: 选 }));
  const 对上过 = new Set<string>();
  const 各次 = 有条.map((x) => {
    const 名集 = new Set((x.条 ?? []).map((t) => 比对键(t.谁)).filter(Boolean));
    const 客 = 客们.find((c) => c.id === x.客);
    if (客) for (const n of 名们of(客)) if (名集.has(n)) 对上过.add(n);
    return 名集;
  });
  const 每次都在 = [...各次[0]].filter((n) => 各次.every((s) => s.has(n)));
  return new Set(每次都在.filter((n) => !对上过.has(n)));
}

/** 粗筛用的写法们：原样（去首尾空白）、规整昵称（保大小写）、键，各加 NFKC / 小写变体；SQLite 只对英文字母不分大小写，所以原样与保大小写的都要查 */
const 变体们 = (写法们: string[]): string[] => [...new Set(写法们.flatMap((原) => [原, 原.normalize("NFKC"), 原.normalize("NFKC").toLowerCase()]).filter((v) => v.length >= 1))];

const 取上限 = 200;
/** 粗筛：完全同名的单独查，「包含」另查（客户名走 客户名或整号：公海号码型名字半截不出）；任一取满就标满 */
async function 按名粗筛(写法们: string[], 我id: string): Promise<{ 客们: 客行[]; 满: boolean }> {
  // 开关「公海按业务线」开着：别线公海客户只认名称 / 简称，按联系人名当没找到（T-1153）。null = 不分线
  const 照搜 = await 市场不分线(我id), 非别 = 照搜 ? null : await 非别线公海客户条件(我id);
  const 联系人认 = (name: string | { contains: string }): Prisma.CustomerWhereInput => {
    const 有: Prisma.CustomerWhereInput = { contacts: { some: { deletedAt: null, name } } };
    return 非别 ? { AND: [有, 非别] } : 有;
  };
  const 出 = new Map<string, 客行>();
  let 满 = false;
  const 变 = 变体们(写法们);
  const 同名批 = await 读客户("飞书").customer.findMany({
    where: { deletedAt: null, OR: 变.flatMap((v) => [{ name: v }, { shortName: v }, 联系人认(v)]) },
    select: 选,
    orderBy: { id: "asc" },
    take: 取上限,
  });
  if (同名批.length >= 取上限) 满 = true;
  for (const c of 同名批) 出.set(c.id, c);
  for (const v of 变) {
    const 名条件 = await 客户名或整号(v);
    const 批 = await 读客户("飞书").customer.findMany({
      where: { deletedAt: null, OR: [名条件, 联系人认({ contains: v })] },
      select: 选,
      orderBy: { id: "asc" },
      take: 取上限,
    });
    if (批.length >= 取上限) 满 = true;
    for (const c of 批) 出.set(c.id, c);
  }
  // 按客户名带出来的别线公海客户，联系人名也不参与「同名 / 包含」
  const 别 = 照搜 ? new Set<string>() : await 别线公海客户们({ id: 我id }, [...出.keys()]);
  return { 客们: [...出.values()].map((c) => (别.has(c.id) ? { ...c, contacts: [] } : c)), 满 };
}
async function 按号粗筛(号: string): Promise<客行[]> {
  const 批 = await 读客户("飞书").customer.findMany({
    where: { deletedAt: null, OR: [{ phone: { contains: 号 } }, { contacts: { some: { deletedAt: null, phone: { contains: 号 } } } }] },
    select: 选,
    take: 50,
  });
  return 批.filter((c) => 号码们(c.phone).includes(号) || c.contacts.some((x) => 号码们(x.phone ?? "").includes(号)));
}

const 宽扫页 = 2000;
const 宽扫最多页 = 10;
/**
 * 准备直写前的把关：本人负责、没删、不在公海的客户里，客户名 / 简称 / 联系人名按宽松键和昵称相同的有几位。
 * 查法：按 id 游标翻页，每页 2000 位客户（只取 id / 客户名 / 简称 / 联系人名），最多 10 页（2 万位）；
 * 本人名下超过 2 万位就不敢保证扫全，返回 null（调用方不给「唯一」）。命中的再用 1 次公海查询去掉公海客户。同一位的多个名字都命中只算一位。
 */
export async function 宽松命中(我id: string, 昵称: string): Promise<string[] | null> {
  const 键 = 宽松键(昵称);
  if (!键) return null;
  const 命中: string[] = [];
  let 游标: string | undefined;
  for (let 页 = 0; 页 < 宽扫最多页; 页++) {
    const 批 = await 读客户("飞书").customer.findMany({
      where: { salesOwnerId: 我id, deletedAt: null },
      select: { id: true, name: true, shortName: true, contacts: { where: { deletedAt: null }, select: { name: true } } },
      orderBy: { id: "asc" },
      take: 宽扫页,
      ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}),
    });
    for (const c of 批) if ([c.name, c.shortName ?? "", ...c.contacts.map((x) => x.name)].some((n) => n && 宽松键(n) === 键)) 命中.push(c.id);
    if (批.length < 宽扫页) {
      const 海 = 命中.length ? await 在公海的客户们(命中) : new Set<string>();
      return 命中.filter((i) => !海.has(i));
    }
    游标 = 批[批.length - 1].id;
  }
  return null;
}

/** 文中他客专用：联系人称呼（王先生 / 王小姐 / 王厂长 / 张主任 / 采购部 这类）不当强名；真名、客户公司名不受影响 */
const 他客称呼尾们 = ["小姐", "厂长", "主任", "主管", "先生", "女士"];
export function 称呼或部门名(名: string): boolean {
  const w = 名.replace(/[\s　]+/g, "");
  if (是称呼型名(w)) return true;
  const 尾 = 他客称呼尾们.find((t) => w.endsWith(t));
  if (尾 && [...w].length - [...尾].length <= 1) return true;
  return w.endsWith("部") && [...w].length <= 4;
}

/** 词在文里每一处的起点（重叠的也算） */
function 出现处(文: string, 词: string): number[] {
  const 起们: number[] = [];
  for (let i = 文.indexOf(词); i >= 0; i = 文.indexOf(词, i + 1)) 起们.push(i);
  return 起们;
}

/**
 * 原文（聊天正文）里点到名的本人客户（没删、不在公海，含 自己id 那位）的强名：{客户id → 命中的词}；没扫全返回 null。
 * 名字互相包含：短名每一处都整个落在长名里，才算没点到短名（「华星」只出现在「华星电子」里 = 没点到华星）；只重叠一部分的，两个都算点到。
 */
export async function 文中点名的本人客户(我id: string, 原文: string): Promise<Map<string, string[]> | null> {
  const 文键 = 宽松键(原文);
  const 粗 = new Map<string, string[]>();
  let 游标: string | undefined;
  for (let 页 = 0; 页 < 宽扫最多页; 页++) {
    const 批 = await 读客户("飞书").customer.findMany({
      where: { salesOwnerId: 我id, deletedAt: null },
      select: { id: true, name: true, shortName: true, customerNo: true, contacts: { where: { deletedAt: null }, select: { name: true, phone: true }, take: 50 } },
      orderBy: { id: "asc" },
      take: 宽扫页,
      ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}),
    });
    for (const c0 of 批) {
      const c = { ...c0, contacts: c0.contacts.filter((x) => !称呼或部门名(x.name)) };
      // 粗筛：任一名字的宽松键出现在原文里才细判（强依据判法同 认客户：词边界、弱名不算）
      if (![c.name, c.shortName ?? "", ...c.contacts.map((x) => x.name)].some((n) => { const k = 宽松键(n); return [...k].length >= 2 && 文键.includes(k); })) continue;
      const 词们 = 原话里的强依据名(原文, c, c.contacts);
      if (词们.length) 粗.set(c.id, 词们);
    }
    if (批.length < 宽扫页) {
      const 海 = 粗.size ? await 在公海的客户们([...粗.keys()]) : new Set<string>();
      for (const i of 海) 粗.delete(i);
      // 长短名：这个词在原文里至少有一处没被更长的词整个盖住，才算点到（部分重叠的两位都算点到，交人选）
      const 键们 = new Map<string, { id: string; 词: string }[]>();
      for (const [id, 词们] of 粗) for (const 词 of 词们) { const k = 宽松键(词); if (k) 键们.set(k, [...(键们.get(k) ?? []), { id, 词 }]); }
      const 处 = new Map([...键们.keys()].map((k) => [k, 出现处(文键, k)] as const));
      const 出 = new Map<string, string[]>();
      for (const k of [...键们.keys()].sort((x, y) => y.length - x.length)) {
        const 更长 = [...处].filter(([o]) => o.length > k.length);
        const 露着 = 处.get(k)!.some((起) => !更长.some(([o, 起们]) => 起们.some((q) => q <= 起 && 起 + k.length <= q + o.length)));
        if (!露着) continue;
        for (const { id, 词 } of 键们.get(k)!) 出.set(id, [...(出.get(id) ?? []), 词]);
      }
      return 出;
    }
    游标 = 批[批.length - 1].id;
  }
  return null;
}
/** 原文里点到名的、别的本人客户 */
async function 文中他客(我id: string, 原文: string, 自己id: string): Promise<Map<string, string[]> | null> {
  const 全 = await 文中点名的本人客户(我id, 原文);
  if (全) 全.delete(自己id);
  return 全;
}

/**
 * 飞书侧所有不经人点的写入（系统定的、AI 认的、微信包、纯文字）写跟进之前的唯一一道总闸。任何一条不满足就不直写，返回候选（AI 指的在前，宽松键同名的几位紧随）：
 *  a. 命中的名字按宽松键在「本人负责、没删、不在公海」的客户里数，只有这一位；查询出错 / 没扫全都算不满足；
 *     系统定的用定客户时的命中名（号码依据没有名字）；纯文字取这位客户自己的名字里 认客户 认人用的强依据词（称呼 / 弱名不参与）；
 *  a2. 系统没按昵称定准的原文（纯文字 / 微信包）里同时出现别的本人客户的强名：不直写，两位都列；名字互相包含按最长匹配算（短的被长的吞掉，不重复数）；
 *  b. 聊天里只靠系统姓名认出的「我方」昵称，本人名下有同名客户（宽松键）或没查全，不直写；
 *  c. 客户本人负责、没删、不在公海（其余原有条件在定客户时已判）。
 * 「要确认」（入.确认）：只套 a、a2、b，不套 c（同事名下 / 公海的客户出确认卡照旧）；同名的数法是「这几位里超过一位」。
 * feishu-direct 里写跟进的调用只有一处，且在这道闸之后（tests/feishu-who-gate-structure.test.ts 守着）。
 */
export async function 直写总闸(入: 闸入): Promise<闸果> {
  const 败 = (候选: string[]): 闸果 => ({ 过: false, 候选: [...new Set([入.客户id, ...候选])].slice(0, 5) });
  const 确认 = !!入.确认;
  try {
    const c = await 读客户("飞书").customer.findFirst({
      where: { id: 入.客户id, deletedAt: null, ...(确认 ? {} : { salesOwnerId: 入.我.id }) },
      select: { id: true, name: true, shortName: true, customerNo: true, contacts: { where: { deletedAt: null }, select: { name: true, phone: true }, take: 50 } },
    });
    if (!c) return 败([]);
    if (!确认 && (await 在公海的客户们([c.id])).has(c.id)) return 败([]);
    let 命中名: string[];
    let 我方昵称们: string[] = [];
    const 前: string[] = [];
    let 不过 = false;
    if (入.来源.种 === "系统定") {
      命中名 = 入.来源.命中名;
      我方昵称们 = 入.来源.我方昵称们;
    } else {
      命中名 = 原话里的强依据名(入.来源.原文, c, c.contacts);
      const 全 = await 文中点名的本人客户(入.我.id, 入.来源.扫文 ?? 入.来源.原文);
      if (!全) 不过 = true;
      else {
        // 挖长名之后还点到的才算：自己的词只留挖完还在的，别的本人客户点到了就不直写、两位都列
        const 长们 = [...全.values()].flat().map(宽松键);
        命中名 = 命中名.filter((w) => (全.get(c.id) ?? []).includes(w) || !长们.some((o) => o.length > 宽松键(w).length && o.includes(宽松键(w))));
        for (const id of 全.keys()) if (id !== c.id) { 不过 = true; 前.push(id); }
      }
    }
    for (const 名 of 命中名) {
      const 命 = await 宽松命中(入.我.id, 名);
      if (!命) { 不过 = true; continue; }
      前.push(...命);
      const 集 = new Set(确认 ? [...命, c.id] : 命);
      if (确认 ? 集.size > 1 : 命.length !== 1 || 命[0] !== c.id) 不过 = true;
    }
    for (const 名 of 我方昵称们) {
      const 命 = await 宽松命中(入.我.id, 名);
      if (!命) { 不过 = true; continue; }
      if (命.length) { 不过 = true; 前.push(...命); }
    }
    return 不过 ? 败(前) : ({ 过: true } as 过闸凭据);
  } catch {
    return 败([]);
  }
}

/** 按昵称定客户。出错的话调用方当「不定」 */
export async function 按昵称定客户(入: 定客户入): Promise<定客户结果> {
  if (!入.条 || !入.条.length) return { 种: "不定" };
  const 我键 = 比对键(入.我.name);
  const 我方 = await 推我方昵称(入.发送人号).catch(() => new Set<string>());
  const 对方们 = new Map<string, string>(); // 可查的：键 → 规整昵称
  const 原样们 = new Map<string, string>(); // 键 → 昵称原样（去首尾空白，保留表情）
  const 全部对方 = new Set<string>(); // 所有「对方」昵称按原样数（去表情前：带表情和不带表情的算两个人；含太短 / 纯表情 / 「我」「对方」等被丢掉的）
  let 我方出现 = false;
  let 丢了对方 = false;
  const 我方昵称们: string[] = []; // 只靠系统姓名认出的「我方」昵称（含完全相同、只差英文大小写）：总闸要查本人名下有没有同名客户
  let 疑我 = false; // 只靠系统姓名近似认出「我」（姓名写法不全同）：这个昵称也可能是对方
  const 我名原 = 入.我.name.trim();
  for (const t of 入.条) {
    const 原 = (t.谁 ?? "").trim();
    const 名 = 规整昵称(t.谁);
    const 键 = 比对键(名);
    if (键 && (键 === 我键 || 我方.has(键))) { 我方出现 = true; if (键 === 我键) 我方昵称们.push(原 || 名); if (!我方.has(键) && 仅差大小写键(原) !== 仅差大小写键(我名原)) 疑我 = true; continue; }
    全部对方.add(原 || `∅`);
    if (!键 || 键 === "对方" || 键 === "我" || [...键].length < 2) { 丢了对方 = true; continue; }
    if (!对方们.has(键)) { 对方们.set(键, 名); 原样们.set(键, 原); }
  }
  if (!对方们.size) return { 种: "不定" };
  if (对方们.size > 最多查昵称) return { 种: "候选", 候选: [], 多人: true };
  // 自动定的前提：对方恰好一个（丢掉的也算），并且聊天里确实认出了「我方」（只有一个昵称又认不出哪个是我，不能自动）
  let 单一 = 全部对方.size === 1 && 我方出现;
  const 藏号 = await 号码藏着(入.我.id).catch(() => true);

  type 档 = { c: 客行; 档: 0 | 1 | 2; 同: boolean };
  const 全: 档[] = [];
  const 见 = new Set<string>();
  const 有命中昵称 = new Set<string>();
  let 当前键 = "";
  const 加 = (c: 客行, 同名了: boolean) => {
    有命中昵称.add(当前键); if (!见.has(c.id)) { 见.add(c.id); 全.push({ c, 档: 0, 同: 同名了 }); } else if (同名了) 全.find((x) => x.c.id === c.id)!.同 = true; };

  let 号码唯一: { c: 客行 } | null = null;
  let 任一取满 = false;
  for (const [键, 昵称] of 对方们) {
    当前键 = 键;
    const 号们 = 号码们(昵称);
    let 查键 = 键;
    let 查写法 = [原样们.get(键) ?? "", 昵称, 键];
    if (号们.length) {
      // 电话对本人藏着：不按号码找（含公海、同事、本人），否则能靠昵称里的号码试出客户
      if (!藏号) {
        const 找到: 客行[] = [];
        for (const 号 of 号们) for (const c of await 按号粗筛(号)) if (!找到.some((x) => x.id === c.id)) 找到.push(c);
        for (const c of 找到) 加(c, true);
        if (单一 && 号们.length === 1 && 找到.length === 1) 号码唯一 = { c: 找到[0] };
      }
      // 号码以外的名字部分照样当名字找（同位置 候选）
      const 余名 = 号们.reduce((s, h) => s.replace(h, ""), 昵称.normalize("NFKC").replace(/[\s\-—–.]/g, ""));
      const 余 = 比对键(余名);
      if (!余 || [...余].length < 2) continue;
      查键 = 余;
      查写法 = [余名, 余];
    }
    const { 客们, 满 } = await 按名粗筛(查写法, 入.我.id);
    if (满) 任一取满 = true;
    for (const c of 客们) {
      if (同名(c, 查键)) 加(c, true);
      else if (包含(c, 查键)) 加(c, false);
    }
  }
  const 对方不全 = 丢了对方;
  if (!全.length) return { 种: "不定", ...(对方不全 ? { 对方不全 } : {}) };
  if (任一取满 || (疑我 && 有命中昵称.size > 0)) 单一 = false;
  const 称呼型 = [...对方们.values()].some((n) => 是称呼型名(n));


  const 公海 = await 在公海的客户们(全.map((x) => x.c.id));
  for (const x of 全) x.档 = 公海.has(x.c.id) ? 2 : x.c.salesOwnerId === 入.我.id ? 0 : 1;

  const 排序 = () => [...全].sort((a, b) => a.档 - b.档 || Number(b.同) - Number(a.同));
  const 序 = 排序();
  let 写法混淆 = false;
  let 闸候选: string[] = [];
  const 其他 = (id: string) => 序.map((x) => x.c.id).filter((i) => i !== id).slice(0, 4);
  if (单一) {
    if (号码唯一 && !公海.has(号码唯一.c.id)) {
      const 闸 = await 直写总闸({ 我: 入.我, 客户id: 号码唯一.c.id, 来源: { 种: "系统定", 命中名: [], 我方昵称们 } });
      if (闸.过) return { 种: "唯一", 客户id: 号码唯一.c.id, 客户名: 号码唯一.c.name, 依据: "号码", 其他候选: 其他(号码唯一.c.id), 闸料: { 命中名: [], 我方昵称们 } };
      写法混淆 = true; 闸候选 = 闸.候选;
    } else {
    const 键 = [...对方们.keys()][0];
    const 本人同名 = 全.filter((x) => x.档 === 0 && x.同 && 同名(x.c, 键));
    // 严格：命中的名字（客户名 / 简称 / 联系人名）要和昵称原样相等（只放过表情、首尾空白、英文大小写）；重音 / 俄文大小写 / 全半角 / 空格不同一律交人确认
    const 严 = 严格键(原样们.get(键));
    const 原样相等 = 本人同名.length === 1 && [本人同名[0].c.name, 本人同名[0].c.shortName ?? "", ...本人同名[0].c.contacts.map((x) => x.name)].some((n) => 严格键(n) === 严);
    if (!称呼型 && 本人同名.length === 1 && 原样相等 && !号码们(对方们.get(键)!).length) {
      // 总闸：本人名下写法只差一点的另一位、只靠系统姓名认出的我方昵称在本人名下有同名客户、没扫全，都不直写，候选里带上这几位（排最前）
      const 闸 = await 直写总闸({ 我: 入.我, 客户id: 本人同名[0].c.id, 来源: { 种: "系统定", 命中名: [原样们.get(键) ?? ""], 我方昵称们 } });
      if (闸.过) return { 种: "唯一", 客户id: 本人同名[0].c.id, 客户名: 本人同名[0].c.name, 依据: "昵称", 其他候选: 其他(本人同名[0].c.id), 闸料: { 命中名: [原样们.get(键) ?? ""], 我方昵称们 } };
      else { 写法混淆 = true; 闸候选 = 闸.候选; }
    }
    }
  }
  return { 种: "候选", 候选: [...new Set([...闸候选, ...序.map((x) => x.c.id)])].slice(0, 5), ...(闸候选.length ? { 闸候选 } : {}), ...(有命中昵称.size >= 2 ? { 多人: true } : {}), ...(对方不全 ? { 对方不全 } : {}), ...(写法混淆 ? { 写法混淆 } : {}) };
}

/** 系统定了客户后，把 AI 出的卡归到这位：跟进卡一律换成这位（没出就用兜底卡）；待办卡跟着换；别种卡丢掉。返回 [卡们, AI有没有整理出要点] */
export function 归位到定客户(卡们: Proposal[], 客户: { id: string; 名: string }, 原文: string): { 卡们: Proposal[]; AI出了要点: boolean } {
  const 跟进们 = 卡们.filter((c) => c.kind === "add_followup");
  const 要点 = (c: Proposal | undefined) => String((c as { content?: string } | undefined)?.content ?? "").trim();
  const 好 = 跟进们.find((c) => 要点(c));
  const 待办们 = 卡们.filter((c) => c.kind === "add_plan").map((c) => ({ ...c, customerId: 客户.id, customerName: 客户.名 }) as unknown as Proposal);
  if (好) {
    const 卡 = { ...好, customerId: 客户.id, customerName: 客户.名 } as unknown as Proposal;
    return { 卡们: [卡, ...待办们], AI出了要点: true };
  }
  const 兜底 = {
    id: "feishu-fallback",
    kind: "add_followup",
    customerId: 客户.id,
    customerName: 客户.名,
    type: "WECHAT",
    title: "",
    content: `（AI 没整理出要点，以下是聊天原文）\n${原文}`.slice(0, 2000),
    occurredAt: "",
    reason: "飞书转来的聊天记录",
  } as unknown as Proposal;
  return { 卡们: [兜底, ...待办们], AI出了要点: false };
}
