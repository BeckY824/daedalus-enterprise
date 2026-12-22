import { 授权允许 } from "@/lib/capability";
import { 全部key, type 能力key } from "@/lib/capability-data";
import { 粘贴开关们, type 粘贴开关键 } from "./paste-switches";

/** 库里开着、但授权文件没含的功能开关（实际不起作用）：设置页显示关并标「授权未含」（T-0810）。没有授权文件 = 都放行 = 空 */
export const 授权未含的 = (值: Readonly<Record<粘贴开关键, boolean>>): 粘贴开关键[] =>
  粘贴开关们.filter((x) => 值[x.k] && (全部key as readonly string[]).includes(x.键) && !授权允许(x.键 as 能力key)).map((x) => x.k);
