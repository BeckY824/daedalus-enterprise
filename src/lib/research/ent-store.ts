/**
 * 企业版客户背调存哪、谁能发起（2026-11-12）。
 *
 * 存：EntCustomerResearch 一次一行（state = 整份背调状态 JSON、report = 同一份状态出的纯文本、发起人、用量摘要）。
 * 不再存成「背调｜」跟进（那会混进沟通记录），也不写客户任何资料字段。客户详情左栏取最新一行当「上次背调」。
 *
 * 谁能发起（客户页）：能编辑这位客户的人——同 改客户 那条（permissions.ts 能改客户：负责人本人且角色能按负责人编辑、系统管理员；
 * 公海里的先领），再加上限定层的只读（同事的客户 / 虚线下属 / 市场相关只读）、只读管理员、没设业务角色的都不行；切换视图时一律不行。
 * 页面上摆不摆「开始背调」（customers/[id]/page.tsx）和服务端发起、存（stream.ts、actions.ts）都走这里，一处判定
 */
import { prisma, defaultClient } from "../prisma";
import { 同事的客户, 只读话 } from "../team-scope";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能改客户, 没设业务角色, 只读角色, 只读角色话 } from "@/lib/biz-core/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 正在切换视图 } from "@/lib/biz-core/view-as";
import { 视图外部话 } from "@/lib/biz-core/view-as-words";
import { 认背调状态, type 背调状态 } from "./state";
import { 报告文本 } from "./report";
import { 号码脱敏器 } from "@/lib/biz-core/phone-mask";
import { 全文号码换尾号, 换号码, 收号码, 全角数字 } from "./full-text-mask";
import { 核验项表, type 核验项, type 真实性 } from "./verify/types";
import { 定总灯 } from "./verify/rules";
import { 冷却收起的沟通, 冷却内容不显示 } from "@/lib/biz-core/cooldown-talk-hide";
import type { 谁 } from "@/lib/biz-core/permissions";

type 我 = { id: string; name: string };

export const 背调权限话 = {
  不在: "这位客户已经不在了（或你看不到），刷新看看",
  没角色: "你还没有业务角色，不能发起背调，请找总管理设置",
  公海: "公海里的客户先领取或分配，再背调",
  不能改: "只有能编辑这位客户的人（负责人或系统管理员）能发起背调；已有的背调可以看",
} as const;

/** 纯判定（页面摆按钮用）：组织里这个人能不能对这位客户发起背调 */
export function 能发起客户背调(me: 我, c: { salesOwnerId: string | null; 在公海: boolean }, org: 组织 | null): boolean {
  return !!org && !没设业务角色(org, me.id) && !只读角色(me, org) && 能改客户(me, c, org);
}

/**
 * 首页「帮我背调 X」（不挂客户）谁能发起：口径同客户详情——权限只认业务角色，没设业务角色的、只读角色都不行（11-01 / 只读不能发起）。
 * 入口摆不摆（layout）、服务端发起（stream.ts）都走这里；切换视图由 /api/ai/stream 路由整体拦着
 */
export function 能首页背调(me: 我, org: 组织 | null): boolean {
  return !!org && !没设业务角色(org, me.id) && !只读角色(me, org);
}

/** 服务端：首页发起背调挡一下。能 = null */
export async function 首页背调挡(me: 我): Promise<string | null> {
  const org = await 权限组织();
  if (!org || 没设业务角色(org, me.id)) return 背调权限话.没角色;
  if (只读角色(me, org)) return 只读角色话;
  return null;
}

/** 服务端：这个人现在能不能对这位客户发起背调 / 存背调。能 = null，不能 = 给人看的那句 */
export async function 客户背调挡(me: 我, customerId: string): Promise<string | null> {
  if (await 正在切换视图()) return 视图外部话;
  // prisma 按当前用户限定：看不到的就是查不到
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } });
  if (!c) return 背调权限话.不在;
  if (await 同事的客户(defaultClient, customerId)) return await 只读话(defaultClient);
  const org = await 权限组织();
  if (!org || 没设业务角色(org, me.id)) return 背调权限话.没角色;
  if (只读角色(me, org)) return 只读角色话;
  if (c.pool) return 背调权限话.公海;
  return 能改客户(me, { salesOwnerId: c.salesOwnerId, 在公海: false }, org) ? null : 背调权限话.不能改;
}

/** 公司 = 这次按哪个公司名查的（客户页弹窗里人确认的，可能和客户资料上的不一样，卡和报告上据此写「按『X』背调」） */
export type 用量摘要 = { searches: number; pages: number; 通道?: string; 不完整?: boolean; 公司?: string };

