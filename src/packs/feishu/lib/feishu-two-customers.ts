// T-1462：一张图（或一份聊天）里说到两位客户时，选定哪位就只记哪位。纯文字那条路另在 挡两位客户。
import { 读客户 } from "@/lib/pack-read";
import type { Proposal } from "@/lib/agent/proposals";
import { 包库 } from "@/lib/pack-db";

const prisma = 包库("飞书");

export const 另一位话 = "这条里还提到另一位客户，那部分没有记，请把那部分单独再发一次";
const 没整理出话 = "（原内容里提到两位客户，这位的部分没整理出来，请补写）";

type 卡 = Proposal & { customerId?: string; customerName?: string; content?: string };
type 客 = { id: string; name: string };

const 记客户卡 = (卡们: Proposal[]) => (卡们 as 卡[]).filter((c) => c.kind === "add_followup" || c.kind === "add_plan");
const 名 = (s?: string) => (s ?? "").trim();
/** 去掉空格、大小写差别和末尾的公司后缀；全后缀的名字原样留着 */
const 归一 = (s?: string) => {
  let x = 名(s).replace(/\s+/g, "").toLowerCase();
  for (let y; (y = x.replace(/(股份有限公司|有限责任公司|有限公司|集团|公司)$/, "")) && y !== x; ) x = y;
  return x;
};
/** 明确是另一位：有客户编号、编号对不上、归一后的名字也不全等（一长一短、带地名、简称都算另一位）。没写客户的不算 */
const 是别人 = (c: 卡, 选: 客) => !!c.customerId && c.customerId !== 选.id && 归一(c.customerName) !== 归一(选.name);

export function 提到几位(卡们: Proposal[]): boolean {
  const 有 = 记客户卡(卡们).filter((c) => c.customerId);
  return 有.some((a) => 有.some((b) => 是别人(a, { id: b.customerId!, name: 名(b.customerName) })));
}

/** 存进草稿用：只有两位时才留原卡（之后换人还能按原卡重分） */
export const 分客 = (卡们: Proposal[], 分原?: Proposal[], 多客?: true): { 分客?: Proposal[]; 分过?: true; 多客?: true } => {
  const 原 = 分原 ?? 卡们;
  return 提到几位(原) ? { 分客: 记客户卡(原), ...(分原 ? { 分过: true as const } : {}) } : 多客 ? { 多客 } : {};
};

