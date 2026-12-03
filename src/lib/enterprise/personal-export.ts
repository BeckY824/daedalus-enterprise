/**
 * 个人资产导出（二阶段 2.3，阶段 1：只有后端，没有任何入口）。
 *
 * 只导出 userId 本人创建的记录、只取白名单（personal-export-whitelist.ts）里的列。
 * 白名单之外还有一道兜底：文本里出现库里任何客户名、联系人名、手机号、邮箱、微信号，一律替换成「【已隐去】」
 * （AI 对话是自由文本，问答里可能带客户名，白名单列只能管到列，管不到列里的字）。
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 个人资产白名单 } from "@/lib/enterprise/personal-export-whitelist";

/** 能力判断。合并 p2-capability 后改成 能力("personal-export")（新增类，c2 现状关） */
export function 能导出个人资产(): boolean {
  return 企业版();
}

export const 隐去标记 = "【已隐去】";

const 手机号 = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
const 座机 = /(?<!\d)0\d{2,3}[- ]?\d{7,8}(?!\d)/g;
const 邮箱 = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** 纯函数：先按敏感词（长的优先）隐去，再按号码、邮箱规则隐去 */
export function 隐去敏感(text: string, 敏感词: readonly string[]): string {
  let out = text;
  for (const w of 敏感词) if (out.includes(w)) out = out.split(w).join(隐去标记);
  return out.replace(邮箱, 隐去标记).replace(手机号, 隐去标记).replace(座机, 隐去标记);
}

async function 取敏感词(): Promise<string[]> {
  const set = new Set<string>();
  const add = (v: string | null | undefined) => {
    const s = v?.trim();
    if (s && s.length >= 2) set.add(s);
  };
  for (const c of await prisma.customer.findMany({ select: { name: true, phone: true } })) {
    add(c.name);
    add(c.phone);
  }
  for (const c of await prisma.contact.findMany({ select: { name: true, phone: true, email: true, wechat: true } })) {
    add(c.name);
    add(c.phone);
    add(c.email);
    add(c.wechat);
  }
  for (const m of await prisma.contactMethod.findMany({ select: { value: true } })) add(m.value);
  return [...set].sort((a, b) => b.length - a.length);
}

function 按白名单取(row: Record<string, unknown>, 列: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of 列) out[k] = row[k] instanceof Date ? (row[k] as Date).toISOString() : (row[k] ?? null);
  return out;
}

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
  const 洗 = (rec: Record<string, unknown>) => {
    for (const k of Object.keys(rec)) if (typeof rec[k] === "string") rec[k] = 隐去敏感(rec[k] as string, 敏感词);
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
    说明: "仅含本人的 AI 对话、复盘笔记、能力卡；不含客户、联系方式、沟通原文，文本里出现的客户名、号码已隐去。",
  };
}
