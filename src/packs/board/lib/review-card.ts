/**
 * 项目一键 AI 复盘卡（排期 4.5，P2-L1l / P2-L1l-r1）：只读后端接口，界面归 L4。
 *
 * 流程：查开通授权门 → 查权限（复用 项目页去向 + 原负责人回避 + 露客户，与项目详情页同口径）→ 读项目现状、节点变更、FollowUpProject 沟通、卡点 → 脱敏 → 模型 → 校验成结构化卡。
 * 不写任何业务表（只读）；计量走 计量回执(计量调用(...))，入口名 ai-review-card，非计量模式原样放行、不碰账本。
 *
 * 隐私：联系方式值（手机号、座机、邮箱、微信号等）一律不进提示词——
 *   1. 主客户及 ProjectCustomer / ProjectContact 关联客户与联系人名下的 ContactMethod / Contact / Customer / CustomerExtra 值，按原值整串替换；
 *   2. 沟通正文里先做 NFKC 规整（保留中文散文标点），跳过日期与金额后按手机号、座机、国际号、邮箱、社交号形状兜底。
 *   提示词里不放客户联系人姓名，只放项目名、阶段、节点、沟通正文。
 */
import { X读进程, 沟通让出, 进程是资料 } from "@/lib/agent/process-notes";
import type { SessionUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import { 读沟通原文, 读联系人号码, 读客户, 读项目, 读人员 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 新功能开着 } from "@/lib/capability";
import { beijingDay } from "@/lib/business-clock";
import { chatJSON, llmEnabled } from "@/lib/llm";
import { recordAiUse } from "@/lib/ai-usage";
import { 计量回执, 计量调用, 取预估点数 } from "@/lib/enterprise/credit-meter";
import { 带已加入, 权限项目选 } from "@/lib/biz-core/permissions";
import { 权限组织 } from "@/lib/biz-core/org";
import { 项目金额遮 } from "@/lib/project/amount-mask";
import { 隔级才看得到 } from "@/lib/enterprise/cross-level-view";
import { 创建人只读看带豁免, 露沟通判, 回避豁免, 项目回避人含老数据 } from "@/lib/biz-core/pool-owner";
import { 原负责人回避 } from "@/lib/project-core/pool-owner";
import { 创建人算市场成员 } from "@/lib/biz-core/creator-market";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 露客户 } from "@/lib/project-core/db";
import { 项目页去向 } from "@/app/(app)/projects/[id]/load";
import { 计入别币, 订单展示金额含来源, 订单金额列of, type 带别币金额 } from "@/lib/project/order-amount";
import { 换合同合计 } from "@/lib/project/contracts-db";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 节点理由显示 } from "@/lib/project-core/lead-verify-words";
import { 资料不够话, AI没配置话 } from "@/lib/ai-card-entry";
import { 过花钱闸 } from "@/lib/enterprise/ai-card-gate";
import { 别线公海只读, 别线公海项目只给名 } from "@/lib/enterprise/pool-line-view";
import { AI可读沟通 } from "@/lib/enterprise/pool-line-ai";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 抹金额 } from "@/lib/ai-card-money";

const prisma = 包库("看板");

export type 复盘卡 = { 结论: string; 关键节点: string[]; 卡点: string[]; 下次可以怎么做: string[]; 依据记录ids: string[] };
export type 复盘结果 = { ok: true; 卡: 复盘卡 } | { ok: false; error: string };

export const 沟通取条数 = 40;
export const 单条正文上限 = 300;
export const 等模型毫秒 = 60_000;
const 单项字数上限 = 200;
const 每组条数上限 = 8;

/** 新功能开着('review-card')：企业版 + 授权含 review-card（或 * / 试验田）+ 运行时开关显式写 true；没设 = 关（二阶段新功能默认关，部署即暗上） */
export function 复盘卡已开通(): boolean {
  return 新功能开着("review-card");
}

/* ---------------- 脱敏 ---------------- */

