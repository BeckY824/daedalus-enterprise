/**
 * 设置搜索用：现在真生效的能力开关（只问注册表「需能力」用到的键）。服务端算，设置页和顶部全局搜索共用。
 * 开着 = 新功能开着（授权层放行 + 库里显式开）；二阶段前已有的键（每人限额）没设 = 开，走 能力()；参数可注入，测试不用起库。
 */
import { 二阶段前已有, 新功能开着, 能力, type 能力key } from "@/lib/capability";
import { 需能力键们 } from "./settings-registry";

const 现在开着 = (键: string): boolean => (二阶段前已有.includes(键) ? 能力(键 as 能力key) : 新功能开着(键));

export function 生效能力of(开着: (键: string) => boolean = 现在开着): ReadonlySet<string> {
  return new Set(需能力键们.filter((k) => 开着(k)));
}
