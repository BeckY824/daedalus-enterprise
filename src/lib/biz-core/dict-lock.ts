/**
 * 选项表「锁死」名单（T-0725，E-1513 第 6 条）：这几类的选项是固定的，不许新增、停用、删除，名字仍能改。
 * 现在只有「分配方式」（五项固定 id dict-assign-0..4，全站按这五项读 / 写，见 assign-five.ts）。
 * 另有几个选项系统按名字认（沟通方式里能归类的、发起主体的默认项）：能停用，不能改名，见 按名认的项话。
 * 纯函数、不 import 运行时代码（follow-method.ts 也是纯的）：设置页客户端组件（DictCard / EntDictSeg）和服务端（dict.ts 加字典项 / 改字典项）共用同一份。
 * 启用（把已停用的一项改回启用）不算新增 / 停用，放行。
 */
import { 按名认的方式 } from "@/lib/follow-method";
import type { 字典种类 } from "@/lib/biz-core/dict-kinds";

export const 锁死字典们: readonly 字典种类[] = ["assign"];
export const 是锁死字典 = (kind: unknown): kind is 字典种类 => typeof kind === "string" && (锁死字典们 as readonly string[]).includes(kind);

export const 锁死加项话 = (类名: string): string => `${类名}是固定的几种，不能新增；只能改名字`;
export const 锁死停用话 = (类名: string): string => `${类名}是固定的几种，不能停用；只能改名字`;

const 按名认的: Partial<Record<字典种类, readonly string[]>> = { followMethod: 按名认的方式, followInitiator: ["我方发起"] };
/** 要改名的这一项系统按名字认：回不能改的话；能改回 null */
export const 按名认的项话 = (kind: string, 原名: string): string | null =>
  按名认的[kind as 字典种类]?.includes(原名) ? `「${原名}」系统要按这个名字归类和统计，不能改名；不用的话可以停用` : null;
