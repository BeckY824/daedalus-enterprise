/** 包装没装：三份登记表（assembly.ts、guards.ts、push.ts）都引这里 */
import type { 包名 } from "@/lib/pack-slots";

/** 这个包装没装。现在恒为真；装机清单的格式定了以后接上 */
export const 装着: (包: 包名) => boolean = () => true;
