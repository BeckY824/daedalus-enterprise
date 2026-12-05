import { 猜音频类型 } from "@/lib/attachment-rules";
import { 附件认法, type 沟通附件 } from "@/lib/enterprise/tri-state-quota";

/** 挑好的文件各自的类型（E-848，默认普通）：File 对象是同一个，换类型不用动文件数组本身 */
export const 文件类型们 = new WeakMap<File, string>();
export const 文件类型 = (f: File): string => 文件类型们.get(f) ?? "普通";
/** 挑好的这批文件带什么附件：交给状态条（FollowMeaningLine 的 附件），和服务端读库同一个 附件认法 */
export function 附件of(文件们: readonly File[]): 沟通附件 {
  const 出: 沟通附件 = {};
  for (const f of 文件们) 出[附件认法({ mime: f.type || 猜音频类型(f.name) || "", tag: 文件类型(f) === "普通" ? null : 文件类型(f) })] = true;
  return 出;
}
