import type { ReactNode } from "react";
import CopyValue from "@/components/CopyValue";
import { 电话列宽, 电话判断宽 } from "@/lib/phone-col-width";
import type { 项目行 } from "@/lib/project/board";

/** 项目列表「联系电话」列（T-1760）：号码服务端已打码，带 * 的 CopyValue 不给复制键 */
export function 项目电话列(行: readonly 项目行[], 无: ReactNode) {
  const 宽 = 电话列宽(行.map((r) => r.phone));
  return { title: "联系电话", key: "phone", width: 宽, 最小宽: 宽, 判断宽: 电话判断宽, render: (_: unknown, r: 项目行) => (r.phone ? <CopyValue 叫法="电话" value={r.phone} /> : 无) };
}
