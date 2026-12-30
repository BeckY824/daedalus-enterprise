import { 提货方式们 } from "@/lib/project/finance-board/states";

/** 发货申请表单的读取与校验 */
export const 字 = (v: unknown, 长: number): string => (typeof v === "string" ? v.trim().slice(0, 长) : "");
/** 日期框交上来的那一天 / 那一刻（北京时间）；认不出 = null */
export function 时间(v: unknown): Date | null {
  const s = 字(v, 16);
  if (!/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?$/.test(s)) return null;
  const d = new Date(s.length === 10 ? `${s}T00:00:00+08:00` : `${s.replace(" ", "T")}:00+08:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const 拒 = (error: string) => ({ ok: false as const, error });

export type 发货表单 = { expectedDay?: unknown; method?: unknown; address?: unknown; receiverName?: unknown; receiverPhone?: unknown; content?: unknown };

export function 规整(x: 发货表单) {
  const expectedAt = 时间(x?.expectedDay), method = 字(x?.method, 4);
  const content = 字(x?.content, 500), receiverName = 字(x?.receiverName, 30), receiverPhone = 字(x?.receiverPhone, 30), address = 字(x?.address, 200) || null;
  if (!expectedAt && 字(x?.expectedDay, 16)) return 拒("预计发货日期写得不对"); // 可以不填
  if (!(提货方式们 as readonly string[]).includes(method)) return 拒("选自提还是叫车");
  if (!content) return 拒("写发什么、多少");
  if (!receiverName || !receiverPhone) return 拒("收货人和电话要填");
  if (method === "叫车" && !address) return 拒("叫车要填收货地址");
  return { ok: true as const, 值: { expectedAt, method, content, receiverName, receiverPhone, address } };
}