/** T-1540：处理出错重落草稿时，行上已存的两位记号带着走；这一次已经分好的（带）优先。令号、旧卡片态不带 */
export async function 带上两位(入站id: string, 草: string, 带?: object): Promise<string> {
  let 旧: Record<string, unknown> = {};
  try {
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
    const d = JSON.parse(行?.draftJson ?? "{}") as Record<string, unknown>;
    旧 = Object.fromEntries(["分客", "分过", "多客"].filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
  } catch {
    // 读不到就只用这一次的：不能因为这一步让草稿落不下去
  }
  return JSON.stringify({ ...JSON.parse(草), ...旧, ...带 });
}

function 读原卡(draftJson: string | null | undefined): 卡[] {
  try {
    const d = JSON.parse(draftJson ?? "{}") as { 分客?: unknown };
    return Array.isArray(d.分客) ? (d.分客 as 卡[]) : [];
  } catch {
    return [];
  }
}

/** T-1537：原文里认出两位及以上客户（分客 只在这时存；定的客户不在其中时只存 多客）。整段原文不能挂到其中一位名下 */
export const 原文有别人 = (draftJson: string | null | undefined): boolean => 读原卡(draftJson).length > 0 || 有记号(draftJson, "多客");
/** 原样带着整段话的文字文件（和 feishu-extract 当文字读的那几种一致） */
export const 是文字文件 = (名字: string): boolean => /\.(txt|log|csv|md|text)$/i.test(名字.trim());

function 有记号(draftJson: string | null | undefined, 键: "分过" | "多客"): boolean {
  try {
    return (JSON.parse(draftJson ?? "{}") as Record<string, unknown>)[键] === true;
  } catch {
    return false;
  }
}
const 分过 = (draftJson: string | null | undefined) => 有记号(draftJson, "分过");

/**
 * 补拟待办给模型的料。undefined = 没有另一位，照旧用整段原文；
 * 有另一位时只给选定那位那张沟通的内容，空串 = 拿不到，不拟。
 */
export async function 补拟料(draftJson: string | null | undefined, 客户id: string): Promise<string | undefined> {
  if (!读原卡(draftJson).length) return undefined;
  const 选 = await 读客户("飞书").customer.findUnique({ where: { id: 客户id }, select: { id: true, name: true } });
  if (!选) return "";
  if (!按选定分(draftJson, 选).另一位) return undefined;
  return 读原卡(draftJson).filter((c) => c.kind === "add_followup" && !是别人(c, 选)).map((c) => 名(c.content)).filter(Boolean).join("\n");
}

/** 按选定客户分。选的不是图里任何一位、或只说到一位：另一位=false，一切照旧 */
export function 按选定分(draftJson: string | null | undefined, 选: 客): { 另一位: boolean; 跟进: 卡 | null; 内容: string } {
  const 原 = 读原卡(draftJson);
  const 认得 = 原.some((c) => c.customerId && !是别人(c, 选));
  // 换成两位都不是的：卡上要点回到整段的，不停在上一位。系统定过客户、草稿卡已分开的，写的也是合回去的这份
  if (!认得 && 原.length) {
    const 话 = 原.filter((c) => c.kind === "add_followup").map((c) => 名(c.content)).filter(Boolean).join("\n");
    const 首 = 原.find((c) => c.kind === "add_followup");
    return { 另一位: false, 跟进: 首 && 话 && 分过(draftJson) ? ({ ...首, content: 话, customerId: 选.id, customerName: 选.name } as 卡) : null, 内容: 话 };
  }
  if (!认得 || !原.some((c) => 是别人(c, 选))) return { 另一位: false, 跟进: null, 内容: "" };
  const 本位 = 原.filter((c) => c.kind === "add_followup" && !是别人(c, 选));
  const 事 = 原.filter((c) => c.kind === "add_plan" && !是别人(c, 选)).map((c) => 名((c as { subject?: string }).subject)).filter(Boolean);
  const 内容 = 本位.map((c) => 名(c.content)).filter(Boolean).join("\n") || (事.length ? `聊到：${事.join("；")}${没整理出话}` : 没整理出话);
  const 底 = 本位[0] ?? ({ id: "feishu-two", kind: "add_followup", type: "WECHAT", title: "", occurredAt: "", reason: "飞书转来的内容" } as unknown as 卡);
  return { 另一位: true, 跟进: { ...底, content: 内容, customerId: 选.id, customerName: 选.name } as 卡, 内容 };
}

/** 同一家两份档案各有一张沟通：归位只留一张，所以先把话合到第一张 */
function 合同家(卡们: Proposal[]): Proposal[] {
  const 沟 = (卡们 as 卡[]).filter((c) => c.kind === "add_followup" && 名(c.content));
  if (new Set(沟.map((c) => c.customerId).filter(Boolean)).size < 2 || 提到几位(卡们)) return 卡们;
  const 合 = { ...沟[0], content: 沟.map((c) => 名(c.content)).join("\n") } as 卡;
  return [合, ...(卡们 as 卡[]).filter((c) => c.kind !== "add_followup")];
}

/**
 * 系统按昵称定了客户的：归位会把每张卡都改到定客户名下，所以归位之前先分。
 * 分得开时带回 分原（归位前的原卡，存进草稿，换人时按它重分）。
 * 定的客户不在提到的几位里：卡照旧归到 TA 名下，只带回 多客，让整段原文不挂（T-1537）。
 */
export function 归位分开<T extends { 卡们: Proposal[] }>(出原: T, 定: { id: string; 名: string }, 归位: (卡们: Proposal[]) => Proposal[]): T & { 分原?: Proposal[]; 多客?: true } {
  const 原 = 记客户卡(出原.卡们);
  const 选 = { id: 定.id, name: 定.名 };
  const 多 = 提到几位(原);
  const 分 = 多 ? 按选定分(JSON.stringify({ 分客: 原 }), 选) : null;
  if (!分?.另一位 || !分.跟进) return { ...出原, 卡们: 归位(合同家(出原.卡们)), ...(多 ? { 多客: true as const } : {}) };
  const 余 = (出原.卡们 as 卡[]).filter((c) => c.kind !== "add_followup" && !(c.kind === "add_plan" && 是别人(c, 选)));
  return { ...出原, 卡们: 归位([分.跟进, ...余]), 分原: 原 };
}

/** 卡片侧用：这条入站选了这位之后，待办卡去掉明确写着别人的 */
export async function 选定后(入站id: string, 客户id: string, 待办卡: Proposal[]): Promise<{ 另一位: boolean; 内容: string; 待办卡: Proposal[] }> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
  const 选 = await 读客户("飞书").customer.findUnique({ where: { id: 客户id }, select: { id: true, name: true } });
  const 分 = 选 ? 按选定分(行?.draftJson, 选) : null;
  const 原 = 读原卡(行?.draftJson);
  if (!选 || !原.length) return { 另一位: false, 内容: "", 待办卡 };
  // 态里的待办卡可能已按上一位滤过：从原卡重新取；原卡里没有的（后来补拟的）照留
  const 键 = (c: Proposal) => `${c.id}|${(c as { subject?: string }).subject ?? ""}`;
  const 原待办 = 原.filter((c) => c.kind === "add_plan");
  const 原键 = new Set(原待办.map(键));
  const 全: Proposal[] = [...原待办, ...待办卡.filter((c) => !原键.has(键(c)))];
  if (!分?.另一位) return { 另一位: false, 内容: 分?.内容 ?? "", 待办卡: 全 };
  return { 另一位: true, 内容: 分.内容, 待办卡: 全.filter((c) => !是别人(c as 卡, 选)) };
}
