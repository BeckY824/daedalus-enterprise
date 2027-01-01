/**
 * 飞书卡片的状态与出卡（T-0389 接线 / E 存储）。
 *
 * 状态存在 InboundCommunicationIngest.draftJson 的「卡片态」里（不加表不加列，无库结构变更）：
 *   消息号（更新卡片用，不用回调里的 token）、勾选、附件清单（含识出的字、已挂的附件 id）、微信条（取消勾选后重拼文字）、待办卡、要点。
 * 并发：一律条件更新抢占——改卡片态用「draftJson 还是我读到的那份」才写（抢忙），两次同时点只有一次拿到；
 * 写入（写前确认 / 选人）靠入站行状态 draft → processing 抢占（挑客户写入 里）。
 * 发卡 / 更新卡片失败不抛：调用方退回文字回执。不看真实今天：现在由调用方传。
 */
import { 读沟通原文, 读附件, 读客户 } from "@/lib/pack-read";
import { 读原有 } from "@/packs/feishu/lib/feishu-late-resched";
import { 过期的, 挂过期话 } from "@/packs/feishu/lib/feishu-todo-past";
import { 另一位话, 原文有别人, 是文字文件 } from "@/packs/feishu/lib/feishu-two-customers";
import { 分段查 } from "@/lib/sql-chunk";
import { randomUUID } from "node:crypto";
import { 包库 } from "@/lib/pack-db";
import type { SessionUser } from "@/lib/auth";
import type { Proposal } from "@/lib/agent/proposals";
import { 附件上限字节, 每条最多, 读大小 } from "@/lib/attachment-rules";
import { 没总结话 } from "@/packs/feishu/lib/feishu-summary";
import { 读暂存清单, 读暂存字节, 清暂存, 清过期暂存, 挂附件们, 挂聊天原文, 原文附件名, 真挂依赖, 挂后收尾, 撤附件, 暂存根, type 挂依赖 } from "@/packs/feishu/lib/feishu-attach";
import { 卡_已写入, 卡_写前确认, 卡_选客户, 卡_结果, 勾选项们, 勾选附件上限, 其余键, 键of, 读键, 读表单勾选, type 勾选项, type 卡片 } from "@/packs/feishu/lib/feishu-card";
import { 条数统计, type 微信条 } from "@/lib/enterprise/wechat-zip";
import type { 微信解出 } from "@/packs/feishu/lib/feishu-extract";
import { 发飞书卡, 更新飞书卡, 完整链接 } from "@/packs/feishu/lib/feishu-push";
import { 回执待挑页路径 } from "@/packs/feishu/lib/feishu-receipt-text";
import type { 项目判 } from "@/packs/feishu/lib/feishu-project-pick";
import { 并补拟, 约了时间, 挂没拟出话 } from "@/packs/feishu/lib/feishu-late-plan-state";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 显示原因 } from "@/lib/enterprise/feishu-raw-note";

export type 附项 = { 序号: number; 类: "图片" | "视频" | "文件"; 名: string; 识出: string | null; 附件id?: string | null; /** 暂存大小（字节） */ 大小?: number };
import type { 选联系人 } from "@/packs/feishu/lib/feishu-contact-pick";
import { 已记进程话 } from "@/lib/enterprise/follow-contact-gate-words";

const prisma = 包库("飞书");

