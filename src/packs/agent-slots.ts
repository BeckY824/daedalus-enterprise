/**
 * 装配层第三份登记表（解耦，T-1703 乙二）：AI 查询工具（agent/tools.ts）要各包给的工具和数。
 * 底座里能引它的只有 tests/block-boundary.test.ts 名单里的文件。登记表同样只许写死的 import 常量。
 * 各包没装时回什么，写在各个口上。
 */
import { 装着 } from "./installed";
import { list_coach_topics } from "@/lib/agent/coach-topic-tool";
import { 项目渠道签约表 } from "@/lib/agent/channel-signed";
import { 刷新其他费用迁出镜像 } from "@/lib/project/fee-algo";
import { 换开票字, 平台单账 } from "@/lib/project/finance-board/platform-show";
import { 红冲清零号们 } from "@/lib/project/red-zero";
import type { Tool } from "@/lib/agent/tools";
import type { 包名 } from "@/lib/pack-slots";

export function agent口(装: (包: 包名) => boolean = 装着) {
  return {
    /** 整件工具归某个包的，没装就不出现。用到时才读：和 tools.ts 有环，模块一加载就读会读到还没初始化的 */
    工具们: (): Tool[] => [{ 包: "教练" as const, 工具: list_coach_topics }].filter((x) => 装(x.包)).map((x) => x.工具),
    /** 项目渠道签约表；渠道没装回 null（调用处改走合同表） */
    渠道签约: async (...参: Parameters<typeof 项目渠道签约表>) => (装("渠道") ? 项目渠道签约表(...参) : null),
    /** 其他费用迁出后的镜像列；财务没装不做事 */
    刷新费用镜像: async () => { if (装("财务")) await 刷新其他费用迁出镜像(); },
    /** 项目行上的开票字；财务没装不动这些行 */
    换开票字: async (...参: Parameters<typeof 换开票字>) => { if (装("财务")) await 换开票字(...参); },
    /** 平台单的账；财务没装回 null */
    平台单账: (...参: Parameters<typeof 平台单账>) => (装("财务") ? 平台单账(...参) : null),
    /** 红冲后可开票数清零的项目号；财务没装回 [] */
    红冲清零号们: async (...参: Parameters<typeof 红冲清零号们>): Promise<string[]> => (装("财务") ? 红冲清零号们(...参) : []),
  };
}

export const 包口 = agent口();
