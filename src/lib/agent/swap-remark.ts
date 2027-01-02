import type { Proposal, 一处改动 } from "@/lib/agent/proposals";

/**
 * 首页 AI 改备注的卡换客户时，备注怎么跟着换（12-16 实操 178 乙）。
 *
 * 备注是整段覆盖写的，AI 出卡时把「那一位的原备注 + 新内容」拼成一整段。只换客户编号的话，
 * 会把前一位的备注写进新那位、并盖掉新那位自己的备注。所以换人时重拼：新那位的原备注 + 新内容。
 * 分不清哪段是前一位的（AI 改写过、人改过、拿掉后还剩前一位的字）：不猜，放新那位的原备注。
 * 「备注和这位现在的一样」= 没写要改什么，卡和清单都不让确认（备注还差），人改了字才放开；不另存状态，草稿带回、连着换都管得住。
 */
export const 备注上限 = 2000; // 同客户备注上限（customers/actions.ts）
export const 备注要写话 = "备注要改的内容";
export const 备注超长话 = `备注改短一些（最多 ${备注上限} 字）`;
type 值 = Readonly<Record<string, string>>;

const 齐 = (s: string | undefined) => (s ?? "").replace(/\r\n?/g, "\n").trim();
const 去头 = (s: string) => s.replace(/^[\s；;，,。、]+/, "");
const 去尾 = (s: string) => s.replace(/[\s；;，,、]+$/, "");
const 去字头 = (s: string) => s.replace(/^[【[]?原备注[】\]]?[:：]?\s*$/gm, "").trim();

/** 从整段里拿掉前一位的原备注，只剩新内容；分不清、或剩下的字里还有前一位的任何一句 = null */
function 只剩新内容(整段: string, 旧: string): string | null {
  const v = 去字头(整段), a = 旧;
  if (!a) return v;
  if (v === a) return "";
  const 句尾 = /[。！？!?；;]$/.test(a);
  let 剩: string | null = null;
  if (v.startsWith(a) && (句尾 || /^[\s；;，,。、]/.test(v.slice(a.length)))) 剩 = 去头(v.slice(a.length));
  else if (v.endsWith(a) && /[\s；;，,。、]$/.test(v.slice(0, -a.length))) 剩 = 去尾(v.slice(0, -a.length));
  if (剩 === null || 剩.includes(a)) return null;
  const 句们 = a.split(/[\n；;。]/).map((x) => x.trim()).filter((x) => x.length > 1);
  return 句们.some((x) => 剩.includes(x)) ? null : 剩.trim();
}

/** 最初 = 最初那张卡（换回最初那位、人又没改过字时，还原它原来写的） */
export function 换人重拼备注(changes: readonly 一处改动[], 旧现值: 值 | undefined, 新现值: 值 | undefined, 最初?: { changes: readonly 一处改动[]; 现值?: 值 }): 一处改动[] {
  return changes.map((c) => {
    if (c.field !== "remark") return c;
    const 底 = 齐(新现值?.remark), 旧 = 齐(旧现值?.remark), 写 = 齐(c.value);
    const 原写 = 最初?.changes.find((x) => x.field === "remark")?.value;
    if (原写 !== undefined && 写 === 旧 && 齐(最初?.现值?.remark) === 底) return { ...c, value: 原写 };
    const 新内容 = 旧现值?.remark === undefined ? null : 只剩新内容(写, 旧);
    return { ...c, value: 新内容 ? (底 ? `${底}\n${新内容}` : 新内容) : 底 };
  });
}

/** 改备注的卡还差什么：换过人、备注和这位现在的一样 = 没写要改什么；太长 = 写进去会被截断。只看勾上要交的那几项 */
export function 备注还差(p: Proposal): string | null {
  if (p.kind !== "update_customer") return null;
  const 写 = p.changes.find((c) => c.field === "remark")?.value;
  if (写 === undefined) return null;
  if (写.length > 备注上限) return 备注超长话;
  const { 现值, 换自 } = p as { 现值?: 值; 换自?: string };
  const 现 = 现值?.remark;
  // 没换过人的卡照旧放行：AI 一张卡改两格、备注照抄原样是常见的，那一格等于没改
  return 换自 && 现 !== undefined && 齐(写) === 齐(现) ? 备注要写话 : null;
}