/** 长度不到 4 的值（「无」「1」）整串替换会误伤正文，不拿来替换；靠形状兜底 */
function 转义(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** NFKC 规整全角数字、字母、连接符等，但保留中文散文标点，避免把复盘正文里的中文逗号/括号/省略号改成半角 */
const 保留中文标点 = new Set(["，", "；", "：", "！", "？", "（", "）", "…", "～"]);
function 规整文本(s: string): string {
  return Array.from(s, (ch) => (保留中文标点.has(ch) ? ch : ch.normalize("NFKC"))).join("");
}

const 号码分隔 = "[\\s\\-—–_/·.]";
// 日期：YYYY-MM-DD、YYYY/MM/DD、YYYY.MM.DD（可带时间 HH:mm[:ss]）以及 YYYY年M月D日
const 日期源 = "(?<!\\d)(?:19|20)\\d{2}(?:[-/.](?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\\d|3[01])(?:\\s+\\d{1,2}:\\d{2}(?::\\d{2})?)?|年(?:0?[1-9]|1[0-2])月(?:0?[1-9]|[12]\\d|3[01])[日号]?)(?!\\d)";
// 时刻：HH:mm[:ss]。座机分机段要先排除它，所以定义在座机源之前。
const 时刻源 = "(?<!\\d)(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?(?!\\d)";
// 金额：带千分位逗号（如 1,500,000）或单小数点金额（如 1500000.00 / 138123456.78；多点分隔如 138.1234.5678 不算金额）
const 金额源 = "(?<![\\d.,])(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+\\.\\d{1,4})(?![\\d.,])";
// 手机号：可选 +86 / 86 / 0086 / (+86) 前缀 + 1[3-9] 开头 11 位（允许空格、横杠、全角横线/破折号、下划线、斜杠、点分隔）
const 手机源 = `(?<!\\d)(?:(?:[(（]\\+?86[)）]|(?:\\+|00)?86)${号码分隔}?)?1[3-9]\\d(?:${号码分隔}?\\d){8}(?!\\d)`;
// 座机与 400/800：带括号区号 (021) 6123 4567 /（021）61234567、0 开头区号+7~8位（可带分机）、400/800 带分隔号。
// 分机段先排除日期和时刻，避免把后面的年份或小时吃进分机。
const 分机段 = `(?:${号码分隔}(?!${日期源})(?!${时刻源})\\d{1,5})?`;
const 座机源 = `(?:(?<!\\d)[(（]0[1-9]\\d{1,2}[)）]${号码分隔}?\\d{3,4}${号码分隔}?\\d{4}${分机段}|(?<!\\d)0[1-9]\\d{1,2}${号码分隔}?\\d{3,4}${号码分隔}?\\d{4}${分机段}|(?<!\\d)[48]00${号码分隔}\\d{3}${号码分隔}\\d{4})(?!\\d)`;
// 国际号码：+国际区号 开头，带括号区号或总位数 ≥10（避免误伤 +1500000 这类增减金额）
const 国际源 = `(?<![\\w+])\\+\\d{1,3}(?:${号码分隔}?[(（]\\d{1,4}[)）](?:${号码分隔}?\\d){6,12}|(?:${号码分隔}?\\d){9,14})(?!\\d)`;
// 00 开头的不带 + 国际号（0060123456789）：00 + 国家码 + 9~12 位
const 双零国际源 = `(?<![\\d\\w])00[1-9]\\d(?:${号码分隔}?\\d){8,11}(?!\\d)`;
const 号码或保留正则 = new RegExp(`(${日期源}|${金额源})|${手机源}|${座机源}|${国际源}|${双零国际源}`, "g");
// 电话字样后的本地号（7–8 位，中间最多一个横杠或空格）和不带 + 的国际号（连续，或横杠分隔且总长 10–14 位）。
// 点分本地号（四位.四位）不覆盖：和小数分不开，金额源会把单点小数原样留下。
// 号码开头先排除日期和时刻；前面可以先有一段日期或时刻。
// 紧跟着的下一段一并抹掉。分隔可以是斜杠、顿号、中英文逗号、分号、空格，或「或 / 或者 / 和」。
// 结尾只在半角逗号后恰好三位数字时当作千分位，不把逗号一律排除。
// 英文电话词认整词（含 telephone / cellphone，以及 No. / number / #），避免 hotel / Intel 里的 tel 被当成电话。后面跟金额单位的不算。
const 中文电话词 = "(?:联系电话|电话号码|电话|座机|固话|手机号?|热线|传真)";
const 英文电话词 = "(?<![a-z])(?:telephone|cellphone|tel|phone|mobile|whatsapp|fax)(?:\\s*(?:no\\.?|number|#))?\\.?(?![a-z])";
const 电话词 = `(?:${中文电话词}|${英文电话词})`;
const 横杠 = "[-—–]";
const 横杠国际 = `(?=\\d(?:${横杠}?\\d){9,13}(?!\\d))\\d{2,4}(?:${横杠}\\d{2,4}){2,5}`;
const 本地号 = `\\d{3,4}(?:${横杠}|\\s)?\\d{4}`;
const 单个上下文号码 = `(?!${日期源})(?!${时刻源})(?:\\d{10,14}|${横杠国际}|${本地号})(?!\\d)`;
const 后续号码 = `(?:(?:\\s*(?:[/、，,；;]|或者?|和)\\s*|\\s+)(?!${日期源})(?!${时刻源})(?:\\d{10,14}|${横杠国际}|${本地号})(?!\\d))`;
const 上下文号码正则 = new RegExp(
  `(${电话词}\\s*[:：=]?\\s*)((?:(?:${日期源}|${时刻源})\\s+)?)(${单个上下文号码}${后续号码}*)(?!\\d|,\\d{3}(?!\\d)|\\.\\d|\\s*(?:元|万|块|美元|美金|USD|RMB|CNY|¥|\\$|%))`,
  "gi",
);

/**
 * 把正文里的联系方式值抹掉：先 NFKC 规整，已知值（库里存的）整串替换；
 * 再按形状兜底（邮箱、微信 / QQ / 旺旺后面跟的号、手机号 / 座机 / 国际号；日期和纯金额原样保留）。
 * 只做出口前的一道闸，不改库里的值
 */
export function 脱敏(文: string, 已知值: readonly string[] = []): string {
  let s = 规整文本(String(文 ?? ""));
  for (const v of [...new Set(已知值.map((x) => 规整文本(x ?? "").trim()).filter((x) => x.length >= 4))].sort((a, b) => b.length - a.length)) {
    s = s.replace(new RegExp(转义(v), "gi"), "【联系方式】");
  }
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "【邮箱】");
  s = s.replace(/(微信号?|wechat|vx|v信|加\s*v|weixin|QQ|旺旺|whatsapp|skype|telegram)\s*[:：=]?\s*[A-Za-z0-9_\-.]{4,}/gi, "$1【联系方式】");
  s = s.replace(号码或保留正则, (m, 保留: string | undefined) => (保留 ? m : "【号码】"));
  s = s.replace(上下文号码正则, (_m, 前: string, 日期: string) => `${前}${日期}【号码】`);
  return s;
}

