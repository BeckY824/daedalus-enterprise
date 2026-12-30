/** 飞书「记下这条待办」的回执（T-1418）：一批几张计划卡时，项目下一步按最后写进去的那件说 */

export type 项目写 = { 项目: string; 件: string; 话: string };

export function 项目回执(写的: readonly 项目写[], 同批多张: boolean): string {
  if (!写的.length) return "";
  if (!同批多张) return `；${写的[0].话}`;
  // 同一个项目后写的把先写的顶掉或让过了，只说最后那件；不同项目各说各的
  const 末 = new Map(写的.map((x) => [x.项目, x]));
  return [...末.values()].map((x) => `；下一步现在是「${x.件}」：${x.话.replace("（没有另建客户跟进计划）", "")}`).join("");
}

/** 有计划卡被退回再看时：说现在的下一步，不说写了几条；别的卡有没写成的要说出来。败里含退回那张自己的原因（= 现状） */
export const 停下回执 = (现状: string, 略过: boolean, 成: number, 败: readonly string[]) => {
  const 别 = 败.filter((e) => e !== 现状);
  return `${现状}${略过 ? "；同批其余跟进计划这次也没记" : ""}${别.length ? `；另有 ${别.length} 条没写成：${别[0]}` : 成 ? "；别的待办已记下" : ""}`;
};
