/**
 * 项目一键 AI 复盘卡（排期 4.5，P2-L1l）：只读后端接口，界面归 L4。
 *
 * 流程：查权限（复用 能看项目 + 露客户，不自己写）→ 读项目现状、节点变更、沟通、卡点 → 脱敏 → 模型 → 校验成结构化卡。
 * 不写任何业务表（只读）；计量走 计量回执(计量调用(...))，入口名 ai-review-card，非计量模式（c2 现状）原样放行、不碰账本。
 *
 * 隐私：联系方式值（手机号、邮箱、微信号等）一律不进提示词——
 *   1. 客户名下 ContactMethod / Contact / Customer 里存着的值，按原值整串替换；
 *   2. 沟通正文里再按形状兜一道（手机号、邮箱、「微信：xxx」）。
 *   提示词里不放客户联系人姓名，只放项目名、阶段、节点、沟通正文。
 */
import { prisma } from "@/lib/prisma";
import { chatJSON } from "@/lib/llm";
import { 计量回执, 计量调用, 取预估点数 } from "@/lib/enterprise/credit-meter";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 权限组织 } from "@/lib/enterprise/org";
import { 露客户, 看得到的客户 } from "@/lib/project/db";

export type 复盘卡 = { 结论: string; 关键节点: string[]; 卡点: string[]; 下次可以怎么做: string[]; 依据记录ids: string[] };
export type 复盘结果 = { ok: true; 卡: 复盘卡 } | { ok: false; error: string };

export const 沟通取条数 = 40;
export const 单条正文上限 = 300;
export const 等模型毫秒 = 60_000;
const 单项字数上限 = 200;
const 每组条数上限 = 8;

/* ---------------- 脱敏 ---------------- */

/** 长度不到 4 的值（「无」「1」）整串替换会误伤正文，不拿来替换；靠形状兜底 */
function 转义(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 把正文里的联系方式值抹掉：已知值（库里存的）整串替换；再按形状兜底（邮箱、带 + / 空格 / 横线的号码、微信 / QQ / 旺旺后面跟的号）。
 * 只做出口前的一道闸，不改库里的值
 */
export function 脱敏(文: string, 已知值: readonly string[] = []): string {
  let s = String(文 ?? "");
  for (const v of [...new Set(已知值.map((x) => (x ?? "").trim()).filter((x) => x.length >= 4))].sort((a, b) => b.length - a.length)) {
    s = s.replace(new RegExp(转义(v), "gi"), "【联系方式】");
  }
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "【邮箱】");
  s = s.replace(/(微信号?|wechat|vx|v信|weixin|QQ|旺旺|whatsapp|skype|telegram)\s*[:：=]?\s*[A-Za-z0-9_\-.]{4,}/gi, "$1【联系方式】");
  // 7 位以上连续数字（允许中间夹空格、横线、括号、点），含 +区号
  s = s.replace(/\+?\d[\d\s\-().]{5,}\d/g, (m) => (m.replace(/\D/g, "").length >= 7 ? "【号码】" : m));
  return s;
}

/* ---------------- 取数 ---------------- */

type 记录 = { 号: string; id: string; 行: string };

export type 复盘材料 = {
  项目: { 名: string; 阶段: string; 节点: string; 结局: string | null; 金额: number; 下一步: string | null; 立项: string };
  记录们: 记录[];
};