/** 存一次背调（跑完自动存、首页「存进客户」）。只收认得出的状态，报告正文按状态重新生成 */
export async function 存企业背调(me: 我, customerId: string, 状态原: 背调状态, 通道?: string, 公司?: string): Promise<{ id: string }> {
  // 首页「名字 + 电话找公司」：state 里的完整号码、依据里抄进来的号码落库前统一换尾号（state、report、简版都从这份出）
  const 状态 = 全文号码换尾号(人号换尾号(状态原), 已知号码(状态原));
  const 按 = (公司 ?? 状态.目标.name)?.trim();
  const 用量: 用量摘要 = { searches: 状态.usage.searches, pages: 状态.usage.pages, ...(通道 ? { 通道 } : {}), ...(状态.done?.不完整 ? { 不完整: true } : {}), ...(按 ? { 公司: 按.slice(0, 120) } : {}) };
  const row = await defaultClient.entCustomerResearch.create({
    data: { customerId, state: JSON.stringify(状态), report: 全文号码换尾号(报告文本(状态)), createdById: me.id, createdByName: me.name, usage: JSON.stringify(用量) },
    select: { id: true },
  });
  return row;
}

export type 企业上次背调 = { id: string; at: string; 谁: string; 状态: 背调状态; 用量: 用量摘要 };

/** 收起正文的那一次：只剩哪天、谁发起，状态、公司名、用量都不带 */
export type 收起的背调 = { id: string; at: string; 谁: string; 收起: string };

/**
 * 这位客户最新一次背调。看不到这位客户的查不到（先按限定过的 prisma 认一遍客户）。
 * 看的人 90 天回避期内、放回那一刻以前自己发起的收正文（T-0841），和沟通同一处判定（冷却收起的沟通）：接手人新跑的、自己放回以后跑的照给
 */
export async function 最近企业背调(看的人: 谁 | undefined, customerId: string): Promise<企业上次背调 | 收起的背调 | null> {
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!c) return null;
  const r = await defaultClient.entCustomerResearch.findFirst({ where: { customerId }, orderBy: { createdAt: "desc" } });
  if (!r) return null;
  if ((await 冷却收起的沟通(看的人, [{ id: r.id, ownerId: r.createdById, customerId, 写于: r.createdAt }])).size) return { id: r.id, at: r.createdAt.toISOString(), 谁: r.createdByName, 收起: 冷却内容不显示 };
  let 状态: 背调状态 | null = null;
  let 用量: 用量摘要 = { searches: 0, pages: 0 };
  try {
    状态 = 认背调状态(JSON.parse(r.state));
    用量 = { ...用量, ...(JSON.parse(r.usage) as Partial<用量摘要>) };
  } catch {
    /* 存坏了：当没有 */
  }
  if (!状态) return null;
  // 历史存档行（修复前存的）里可能还有完整号码：读出时按看的人的字段权限再过一遍号码脱敏器
  const 已知 = 已知号码(状态);
  if (状态.人) {
    const 脱 = await 号码脱敏器();
    const 人 = 状态.人;
    状态 = { ...状态, 人: { ...人, 号: { ...人.号, 号: 脱(人.号.号) }, ...(人.候选 ? { 候选: 人.候选.map((c) => ({ ...c, 依据: typeof c.依据 === "string" ? 换号码(c.依据, (m) => 脱(m)) : c.依据 })) } : {}) } };
  }
  // 全文再脱一遍（总结、联系人、事实句、英文开发信、各步结论、风险排查……）：兜修复前存的历史行；复制报告从这份数据出
  状态 = 全文号码换尾号(状态, 已知);
  return { id: r.id, at: r.createdAt.toISOString(), 谁: r.createdByName, 状态, 用量 };
}

export { 全文号码换尾号 };

// 按号码形状认（full-text-mask 的规则），不用「长得像一串数字」的宽规则：UTC +8 日期、年份区间、坐标、IBAN 里的数字不是号码
const 换尾号 = (t: string) => 换号码(t, (m) => `尾号 ${m.replace(/\D/g, "").slice(-4)}`);

/** 格内一串数字被空白连起来时（「55512345 55512346」），两侧都 ≥8 位数字就拆成各自的号码 */
function 拆号码段(m: string): string[] {
  const 段: string[] = [];
  let 当 = "";
  for (const 词 of m.split(/\s+/).filter(Boolean)) {
    if (当 && 当.replace(/\D/g, "").length >= 8 && 词.replace(/\D/g, "").length >= 8) {
      段.push(当);
      当 = 词;
    } else 当 = 当 ? `${当} ${词}` : 词;
  }
  if (当) 段.push(当);
  return 段;
}

/** 「公开联系方式」格里认电话串：前面是金额 / 数量词（资本、营收、USD…）或后面跟金额 / 数量单位（紧贴的元、万、亿，万元、USD、复数 units 且后不接数字…）的数字不收 */
function 格内号码串(值: string): string[] {
  const 出: string[] = [];
  for (const m of 值.matchAll(/\+?\d[\d\s().-]{5,}\d/g)) {
    const 前 = 值.slice(Math.max(0, (m.index ?? 0) - 12), m.index);
    const 后 = 值.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 8);
    if (/(?:资本|营收|营业额|销售额|金额|收入|利润|USD|EUR|RMB|CNY|US\$|[$€¥￥])\s*[:：]?\s*$/i.test(前) || /^(?:\s*(?:万元|亿元|万美元|亿美元|美元|欧元|人民币|%|pcs|USD|usd|EUR|eur|RMB|rmb|CNY|cny)|[元万亿]|\s+units(?!\s*\d))(?=$|[\s，。,;；、)）/])/.test(后)) continue;
    出.push(m[0]);
  }
  return 出;
}

