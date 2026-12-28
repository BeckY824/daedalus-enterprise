/**
 * 沟通保存后「补画像」建议（D2，M-Agent-01，11-29）：AI 只给建议，销售勾了确认才写，写入走 改项目画像Action。
 *
 * 口径：画像 12 项都可出建议、只从字典启用项里选，所在地 / 金额 / 合同 / 负责人不碰；默认只补「—」，
 * 已有值只在沟通里明确相反时才出覆盖建议、默认不勾；同一条沟通「忽略」后不再提醒（记在操作日志里，不加表）。
 *
 * 这里是服务端库：整理模型回的东西（整理建议）、确认时按库里此刻的样子重算要写什么（画像落笔）两个纯函数可单测；
 * 取建议（取画像建议）读库 + 调模型，取失败一律返回 null（静默，不影响保存）。
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 授权允许 } from "@/lib/capability";
import { 能力表 } from "@/lib/capability-data";
import { 可选项 } from "@/lib/enterprise/dict";
import { 字典定义, 项目画像项, type 项目画像键 } from "@/lib/enterprise/dict-kinds";
import { 其他项 } from "@/lib/enterprise/dict-kinds";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只看换话 } from "@/lib/enterprise/permissions";
import { 能管项目 } from "./db";
import { 读产品需求 } from "./profile-rules";
import { chatJSON, llmEnabled } from "@/lib/llm";
import { recordAiUse } from "@/lib/ai-usage";
import type { 画像条, 项目卡 } from "@/lib/agent/project-proposals";
import type { 画像改动 } from "./profile";
import { 计量调用, 取预估点数 } from "@/lib/enterprise/credit-meter";

export const 忽略动作 = "ai_profile_dismiss";
const 沟通原文上限 = 3000;
/** 服务端等模型最多多久（浏览器 fetch 在等）：不重发、不修 JSON，超时静默 */
export const 等模型毫秒 = 15_000;

type 现值表 = Record<项目画像键, string[]>;
type 选项表 = Record<项目画像键, string[]>;

const 画像列 = Object.fromEntries(项目画像项.map((x) => [x.键, true])) as Record<项目画像键, true>;

export function 读现值(行: Record<string, unknown>): 现值表 {
  const 表 = {} as 现值表;
  for (const 项 of 项目画像项) {
    const v = 行[项.键];
    表[项.键] = 项.多选 ? 读产品需求(typeof v === "string" ? v : null) : typeof v === "string" && v.trim() ? [v.trim()] : [];
  }
  return 表;
}

/** 每一项当前字典里启用的选项（去掉裸「其他」：要写一句才能存，不让模型选） */
export async function 读选项表(): Promise<选项表> {
  const 表 = {} as 选项表;
  for (const 项 of 项目画像项) 表[项.键] = (await 可选项(项.种类)).filter((x) => x !== 其他项);
  return 表;
}

export const 同值 = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join("\u0001") === [...b].sort().join("\u0001");

const 去标点 = (s: string) => s.replace(/[\s\p{P}]/gu, "");
/** 来源（原话）去掉空白和标点后在沟通原文里找得到才算数：直接写和据此推进只认这样的条（T-0814），找不到的留给人确认 */
export const 原话在 = (原文: string, 来源?: string): boolean => {
  const 句 = 去标点(来源 ?? "");
  return !!句 && 去标点(原文).includes(句);
};

/**
 * 把模型回的东西整理成卡上的条：键不是画像 12 项的丢、值不在字典启用项里的丢、和现值一样的丢；
 * 现值为空 = 补空（默认勾）；现值有值 = 覆盖（必须模型明说「覆盖」且给了来源句才留，默认不勾）；没有来源句的不留（凭空猜的不给人看）
 */
