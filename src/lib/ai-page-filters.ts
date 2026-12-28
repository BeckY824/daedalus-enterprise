/**
 * 客户页筛选的协议白名单。只收条件，不接受SQL、权限或任意Prisma表达式。
 * triState（客户三态开着时的「全部回收状态」，P-界面-19 ①）：沉睡 / 待回收 / 暂缓回收中 / 不计时，三态关着当没筛（lib/enterprise/tri-state-list.ts 三态筛选条件）
 * phase / node（11-12 第 3 批「全部阶段」「全部进程」）：名下有一个我能看的、不在公海的项目在这个阶段 / 进程上的客户，和页面同一句（customers/query.ts 项目筛选条件，按 userId 认人）
 * xf（「更多筛选」按类型筛的那批，T-0171）：多选项的中文转码后很长，另放宽到 2000 字（同 lib/extra-filters.ts 最长）
 * 可多选的几项（T-0795，lib/multi-value.ts，最多 100 个值）同样放宽，到 5000 字
 */
const 长的: Record<string, number> = { xf: 2000, custStatus: 5000, channelId: 5000, source: 5000, level: 5000, country: 5000, node: 5000 };
export const 客户页面筛选键 = ["keyword", "grade", "followStatus", "decisionStatus", "salesOwnerId", "channelOwnerId", "createdWithin", "directOf", "batch", "pool", "country", "source", "level", "dept", "custStatus", "customerType", "channelId", "phase", "node", "triState", "xf", "namePending", "scope", "idleDays", "recycleWithin"] as const;
/** 客户页地址栏里不算筛选的参数；手机号另有自己的说明，这里仍算没带上 */
const 客户页不是筛选: ReadonlySet<string> = new Set(["sort", "sortCurrency", "starTop", "page", "pageSize", "view", "new", "import", "hl"]);
/** 页面上有筛选、白名单里认不得：要照实告诉 AI 没带上，不能把结果说成当前页这批 */
export const 客户页有没带上 = (params: Iterable<[string, string]>) =>
  [...params].some(([k, v]) => !!v.trim() && !客户页不是筛选.has(k) && !(客户页面筛选键 as readonly string[]).includes(k));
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

/**
 * 公海页地址栏上的筛选（T-0828）→ 给人看的说法。和 pool/filters.ts 读公海页筛 的键一一对应（tests/ent-t0828-pool-page-scope.test.ts 对一遍）。
 * 认值在服务端做（lib/agent/pool-page-scope.ts）；不认识的参数也照样送过去，由那边说「没算进来」，不在这里悄悄丢掉
 */
export const 公海筛选说法: Readonly<Record<string, string>> = {
  keyword: "关键词", attr: "公海属性", quick: "入池方式", channelId: "客户来源", projChannel: "项目来源渠道", phase: "项目阶段",
  createdFrom: "项目创建时间起", createdTo: "项目创建时间止", phoneIncomplete: "号码不全", poolTag: "导入后未沟通即退回", hist: "显示历史导入",
  follow: "最后跟进时间", followFrom: "最后跟进时间起", followTo: "最后跟进时间止", batch: "导入批次", onlyNew: "不含补建的项目", open: "只看没结局的", ss: "数据核算起始时间", grade: "认领评级",
};
/** 地址栏里有、但不是筛选的：排序照带（列出来的先后和页面一样），翻页不带 */
export const 公海页不是筛选: ReadonlySet<string> = new Set(["sort", "page", "pageSize"]);
export type 公海页面筛选 = Record<string, string>;
/** 浏览器报上来的公海页筛选：最多 40 项，键 40 字、值 2000 字以内；形状不对 = null */
export function 收公海页面筛选(value: unknown): 公海页面筛选 | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const 项 = Object.entries(value);
  if (项.length > 40 || 项.some(([k, v]) => !k || k.length > 40 || typeof v !== "string" || v.length > 2000)) return null;
  return Object.fromEntries(项.map(([k, v]) => [k, (v as string).trim()]).filter(([k, v]) => v && k !== "page" && k !== "pageSize"));
}
/** query_metric / query_records 的「按本页」什么时候给：提示词（run.ts）、工具说明（tools.ts）、参数表（schemas.ts）都用这一句，不各写一份 */
export const 按本页说法 = "只在公海页上有用：要拿用户正在看的这一页（页面上这些）的客户、项目去数数、统计、排序时给 true，明说要全部 / 整个公海时给 false；问业绩、排名、自己名下、渠道、同事这些和这一页无关的不给，算的是全部";
