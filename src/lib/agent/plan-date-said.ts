/**
 * 计划时间有没有原话出处（T-1245）。模型出卡时照抄「日期依据」，在本轮原话或前几轮问句里找不到（含没填）就在卡上那句理由前请人核对。
 * 日期一律照留，不清空；拿不到原话的入口不判。早于今天的归 past-day.ts。
 */
const 去空格 = (话: string) => 话.normalize("NFKC").replace(/\s/g, "");

export function 注出处<T extends object>(卡: T, 说: { 问题?: string; 前问?: string[] }, 依据: unknown): T {
  const { kind, plannedAt, reason } = 卡 as { kind?: unknown; plannedAt?: unknown; reason?: string };
  if (kind !== "add_plan" || !plannedAt || !说.问题) return 卡;
  const d = typeof 依据 === "string" ? 去空格(依据) : "";
  if (d && [说.问题, ...(说.前问 ?? [])].some((话) => 去空格(话).includes(d))) return 卡;
  return { ...卡, reason: `请核对时间。${reason ?? ""}` };
}
