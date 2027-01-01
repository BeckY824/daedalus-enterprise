/** 补底价提醒的收件人（packs/finance/lib/commission-db.ts 用） */
import { 读设置原文 } from "@/lib/settings";
import type { 包库型 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import { 读组织于 } from "@/lib/enterprise/org";
import { 可标已开票键 } from "@/lib/project-core/org-core";
import { 能填结算, 可标已开票的人 } from "@/lib/enterprise/permissions";
import { 分段查 } from "@/lib/sql-chunk";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

/**
 * 补底价提醒发给谁（「财务管理」开着时）：设置「可标已开票」名单（= 财务名单，Setting enterprise.invoice_markers，JSON 数组 userId）里在职的人，
 * 再按 能填结算 过一遍（名单里留着已经不是财务、或被设成只看某人的人，不再收，免得收到提醒却填不了）。
 * 事务里只用 tx 读（单连接，外面的读会等到事务超时；组织也用 tx 读）；坏 JSON 当空名单
 */
export async function 财务收件人们(tx: Pick<包库型<"财务">, "setting" | "user" | "entMember" | "entDept">): Promise<string[]> {
  // 财务板块开着：以财务名单为准（T-1056），不看「可标已开票」那个键
  if (财务板块开着()) {
    const org = await 读组织于(tx);
    return 可标已开票的人(org).filter((id) => 能填结算({ id, role: "" }, org)).sort();
  }
  const r = await 读设置原文(可标已开票键, tx);
  let 名单: string[] = [];
  try { const v: unknown = r !== null ? JSON.parse(r) : []; 名单 = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { 名单 = []; }
  if (!名单.length) return [];
  const 在职 = await 分段查(名单, (段) => 事务里读("财务", "人员", tx).user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, role: true } }));
  if (!在职.length) return [];
  const org = await 读组织于(tx);
  return 在职.filter((u) => 能填结算({ id: u.id, role: u.role }, org)).map((u) => u.id).sort();
}
