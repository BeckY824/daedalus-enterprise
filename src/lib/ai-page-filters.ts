/**
 * 客户页筛选的协议白名单。只收条件，不接受SQL、权限或任意Prisma表达式。
 * triState（客户三态开着时的「全部回收状态」，P-界面-19 ①）：沉睡 / 待回收 / 暂缓回收中 / 不计时，三态关着当没筛（lib/enterprise/tri-state-list.ts 三态筛选条件）
 * phase / node（11-12 第 3 批「全部阶段」「全部进程」）：名下有一个我能看的、不在公海的项目在这个阶段 / 进程上的客户，和页面同一句（customers/query.ts 项目筛选条件，按 userId 认人）
 * xf（「更多筛选」按类型筛的那批，T-0171）：多选项的中文转码后很长，另放宽到 2000 字（同 lib/extra-filters.ts 最长）
 * 可多选的几项（T-0795，lib/multi-value.ts，最多 100 个值）同样放宽，到 5000 字
 */
const 长的: Record<string, number> = { xf: 2000, custStatus: 5000, channelId: 5000, source: 5000, level: 5000, country: 5000, node: 5000 };
export const 客户页面筛选键 = ["keyword", "grade", "followStatus", "decisionStatus", "salesOwnerId", "channelOwnerId", "createdWithin", "directOf", "batch", "pool", "country", "source", "level", "dept", "custStatus", "customerType", "channelId", "phase", "node", "triState", "xf"] as const;
export type 页面客户筛选 = Partial<Record<(typeof 客户页面筛选键)[number], string>>;
export function 收客户页面筛选(value: unknown): 页面客户筛选 | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result: 页面客户筛选 = {};
  for (const [key, val] of Object.entries(value)) {
    if (!(客户页面筛选键 as readonly string[]).includes(key) || typeof val !== "string" || val.length > (长的[key] ?? 200)) return null;
    const text = val.trim();
    if (text) result[key as keyof 页面客户筛选] = text;
  }
  return result;
}