const 日 = (d: Date) => d.toISOString().slice(0, 10);
const 截 = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export async function 读复盘材料(projectId: string, 已知值: string[], p: { name: string; phase: string; node: string; result: string | null; amount: number; nextStepText: string | null; createdAt: Date }): Promise<复盘材料> {
  const 洗 = (s: string) => 脱敏(s, 已知值);
  const [logs, 沟通们, 卡点们] = await Promise.all([
    prisma.projectNodeLog.findMany({ where: { projectId }, orderBy: { at: "asc" }, take: 60, select: { id: true, at: true, kind: true, fromNode: true, toNode: true, toResult: true, reason: true, fromOwnerId: true, toOwnerId: true } }),
    prisma.followUp.findMany({ where: { projectNode: { projectId }, deletedAt: null }, orderBy: { occurredAt: "desc" }, take: 沟通取条数, select: { id: true, occurredAt: true, type: true, method: true, content: true, projectNode: { select: { node: true } } } }),
    prisma.entBlocker.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true, type: true, impact: true, description: true, status: true, solution: true, result: true } }),
  ]);
  const 记录们: 记录[] = [];
  const n = { N: 0, F: 0, B: 0 };
  for (const l of logs) {
    const 号 = `N${++n.N}`;
    const 动 = l.kind === "transfer" ? "负责人换手" : l.kind === "pool-release" ? "放回公海" : l.kind === "pool-claim" ? "公海领取" : `${l.fromNode ?? "—"}→${l.toNode}${l.toResult ? `（${l.toResult}）` : ""}`;
    记录们.push({ 号, id: l.id, 行: `${日(l.at)} 节点变更 ${动}${l.reason ? `；原因：${洗(截(l.reason, 单条正文上限))}` : ""}` });
  }
  for (const f of [...沟通们].reverse()) {
    const 号 = `F${++n.F}`;
    记录们.push({ 号, id: f.id, 行: `${日(f.occurredAt)} 沟通（${f.method ?? f.type}，当时在「${f.projectNode?.node ?? "—"}」）${洗(截(f.content.replace(/\s+/g, " "), 单条正文上限))}` });
  }
  for (const b of 卡点们) {
    const 号 = `B${++n.B}`;
    记录们.push({ 号, id: b.id, 行: `卡点 ${b.type}/${b.impact}/${b.status}：${洗(截(b.description, 单条正文上限))}${b.solution ? `；解决办法：${洗(截(b.solution, 单条正文上限))}` : ""}` });
  }
  return { 项目: { 名: 洗(p.name), 阶段: p.phase, 节点: p.node, 结局: p.result, 金额: p.amount, 下一步: p.nextStepText ? 洗(p.nextStepText) : null, 立项: 日(p.createdAt) }, 记录们 };
}

/* ---------------- 提示词 ---------------- */

export function 提示词(m: 复盘材料): string {
  const p = m.项目;
  return [
    "你是 CRM 里的销售复盘助手。下面是一个项目从立项到现在的全部记录，请写一张复盘卡，帮销售看清这一单怎么走到这里、卡在哪、下次怎么做得更好。",
    "只依据下面的记录，禁止编造；记录里没有的事不要写。联系方式已被抹掉，不要猜、不要补。",
    `项目：${p.名}（立项 ${p.立项}）；现在在 ${p.阶段} / ${p.节点}${p.结局 ? `，结局：${p.结局}` : "，进行中"}；金额 ${p.金额}${p.下一步 ? `；下一步：${p.下一步}` : ""}`,
    "记录（编号 | 内容），编号 N=节点变更、F=沟通、B=卡点：",
    ...(m.记录们.length ? m.记录们.map((r) => `${r.号} | ${r.行}`) : ["（没有记录）"]),
    "",
    "输出严格 JSON，不要多余文字：",
    '{"结论":"一两句话讲清这一单的走势和现状","关键节点":["推进或转折的关键事件，带日期，最多 6 条"],"卡点":["卡住进展的原因，最多 5 条，没有就 []"],"下次可以怎么做":["可执行的下次做法，最多 5 条"],"依据记录ids":["上面用到的记录编号，如 F3、N2、B1"]}',
  ].join("\n");
}

/* ---------------- 校验 ---------------- */

const 清洗行 = (v: unknown): string | null => (typeof v === "string" && v.trim() ? 截(v.trim(), 单项字数上限) : null);

