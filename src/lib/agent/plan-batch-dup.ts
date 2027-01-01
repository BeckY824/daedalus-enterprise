/** 同一批同一客户同一件事出了两张日子不同的计划卡、两张正好差七天、原话只有一处时间说法：只留算对的那张（T-1464） */
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

type 卡 = { id?: string; kind?: unknown; customerId?: unknown; customerName?: unknown; subject?: unknown; plannedAt?: unknown; projectId?: string; 改下一步?: unknown };
const 字 = (s: unknown) => { const t = String(s ?? "").replace(/[^\p{L}\p{N}]/gu, ""); return new Set(Array.from({ length: Math.max(1, t.length - 1) }, (_, i) => t.slice(i, i + 2))); };
// 认得严：重合要占长的那句三分之二。「致电确认付款」和「致电确认交期」是两件，宁可多一张让人划掉
const 同事情 = (a: 卡, b: 卡) => { const x = 字(a.subject), y = 字(b.subject); return [...x].filter((k) => y.has(k)).length * 3 >= Math.max(x.size, y.size) * 2; };
const 日of = (v: unknown) => (typeof v !== "string" || !v ? "" : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : (时刻转北京墙钟(new Date(v))?.slice(0, 10) ?? ""));
const 差七天 = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) === 7 * 86_400_000;

const 并掉数 = new WeakMap<object, number>();
/** 编卡号用：拿掉过的也算上，免得和留下的重号 */
export const 卡序 = (们: readonly unknown[]) => 们.length + (并掉数.get(们) ?? 0);

/** 刚放进去的那张（最后一张）和前面的比：多出来的从数组里拿掉；回 true = 拿掉的是刚放的这张 */
export function 并同事计划(们: 卡[], 该是: string | null, 说过?: Map<string, unknown>): boolean {
  const 新 = 们[们.length - 1];
  if (!该是 || 新?.kind !== "add_plan") return false;
  const 新日 = 日of(新.plannedAt);
  const 旧 = 们.slice(0, -1).find((c) => c.kind === "add_plan" && c.customerId === 新.customerId && c.customerName === 新.customerName
    && 差七天(日of(c.plannedAt), 新日) && (日of(c.plannedAt) === 该是 || 新日 === 该是) && 同事情(c, 新));
  if (!旧) return false;
  const 旧对 = 日of(旧.plannedAt) === 该是, 留 = 旧对 ? 旧 : 新, 去 = 旧对 ? 新 : 旧;
  if (!留.projectId && 去.projectId) 留.projectId = 去.projectId;
  if (!留.改下一步 && 去.改下一步) {
    留.改下一步 = 去.改下一步;
    // 改期标记后面会按这张表整批重算，一起挪过去
    if (说过?.has(去.id!)) 说过.set(留.id!, 说过.get(去.id!));
  }
  们.splice(们.indexOf(去), 1);
  并掉数.set(们, (并掉数.get(们) ?? 0) + 1);
  return 旧对;
}