export type 卡片态 = {
  模式: "已写入" | "写前确认" | "选人";
  消息号: string | null;
  客户名: string;
  要点: string;
  /** 跟进写入时的正文（撤销 / 更新前核对有没有被人改过） */
  写入内容?: string;
  文字条数: number;
  去文字?: boolean;
  附: 附项[];
  勾: string[];
  条: 微信条[] | null;
  图字: [string, string | null][];
  待办卡: Proposal[];
  /** 原文约了晚于收到那天的日子（T-1255）：没有待办时卡上说一句 */
  约了?: boolean;
  要提示?: boolean;
  /** 点选后正在补拟待办（读卡片态时按草稿现算） */
  补拟中?: boolean;
  已记待办?: boolean;
  没存: { 名: string; 原因: string }[];
  /** 挂附件那一步整个抛错时，本次要挂几个（可能挂了一部分，卡上请人核对） */
  没挂数?: number;
  /** 聊天原文.txt 已存成附件（不算进附件个数，卡上另写一句） */
  原文已存?: boolean;
  /** T-1537：原文提到两位客户，聊天原文和文字文件没挂，卡上说明 */
  原文未挂?: boolean;
  语音?: { 段数: number; 总秒: number };
  终?: "撤销" | "不是这位" | "忽略" | "已变动" | "进程";
  /** 撤这条时连带退自动填入的那句（T-1422） */
  撤后话?: string;
  /** 点「改成这个日子」的改前改后，撤销这条沟通时按它退回（T-1461） */
  改日?: import("@/packs/feishu/lib/feishu-late-resched-undo").改日记[];
  /** 「其余 N 个附件」含哪些附件（键）：第一次画卡时定下，之后删附件不往前顶；老态没有就按当前顺序算 */
  其余们?: string[];
  /** 取消勾选后去掉的附件名（重新出要点时这些图片文字 / 附件名不再进文字） */
  去附?: string[];
  /** 已处理过的回调事件 id（最近 20 个，重投不重做） */
  事件们?: string[];
  忙?: number;
  /** 拿到忙锁的那一次的标记：存态 / 放忙只在「忙还是我那次」时才写，锁过期被别的点击接走后，先点的那次什么都不写 */
  忙主?: string;
  /** 待办卡里已经写成（或写到一半先记下）的卡序号（字符串）：部分失败后再点只补没写的 */
  已写待办?: string[];
  /** 选人卡上给人看的 AI 要点（候选里挑人时参考） */
  AI要点?: string;
  /** 选人卡：原文点到两位或更多，卡上写明只会记到点的那一位 */
  只记一位?: boolean;
  /** T-1462：图里另有一位客户、那部分没记 */
  另一位?: boolean;
  /** 写前确认卡：这位客户上记沟通挂哪个项目（单个 = 自动挂并写明；多个 = 卡上出项目按钮，清单存这里、回调只带序号；不能 = 原话）。换客户即作废 */
  项目?: 项目判;
  /** 写前确认卡：认不出联系人时摆的联系人 / 记进程按钮（T-0727）；换客户即作废 */
  联系人?: 选联系人;
  /** 选客户卡换过几次候选的记号（点「不是这位」的时刻）：按钮带它，对不上 = 旧卡。第一张卡没有 */
  选版?: number;
  /** 写前确认卡：为什么认出这位（记住的昵称：上次「某昵称」选的是这位）；换客户即作废 */
  记忆话?: string;
  /** 聊天太长只看了最近的、日期分不清请核对（T-1293）；没写进或撤销后的卡不写 */
  聊天提示?: string;
  /** T-1431：同一段 24 小时内写成过的那句提示 */
  记过?: string;
  /** 点「记下这条待办」后的回执：之后别的重画（补画像、补待办）也带着，不被盖掉（T-1460） */
  已记话?: string;
  /** 确认写入后补进项目画像的那句（T-0814） */
  已填话?: string;
  /** 已写入卡：记到了哪个项目 */
  记到项目?: string;
  /** 已写入卡：这条已存但不算有效沟通时写的那一句（飞书没有弹窗，T-0460），没有 = 算有效 */
  未计入话?: string;
  /** 已写入卡：画像里原话对不上、没自动填的那一句和去哪个项目填 */
  没填?: { 话: string; 项目: string };
};

export type 发卡依赖 = {
  发卡?: (openId: string, 卡: 卡片, uuid: string) => Promise<string>;
  更新卡?: (消息号: string, 卡: 卡片) => Promise<void>;
  现在?: () => number;
  暂存根?: string;
  /** 补取旧原件用的飞书接口（测试注入） */
  接口?: import("@/packs/feishu/lib/feishu-extract").飞书接口;
  挂依赖?: (我: SessionUser) => Promise<挂依赖>;
  撤附件?: typeof 撤附件;
};

const 解 = (s: string | null): Record<string, unknown> => {
  try {
    const j = s ? (JSON.parse(s) as unknown) : null;
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
/** 客户id：行上现在这位（给了就核对，别位客户的补拟结果不并） */
export function 读卡片态(draftJson: string | null, 客户id?: string | null): 卡片态 | null {
  const { 卡片态: t, 补拟 } = 解(draftJson);
  return t && typeof t === "object" && Array.isArray((t as 卡片态).附) ? 并补拟(t as 卡片态, 补拟, 客户id) : null;
}
export const 带上态 = (draftJson: string | null, 态: 卡片态): string => JSON.stringify({ ...解(draftJson), 卡片态: 态 });

/** 直接改（调用方已持有「忙」或还没发出卡，没有并发） */
export async function 存态(id: string, 态: 卡片态): Promise<void> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true } });
  await prisma.inboundCommunicationIngest.update({ where: { id }, data: { draftJson: 带上态(行?.draftJson ?? null, 态) } });
}

