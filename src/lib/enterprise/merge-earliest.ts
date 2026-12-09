/**
 * 合并客户：创建人、客户来源渠道、渠道触点、客户分配四项，两家不同时取「建档更早」那家的值（E-1050，客户 12-08 答复）。
 * 本文件只放纯函数（不碰库、不取现在的时间），好单测。
 *
 * 「更早」按顺序判：
 *   ① 两家都有建档时间且不一样 → 比建档时间；
 *   ② 一家有一家空 → 空的算更晚；
 *   ③ 建档时间都空（或一样）→ 比各自名下最早关联记录时间（项目、联系人、首条沟通取最小），空的算更晚；
 *   ④ 关联记录也判不出 → 编号小的更早，只作参考，编号按数值比（去掉 NO. 前缀）（Even 12-08：编号不作为判「谁更早」的依据，降到最后）；
 *   都比不出 = 平，取值照旧不动（留下那家的）。
 */
export type 早晚材料 = {
  建档时间?: Date | null;
  /** 数字，或带 NO. 前缀的文字 */
  编号?: number | string | null;
  /** 名下最早关联记录时间（项目 createdAt、联系人 createdAt、首条沟通时间取最小）；第③档才需要 */
  最早关联?: Date | null;
};
export type 谁早 = "留下" | "并掉" | "平";

/** 编号取数值：数字、或去掉 NO. 前缀后全是数字的文字；其余（空、负、小数、非数字）= 比不出 */
export function 编号数值(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : /^\d+$/.test(v.trim().replace(/^NO\./i, "")) ? Number(v.trim().replace(/^NO\./i, "")) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

const 时 = (d: Date | null | undefined): number | null => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null);

/** 两个可空时间比早晚：有的比空的早；都有且不同比大小；都空或相等 = 平（下一档接着比） */
function 比时间(a: number | null, b: number | null): 谁早 {
  if (a !== null && b !== null) return a < b ? "留下" : a > b ? "并掉" : "平";
  if (a !== null) return "留下";
  if (b !== null) return "并掉";
  return "平";
}

/** 第③档要不要去查关联记录：前两档（建档时间）都判不出时才查 */
export function 要查关联记录(留下: 早晚材料, 并掉: 早晚材料): boolean {
  return 前两档(留下, 并掉) === "平";
}

function 前两档(留下: 早晚材料, 并掉: 早晚材料): 谁早 {
  return 比时间(时(留下.建档时间), 时(并掉.建档时间));
}

export function 谁建档更早(留下: 早晚材料, 并掉: 早晚材料): 谁早 {
  const 前 = 前两档(留下, 并掉);
  if (前 !== "平") return 前;
  const 关联 = 比时间(时(留下.最早关联), 时(并掉.最早关联));
  if (关联 !== "平") return 关联;
  const a = 编号数值(留下.编号);
  const b = 编号数值(并掉.编号);
  if (a !== null && b !== null && a !== b) return a < b ? "留下" : "并掉";
  return "平";
}

export const 取早四项 = ["创建人", "来源渠道", "渠道触点", "客户分配"] as const;
export type 取早项 = (typeof 取早四项)[number];
export type 取早值 = Record<取早项, string | null>;

/**
 * 四项取值：创建人、客户分配各自：两家不一样、且更早那家有值时才取它；更早那家是空的不拿空去盖有值的（不抹掉数据）。
 * 来源渠道 + 渠道触点成对取（P-渠道-08：公司资源 / 客户介绍时主渠道必须空，两格至少一个有值）：
 * 来源渠道真要换（两家不一样、更早那家两格有一格有值）才整组照搬它（含空的那格）；
 * 两家来源渠道一样（含都空）时只比触点：更早那家有值且不一样才取，空的不覆盖。两格都空才不动。
 * 返回要改成的格（只含两家真不一样的项，值 = 并掉那家的，渠道 / 触点可为 null）。平 / 更早是留下那家 = 不用改，返回空。
 */
export function 取早要改的(早: 谁早, 留下: 取早值, 并掉: 取早值): Partial<Record<取早项, string | null>> {
  const 改: Partial<Record<取早项, string | null>> = {};
  if (早 !== "并掉") return 改;
  const 有 = (v: string | null) => v !== null && v !== "";
  for (const k of ["创建人", "客户分配"] as const) if (留下[k] !== 并掉[k] && 有(并掉[k])) 改[k] = 并掉[k]!;
  if (留下.来源渠道 === 并掉.来源渠道) {
    if (留下.渠道触点 !== 并掉.渠道触点 && 有(并掉.渠道触点)) 改.渠道触点 = 并掉.渠道触点;
  } else if (有(并掉.来源渠道) || 有(并掉.渠道触点)) {
    for (const k of ["来源渠道", "渠道触点"] as const) if (留下[k] !== 并掉[k]) 改[k] = 并掉[k] || null;
  }
  return 改;
}

/** 合并框里「四项取早」那行说明：判不出先后（平）不能说按较早取，照实说按留下这家 */
export function 取早说明(按: 谁早, 不同: string[], 取: { 格: string; 值: string }[]): string {
  const 将是 = 取.map((x) => `${x.格}「${x.值 || "—"}」`).join("、");
  const 头 = 按 === "平" ? "判不出先后，按留下这家" : "按建档较早的那家取";
  return `${不同.join("、")}两家不一样：${头}，合并后将是 ${将是}。`;
}
