import { 猜音频类型, 纪要原文分类 } from "@/lib/attachment-rules";
import { 附件认法, type 沟通附件 } from "@/lib/enterprise/tri-state-quota";

/** 挑好的文件各自的类型（E-848，默认普通）：File 对象是同一个，换类型不用动文件数组本身 */
export const 文件类型们 = new WeakMap<File, string>();
export const 文件类型 = (f: File): string => 文件类型们.get(f) ?? "普通";
export const 只有原文话 = "会议纪要原文只作附件留存，请在沟通内容里写清聊了什么";
/** 挑好的这批文件带什么附件：交给状态条（FollowMeaningLine 的 附件），和服务端读库同一个 附件认法 */
export function 附件of(文件们: readonly File[]): 沟通附件 {
  const 出: 沟通附件 = {};
  // 贴纪要的原文（T-0519）只留存：不算带了附件（内容不能靠它空着），单记一格给服务端挑提示
  for (const f of 文件们) if (文件类型(f) === 纪要原文分类) 出.纪要原文 = true; else 出[附件认法({ mime: f.type || 猜音频类型(f.name) || "", tag: 文件类型(f) === "普通" ? null : 文件类型(f) })] = true;
  // 录到录音就是接通了，不用问（T-1372）
  const 是录音 = (f: File) => (f.type || 猜音频类型(f.name) || "").toLowerCase().startsWith("audio/");
  if (文件们.some((f) => 文件类型(f) === "通话记录") && !文件们.some(是录音)) 出.通话记录 = true;
  return 出;
}