/** AI 重出要点的总限（超了当没跑成）；忙锁必须长过它，否则第二次点会和还在跑的第一次同时改正文 */
export const AI总限毫秒 = 120_000;
export const 忙超时毫秒 = 5 * 60_000;
export type 抢到 = { 态: 卡片态; 行: { status: string; customerId: string | null; followUpId: string | null; senderExternalId: string; draftJson: string | null } };
export type 抢忙结果 = { ok: true; 抢: 抢到 } | { ok: false; 原因: "没有这张卡" | "已处理过" | "重复事件" | "在忙" | "被抢先" };
const 事件上限 = 20;
/** 抢「忙」：条件更新（draftJson 还是读到的那份才成）。两次同时点只有一次拿到；带事件 id 时同一事件重投不重做（事件 id 随抢忙一起写进卡片态） */
export async function 抢忙详(id: string, 现在: number, 事件id?: string): Promise<抢忙结果> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id } });
  if (!行) return { ok: false, 原因: "没有这张卡" };
  const 态 = 读卡片态(行.draftJson, 行.customerId);
  if (!态) return { ok: false, 原因: "没有这张卡" };
  if (事件id && 态.事件们?.includes(事件id)) return { ok: false, 原因: "重复事件" };
  if (态.终) return { ok: false, 原因: "已处理过" };
  if (态.忙 && 现在 - 态.忙 < 忙超时毫秒) return { ok: false, 原因: "在忙" };
  const 新: 卡片态 = { ...态, 忙: 现在, 忙主: 事件id || randomUUID(), ...(事件id ? { 事件们: [...(态.事件们 ?? []), 事件id].slice(-事件上限) } : {}) };
  const r = await prisma.inboundCommunicationIngest.updateMany({ where: { id, draftJson: 行.draftJson }, data: { draftJson: 带上态(行.draftJson, 新) } });
  return r.count === 1 ? { ok: true, 抢: { 态: 新, 行 } } : { ok: false, 原因: "被抢先" };
}
export async function 抢忙(id: string, 现在: number): Promise<抢到 | null> {
  const r = await 抢忙详(id, 现在);
  return r.ok ? r.抢 : null;
}
export async function 放忙(id: string, 态: 卡片态): Promise<void> {
  await 存态(id, 去忙(态));
}
export function 去忙(态: 卡片态): 卡片态 {
  const { 忙: _a, 忙主: _b, ...余 } = 态;
  void _a;
  void _b;
  return 余 as 卡片态;
}
/** 库里的忙锁还是不是我这一次拿的 */
export async function 还持锁(id: string, 忙主: string | undefined): Promise<boolean> {
  if (!忙主) return false;
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true } });
  const 态 = 读卡片态(行?.draftJson ?? null);
  return !!态 && !!态.忙 && 态.忙主 === 忙主;
}
/**
 * 存态，但只在「忙锁还是我那次」时才写：锁过期被别人接走后，丢了锁的那次什么都不存。
 * 条件更新（draftJson 还是读到的那份），读到写之间被别人改了也不写。返回 true = 写了
 */
export async function 存态持锁(id: string, 态: 卡片态, 忙主: string | undefined): Promise<boolean> {
  if (!忙主) return false;
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true } });
  const 旧 = 读卡片态(行?.draftJson ?? null);
  if (!行 || !旧 || !旧.忙 || 旧.忙主 !== 忙主) return false;
  // 这次点击跑着的时候画像补完了（T-0814）：那一句并进来，存的和随后画的卡都带着
  if (旧.已填话 && !态.终) 态.已填话 ??= 旧.已填话;
  const r = await prisma.inboundCommunicationIngest.updateMany({ where: { id, draftJson: 行.draftJson }, data: { draftJson: 带上态(行.draftJson, 态) } });
  return r.count === 1;
}

/* ───────────────────────── 卡片 JSON 按状态重画 ───────────────────────── */

