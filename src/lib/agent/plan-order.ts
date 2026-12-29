/** 几张跟进计划卡一起写时的先后：改期的最先，其余日期近的先写（它进项目下一步），没日期的排最后；别种卡原位不动（T-1364） */
export function 按日期近到远<T>(们: readonly T[], 卡of: (x: T) => { kind: string; plannedAt?: string; 改下一步?: unknown }): T[] {
  const 是计划 = (x: T) => 卡of(x).kind === "add_plan";
  // 标了改期的先写：旧日子先作废，剩下的才好比远近
  const 键 = (x: T) => `${卡of(x).改下一步 ? 0 : 1}${卡of(x).plannedAt || "9999"}`;
  const 排好 = 们.filter(是计划).sort((a, b) => 键(a).localeCompare(键(b)));
  let 下 = 0;
  return 们.map((x) => (是计划(x) ? 排好[下++] : x));
}

/** 卡上的改期标记只收三样都是字的（另记只认 true）；认不认由服务端写入时和库里核（plan-to-project） */
export function 改期标记(v: unknown) {
  const x = v as { 项目?: unknown; 事?: unknown; 时?: unknown } | null | undefined;
  return typeof x?.项目 === "string" && typeof x.事 === "string" && typeof x.时 === "string" ? { 改下一步: { 项目: x.项目.slice(0, 64), 事: x.事.slice(0, 200), 时: x.时.slice(0, 40), ...((x as { 另记?: unknown }).另记 === true ? { 另记: true } : {}), ...((x as { 只换日子?: unknown }).只换日子 === true ? { 只换日子: true } : {}) } } : {};
}

type 归卡 = { kind: string; customerId?: string; projectId?: string; subject?: string; 改下一步?: { 项目: string; 事: string; 时: string; 另记?: boolean } };
const 净 = (s: string | undefined) => (s ?? "").replace(/[\s\p{P}\p{S}]/gu, "");
const 对得上 = (a: string | undefined, b: string) => { const x = 净(a), y = 净(b); return !!x && !!y && (x.includes(y) || y.includes(x)); };

/**
 * 一批计划卡里同一件下一步（同项目同日子）只许一张带改期标记（T-1418）：事由和「原来那件」互相包含的那张唯一才归它。
 * 只有一张带标记、也没有别的卡对得上：照旧。没有或不止一张对得上：都不带，原来那件留着。
 */
export function 归改期<T>(们: readonly T[]): T[] {
  const 出 = [...们] as (T & 归卡)[];
  const 键 = (c: 归卡) => (c.kind === "add_plan" && c.改下一步 && !c.改下一步.另记 ? JSON.stringify([c.改下一步.项目, c.改下一步.时]) : "");
  for (const k of new Set(出.map(键).filter(Boolean))) {
    const 带 = 出.filter((c) => 键(c) === k);
    const 标 = 带[0].改下一步!;
    const 旁 = 出.filter((c) => c.kind === "add_plan" && !c.改下一步 && c.customerId === 带[0].customerId && (!c.projectId || c.projectId === 标.项目) && 对得上(c.subject, 标.事));
    const 中 = 带.filter((c) => 对得上(c.subject, c.改下一步!.事));
    const 归 = 中.length === 1 ? 中[0] : !中.length && 旁.length === 1 ? 旁[0] : null;
    if (!归 && 带.length === 1) continue;
    for (const c of [...带, ...旁]) {
      const i = 出.indexOf(c);
      if (c === 归) { if (!c.改下一步) 出[i] = { ...c, 改下一步: 标 }; }
      else if (c.改下一步) 出[i] = { ...c, 改下一步: undefined };
    }
  }
  return 出;
}