/** 模型回包 → 结构化复盘卡；结构不对返回 null。编号换回真实记录 id，不在材料里的编号丢掉；输出再过一遍脱敏 */
export function 整理复盘卡(原始: unknown, 记录们: readonly 记录[], 已知值: readonly string[] = []): 复盘卡 | null {
  if (!原始 || typeof 原始 !== "object" || Array.isArray(原始)) return null;
  const o = 原始 as Record<string, unknown>;
  const 结论 = 清洗行(o.结论);
  if (!结论) return null;
  const 组 = (v: unknown): string[] | null => {
    if (!Array.isArray(v)) return null;
    return v.map(清洗行).filter((x): x is string => !!x).slice(0, 每组条数上限);
  };
  const 关键节点 = 组(o.关键节点); const 卡点 = 组(o.卡点); const 做法 = 组(o.下次可以怎么做);
  if (!关键节点 || !卡点 || !做法) return null;
  if (!Array.isArray(o.依据记录ids)) return null;
  const 号表 = new Map(记录们.flatMap((r) => [[r.号, r.id], [r.id, r.id]] as const));
  const ids = [...new Set(o.依据记录ids.map((x) => (typeof x === "string" ? 号表.get(x.trim()) : undefined)).filter((x): x is string => !!x))];
  const 洗 = (s: string) => 脱敏(s, 已知值);
  return { 结论: 洗(结论), 关键节点: 关键节点.map(洗), 卡点: 卡点.map(洗), 下次可以怎么做: 做法.map(洗), 依据记录ids: ids };
}

/* ---------------- 入口 ---------------- */

async function 生成(projectId: string, userId: string): Promise<复盘结果> {
  const 我 = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, active: true } });
  const 项目 = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: { id: true, name: true, node: true, amount: true, nextStepText: true, createdAt: true, customerId: true, ...权限项目选 },
  });
  const 无权 = { ok: false as const, error: "这个项目已经不在了，或者你没有查看权限" };
  if (!我 || !我.active || !项目) return 无权;
  if (!能看项目(我, 带已加入(项目), await 权限组织())) return 无权;
  // 公海里别人的客户：项目看得到、客户内容不给（同项目详情），复盘卡读的是沟通正文，一并不给
  if (!露客户(我, 项目, await 看得到的客户([项目.customerId]))) return { ok: false, error: "这个项目的客户内容你暂时看不到（公海里的项目先领取再复盘）" };

  const 联系方式 = await prisma.contactMethod.findMany({ where: { customerId: 项目.customerId }, select: { value: true, numberKey: true } });
  const 客户 = await prisma.customer.findUnique({ where: { id: 项目.customerId }, select: { phone: true, contacts: { select: { phone: true, email: true, wechat: true } } } });
  const 已知值 = [
    ...联系方式.flatMap((c) => [c.value, c.numberKey]),
    客户?.phone ?? "",
    ...(客户?.contacts ?? []).flatMap((c) => [c.phone ?? "", c.email ?? "", c.wechat ?? ""]),
  ].filter(Boolean);

  const 材料 = await 读复盘材料(项目.id, 已知值, 项目);
  if (!材料.记录们.length) return { ok: false, error: "这个项目还没有节点变更、沟通或卡点记录，没有可复盘的内容" };
  let 回: unknown;
  try {
    回 = await chatJSON(提示词(材料), { timeoutMs: 等模型毫秒, 不重发: true, feature: "other" });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "AI 复盘失败，请稍后重试" };
  }
  const 卡 = 整理复盘卡(回, 材料.记录们, 已知值);
  if (!卡) return { ok: false, error: "AI 这次没有给出可用的复盘，请稍后重试" };
  return { ok: true, 卡 };
}

/** 一键复盘：只读；调用人对项目没有查看权就拒绝。计量模式扣点，非计量模式（c2 现状）不碰账本 */
export async function 生成项目复盘卡(projectId: string, userId: string): Promise<复盘结果> {
  if (!projectId || !userId) return { ok: false, error: "缺少项目或用户" };
  return 计量回执(计量调用({ 入口: "ai-review-card", 用户: userId, 预估点数: () => 取预估点数("ai-review-card") }, () => 生成(String(projectId), String(userId))));
}
