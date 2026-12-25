/**
 * 沟通附件的类型与认法（从 tri-state-quota 拆出，给它留行数余量；tri-state-quota 仍再导出，旧调用方不用改）。
 */
/** 这条沟通带的附件（调用方查好传进来）：录音 / 通话记录、图片（单张截图）、别的 */
export type 沟通附件 = { 录音通话?: boolean; 聊天记录文件?: boolean; 图片?: boolean; 其它?: boolean; /** 飞书挂的「聊天原文.txt」的文字：有它就按原文判（纪要字数不算，聊天记录附件也不自动算有效）；242-1 */ 原文?: string; /** 挂着「聊天原文.txt」但文件读不到：按算有效（不按短纪要判无效），248 */ 原文读不到?: boolean; /** T-0532 凑字 / 敷衍的 AI 复核结论（EntFollowAiJudge，读沟通附件们带出，只认正文指纹对得上的）：有效 = 改判有效，无效 = 复核过、维持 */ AI复核?: "有效" | "无效"; /** 贴纪要留下的原文（T-0519）：只留存，不算带了附件 */ 纪要原文?: boolean };
/**
 * E-843 / E-848 附件类型（上传时选，默认「普通」）：普通 / 聊天记录 / 通话记录。
 * 认法（只此一处）：录音（audio 文件）、通话记录（类型选「通话记录」）直接算有效；转发的聊天记录 = 类型选「聊天记录」且不是图片才算；
 * 图片（含选了「聊天记录」的图片）只当截图，要配够字数；别的普通文件不算
 */
export const 附件类型们 = ["普通", "聊天记录", "通话记录"] as const;
export type 附件类型 = (typeof 附件类型们)[number];
export function 附件认法(a: { mime: string; tag?: string | null }): Exclude<keyof 沟通附件, "原文" | "AI复核" | "纪要原文"> {
  const m = (a.mime ?? "").toLowerCase();
  if (m.startsWith("audio/")) return "录音通话";
  // 图片一律只当截图（要配够字数）：选了「聊天记录」「通话记录」的图片也一样，两种类型对称（审查建议 5）
  if (m.startsWith("image/")) return "图片";
  if (a.tag === "通话记录") return "录音通话";
  if (a.tag === "聊天记录") return "聊天记录文件";
  return "其它";
}
