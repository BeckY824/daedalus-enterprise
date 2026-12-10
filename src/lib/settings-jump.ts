/** 设置页跳转到某一项时发的事件（detail = 设置项 id）：需要「先切一下」才看得到那一项的卡（企业选项的某一类）听它 */
import { 字典种类们, type 字典种类 } from "@/lib/enterprise/dict-kinds";

export const 跳到项事件 = "settings:jump-item";

/** #dict.<种类> / 注册表 id dict.<种类> → 种类；不是字典锚返回 null */
export function 字典锚种类(id: string): 字典种类 | null {
  if (!id.startsWith("dict.")) return null;
  const k = id.slice(5);
  return (字典种类们 as readonly string[]).includes(k) ? (k as 字典种类) : null;
}
