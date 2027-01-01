/** 包装没装：三份登记表（assembly.ts、guards.ts、push.ts）都引这里 */
import type { 包名 } from "@/lib/pack-slots";
import { 包停了, 没装的 } from "@/lib/packs-off";

/** 这个包装没装。清单见 lib/packs-off.ts */
export const 装着: (包: 包名) => boolean = (包) => !没装的().has(包);

/**
 * 装着、也没停付费。底座自己的动作（推节点、存合同、传附件）顺带触发的那些步用它问：停着就跳过，和没装一样，底座那笔照常成
 * （停着的包写自己的表会被底层拒，不跳过整笔会退回）。只读、遮底价金额、拦着不让删账的判断仍问 装着：数据还在，看得见看不见不因停付费变。
 */
export const 在用: (包: 包名) => boolean = (包) => 装着(包) && !包停了(包);
