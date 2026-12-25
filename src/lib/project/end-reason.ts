import { 要附件佐证 } from "@/lib/enterprise/invalid-attach-gate";
import { 选的原因 } from "@/lib/enterprise/dict";
import { 收原因, 收手写, type 手写结束原因 } from "@/lib/enterprise/reason-write";
import { 手填原因缺话 } from "@/lib/enterprise/reason-text";
import { 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import { 无效说明前缀 } from "@/lib/enterprise/reason-class";
import { 带止 } from "@/lib/enterprise/reason-class-read";

/**
 * 判无效（dt.invalid，P-界面-42）：前端交「无效原因」（字典 invalid 里点选的一项，或「其他：xxx」），服务端照公海标无效同一个 选的原因("invalid") 核
 * （停用了、不在字典里、「其他」没写的都拒），合成「无效原因：X」+ 补充说明记进节点变更的备注。没给 = 照旧只用 备注；线索流失时这句就是无效原因，写成「无沟通佐证」的同样要附件（T-0878）
 */
export async function 合无效原因(附: { 备注?: string | null; 无效原因?: string | null } | null | undefined, 结局: () => string | null | undefined | Promise<string | null | undefined>): Promise<{ ok: true; 备注: string | null; 核附件原因?: string | null; 手写原因?: 手写结束原因 } | { ok: false; error: string }> {
  const 备注 = typeof 附?.备注 === "string" ? 附.备注 : null;
  // T-1086：开关开着，线索流失 / 丢单的原因收手写整句。线索流失：点了无效原因就认它、备注是补充说明，没有就认备注
  const 到 = 收手写() ? await 结局() : null;
  if (到 === "线索流失" || 到 === "丢单") {
    // 丢单同样认「无效原因」那一格（冷项目三选一的结束只强制它），填一次就够
    const 主 = 附?.无效原因?.trim() || "";
    const 来源 = 到 === "线索流失" ? ("判无效" as const) : ("终止或丢单" as const);
    const 收 = await 收原因(到 === "线索流失" ? "invalid" : "lost", 来源, 主 || 备注);
    if (!收.ok) return 收;
    if (!收.值) return { ok: false, error: 手填原因缺话("", await 读原因门槛(), 来源)! };
    const 手写原因 = { 来源, 原文: 收.值 };
    if (到 === "丢单") return { ok: true, 备注: [带止(收.值), 主 && 备注?.trim() !== 主 ? (备注 ?? "").trim() : ""].filter(Boolean).join("\n"), 手写原因 };
    return { ok: true, 备注: [`${无效说明前缀}${带止(收.值)}`, 主 ? (备注 ?? "").trim() : ""].filter(Boolean).join("\n"), 核附件原因: 要附件佐证(收.值) ? 收.值 : null, 手写原因 };
  }
  const 线索流失 = async () => (await 结局()) === "线索流失";
  if (!附 || 附.无效原因 == null || 附.无效原因 === "") return { ok: true, 备注, 核附件原因: 要附件佐证(备注) && (await 线索流失()) ? 备注 : null };
  const 选 = await 选的原因("invalid", 附.无效原因);
  if (!选.ok) return 选;
  if (!选.值) return { ok: true, 备注 };
  // 「销售自述客户终止、无沟通佐证」要最近一条沟通带附件（E-637）：改项目节点、终止项目进程两处共用这里
  // 附件门槛放到权限检查之后：把「要核的原因」交回去，由 改节点 的同事务钩子在能改节点之后核（没权限的人先说没权限）
  return { ok: true, 备注: [`无效原因：${选.值}`, (备注 ?? "").trim()].filter(Boolean).join("\n"), 核附件原因: 要附件佐证(选.值) ? 选.值 : null };
}
