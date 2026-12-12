/**
 * 设置搜索用：现在真生效的能力开关（只问注册表「需能力」用到的键）。服务端算，设置页和顶部全局搜索共用。
 * 开着 = 新功能开着（授权层放行 + 库里显式开）；参数可注入，测试不用起库。
 */
import { 新功能开着 } from "@/lib/capability";
import { 需能力键们 } from "./settings-registry";

export function 生效能力of(开着: (键: string) => boolean = 新功能开着): ReadonlySet<string> {
  return new Set(需能力键们.filter((k) => 开着(k)));
}