/* ---------------- 取数 ---------------- */

type 记录 = { 号: string; id: string; 行: string };

export type 复盘材料 = {
  项目: { 名: string; 阶段: string; 节点: string; 结局: string | null; 金额: number | null; 金额币种?: string; 金额来源?: string; 金额别币?: { 币种: string; 数: number }[]; 下一步: string | null; 立项: string };
  记录们: 记录[];
  /** 项目进程（T-0727）：内部记录，不是沟通，不编号、不能当依据引用 */
  进程们?: string[];
};

const 日 = (d: Date) => beijingDay(d);
const 截 = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** 主客户 + ProjectCustomer 关联客户 + 主联系人 + ProjectContact 关联联系人的全部号码/邮箱/微信值（仅用于脱敏替换） */
async function 取已知联系方式(projectId: string, customerId: string, contactId: string | null): Promise<string[]> {
  return 看全部(async () => {
    const [关联客户行, 关联联系人行] = await Promise.all([
      读客户("看板").projectCustomer.findMany({ where: { projectId }, select: { customerId: true } }),
      读联系人号码("看板").projectContact.findMany({ where: { projectId }, select: { contactId: true } }),
    ]);
    const 客户ids = [...new Set([customerId, ...关联客户行.map((r) => r.customerId)].filter(Boolean))];
    const 联系人ids = [...new Set([...(contactId ? [contactId] : []), ...关联联系人行.map((r) => r.contactId)].filter(Boolean))];
    const [客户方式, 客户们, 关联联系人们, 联系人方式] = await Promise.all([
      分段查(客户ids, (段) => 读联系人号码("看板").contactMethod.findMany({ where: { customerId: { in: 段 } }, select: { value: true, numberKey: true } })),
      分段查(客户ids, (段) => 读客户("看板").customer.findMany({ where: { id: { in: 段 } }, select: { phone: true, extra: { select: { whatsapp: true, wechat: true, email: true, alibabaId: true } }, contacts: { select: { phone: true, email: true, wechat: true } } } })),
      联系人ids.length ? 分段查(联系人ids, (段) => 读联系人号码("看板").contact.findMany({ where: { id: { in: 段 } }, select: { phone: true, email: true, wechat: true } })) : Promise.resolve([]),
      联系人ids.length ? 分段查(联系人ids, (段) => 读联系人号码("看板").contactMethod.findMany({ where: { contactId: { in: 段 } }, select: { value: true, numberKey: true } })) : Promise.resolve([]),
    ]);
    return [
      ...客户方式.flatMap((c) => [c.value, c.numberKey]),
      ...联系人方式.flatMap((c) => [c.value, c.numberKey]),
      ...客户们.flatMap((c) => [
        c.phone,
        c.extra?.whatsapp ?? "", c.extra?.wechat ?? "", c.extra?.email ?? "", c.extra?.alibabaId ?? "",
        ...c.contacts.flatMap((x) => [x.phone ?? "", x.email ?? "", x.wechat ?? ""]),
      ]),
      ...关联联系人们.flatMap((x) => [x.phone ?? "", x.email ?? "", x.wechat ?? ""]),
    ].filter(Boolean);
  });
}