/** 卡上列得出来的附件（写前确认 = 全部；已写入 = 已挂的） */
export const 列出附件们 = (态: 卡片态): 附项[] => 态.附.filter((a) => 态.模式 === "写前确认" || a.附件id);
/** 卡上勾的键 → 实际勾着的键：「其余 N 个附件一起保存」勾着 = 超出上限的那些附件都算勾着，取消 = 都算取消 */
export function 展开勾(态: 卡片态, 勾: ReadonlySet<string>): Set<string> {
  const 出 = new Set(勾);
  if (勾.has(其余键)) for (const k of 其余集(态)) 出.add(k);
  return 出;
}
/** 画卡 / 展开勾 / 核变动共用：现在列得出来的附件里，属于「其余」的键 */
export function 其余集(态: 卡片态): Set<string> {
  const 列 = 列出附件们(态).map((a) => 键of(a.类, a.序号));
  const 定 = 态.其余们 ? new Set(态.其余们) : new Set(列.slice(勾选附件上限));
  return new Set(列.filter((k) => 定.has(k)));
}
/** 第一次画卡时把「其余」定下来存进态 */
const 定其余 = (态: 卡片态): 卡片态 => ({ ...态, 其余们: 列出附件们(态).slice(勾选附件上限).map((a) => 键of(a.类, a.序号)) });

export function 项们of(态: 卡片态): 勾选项[] {
  const 项 = 勾选项们({
    文字条数: 态.去文字 ? 0 : 态.文字条数,
    附件们: 列出附件们(态).map((a) => ({ 类: a.类, 序号: a.序号, 名: a.名, 识出: a.识出 })),
    勾: new Set(态.勾),
    其余键们: 其余集(态),
  });
  // 写前确认：写的就是卡上这份，文字不能取消勾选，只能选带哪些附件
  return 态.模式 === "写前确认" ? 项.filter((x) => x.键 !== "text") : 项;
}

/** 还没写的待办卡（逐条记已写的 id；老态只有「已记待办」整体标记） */
export const 剩待办卡 = (态: 卡片态): { 序: number; 卡: Proposal }[] =>
  态.已记待办 ? [] : 态.待办卡.map((卡, 序) => ({ 序, 卡 })).filter((x) => !过期的(x.卡) && !(态.已写待办 ?? []).includes(String(x.序)));

/** 选人卡底下「收到：…」：文字、图 / 文件各数各的（只有附件没有文字时不写「0 条聊天文字」） */
export const 收到话 = (态: 卡片态): string => `收到：${[态.文字条数 > 0 ? `${态.文字条数} 条聊天文字` : "", 态.附.length ? `${态.附.length} 个附件` : ""].filter(Boolean).join("、") || "0 条聊天文字"}`;

/** 撤销跟进不收走已记下的待办，说一声；「改成这个日子」撤销时会退回，不算（T-1530） */
export const 待办还在话 = (态: 卡片态): string => ((态.已写待办?.length ?? 0) > (态.改日?.length ?? 0) ? "前面记下的待办还留着，不要的话请到系统里改。" : "");