/** 已知号码表：这次背调里从输入的号、候选依据、搜索 / 读页的标签和结果里认出的号码（纯数字），存档前全文不论上下文都换尾号 */
export function 已知号码(s: 背调状态): string[] {
  const 文: string[] = [];
  const 工具们 = [...Object.values(s.stages).flatMap((st) => st.tools), ...(s.人?.tools ?? [])];
  for (const t of 工具们) 文.push(t.label, t.result ?? "", ...(t.sources ?? []).map((x) => x.title));
  for (const c of s.人?.候选 ?? []) 文.push(c.依据, c.来源?.title ?? "");
  // 各格的值也进表：8 位连写号码只出现在「公开联系方式」格时，搜索 / 读页原文里没有也要遮；该格里的每串数字当电话上下文收
  for (const [k, v] of Object.entries(s.fields ?? {})) if (typeof v?.value === "string" && v.value) 文.push(v.value, ...(k === "contact" ? 格内号码串(全角数字(v.value)).flatMap(拆号码段).map((m) => `电话 ${m}`) : []));
  for (const x of [...(s.人?.出现?.号码 ?? []), ...(s.人?.出现?.名字 ?? [])]) 文.push(x.title);
  return 收号码(文, s.人 ? [s.人.号.号, s.人.号.本国, s.人.号.本体] : []);
}

/** 状态.人（首页找公司那条）里的完整号码换尾号：号.号、候选依据。没有 人 的原样返回 */
export function 人号换尾号(s: 背调状态): 背调状态 {
  if (!s.人) return s;
  const 人 = s.人;
  return {
    ...s,
    人: {
      ...人,
      号: { ...人.号, 号: /\d{4}/.test(人.号.号) ? `尾号 ${人.号.号.replace(/\D/g, "").slice(-4)}` : 换尾号(人.号.号) }, // 输入的号整个换，不靠形状规则
      ...(人.候选 ? { 候选: 人.候选.map((c) => ({ ...c, 依据: typeof c.依据 === "string" ? 换尾号(c.依据) : c.依据 })) } : {}),
    },
  };
}

const 灯们 = ["green", "yellow", "red", "gray"];
const 态们 = ["已核", "没查到", "查不了", "没提供", "不适用"];

/**
 * 首页「存进客户」收的是浏览器交上来的整份状态：真实性那一块（卡上写着「程序直查」）不能信它的灯和字。
 * 服务端只认形状对的项（键、灯、态在表里），事实里长得像电话的整串换成尾号，链接只留 http(s)，
 * 总灯和总字按这些项重新算（rules.ts 定总灯），不收浏览器交的；模型总结只留一段短文本。
 * 事实本身对不回接口（首页那次是在浏览器里跑的），这里只能保证形状、总灯和不带完整号码
 */
export function 校真实性(v: 真实性 | undefined): 真实性 | undefined {
  if (!v) return undefined;
  const 项: 核验项[] = [];
  for (const x of v.项) {
    if (!x || typeof x !== "object" || typeof x.事实 !== "string") continue;
    if (!核验项表.some((k) => k.key === x.key) || !灯们.includes(x.灯) || !态们.includes(x.态)) continue;
    if (项.some((y) => y.key === x.key)) continue;
    // 只有电话 / 询盘人两项的事实会带号码；工商号、税号、日期、邮编等别的项原样留
    const 事实 = (x.key === "phone" || x.key === "person" ? 换尾号(x.事实) : x.事实).slice(0, 600);
    项.push({
      key: x.key,
      灯: x.灯,
      态: x.态,
      事实,
      ...(Array.isArray(x.链接) ? { 链接: x.链接.filter((l) => l && typeof l.title === "string" && typeof l.url === "string" && /^https?:\/\//i.test(l.url)).slice(0, 5).map((l) => ({ title: l.title.slice(0, 120), url: l.url.slice(0, 500) })) } : {}),
      ...(typeof x.硬红 === "string" && x.硬红 ? { 硬红: x.硬红.slice(0, 200) } : {}),
      ...(x.新域名 === true ? { 新域名: true } : {}),
    });
  }
  if (!项.length) return undefined;
  return {
    项,
    ...定总灯(项),
    ...(typeof v.总结 === "string" && v.总结 ? { 总结: v.总结.slice(0, 400) } : {}),
    ...(typeof v.名单更新于 === "string" ? { 名单更新于: v.名单更新于.slice(0, 40) } : {}),
  };
}