/** 调用方须先通过项目详情权限与 露客户 校验；内部从 FollowUpProject 按项目索引取沟通（避免仅负责项目或跨客户沟通被客户级范围漏掉） */
/** 开着「财务管理」时，复盘材料里的金额 = 订单展示金额（结算 / 合同 / 预计），并标来源；关着不走这里（仍是项目的预计成交金额） */
function 展示金额项(p: { amount: number; phase: string; currency?: string } & Partial<带别币金额>): { 金额: number; 金额币种: string; 金额来源: string; 金额别币?: { 币种: string; 数: number }[] } {
  const 钱 = 订单展示金额含来源({ ...p, phase: p.phase, amount: p.amount, currency: p.currency ?? "" } as 带别币金额, true);
  const 别 = 计入别币({ ...p, currency: p.currency ?? "" } as 带别币金额, true);
  return { 金额: 钱.数, 金额币种: 钱.币种, 金额来源: 钱.来源, ...(别.length ? { 金额别币: 别 } : {}) };
}

export async function 读复盘材料(projectId: string, 已知值: string[], p: { name: string; phase: string; node: string; result: string | null; amount: number; 创建只读?: boolean; nextStepText: string | null; createdAt: Date } & Partial<带别币金额>, 看的人?: 谁): Promise<复盘材料> {
  // 金额被遮的人（创建人只读 / 公海里的、下级建别人负责的，市场管理、渠道运营）：沟通原文里的钱数先抹掉再送模型；没被遮的不变
  const 洗 = (s: string) => (p.创建只读 ? 抹金额(脱敏(s, 已知值)) : 脱敏(s, 已知值));
  const [最近日志, 全挂行, 最近卡点] = await 看全部(() => Promise.all([
    读项目("看板").projectNodeLog.findMany({ where: { projectId }, orderBy: { at: "desc" }, take: 60, select: { id: true, at: true, kind: true, fromNode: true, toNode: true, toResult: true, reason: true, fromOwnerId: true, toOwnerId: true } }),
    读沟通原文("看板").followUpProject.findMany({
      where: { projectId, followUp: { deletedAt: null } },
      orderBy: [{ followUp: { occurredAt: "desc" } }, { followUpId: "desc" }],
      take: 沟通取条数,
      select: { node: true, followUp: { select: { id: true, ownerId: true, customerId: true, occurredAt: true, type: true, method: true, content: true } } },
    }),
    读项目("看板").entBlocker.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, type: true, impact: true, description: true, status: true, solution: true, result: true } }),
  ]));
  // 沟通记在别线公海客户名下的老数据（T-0803）：别人写的不进材料，自己写的打码
  const 可读 = new Map((看的人 ? await AI可读沟通(看的人, 全挂行.map((x) => x.followUp), "") : 全挂行.map((x) => x.followUp)).map((f) => [f.id, f]));
  const 沟通挂行 = 全挂行.flatMap((x) => (可读.has(x.followUp.id) ? [{ ...x, followUp: 可读.get(x.followUp.id)! }] : []));
  const 进 = 看的人 ? await X读进程(看的人.id, [{ id: projectId, 名称: p.name }], { 洗 }) : null;
  // 长项目保留最近的：取最近 N 条再倒回时间顺序
  const logs = [...最近日志].reverse();
  const 卡点们 = [...最近卡点].reverse();
  const 记录们: 记录[] = [];
  const n = { N: 0, F: 0, B: 0 };
  for (const l of logs) {
    const 号 = `N${++n.N}`;
    const 动 = l.kind === "transfer" ? "负责人换手" : l.kind === "pool-release" ? "退回公海" : l.kind === "pool-claim" ? "公海领取" : `${l.fromNode ?? "—"}→${l.toNode}${l.toResult ? `（${l.toResult}）` : ""}`;
    记录们.push({ 号, id: l.id, 行: `${日(l.at)} 节点变更 ${动}${l.reason ? `；原因：${洗(截(节点理由显示(l.reason), 单条正文上限))}` : ""}` });
  }
  for (const 挂 of 沟通挂行.slice(0, 沟通让出(沟通取条数, 进).条数).reverse()) { // 和项目进程共用条数额度
    const f = 挂.followUp;
    const 号 = `F${++n.F}`;
    记录们.push({ 号, id: f.id, 行: `${日(f.occurredAt)} 沟通（${f.method ?? f.type}，当时在「${挂.node || "—"}」）${洗(截(f.content.replace(/\s+/g, " "), 单条正文上限))}` });
  }
  for (const b of 卡点们) {
    const 号 = `B${++n.B}`;
    记录们.push({ 号, id: b.id, 行: `卡点 ${b.type}/${b.impact}/${b.status}：${洗(截(b.description, 单条正文上限))}${b.solution ? `；解决办法：${洗(截(b.solution, 单条正文上限))}` : ""}` });
  }
  return { 项目: { 名: 洗(p.name), 阶段: p.phase, 节点: p.node, 结局: p.result, ...(结算开着() && !p.创建只读 ? 展示金额项(p) : { 金额: p.创建只读 ? null : p.amount }), 下一步: p.nextStepText ? 洗(p.nextStepText) : null, 立项: 日(p.createdAt) }, 记录们, ...(进 ? { 进程们: [...进.记录].reverse().map((x) => `${x.时间.slice(0, 10)} ${x.类型}（记录人 ${x.记录人}） ${x.内容.replace(/\s+/g, " ")}`) } : {}) };
}