export function 画卡(态: 卡片态, 候选名们: string[] = [], 搜索链接: string | null = null): 卡片 {
  const 卡 = 挂另一位话(态, 挂没拟出话(态, 画本卡(态, 候选名们, 搜索链接)));
  if (态.终 || !态.聊天提示) return 卡;
  const body = (卡.body ?? {}) as { elements?: unknown[] };
  return { ...卡, body: { ...body, elements: [{ tag: "div", text: { tag: "plain_text", content: 态.聊天提示 } }, ...(body.elements ?? [])] } };
}
function 挂另一位话(态: 卡片态, 卡: 卡片): 卡片 {
  if (!态.另一位) return 卡;
  const body = (卡.body ?? {}) as { elements?: unknown[] };
  return { ...卡, body: { ...body, elements: [...(body.elements ?? []), { tag: "div", text: { tag: "plain_text", content: 另一位话 } }] } };
}
function 画本卡(态: 卡片态, 候选名们: string[], 搜索链接: string | null): 卡片 {
  if (态.终 === "已变动") return 卡_结果({ 标题: "已变动", 色: "orange", 正文: "这条记录已经变动（被改过、已撤销或超过可撤的时间），请到系统里改。" });
  if (态.终 === "进程") return 卡_结果({ 标题: "已记为项目进程", 色: "grey", 正文: `「${态.客户名}」：${已记进程话}。附件没有带过去，原消息还在「飞书消息」页。` });
  if (态.终) return 卡_结果({ 标题: 态.终 === "撤销" ? "已撤销这条跟进" : 态.终 === "忽略" ? "已忽略这条消息" : "好的，没有写入", 色: "grey", 正文: 态.终 === "撤销" ? `「${态.客户名}」的这条跟进已撤销。${态.撤后话 ? `\n${态.撤后话}` : ""}${待办还在话(态) && `\n${待办还在话(态)}`}` : "没有写入。要记请到系统里操作。" });
  const 能记 = 态.待办卡.filter((c) => !过期的(c)).length, 待办话 = 能记 ? `（另拟了 ${能记} 张待办卡，不会自动写入）` : "";
  const 剩 = [...剩待办卡(态), ...态.待办卡.map((卡, 序) => ({ 卡, 序 })).filter((x) => 过期的(x.卡))].flatMap((x) => (x.卡.kind === "add_plan" ? [{ ...x.卡, 序: x.序 }] : []));
  if (态.模式 === "选人") return 卡_选客户({ 待办: 剩, 原因: 显示原因(态.要点, 态.附.length > 0) + 待办话 + (态.记过 ? `\n${态.记过}` : ""), 候选名们, 搜索链接, 收到: 收到话(态), 语音: 态.语音, 重名: 候选名们.length > 1, 版: 态.选版, 只记一位: 态.只记一位, AI要点: 态.AI要点, 没存: 态.没存, 可再总结: !!态.AI要点?.startsWith(没总结话) });
  if (态.模式 === "写前确认") return 卡_写前确认({ 待办: 剩, 版: 态.选版, 客户名: 态.客户名, 记忆话: [态.记忆话, 态.记过].filter(Boolean).join("\n") || undefined, 项目: 态.项目, 联系人: 态.联系人, 项目链接: 态.项目?.种 === "多个" && 态.项目.选.售后 ? 完整链接(`/customers/${态.项目.选.客户id}`) : 搜索链接, 建项目链接: 态.项目?.种 === "不能" && 态.项目.建客户 ? 完整链接(`/customers/${态.项目.建客户}?建项目=1`) : null, 要点: 态.要点 + 待办话, 项们: 项们of(态), 语音: 态.语音, 没存: 态.没存, 可再总结: 态.要点.startsWith(没总结话) });
  return 挂过期话(卡_已写入({ 客户名: 态.客户名, 记到项目: 态.记到项目 ?? (态.项目?.种 === "单个" ? 态.项目.项目名 : undefined), 未计入话: 态.未计入话, 已记话: 态.已记话, 已填话: 态.已填话, 没填: 态.没填 && { 话: 态.没填.话, 链接: 完整链接(`/projects/${态.没填.项目}`) }, 要点: 态.要点, 项们: 项们of(态), 语音: 态.语音, 待办: 剩, 有待办卡: 剩待办卡(态).some((x) => !读原有(x.卡) && (x.卡.kind !== "add_plan" || !!x.卡.plannedAt)), 没存: 态.没存, 没挂数: 态.没挂数, 原文已存: 态.原文已存, 原文未挂: 态.原文未挂, 可再总结: 态.要点.startsWith(没总结话) }), 态.待办卡);
}

/* ───────────────────────── 暂存附件、建初始态 ───────────────────────── */

/**
 * T-0394：点「写入」之前就把存不进去的附件挑出来：单个超过附件上限的、多到一条放不下的，不列进勾选，
 * 进「没存进附件」那一行并写原因。只看暂存时记下的大小，不读文件。写入后挂附件时不会再碰到它们，结果行也就不重复说
 */
export function 先挑掉存不了的附件(附: 附项[], 没存: { 名: string; 原因: string }[]): { 附: 附项[]; 没存: { 名: string; 原因: string }[] } {
  const 余: 附项[] = [];
  const 新没存 = 没存.map((m) => ({ ...m }));
  for (const a of 附) {
    if (typeof a.大小 === "number" && a.大小 > 附件上限字节) 新没存.push({ 名: a.名, 原因: `${读大小(a.大小)}，超过单个 ${读大小(附件上限字节)} 的上限` });
    else 余.push(a);
  }
  const 收 = 余.slice(0, 每条最多);
  for (const a of 余.slice(每条最多)) 新没存.push({ 名: a.名, 原因: `一条最多挂 ${每条最多} 个附件` });
  return { 附: 收, 没存: 新没存 };
}

