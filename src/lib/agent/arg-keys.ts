/**
 * 写卡工具的参数键归一：真模型（deepseek-v4.1-flash）会把中文参数键写成英文（目标 → target、改 → changes），工具只读中文键就出不了卡。
 * 只改键名：不改值、不补默认；归一完照旧走工具自己的校验、出确认卡，人确认才写。
 * 名单只收真模型写过的，或含义唯一、撞不到这个工具别的参数的（如 原因 不收 reason：reason 是「一句话理由」那一格）。
 * query_records 的键另有一套（query.ts 规整入参），不在这里。
 */
import type { Tool } from "./tools";

const 下一步时间写法 = ["nextStepTime", "nextAt"] as const;

/** 工具名 → 中文键 → 认的英文写法（靠前的优先） */
export const 参数键别名: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  propose_project_node: { 目标: ["target"], 签约日期: ["signDate"] },
  propose_project_followup: { 下一步: ["nextStep"], 下一步时间: 下一步时间写法 },
  propose_blocker_add: { 卡点类型: ["blockerType", "cardType"], 影响等级: ["impactLevel"], 阻碍原因: ["blockReasons", "blockers"], 下一步: ["nextStep"], 下一步时间: 下一步时间写法 },
  propose_lead_verify: { 判: ["judge"], 说明: ["explanation"], 无效原因: ["invalidReason"], 下一步时间: 下一步时间写法 },
  propose_contact_update: { 改: ["changes"] },
};

const 空着 = (v: unknown) => v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);

/** 中文键空着、英文写法有值：把值原样挪到中文键下。中文键有值的不动；名单外的键原样留着 */
export function 归一参数键(工具名: string, args: Record<string, unknown>): Record<string, unknown> {
  const 表 = Object.hasOwn(参数键别名, 工具名) ? 参数键别名[工具名] : undefined;
  if (!表) return args;
  const 出 = { ...args };
  for (const [中, 英们] of Object.entries(表)) {
    if (!空着(出[中])) continue;
    const 英 = 英们.find((k) => Object.hasOwn(出, k) && !空着(出[k]));
    if (!英) continue;
    出[中] = 出[英];
    delete 出[英];
  }
  return 出;
}

/** 包在工具 run 外面：首页 AI、直连、测试直接调 run 都从这一处过 */
export const 认英文键 = (t: Tool): Tool => ({ ...t, run: (a, ctx) => t.run(归一参数键(t.name, a), ctx) });
