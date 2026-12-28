/** 超时链「这一轮超时过的人」（自 reply-overdue.ts 搬出，行为不变） */

/** 库里存的「这一轮超时过的人」 */
export function 读试过(json: string | null | undefined): string[] {
  try {
    const v: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : [];
  } catch {
    return [];
  }
}

/** 这一轮挑人时排除谁：超时过的 + 现负责人 */
export const 本轮排除 = (试过: readonly string[], 现负责人: string): string[] => [...new Set([...试过, 现负责人])];