/** 约了 = 点选客户后要不要补拟；要提示 = 没拟出时卡上说不说（裸周几只补拟、不提示） */
const 约了记号 = (收: { 文: string; 时: Date }, 包: boolean): { 约了?: boolean; 要提示?: boolean } => {
  const 日 = 时刻转北京墙钟(收.时)!.slice(0, 10);
  return 约了时间(收.文, 日, 包) ? { 约了: true, ...(约了时间(收.文, 日, 包, true) ? { 要提示: true } : {}) } : {};
};
export function 初始态(x: { 模式: 卡片态["模式"]; 客户名: string; 要点: string; 微?: 微信解出; 附: 附项[]; 没存?: { 名: string; 原因: string }[]; 文字条数?: number; 待办卡?: Proposal[]; 写入内容?: string; AI要点?: string; 只记一位?: boolean; 另一位?: boolean; 项目?: 项目判; 记忆话?: string; /** 原文和收到时刻：判「约了时间」用，不存进卡片态 */ 收?: { 文: string; 时: Date } }): 卡片态 {
  const 统 = x.微 ? 条数统计(x.微.条) : null;
  const 挑 = 先挑掉存不了的附件(x.附, [...(x.微?.没存 ?? []), ...(x.没存 ?? [])]);
  const 态: 卡片态 = {
    模式: x.模式,
    消息号: null,
    客户名: x.客户名,
    要点: x.要点,
    ...(x.写入内容 !== undefined ? { 写入内容: x.写入内容 } : {}),
    ...(x.AI要点 ? { AI要点: x.AI要点.slice(0, 600) } : {}),
    ...(x.项目 ? { 项目: x.项目 } : {}),
    ...(x.只记一位 ? { 只记一位: true } : {}),
    ...(x.另一位 ? { 另一位: true } : {}),
    ...(x.记忆话 ? { 记忆话: x.记忆话 } : {}),
    ...(x.微?.提示 ? { 聊天提示: x.微.提示 } : {}),
    文字条数: x.文字条数 ?? (统 ? 统.文字 + 统.链接 : 1),
    附: 挑.附,
    勾: [],
    条: x.微 ? x.微.条 : null,
    图字: x.微 ? [...x.微.图字.entries()] : [],
    待办卡: x.待办卡 ?? [],
    ...(x.收 ? 约了记号(x.收, !!x.微) : {}),
    没存: 挑.没存,
    ...(统 && 统.语音.段数 > 0 ? { 语音: 统.语音 } : {}),
  };
  const 定 = 定其余(态);
  定.勾 = 项们of({ ...定, 勾: undefined as never }).map((i) => i.键).concat(定.模式 === "写前确认" && !定.去文字 ? ["text"] : []);
  return 定;
}

/* ───────────────────────── 发 / 更新卡 ───────────────────────── */

/** 发卡并把消息号记进态；失败返回 false（调用方退回文字回执） */
export async function 发卡并记(入站id: string, openId: string, 态: 卡片态, 卡: 卡片, 依赖: 发卡依赖 = {}): Promise<boolean> {
  try {
    await 存态(入站id, 态);
    const 号 = await (依赖.发卡 ?? 发飞书卡)(openId, 卡, `card-${入站id}`);
    await 存态(入站id, { ...态, 消息号: 号 });
    return true;
  } catch (e) {
    console.warn(`[feishu-card-flow] 卡片没发出去 id=${入站id} ${e instanceof Error ? e.message : ""}`);
    return false;
  }
}

/** 更新已发出的卡；没有消息号或失败只记日志（库里的状态才是准的） */
export async function 更新卡(态: 卡片态, 卡: 卡片, 依赖: 发卡依赖 = {}): Promise<boolean> {
  if (!态.消息号) return false;
  try {
    await (依赖.更新卡 ?? 更新飞书卡)(态.消息号, 卡);
    return true;
  } catch (e) {
    console.warn(`[feishu-card-flow] 卡片没更新成 ${e instanceof Error ? e.message : ""}`);
    return false;
  }
}

export const 搜索页链接 = (): string | null => 完整链接(回执待挑页路径);

/* ───────────────────────── 写成后：挂附件、收尾 ───────────────────────── */

/** 上线前收到的单发图 / 文件（卡片态里没有附件）：写入后按消息 id 再取一次原件；取不到就在卡上写明「原图没有留下」 */
export async function 补取旧原件(入站id: string, 态: 卡片态, 根: string, 依赖: 发卡依赖): Promise<卡片态> {
  if (态.附.length || 态.没存.length || 读暂存清单(入站id, 根).length) return 态;
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { rawContent: true } });
  if (!行) return 态;
  const { 补取单发原件, 真飞书接口 } = await import("@/packs/feishu/lib/feishu-extract");
  const r = await 补取单发原件(行.rawContent, { 接口: 依赖.接口 ?? 真飞书接口(), 识图: async () => null, 谁: async () => "", 暂存: { 入站id, 根 } });
  if (!r) return 态;
  return { ...态, 附: r.附.map((a) => ({ ...a })), 没存: [...态.没存, ...r.没存] };
}