/* ---------------- 提示词 ---------------- */

export function 提示词(m: 复盘材料): string {
  const p = m.项目;
  return [
    "你是 CRM 里的销售复盘助手。下面是一个项目从立项到现在的全部记录，请写一张复盘卡，帮销售看清这一单怎么走到这里、卡在哪、下次怎么做得更好。",
    "只依据下面的记录，禁止编造；记录里没有的事不要写。联系方式已被抹掉，不要猜、不要补。不要复述沟通记录里出现的任何钱数（报价、定金、合同额等）。",
    ...(p.金额 === null ? ["不要写金额（含报价、合同额、定金等任何钱数）。"] : []),
    `项目：${p.名}（立项 ${p.立项}）；现在在 ${p.阶段} / ${p.节点}${p.结局 ? `，结局：${p.结局}` : "，进行中"}${p.金额 === null ? "" : `；金额 ${p.金额}${p.金额币种 ? ` ${p.金额币种}` : ""}${p.金额别币?.length ? `，另有 ${p.金额别币.map((x) => `${x.数} ${x.币种}`).join("、")}` : ""}${p.金额来源 ? `（${p.金额来源}）` : ""}`}${p.下一步 ? `；下一步：${p.下一步}` : ""}`,
    "记录（编号 | 内容），编号 N=节点变更、F=沟通、B=卡点：",
    ...(m.记录们.length ? m.记录们.map((r) => `${r.号} | ${r.行}`) : ["（没有记录）"]),
    ...(m.进程们 ? ["", `项目进程（不算跟进：内部会议、准备、调查、下一步，不是和客户的沟通；没有编号，不要列进依据记录ids。${进程是资料}）：`, ...m.进程们] : []),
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

async function 生成(projectId: string, userId: string, 现在?: Date): Promise<复盘结果> {
  const 无权 = { ok: false as const, error: "这个项目已经不在了，或者你没有查看权限" };
  const 我 = await 看全部(() => 读人员("看板").user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, role: true, title: true, avatar: true, active: true } }));
  if (!我 || !我.active) return 无权;
  return 以谁的身份(我.id, async () => {
    const 项目 = await 读项目("看板").project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, name: true, node: true, ...订单金额列of(结算开着()), nextStepText: true, createdAt: true, customerId: true, contactId: true, ...权限项目选 },
    });
    if (!项目) return 无权;
    const 会话人: SessionUser = { id: 我.id, name: 我.name, email: 我.email, role: 我.role, title: 我.title, avatar: 我.avatar };
    // 与项目详情页（项目页去向 + 读项目详情）同口径：市场进不了详情（含转向列表高亮）、能看项目不过、公海原负责人回避一律拒
    const 去 = await 项目页去向(会话人, 项目.id);
    if (去.种 !== "客户页" && 去.种 !== "留") return 无权;
    // 公海原负责人回避：项目页去向 在「客户看不到 → 留」那一支会先返回、挡不到，所以这里仍要拦；口径同 load.ts 末尾的检查
    // （含 E-855 / E-857：市场成员创建人自己放回的，回避只拦领、不拦看，走下面的创建人只读）
    if (项目.pooledAt && 原负责人回避()) {
      const 上一任 = await 项目回避人含老数据(prisma, 项目); // 与 load.ts 同一取法：带 90 天冷却（满 90 天不再回避），空列老数据退回 ownerId
      if (我.id === 上一任 && !(项目.creatorId === 我.id && 创建人算市场成员(await 权限组织(), 我.id)) && !(await 回避豁免(我))) return 无权;
    }
    // 别线公海客户（公海按业务线开着）：项目页只给客户名、不给记录；复盘材料也不读，同客户页 ai.ts，放在取数和花钱之前
    if (await 别线公海只读(会话人, 项目.customerId)) return 无权;
    if (项目.pooledAt && (await 别线公海项目只给名(我.id, [项目.id])).size) return 无权; // 项目自己在别线公海：同样只给名（T-0803）
    // 创建人只读（E-846 / E-857）：与详情页 load.ts 同判法；为真时不给金额、客户内容也不开，沟通是否露与详情页同一个条件（露沟通判）
    const 企业 = true; // 复盘卡只在企业版开通（复盘卡已开通 = 新功能开着，要企业版），不另查企业版开关（守门基线只许调小）
    const 创建只读 = 企业 && (await 创建人只读看带豁免(prisma, 会话人, 带已加入(项目), await 权限组织()));
    // P-看-21：进不了项目详情的（项目分配给销售后的市场角色 = 创建人只读视图，P-看-06）不能用复盘卡；下面的金额置空只作兜底
    if (创建只读) return 无权;
    const 露 = !创建只读 && 露客户(我, 项目, await 看得到的客户([项目.customerId]));
    // 公海里别人的客户：项目看得到、客户内容不给（同项目详情）；沟通跟着项目走，露沟通判 与详情页同一个条件
    // E-1292 / E-1293：隔级（非直属下级）建的项目只看项目本身，沟通正文不给，复盘卡也不出（与详情页同一判定 cross-level-view.ts）
    const 隔级遮 = 隔级才看得到(我, 带已加入(项目), await 权限组织());
    if (隔级遮) return { ok: false, error: "这个项目的沟通记录你没有查看权限，不能复盘" };
    if (!露沟通判({ 露, 创建只读, 企业, 在公海: !!项目.pooledAt, 隔级遮 })) return { ok: false, error: "这个项目的客户内容你暂时看不到（公海里的项目先领取再复盘）" };

    const 已知值 = await 取已知联系方式(项目.id, 项目.customerId, 项目.contactId);
    // E-1266：金额遮（公海里的 / 下级建别人负责的，市场管理、渠道运营）：复盘材料里的金额同创建人只读一样不给
    const 金额遮 = 企业 && 项目金额遮(我, await 权限组织(), { ownerId: 项目.ownerId, creatorId: 项目.creatorId, pooledAt: 项目.pooledAt, 已加入: 带已加入(项目).已加入 });
    const 材料 = await 读复盘材料(项目.id, 已知值, { ...(await 换合同合计([项目]))[0], 创建只读: 创建只读 || 金额遮 }, 会话人);
    if (!材料.记录们.length) return { ok: false, error: 资料不够话.复盘 };
    // AI 没配置：在占次数之前拒（不扣每日次数、不留在途占位）；连不上网络 / 模型报错是配了之后的失败，请求已发出，照扣一次
    if (!(await llmEnabled())) return { ok: false, error: AI没配置话 };
    // 花钱的闸（1213A 改：权限、资料不够都判完之后、真正调模型之前；被拒 / 资料不够的不占次数、不留占位；调了模型报错算一次）
    const 闸 = await 过花钱闸(String(userId), "复盘", String(projectId), 现在);
    if (!闸.ok) return { ok: false, error: 闸.error };
    let 回: unknown;
    try {
      回 = await chatJSON(提示词(材料), { timeoutMs: 等模型毫秒, 不重发: true, feature: "other" });
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "AI 复盘失败，请稍后重试" };
    } finally {
      await 闸.放();
    }
    const 卡 = 整理复盘卡(回, 材料.记录们, 已知值);
    if (!卡) return { ok: false, error: "AI 这次没有给出可用的复盘，请稍后重试" };
    // 记一次 AI 用量（T-0765）：摘要不带项目名、客户名和正文；写日志失败 recordAudit 自己吞掉，不影响结果
    await recordAiUse(我, "reviewCard", "AI 复盘卡", projectId);
    return { ok: true, 卡 };
  });
}

/** 一键复盘：只读；先过企业版与授权开通门，再校验项目详情权限；计量模式扣点，非计量模式不碰账本 */
export async function 生成项目复盘卡(projectId: string, userId: string, 现在: Date = new Date()): Promise<复盘结果> {
  if (!复盘卡已开通()) return { ok: false, error: "项目复盘卡暂未开通" };
  if (!projectId || !userId) return { ok: false, error: "缺少项目或用户" };
  return 计量回执(计量调用({ 入口: "ai-review-card", 用户: userId, 预估点数: () => 取预估点数("ai-review-card") }, () => 生成(String(projectId), String(userId), 现在)));
}