export function 整理建议(原始: unknown, 现值: 现值表, 选项: 选项表): 画像条[] {
  const 列 = (原始 && typeof 原始 === "object" && Array.isArray((原始 as { 建议?: unknown }).建议) ? (原始 as { 建议: unknown[] }).建议 : []).slice(0, 40);
  const 出: 画像条[] = [];
  for (const x of 列) {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const 项 = 项目画像项.find((i) => i.键 === o.键);
    if (!项 || 出.some((c) => c.键 === 项.键)) continue;
    const 来源 = typeof o.来源 === "string" ? o.来源.trim().slice(0, 120) : "";
    if (!来源) continue;
    const 想 = (Array.isArray(o.值) ? o.值 : [o.值]).filter((t): t is string => typeof t === "string" && !!t.trim()).map((t) => t.trim());
    const 值 = [...new Set(想.filter((t) => 选项[项.键].includes(t)))].slice(0, 项.多选 ? 10 : 1);
    // 单选给了字典外的值 = 整条丢；多选只丢外的那几个
    if (!值.length || (!项.多选 && 想.length && 值.length !== 想.length)) continue;
    const 现 = 现值[项.键];
    if (同值(值, 现)) continue;
    // 多选已有值：模型给的当「新增」，卡上默认值 = 旧列表 + 新增（不整个换掉旧列表）；只新增不删旧的，默认勾上，库里列表变了照样不写
    if (项.多选 && 现.length) {
      const 并 = [...new Set([...现, ...值])].slice(0, 10);
      if (同值(并, 现)) continue;
      出.push({ 键: 项.键, 名: 字典定义[项.种类].名, 多选: true, 值: 并, 现值: 现, 覆盖: true, 追加: true, 勾: true, 来源, 选项: 选项[项.键] });
      continue;
    }
    const 覆盖 = 现.length > 0;
    if (覆盖 && o.覆盖 !== true) continue;
    出.push({ 键: 项.键, 名: 字典定义[项.种类].名, 多选: 项.多选, 值, 现值: 现, 覆盖, 勾: !覆盖, 来源, 选项: 选项[项.键] });
  }
  return 出;
}

/**
 * 确认时按库里此刻的样子重算要写什么（卡是几分钟前出的，别人可能已经填了）：
 * 只勾上的才写；补空的只在库里仍为空时写；覆盖的只在库里仍是出卡时那个值时写；值不在字典启用项里的不写。
 * 返回要交给 改项目画像Action 的 patch 和没写的说明
 */
export function 画像落笔(条们: 画像条[], 现值: 现值表, 选项: 选项表): { patch: 画像改动; 写了: string[]; 没写: string[] } {
  const patch: Record<string, string | string[]> = {};
  const 写了: string[] = [];
  const 没写: string[] = [];
  for (const c of 条们) {
    if (!c.勾) continue;
    const 项 = 项目画像项.find((i) => i.键 === c.键);
    if (!项) continue;
    const 值 = (c.值 ?? []).map((t) => String(t).trim()).filter(Boolean);
    const 名 = c.名 || 字典定义[项.种类].名;
    if (!值.length || (!项.多选 && 值.length > 1)) { 没写.push(`${名}（没有值）`); continue; }
    if (值.some((t) => !选项[项.键].includes(t))) { 没写.push(`${名}（选项不在字典里，可能刚被停用）`); continue; }
    const 现 = 现值[项.键];
    if (!c.覆盖 && 现.length) { 没写.push(`${名}（已被填上）`); continue; }
    if (c.覆盖 && !同值(现, c.现值 ?? [])) { 没写.push(`${名}（已被改过）`); continue; }
    if (同值(值, 现)) continue;
    patch[项.键] = 项.多选 ? 值 : 值[0];
    写了.push(名);
  }
  return { patch: patch as 画像改动, 写了, 没写 };
}

function 提示词(沟通: string, 现值: 现值表, 选项: 选项表, 直填 = false): string {
  const 行 = 项目画像项.map((项) => `- ${项.键}（${字典定义[项.种类].名}，${项.多选 ? "多选" : "单选"}）现在：${现值[项.键].join("、") || "—"}；可选：${选项[项.键].join(" / ")}`).join("\n");
  return [
    "你在帮销售整理客户项目画像。下面是销售刚记的一条沟通和项目画像各项的现状。",
    "只做一件事：沟通里明确说到、能对上某一项的，给出该项的建议值。规则：",
    "1. 值只能从该项「可选」里原样挑，沟通没说到的项不要出，不要猜。",
    "2. 现在是「—」的项：沟通说到了就补。现在已有值的项：只有沟通里明确说了相反的情况才出，并把 覆盖 写 true；否则不要出。",
    "3. 每条必须带 来源：沟通里支撑这条的原话（一句，不超过 60 字）。",
    "4. 需求类型是多选，值可以是列表；其余单选，值是一个字符串。",
    ...(直填 ? ["5. 这次的值不经人确认直接写进项目，只给从原话里能直接看出来的：来源那一句单独拿出来就说的是这一项、这个值。要靠猜的不给：没说到的阶段和进度、没提到的金额和预算、按行业 / 客户类型 / 常理 / 语气推出来的、从另一件事推出来的（价格能接受不等于预算够，对方收到资料不等于有需求）。原话直接说了的照常给，不要漏。"] : []),
    '严格输出 JSON：{"建议":[{"键":"budgetLevel","值":"预算匹配","覆盖":false,"来源":"…"}]}；没有可补的就输出 {"建议":[]}。',
    "",
    "画像各项：",
    行,
    "",
    "沟通原文：",
    沟通.slice(0, 沟通原文上限),
  ].join("\n");
}