/** 写成跟进后挂勾选的附件（单个失败跳过，写进 没存）；挂完清暂存。必须在 代某人跑(发送人) 里调。返回新的态（模式 = 已写入） */
export async function 挂附件并转已写入(入站id: string, 我: SessionUser, 态: 卡片态, 跟进id: string, 要挂键: ReadonlySet<string> | null, 依赖: 发卡依赖 = {}): Promise<卡片态> {
  const 根 = 依赖.暂存根 ?? 暂存根();
  // 上线前收到的单发图 / 文件：卡片态里没有附件，先按消息 id 补取再算「要挂」（取不到的进 没存，不假装有）
  态 = await 补取旧原件(入站id, 态, 根, 依赖).catch(() => 态);
  // 已经挂上的（有附件 id）不再挂：重复投递 / 连点不挂两份
  const 勾了 = 态.附.filter((a) => !a.附件id && (要挂键 === null || 要挂键.has(键of(a.类, a.序号))));
  // T-1537：原文提到两位客户时，整段原文和文字文件都不挂（看得到这位的同事会读到另一位的话）。读不到入站行就整步报错，不照挂
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
  const 有别人 = 原文有别人(行?.draftJson);
  const 要挂 = 有别人 ? 勾了.filter((a) => !是文字文件(a.名)) : 勾了;
  let 原文未挂 = 要挂.length < 勾了.length;
  let 存了 = new Map<number, string>();
  const 没存 = [...态.没存];
  let 原文已存 = 态.原文已存 ?? false;
  if (要挂.length) {
    const r = await 挂附件们(跟进id, 要挂.map((a) => a.序号), 入站id, await (依赖.挂依赖 ?? 真挂依赖)(我), 根, 依赖.现在);
    存了 = new Map(r.存了.map((x) => [x.序号, x.附件id]));
    for (const m of r.没存) 没存.push({ 名: 态.附.find((a) => a.序号 === m.序号)?.名 ?? m.名, 原因: m.原因 });
    if (r.存了.length) await 挂后收尾(跟进id);
  }
  // 聊天原文.txt 默认必挂（不受勾选影响）；挂不上写进卡片，原文仍留在入站行
  try {
    const 原文 = (() => { try { return String((JSON.parse(行?.draftJson ?? "null") as { 文?: unknown } | null)?.文 ?? ""); } catch { return ""; } })();
    const 跟进 = 原文 ? await 读沟通原文("飞书").followUp.findUnique({ where: { id: 跟进id }, select: { content: true } }) : null;
    const 已有同名 = 原文 ? (await 读附件("飞书").attachment.count({ where: { followUpId: 跟进id, name: 原文附件名 } })) > 0 : false;
    if (有别人 && 原文.trim() && !已有同名) 原文未挂 = true;
    const r = 有别人 ? { 结果: "不用挂" as const } : await 挂聊天原文({ followUpId: 跟进id, 原文, 正文: 跟进?.content ?? "", 已挂名们: 态.附.filter((a) => !!a.附件id || 存了.has(a.序号)).map((a) => a.名), 已有同名 }, await (依赖.挂依赖 ?? 真挂依赖)(我));
    if (r.结果 === "没挂") 没存.push({ 名: 原文附件名, 原因: `${r.原因}（原文在飞书聊天里，可看你发的原消息）` });
    else if (r.结果 === "挂了") { 原文已存 = true; await 挂后收尾(跟进id); }
    else if (已有同名) 原文已存 = true;
    if (原文未挂) await 挂后收尾(跟进id); // 没挂也要重算停表、补记首次有效（按入站行里的原文判）
  } catch (e) {
    没存.push({ 名: 原文附件名, 原因: "没挂上（原文在飞书聊天里，可看你发的原消息）" });
    console.warn(`[feishu-card-flow] 挂聊天原文出错 ${e instanceof Error ? e.message : ""}`);
  }
  // 没勾的不挂（也就不留）：暂存清掉；已挂的记 id
  // 附件已挂好，清暂存出错只记日志（夜扫会再清），不能算成附件没挂上
  try { 清暂存(入站id, 根); } catch (e) { console.warn(`[feishu-card-flow] 清暂存出错 ${e instanceof Error ? e.message : ""}`); }
  const 附 = 态.附.filter((a) => 存了.has(a.序号) || 要挂.every((b) => b.序号 !== a.序号)).map((a) => ({ ...a, 附件id: 存了.get(a.序号) ?? a.附件id ?? null }));
  const 新: 卡片态 = 定其余({ ...态, 模式: "已写入", 附: 附.filter((a) => a.附件id), 没存, ...(原文已存 ? { 原文已存 } : {}), ...(原文未挂 ? { 原文未挂 } : {}) });
  新.勾 = 项们of(新).map((i) => i.键);
  return 新;
}

