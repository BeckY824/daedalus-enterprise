/**
 * 个人资产导出（二阶段 2.3，阶段 1：只有后端，没有任何入口）。
 *
 * 只导出 userId 本人创建的记录、只取白名单（personal-export-whitelist.ts）里的列。
 * 白名单之外还有一道兜底：文本里出现库里任何客户名、联系人名、手机号、邮箱、微信号，一律替换成「【已隐去】」
 * （AI 对话是自由文本，问答里可能带客户名，白名单列只能管到列，管不到列里的字）。
 */
import { prisma } from "@/lib/prisma";
import { 全角转半角 } from "@/lib/fullwidth";
import { 逐个号码 } from "@/lib/enterprise/notice-mask";
import { 新功能开着 } from "@/lib/capability";
import { 个人资产白名单, 占位词 } from "@/lib/enterprise/personal-export-whitelist";

/** 能力判断：新功能开着("personal-export")（新增类：企业版 + 授权含它 + 开关显式 true；c2 现状下没设 = 关） */
export function 能导出个人资产(): boolean {
  return 新功能开着("personal-export");
}

export const 隐去标记 = "【已隐去】";
export const 误隐去说明 = "为保护客户信息，可能误隐去个别普通词";
const 占位集 = new Set(占位词.map((w) => w.toLowerCase()));

const 邮箱 = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/**
 * 敏感词比对用的影子文本（和原文一样长，一个字对一个字）：全角字母 / 数字 / 标点换半角、英文转小写，只用来找位置，
 * 命中后按位置只替换原文里的那一段，其余原文（含中文标点）一个字不动；不整段 NFKC。
 */
export function 比对影子(s: string): string {
  let out = "";
  for (const c of 全角转半角(s)) {
    const l = c.toLowerCase();
    out += l.length === c.length ? l : c;
  }
  return out;
}

/** 纯函数：先按敏感词隐去（含字母的词不分大小写、全角半角都认，长的优先），再按号码（公共 notice-mask：全角、横线、斜杠、括号区号都认）、邮箱隐去 */
export function 隐去敏感(text: string, 敏感词: readonly string[]): string {
  let out = text;
  let 影 = 比对影子(out);
  for (const w of 敏感词) {
    const k = 比对影子(w);
    if (!k || !影.includes(k)) continue;
    let 新 = "";
    let 新影 = "";
    let 到 = 0;
    for (let i = 影.indexOf(k); i >= 0; i = 影.indexOf(k, 到)) {
      新 += out.slice(到, i) + 隐去标记;
      新影 += 影.slice(到, i) + 隐去标记;
      到 = i + k.length;
    }
    out = 新 + out.slice(到);
    影 = 新影 + 影.slice(到);
  }
  return 逐个号码(out.replace(邮箱, 隐去标记), () => 隐去标记);
}

/** 纯函数：一个原始值可产生的敏感词（去占位词、纯数字不足 5 位、短于 2 字；带 | / ， 等分隔的拆段后各加） */
export function 拆敏感词(v: string | null | undefined): string[] {
  const s = v?.trim();
  if (!s) return [];
  const out = new Set<string>();
  for (const part of [s, ...s.split(/[|｜/／,，、;；]/)]) {
    const w = part.trim();
    if (w.length < 2) continue;
    if (占位集.has(w.toLowerCase())) continue;
    if (/^\d+$/.test(w) && w.length < 5) continue;
    out.add(w);
  }
  return [...out];
}

async function 取敏感词(): Promise<string[]> {
  const set = new Set<string>();
  const add = (...vs: Array<string | null | undefined>) => {
    for (const v of vs) for (const w of 拆敏感词(v)) set.add(w);
  };
  for (const c of await prisma.customer.findMany({ select: { name: true, shortName: true, phone: true } })) add(c.name, c.shortName, c.phone);
  for (const c of await prisma.contact.findMany({ select: { name: true, phone: true, email: true, wechat: true } })) add(c.name, c.phone, c.email, c.wechat);
  for (const m of await prisma.contactMethod.findMany({ select: { value: true } })) add(m.value, m.value.replace(/^@/, "")); // WhatsApp 用户名不带 @ 的写法也隐去
  for (const l of await prisma.lead.findMany({ select: { name: true, phone: true, email: true } })) add(l.name, l.phone, l.email);
  for (const u of await prisma.unassignedContact.findMany({ select: { name: true, phone: true, email: true, wechat: true, fromCustomerName: true } })) {
    add(u.name, u.phone, u.email, u.wechat, u.fromCustomerName);
  }
  for (const p of await prisma.project.findMany({ select: { name: true } })) add(p.name);
  return [...set].sort((a, b) => b.length - a.length);
}

function 按白名单取(row: Record<string, unknown>, 列: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of 列) out[k] = row[k] instanceof Date ? (row[k] as Date).toISOString() : (row[k] ?? null);
  return out;
}

const 只洗的列 = ["title", "text"] as const;

export type 个人资产导出结果 = {
  版本: 1;
  导出时间: string;
  AI对话: Array<Record<string, unknown> & { 消息: Array<Record<string, unknown>> }>;
  复盘笔记: { 状态: string; 记录: [] };
  能力卡: { 状态: string; 记录: [] };
  说明: string;
};

export async function 导出个人资产(userId: string): Promise<个人资产导出结果> {
  if (!能导出个人资产()) throw new Error("个人资产导出未开启");
  if (!userId) throw new Error("缺少 userId");
  const wl = 个人资产白名单;
  const 敏感词 = await 取敏感词();
  // 只洗自由文本列；id、conversationId、role、scope、model 等不动（避免对不上）
  const 洗 = (rec: Record<string, unknown>) => {
    for (const k of 只洗的列) if (typeof rec[k] === "string") rec[k] = 隐去敏感(rec[k] as string, 敏感词);
    return rec;
  };

  const convs = await prisma.aiConversation.findMany({
    where: { ownerId: userId },
    orderBy: { createdAt: "asc" },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  const AI对话 = convs.map((c) => ({
    ...洗(按白名单取(c as unknown as Record<string, unknown>, wl.AI对话.列)),
    消息: c.messages.map((m) => 洗(按白名单取(m as unknown as Record<string, unknown>, wl.AI消息.列))),
  }));

  return {
    版本: 1,
    导出时间: new Date().toISOString(),
    AI对话,
    复盘笔记: { 状态: wl.复盘笔记.待建说明 ?? "", 记录: [] },
    能力卡: { 状态: wl.能力卡.待建说明 ?? "", 记录: [] },
    说明: "仅含本人的 AI 对话、复盘笔记、能力卡；不含客户、联系方式、沟通原文，文本里出现的客户名、号码已隐去。" + 误隐去说明 + "。",
  };
}