type 取结果 = { 卡: Extract<项目卡, { kind: "project_profile" }> | null };

/**
 * 沟通保存成功之后取建议。只给能改画像的人（项目负责人，同 改项目画像）；已忽略过这条沟通的不再出；
 * 任何一步出错 / 模型没开 / 没有可补的都回 { 卡: null }，不抛
 */
export async function 取画像建议(me: { id: string; name: string; role: string }, projectId: string, followUpId: string, 直填 = false): Promise<取结果> {
  const 无: 取结果 = { 卡: null };
  try {
    if (!企业版() || !projectId || !followUpId) return 无;
    // 付费项（T-0814）：授权不含不出卡。只看授权不看开关——管理员关了自动填入，建议卡照旧
    if (!授权允许(能力表.自动填入)) return 无;
    const 项目 = await prisma.project.findFirst({ where: { id: projectId }, select: { id: true, name: true, ownerId: true, pooledAt: true, customerId: true, customer: { select: { name: true } }, ...画像列 } });
    if (!项目 || 项目.pooledAt) return 无;
    // 只给负责人本人出卡（系统管理员在别人项目上不出）；确认时的权限仍是 改项目画像 那套，不动
    if (项目.ownerId !== me.id || !能管项目(me, { ownerId: 项目.ownerId, pooledAt: 项目.pooledAt }, await 权限组织())) return 无;
    const 沟通 = await prisma.followUp.findFirst({ where: { id: followUpId, projectNode: { projectId } }, select: { id: true, content: true } });
    if (!沟通 || !沟通.content.trim()) return 无;
    const 忽略过 = await prisma.auditLog.findFirst({ where: { entity: "FollowUp", entityId: followUpId, action: 忽略动作 }, select: { id: true } });
    if (忽略过) return 无;
    if (!(await llmEnabled())) return 无;
    const 现值 = 读现值(项目 as unknown as Record<string, unknown>);
    const 选项 = await 读选项表();
    const 回 = await 计量调用({ 入口: "ai-profile-suggest", 用户: me.id, 预估点数: () => 取预估点数("ai-profile-suggest") }, () => chatJSON(提示词(沟通.content, 现值, 选项, 直填), { timeoutMs: 等模型毫秒, 不重发: true }));
    const 条们 = 整理建议(回, 现值, 选项);
    await recordAiUse(me, "profile", `AI 按沟通出补画像建议：${条们.length} 条`, 项目.customerId); // 摘要不记沟通原文、客户名
    if (!条们.length) return 无;
    return {
      卡: {
        id: `project_profile-${followUpId}`, kind: "project_profile", customerId: 项目.customerId, customerName: 项目.customer?.name ?? "",
        reason: "按你刚记的这条沟通补画像", targetId: 项目.id, targetName: 项目.name, projectId: 项目.id, followUpId, 条们,
      },
    };
  } catch (e) {
    console.warn("[画像建议] 取建议失败（已忽略，不影响保存）：", (e as { status?: number } | null)?.status ?? "", (e as Error | null)?.name ?? "未知错误");
    return 无;
  }
}

/** 先判能不能管这个项目、再读画像现值（不是负责人的人拿不到「已被填上」这类说明） */
export async function 读落笔底子(me: { id: string; name: string; role: string }, projectId: string): Promise<{ 现值: 现值表; 选项: 选项表 } | { 错: string }> {
  const 头 = await prisma.project.findFirst({ where: { id: projectId }, select: { ownerId: true, pooledAt: true } });
  if (!头) return { 错: "这个项目已经不在了，或者你看不到它" };
  if (!能管项目(me, 头, await 权限组织())) return { 错: 头.pooledAt ? "这个项目在公海里，先领取再改" : 只看换话(await 权限组织(), me.id, "只有项目负责人能改") };
  const 行 = await prisma.project.findFirst({ where: { id: projectId }, select: 画像列 });
  if (!行) return { 错: "这个项目已经不在了，或者你看不到它" };
  return { 现值: 读现值(行 as unknown as Record<string, unknown>), 选项: await 读选项表() };
}