/** 挂附件并转已写入，整步抛错也不丢：跟进已写成，绿卡写明「N 个附件可能没挂全」（N = 本次要挂的个数） */
export async function 挂附件或记失败(入站id: string, 我: SessionUser, 态: 卡片态, 跟进id: string, 要挂键: ReadonlySet<string> | null, 依赖: 发卡依赖 = {}): Promise<卡片态> {
  try {
    return await 挂附件并转已写入(入站id, 我, 态, 跟进id, 要挂键, 依赖);
  } catch (e) {
    console.warn(`[feishu-card-flow] 挂附件整步出错 ${e instanceof Error ? e.message : ""}`);
    const 数 = 态.附.filter((a) => 要挂键 === null || 要挂键.has(键of(a.类, a.序号))).length;
    return { ...态, 模式: "已写入", 附: [], ...(数 ? { 没挂数: 数 } : {}) };
  }
}

/* ───────────────────────── 没候选时按昵称补候选 ───────────────────────── */

const 去饰 = (s: string) => s.replace(/[\p{Extended_Pictographic}‍️]/gu, "").replace(/\s+/g, "");
/** 聊天里非发送人的昵称（去表情和空格）→ 找人详 搜一次，只作候选（本人看得见的客户 id） */
export async function 昵称候选(条: 微信条[] | null, 发送人昵称们: ReadonlySet<string>, 我: string, 搜?: (名: string, 我: string) => Promise<string[]>): Promise<string[]> {
  if (!条) return [];
  const 名们 = [...new Set(条.map((x) => 去饰(x.谁)).filter((n) => n.length >= 2 && !发送人昵称们.has(n)))].slice(0, 3);
  const 出: string[] = [];
  for (const n of 名们) {
    const ids = await (搜 ?? 真搜)(n, 我).catch(() => [] as string[]);
    for (const id of ids) if (!出.includes(id)) 出.push(id);
  }
  return 出.slice(0, 5);
}
async function 真搜(名: string, 我: string): Promise<string[]> {
  const [{ 找人详 }, { 号码脱敏器按客户全集 }] = await Promise.all([import("@/lib/agent/find-name"), import("@/lib/enterprise/phone-mask")]);
  const 按 = await 号码脱敏器按客户全集(我);
  const r = await 找人详(名, 按(null), (v) => v, 我, 按);
  const ids = r.命中.filter((h) => h.表 === "客户").flatMap((h) => h.记录.map((x) => String(x.id ?? ""))).filter(Boolean);
  // 再过一遍带范围的 prisma：看不见的不当候选
  const 见 = await 分段查(ids, (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 } }, select: { id: true } }));
  return 见.map((c) => c.id);
}

/* ───────────────────────── 暂存清理（挂在每日夜扫的钟上） ───────────────────────── */

const g = globalThis as unknown as { __feishuStageDay?: string };
export async function 每天清飞书暂存(现在: Date, 根?: string): Promise<number | null> {
  const 天 = 现在.toISOString().slice(0, 10);
  if (g.__feishuStageDay === 天) return null;
  const n = await 清过期暂存(async (id) => {
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { status: true, receivedAt: true } });
    return 行;
  }, 现在, 根 ?? 暂存根());
  g.__feishuStageDay = 天;
  return n;
}

export { 读暂存清单, 读暂存字节, 读键, 读表单勾选 };

/** 页上挑客户写入前：旧单发图 / 文件（草稿里没有附件）先补取原件并记进草稿卡片态，这样「没读出文字、只有原件」的也能写。已有附件 / 不是单发 = 什么都不动 */
export async function 先补取旧原件(入站id: string, 依赖: 发卡依赖 = {}): Promise<void> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
  if (!行) return;
  const 旧 = 读卡片态(行.draftJson);
  const 起 = 旧 ?? 初始态({ 模式: "选人", 客户名: "", 要点: "", 附: [], 文字条数: 0 });
  const 新 = await 补取旧原件(入站id, 起, 依赖.暂存根 ?? 暂存根(), 依赖);
  if (新 === 起) return;
  await 存态(入站id, 旧 ? 新 : { ...新, 消息号: null });
}
