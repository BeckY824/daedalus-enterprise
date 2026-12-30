/** 包装没装：三份登记表（assembly.ts、guards.ts、push.ts）都引这里 */
import type { 包名 } from "@/lib/pack-slots";
import { 没装的 } from "@/lib/packs-off";

/** 这个包装没装。清单见 lib/packs-off.ts */
export const 装着: (包: 包名) => boolean = (包) => !没装的().has(包);
