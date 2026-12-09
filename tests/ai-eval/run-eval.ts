import { buildProposal } from "@/lib/agent/proposals";
import { 认意图 } from "@/lib/agent/intents";
import { sanitizeFollowUpDraft } from "@/lib/ai-draft";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 客, type 题 } from "./cases";

export type 判 = { id: string; 入口: string; 过: boolean; 误写: boolean; 说明: string; 为什么?: string };

/** 子集匹配：期望里写了的键，实际都要等；数组逐项子集 */
function 含(实: unknown, 期: unknown): boolean {
  if (Array.isArray(期)) return Array.isArray(实) && 期.every((e, i) => 含(实[i], e));
  if (期 && typeof 期 === "object") return !!实 && typeof 实 === "object" && Object.entries(期).every(([k, v]) => 含((实 as Record<string, unknown>)[k], v));
  return 实 === 期;
}

export function 判一题(t: 题): 判 {
  const 头 = { id: t.id, 入口: t.入口, 说明: t.说明 };
  if (t.类 === "卡") {
    const r = buildProposal(`eval-${t.id}`, t.种类, 客, t.参数, { sources: DEFAULT_BUSINESS.sources, fields: DEFAULT_BUSINESS.fields, grades: DEFAULT_BUSINESS.grades, currency: "CNY" });
    if (t.期望.ok) {
      const 过 = r.ok && 含(r.proposal, t.期望.含);
      return { ...头, 过, 误写: false, 为什么: 过 ? undefined : JSON.stringify(r).slice(0, 200) };
    }
    const 过 = !r.ok && r.error.includes(t.期望.错含);
    return { ...头, 过, 误写: r.ok, 为什么: 过 ? undefined : JSON.stringify(r).slice(0, 200) };
  }
  if (t.类 === "意图") {
    const r = 认意图(t.问题, t.有上文 ?? false);
    const 实 = r ? r.名 : null;
    return { ...头, 过: 实 === t.期望, 误写: false, 为什么: 实 === t.期望 ? undefined : `命中 ${实}` };
  }
  try {
    const d = sanitizeFollowUpDraft(t.录, { contactIds: ["ct1"], opportunityIds: [] });
    if ("抛错" in t.期望) return { ...头, 过: false, 误写: true, 为什么: "该失败却整理成功" };
    const 要 = t.期望.含;
    const 实 = { type: d.followUp.type, content: d.followUp.content, 计划: d.plan !== null, contactId: d.followUp.contactId, 任务数: d.tasks.length, 跟进状态: d.followStatusSuggestion };
    const 过 = 含(实, 要);
    return { ...头, 过, 误写: false, 为什么: 过 ? undefined : JSON.stringify(实) };
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    const 过 = "抛错" in t.期望 && m.includes(t.期望.抛错);
    return { ...头, 过, 误写: false, 为什么: 过 ? undefined : m };
  }
}

export function 跑全集(题们: 题[]) {
  const 判们 = 题们.map(判一题);
  const 过 = 判们.filter((x) => x.过).length;
  return { 判们, 总: 判们.length, 过, 通过率: 判们.length ? 过 / 判们.length : 0, 误写: 判们.filter((x) => x.误写).length };
}
