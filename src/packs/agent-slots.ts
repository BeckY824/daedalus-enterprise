/**
 * 装配层第三份登记表（解耦，T-1703 乙二）：AI 查询工具（agent/tools.ts）要各包给的工具和数。
 * 底座里能引它的只有 tests/block-boundary.test.ts 名单里的文件。登记表同样只许写死的 import 常量。
 * 各包没装时回什么见 lib/pack-slots 里的「AI口没装时」。
 */
import { 装着 } from "./installed";
import { list_coach_topics } from "@/lib/agent/coach-topic-tool";
import type { Tool } from "@/lib/agent/tools";
import type { 包名 } from "@/lib/pack-slots";

export function agent口(装: (包: 包名) => boolean = 装着) {
  return {
    /** 整件工具归某个包的，没装就不出现。用到时才读：和 tools.ts 有环，模块一加载就读会读到还没初始化的 */
    工具们: (): Tool[] => [{ 包: "教练" as const, 工具: list_coach_topics }].filter((x) => 装(x.包)).map((x) => x.工具),
  };
}

export const 包口 = agent口();
