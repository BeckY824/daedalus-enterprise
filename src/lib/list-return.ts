/**
 * 列表记住位置 + 详情页「回到列表」（员工反馈 1A，11-16）：
 * 从客户列表、公海、项目（看板 / 列表）点进详情再回来，筛选、排序、页码、页签、滚动位置都还在。
 *
 * 筛选、排序、页码、页签本来就在地址栏（lib/url-filters.ts），看板 / 列表记在 cookie；丢的是「回哪个地址」和滚动位置：
 *   - 每种列表记住最近一次的完整地址（路径 + 查询串），详情页页头「回到列表」、从详情页点左栏「客户」「公海」都回这个地址
 *   - 滚动位置按种记着，从详情页回来（回到列表、左栏、浏览器后退）滚回去；从首页之类点左栏进来不滚
 * 记在 sessionStorage（一个标签页一份，关了就没）；存储被禁时退回这一页的内存，坏数据当没记。
 * 这里只有纯函数和读写，不碰界面；挂载和滚动在 components/ListReturn.tsx。
 */

/*
  11-20 用户：「之前筛选栏的保持，对其他页面也一样」——线索、渠道、联系人、跟进四张列表也记地址、滚动（29R 推广）。
  它们没有自己的详情页，点进去的是客户 / 项目详情：从那儿回来滚回原位，详情页「回到…」回最近看的那张列表
*/
export type 列表种 = "客户" | "公海" | "项目" | "线索" | "渠道" | "联系人" | "跟进";
export const 列表路径: Record<列表种, string> = {
  客户: "/customers",
  公海: "/pool",
  项目: "/projects",
  线索: "/leads",
  渠道: "/channels",
  联系人: "/contacts",
  跟进: "/follow-ups/plans",
};
const 全部列表种 = Object.keys(列表路径) as 列表种[];
export type 列表地址们 = Partial<Record<列表种, string>> & { 最近?: 列表种 };

const 地址键 = "crm:list-return:v1";
const 滚动键 = "crm:list-return-y:v1";

/** 路径 → 哪种列表；不是这几张列表的返回 null（详情、新建、交接这些子路径都不算） */
export function 列表种of(pathname: string): 列表种 | null {
  return 全部列表种.find((种) => 列表路径[种] === pathname) ?? null;
}

/** 左栏那一项的路径 → 它对应的列表种（企业版左栏：客户、公海、渠道；项目页入口 11-12 去掉了，团队版还有） */
export const 左栏列表种 = (key: string): 列表种 | null => 列表种of(key);

/** /projects 下面不是项目详情的几个子页 */
const 项目子页 = new Set(["new", "handover", "attach"]);

/** 客户详情 /customers/<id>、项目详情 /projects/<id>：从这儿回列表才滚回原位、左栏才回记住的地址 */
export function 是详情页(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const m = /^\/(customers|projects)\/([^/]+)$/.exec(pathname);
  if (!m) return false;
  return !(m[1] === "projects" && 项目子页.has(m[2]));
}

/** 客户 / 项目下面长得像详情、其实是工作页的几条（疑似重复、合并申请、冷项目） */
const 工作子页 = new Set(["/customers/dupes", "/customers/merge-requests", "/projects/cold"]);
/** 一条记录的页（客户详情、项目详情）：归哪一项看从哪点进来的（T-0903）；是详情页 那几条误认的工作页不算 */
export const 是记录页 = (pathname: string | null | undefined): boolean => 是详情页(pathname) && !工作子页.has(pathname!);

/** 地址上的页码（没写 = 第 1 页；乱写的也当第 1 页） */
export function 页码of(href: string): number {
  const i = href.indexOf("?");
  if (i < 0) return 1;
  const n = Number(new URLSearchParams(href.slice(i + 1)).get("page"));
  return Number.isInteger(n) && n > 1 ? n : 1;
}

/**
 * 「返回客户列表（第 3 页）」：第 1 页不写页码；客户跟着业务叫法；
 * 线索跟着页名（企业版项目模式页名、页头都叫「新线索」，#381 实操：原来写「回到线索列表」对不上）
 */
export function 回列表文字(种: 列表种, href: string, 客户叫法 = "客户", 线索叫法 = "线索"): string {
  const 名 = 种 === "客户" ? `${客户叫法}列表` : 种 === "公海" ? "公海" : 种 === "跟进" ? "跟进计划" : 种 === "线索" ? `${线索叫法}列表` : `${种}列表`;
  const 页 = 页码of(href);
  return `返回${名}${页 > 1 ? `（第 ${页} 页）` : ""}`;
}

/** 只认站内这几张列表的地址，防坏数据把人带去别处 */
function 合法地址(种: 列表种, href: unknown): href is string {
  if (typeof href !== "string" || href.length > 4000) return false;
  const path = href.split("?")[0];
  return 列表种of(path) === 种;
}

/*
  按人分（#381 审查）：同一个标签页里退出换人、演示换人，下一个人不能带上上一个人的勾选、筛选、记住的列表地址。
  外壳（AppShell）每次渲染先报一声现在是谁（设列表主人），所有键后面挂上这个人；退出时 清列表记忆 再整个清掉
*/
let 主人 = "";
/** 外壳报现在登录的是谁（渲染时调，幂等）；没报过（单测、登录页）就是空，键不带人 */
export function 设列表主人(id: string | null | undefined) {
  主人 = id ?? "";
}
/** 现在报的是谁（客户详情「上一条 / 下一条」的游标记下它，换了人就作废） */
export const 列表主人 = (): string => 主人;
/** 这个人的键：本模块的三份记忆、list-keep 的会话偏好（useListKeep）都走它 */
export const 带人 = (键: string): string => (主人 ? `${键}@${主人}` : 键);

/** 本模块所有键的前缀（含带人的）；local-pref 的列表筛选键前缀是 list-keep: */
const 列表键前缀 = ["crm:list-return", "crm:list-pick", "list-keep:"];

const 内存: Record<string, string> = {};
function 读(键: string): string | null {
  键 = 带人(键);
  try {
    const v = window.sessionStorage.getItem(键);
    if (v !== null) return v;
  } catch {
    /* 存储被禁：用这一页的内存 */
  }
  return 内存[键] ?? null;
}
function 写(键: string, v: string) {
  键 = 带人(键);
  内存[键] = v;
  try {
    window.sessionStorage.setItem(键, v);
  } catch {
    /* 存不了就只留内存 */
  }
}

/* 进设置前最后停的那一页（设置页顶部返回用，T-1100）；设置页自己不记 */
const 设置前键 = "crm:list-return-before:v1";
export function 记进设置前(href: string) {
  if (站内(href) && !/^\/settings([/?#]|$)/.test(href)) 写(设置前键, href);
}
export const 进设置前 = (): string => {
  const v = 读(设置前键);
  return v && 站内(v) ? v : "";
};

/** 退出时清掉列表记的东西（这个标签页里所有人的：地址、滚动、勾选、横滚、筛选），内存兜底一起清；local-pref 那边的缓存另清（清会话偏好） */
export function 清列表记忆() {
  for (const k of Object.keys(内存)) delete 内存[k];
  try {
    const 存 = window.sessionStorage;
    const 要删: string[] = [];
    for (let i = 0; i < 存.length; i++) {
      const k = 存.key(i);
      if (k && 列表键前缀.some((p) => k.startsWith(p))) 要删.push(k);
    }
    for (const k of 要删) 存.removeItem(k);
  } catch {
    /* 存储被禁：只有内存，上面清过了 */
  }
}

/*
  什么时候还原（#381 审查：和客户列表对齐）：从详情页回来、浏览器后退 / 前进、刷新才还原；
  从左栏、首页之类点进来回默认。外壳的 ListMemory 每换一次路径报一声（记进入），后退由 popstate 先报（记后退）。
  列表页里的组件挂上时问 进来可还原：那一下 ListMemory 可能还没报新路径（子组件的 effect 先跑），也可能已经报过（先出了 loading），两种都认
*/
export type 归 = { 左: string; 底: string };
const 没归: 归 = { 左: "", 底: "" };
let 路: { 现: string | null; 前: string | null; 现后退: boolean; 归: 归; 左栏根: string | null; 左栏栏?: "左" | "底" } = { 现: null, 前: null, 现后退: false, 归: 没归, 左栏根: null };
let 待后退 = false;
/** 刚点了左栏 / 手机底栏的哪一项、要去哪（T-0903，见文件末尾）；页一换就用掉 */
let 待左栏: { path: string; 根: string; 栏: "左" | "底" } | null = null;
/** 记的是 /projects/<id>、服务端转去了客户页：两头都是记录页也算对上 */
const 对上 = (p: string): boolean => !!待左栏 && (待左栏.path === p || (是记录页(待左栏.path) && 是记录页(p)));
export function 记后退() {
  待后退 = true;
}
export function 记进入(pathname: string, 自然: 归 = 没归) {
  if (路.现 === pathname) {
    /*
      同一路径里只换了查询串（含 popstate 退回同一路径，#381 复审）：前一页不变；这一页算不算「后退来的」只增不减
      （后退到同一路径照样认；进来时是后退的，换筛选之后也还认），待后退 用掉清掉，免得留到下一次从左栏进别的列表被误判
    */
    路 = { ...路, 现后退: 路.现后退 || 待后退 };
    待后退 = false;
    return;
  }
  const 归 = 归属(pathname, 自然);
  const 回 = 对上(pathname);
  // 点左栏回到上次停的那页，和「后退」一样算回来：筛选、勾选、上一条 / 下一条照样还原
  路 = { 前: 路.现, 现: pathname, 现后退: 待后退 || 回, 归, 左栏根: 回 ? 待左栏!.根 : null, 左栏栏: 回 ? 待左栏!.栏 : undefined };
  待后退 = false;
  待左栏 = null;
  来时直达 = 直达 || 回;
  直达 = false;
  打不开 = "";
  if (是记录页(pathname)) 存归属(pathname, 归);
}
/** 这一页是整页刷新 / 浏览器前进后退进来的（不是新开、不是输地址） */
function 是刷新(): boolean {
  try {
    const t = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type;
    return t === "reload" || t === "back_forward";
  } catch {
    return false;
  }
}
/**
 * pathname 要调用方传（usePathname()）：Next 16 在提交阶段才改地址栏（app-router 的 HistoryUpdater 用 useInsertionEffect），
 * 页面预热过、不先出 loading 时，渲染那一下 window.location 还是上一页，拿它判会反过来（#381 复审）
 */
export function 进来可还原(pathname: string): boolean {
  const 已报 = 路.现 === pathname;
  const 从 = 已报 ? 路.前 : 路.现;
  const 后退 = 已报 ? 路.现后退 : 待后退 || 对上(pathname);
  if (从 === null) return 后退 || 是刷新();
  // 在一位的详情里从通知、搜索、AI 面板打开另一位：是新点开的，不套上回那位的沟通筛选（要看的那条可能正好被筛掉）
  return 后退 || (是详情页(从) && !(直达 && !已报 && 是记录页(pathname)));
}

function 解析<T extends object>(raw: string | null): T {
  if (!raw) return {} as T;
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

/** 记住的地址原样串（给 useSyncExternalStore 当快照：串不变就不重渲染） */
export const 地址快照 = (): string => 读(地址键) ?? "";

/** 把快照串解成地址表；不合法的项丢掉 */
export function 解析地址们(raw: string): 列表地址们 {
  const v = 解析<Record<string, unknown>>(raw);
  const out: 列表地址们 = {};
  for (const 种 of 全部列表种) if (合法地址(种, v[种])) out[种] = v[种] as string;
  if (typeof v.最近 === "string" && out[v.最近 as 列表种]) out.最近 = v.最近 as 列表种;
  return out;
}

const 听的 = new Set<() => void>();
/** 订阅地址变化：只有这个标签页自己写的（sessionStorage 本来就一个标签页一份） */
export function 订阅地址(cb: () => void): () => void {
  听的.add(cb);
  return () => void 听的.delete(cb);
}

/** 记下这种列表现在的地址，也记成「最近看的列表」 */
export function 记地址(种: 列表种, href: string) {
  if (!合法地址(种, href)) return;
  const 旧 = 地址快照();
  // 解析地址们 按固定顺序出键，再走一遍，串才稳定（同样的地址不重写、不通知）
  const 新 = JSON.stringify(解析地址们(JSON.stringify({ ...解析地址们(旧), [种]: href, 最近: 种 })));
  if (新 === 旧) return;
  写(地址键, 新);
  for (const cb of 听的) cb();
}

/** 滚动位置：按种记，带着当时的地址（地址不一样就不滚，免得翻到别的页还滚到老位置）。滚动时常写，不通知订阅的 */
export function 读滚动(种: 列表种): { href: string; y: number } | null {
  const v = 解析<Record<string, unknown>>(读(滚动键))[种] as { href?: unknown; y?: unknown } | undefined;
  if (!v || typeof v.href !== "string" || typeof v.y !== "number" || !Number.isFinite(v.y) || v.y < 0) return null;
  return { href: v.href, y: v.y };
}
export function 记滚动(种: 列表种, href: string, y: number) {
  const 全 = 解析<Record<string, unknown>>(读(滚动键));
  写(滚动键, JSON.stringify({ ...全, [种]: { href, y: Math.max(0, Math.round(y)) } }));
}

/*
  勾选和横向滚动（29R，11-20 员工反馈：「点进去再退出来，之前勾选设置的页面就全乱了」「刷新之后，之前设置的东西就没了」）：
  列表组件（components/DataList.tsx，给了 回来还原 的那几张）一挂上就按「这张表 + 这个地址」读回勾选和横滚位置。
  地址不一样（换了筛选、翻了页）就不还原：勾选只认眼前的行（list-select.ts 只留当前行）。
  和上面一样记在 sessionStorage（一个标签页一份，刷新还在、关了就没），存储被禁时退回这一页的内存，坏数据当没记。
*/
const 勾选键 = "crm:list-pick:v1";
/** 本地 = 在浏览器里分页的表（联系人、渠道）记的第几页、每页几条；服务端分页的表页码在地址栏里 */
export type 勾选记忆 = { href: string; ids: string[]; x: number; 本地?: { 当前: number; 每页: number } };

/** 地址栏现在的地址（路径 + 规整过的查询串，和 ListMemory 记的同一个写法） */
export function 当前列表地址(): string {
  if (typeof window === "undefined") return "";
  const q = new URLSearchParams(window.location.search).toString();
  return q ? `${window.location.pathname}?${q}` : window.location.pathname;
}

function 读勾选表(): Record<string, unknown> {
  return 解析<Record<string, unknown>>(读(勾选键));
}

/** 这张表在这个地址上记的勾选和横滚；没记过、地址对不上、坏数据都返回 null */
export function 读勾选(表: string, href: string): 勾选记忆 | null {
  const v = 读勾选表()[表] as { href?: unknown; ids?: unknown; x?: unknown } | undefined;
  if (!v || v.href !== href) return null;
  const ids = Array.isArray(v.ids) ? v.ids.filter((x): x is string => typeof x === "string").slice(0, 1000) : [];
  const x = typeof v.x === "number" && Number.isFinite(v.x) && v.x > 0 ? Math.round(v.x) : 0;
  const 本 = (v as { 本地?: { 当前?: unknown; 每页?: unknown } }).本地;
  const 正整数 = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 10000;
  return 本 && 正整数(本.当前) && 正整数(本.每页) ? { href, ids, x, 本地: { 当前: 本.当前 as number, 每页: 本.每页 as number } } : { href, ids, x };
}

function 写勾选(表: string, 记忆: 勾选记忆) {
  写(勾选键, JSON.stringify({ ...读勾选表(), [表]: 记忆 }));
}

/** 这张表记的勾选、横滚、本地页整条清掉：判定不还原时调，免得接着一刷新旧勾选又冒出来、被算进批量（#381 复审） */
export function 清勾选(表: string) {
  const 全 = 读勾选表();
  if (!(表 in 全)) return;
  delete 全[表];
  写(勾选键, JSON.stringify(全));
}

/** 勾选变了就记；同一个地址上的横滚位置留着，换了地址横滚归零 */
export function 记勾选(表: string, href: string, ids: readonly string[]) {
  const 旧 = 读勾选(表, href);
  写勾选(表, { ...旧, href, ids: ids.slice(0, 1000), x: 旧?.x ?? 0 });
}

/** 表格横着滚了就记；同一个地址上的勾选留着，换了地址勾选清空 */
export function 记横滚(表: string, href: string, x: number) {
  const 旧 = 读勾选(表, href);
  写勾选(表, { ...旧, href, ids: 旧?.ids ?? [], x: Number.isFinite(x) && x > 0 ? Math.round(x) : 0 });
}

/** 浏览器里分页的表翻了页、换了每页条数就记；同一个地址上的勾选、横滚留着 */
export function 记本地页(表: string, href: string, 当前: number, 每页: number) {
  const 旧 = 读勾选(表, href);
  写勾选(表, { href, ids: 旧?.ids ?? [], x: 旧?.x ?? 0, 本地: { 当前, 每页 } });
}

/*
  客户详情「上一条 / 下一条」（E-332）：从客户列表点进客户详情时，记下那张列表当时的完整地址和这一位在第几页；
  按箭头换到的那几位也记进 位（id → 第几页），刷新、后退回到它们照样认。别处进来（公海、项目、搜索、通知、直接开链接）一律清掉、不摆箭头。
  这一期只做客户列表（客户口径）。和上面三份记忆同一个前缀，退出时 清列表记忆 一并清
*/
const 详情来源键 = "crm:list-return-nav:v1";
export type 详情来源 = { href: string; 位: Record<string, number> };
const 位上限 = 300;

export function 读详情来源(): 详情来源 | null {
  const v = 解析<Record<string, unknown>>(读(详情来源键));
  if (!合法地址("客户", v.href) || !v.位 || typeof v.位 !== "object" || Array.isArray(v.位)) return null;
  const 位: Record<string, number> = {};
  for (const [id, p] of Object.entries(v.位 as Record<string, unknown>)) if (typeof p === "number" && Number.isSafeInteger(p) && p > 0) 位[id] = p;
  return { href: v.href as string, 位 };
}

/** 记下来源；位 只留最近的 位上限 位（一直按箭头翻也不无限长） */
export function 记详情来源(v: 详情来源) {
  const ids = Object.keys(v.位);
  const 位 = ids.length > 位上限 ? Object.fromEntries(ids.slice(-位上限).map((id) => [id, v.位[id]])) : v.位;
  写(详情来源键, JSON.stringify({ href: v.href, 位 }));
}

export function 清详情来源() {
  写(详情来源键, "");
}

/** 进到 pathname 之前在哪一页、这一下是不是刷新 / 后退前进（和 进来可还原 同一套判定） */
export function 进来的前一页(pathname: string): { 从: string | null; 刷新或后退: boolean } {
  const 已报 = 路.现 === pathname;
  const 从 = 已报 ? 路.前 : 路.现;
  // 是刷新 看的是整页那一次载入，只在这是标签页里第一页（从 = null）时才算数
  return { 从, 刷新或后退: (已报 ? 路.现后退 : 待后退 || 对上(pathname)) || (从 === null && 是刷新()) };
}

/**
 * 这一位客户详情算不算「从客户列表进来的」，算的话是哪张列表（纯函数，单测直接调）：
 *   - 前一页是客户列表：新记一份，这一位在那张列表地址上的那一页
 *   - 前一页是客户详情（按箭头换过来的）或刷新 / 后退：记的里头有这一位才认
 *   - 别的（公海、项目、搜索、首页、新开的链接）：不算
 */
export function 定详情来源(id: string, 前: { 从: string | null; 刷新或后退: boolean }, 记的: 详情来源 | null, 地址们: 列表地址们): 详情来源 | null {
  if (前.从 === 列表路径.客户) {
    const href = 地址们.客户 ?? 列表路径.客户;
    return { href, 位: { [id]: 页码of(href) } };
  }
  const 从详情 = !!前.从 && /^\/customers\/[^/]+$/.test(前.从);
  if (记的 && 记的.位[id] && (从详情 || 前.刷新或后退)) return 记的;
  return null;
}

export const 现在滚到 = () => window.scrollY || document.scrollingElement?.scrollTop || 0;

/**
 * 滚回 y：列表的数据可能还在路上（loading 骨架先出来），页面不够高就等，最多等 滚回最多等毫秒（15 秒）；
 * 人自己动了（滚轮、触摸、按键、按下鼠标）立刻停，不跟人抢
 */
/*
  T-0452：原来只等 3 秒。CI 慢机上（登录 19 秒、进详情 15 秒）回到列表后数据 3.5 秒才出来，滚回已经放弃、位置停在 0；
  慢网、冷启动的真人同理。等的上限放宽到 15 秒；人动了、离开这页（清理）照旧立刻停，不跟人抢
*/
export const 滚回最多等毫秒 = 15000;
/*
  T-0645：项目列表回来滚不回去。项目页服务端取数 + 看板按需加载慢，列表行出来得比客户列表晚；等的时钟从「列表行出来」才起算（就绪），
  行迟迟不出来也有总上限，不无限等
*/
export const 滚回总上限毫秒 = 30000;
/** 列表的行已画出来：表格行、手机卡片、看板卡片（看板视图没有表格行，认 .pipe-card，否则时钟一直不起算） */
export const 列表行选择器 = "tr.ant-table-row, [data-row-key], .pipe-card";
export const 列表行已出现 = (doc: { querySelector(s: string): unknown }): boolean => !!doc.querySelector(列表行选择器);
/**
 * 内容比离开时短（沟通少了、筛选没了）就滚不到原位：给了 短了就停 时，数据到了、整页高矮 这么久没再变，就停在能到的最近处，不每帧一直重试到上限
 */
export const 高矮稳住毫秒 = 3000;
const 还在加载 = ".skel, .ant-skeleton, .ant-spin-spinning, [aria-busy='true']";
export const 没在加载 = (): boolean => !document.querySelector(还在加载);
export function 滚回(y: number, 完了: () => void, now: () => number = () => performance.now(), 就绪: () => boolean = () => true, 内们: readonly 内滚[] = [], 短了就停 = false): () => void {
  let 高矮 = "";
  let 稳于 = 0;
  let 停 = false;
  let 够到了 = 0;
  const 开始 = now();
  let 就绪于: number | null = null;
  const 人动了 = () => (停 = true);
  const 事件 = ["wheel", "touchstart", "keydown", "mousedown"] as const;
  for (const e of 事件) window.addEventListener(e, 人动了, { passive: true, capture: true });
  const 收 = () => {
    for (const e of 事件) window.removeEventListener(e, 人动了, { capture: true });
    完了();
  };
  let 帧 = 0;
  const 一步 = () => {
    if (就绪于 === null && 就绪()) 就绪于 = now();
    if (停 || now() - 开始 > 滚回总上限毫秒 || (就绪于 !== null && now() - 就绪于 > 滚回最多等毫秒)) return 收();
    const 最多 = (document.scrollingElement?.scrollHeight ?? 0) - window.innerHeight;
    const 内到 = 内们.length === 0 || 放内滚(内们);
    if (最多 >= y - 1) {
      window.scrollTo(0, y);
      // 到了再看两帧：Next 换页、表格撑开时可能又被顶回去
      if (内到 && Math.abs(现在滚到() - y) <= 2 && ++够到了 >= 3) return 收();
    }
    if (短了就停) {
      const 这时 = [最多, ...[...document.querySelectorAll(内滚容器)].map((e) => e.scrollHeight)].join();
      if (这时 !== 高矮 || !没在加载()) {
        高矮 = 这时;
        稳于 = now();
      } else if (就绪于 !== null && now() - 稳于 >= 高矮稳住毫秒) {
        if (最多 > 0 && 最多 < y - 1) window.scrollTo(0, 最多);
        return 收();
      }
    }
    帧 = requestAnimationFrame(一步);
  };
  帧 = requestAnimationFrame(一步);
  return () => {
    停 = true;
    cancelAnimationFrame(帧);
    收();
  };
}

/*
  左栏每一项记住上次停在哪（T-0903，用户 12-23：「例如用户本来在一个客户详情页，然后他点到首页了，然后他点回客户就应该是他之前那个状态页……对于所有页面都是一样的」）：
    - 每一项各记自己最后停的完整地址（去掉一次性参数）；从别的项点过来回到那里，已经在这一项里再点回它的最外层
    - 记录页（客户 / 项目详情）归「从哪一项点进去的」：公海点进去的算公海，左栏也亮公海，不覆盖客户那一项。
      通知、搜索、收藏、首页、直接开链接进来的没有来处，算客户（按路径本来亮的那一项）
    - 手机底栏另记一份（键前面加 m:）：它的「待办」「客户」和左栏分法不一样
  键都带 crm:list-return 前缀、按人分：退出、换人、切换视图时 清列表记忆 一并清；关掉标签页就没
*/
const 导航键 = "crm:list-return-rail:v1";
const 归属键 = "crm:list-return-own:v1";
const 页位键 = "crm:list-return-at:v1";

/** 只在打开那一下用的参数：不记，回来不再弹窗、不重做动作。加新的一次性参数要加进这里 */
const 一次性参数 = ["landed", "new", "import", "do", "focus", "giveup", "merged", "crec", "frec", "建项目", "hl", "highlight"];
/** 只在某一页是一次性的：首页 ?q= 是带来的一句问话，异议页 ?o= / ?j= 直接打开一条，计划页 ?customer= 是新建时预填谁 */
const 页内一次性: Record<string, string[]> = { "/dashboard": ["q"], "/objections": ["o", "j"], "/follow-ups/plans": ["customer"] };
export function 去一次性(href: string): string {
  const [path, 查 = ""] = href.split("#")[0].split("?");
  const q = new URLSearchParams(查);
  for (const k of [...一次性参数, ...(页内一次性[path] ?? [])]) q.delete(k);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

const 站内 = (v: unknown): v is string => typeof v === "string" && v.length <= 4000 && /^\/(?![/\\])/.test(v);

export const 导航快照 = (): string => 读(导航键) ?? "";
/** 键 = 左栏那一项的路径（手机底栏前面加 m:）；「外:」开头的是这一项最外层那页（记录页里再点这一项回它） */
export function 解析导航(raw: string): Record<string, string> {
  return Object.fromEntries(Object.entries(解析<Record<string, unknown>>(raw)).filter((x): x is [string, string] => 站内(x[1])));
}
export function 记一项(键: string, href: string) {
  if (!键 || !站内(href)) return;
  const 表 = 解析导航(导航快照());
  if (表[键] === href) return;
  写(导航键, JSON.stringify({ ...表, [键]: href }));
  for (const cb of 听的) cb();
}
/** 眼前这一页打不开：在它上面点别处时不再把它记回来 */
let 打不开 = "";
/** 人停在这一页：记到它归的那一项名下（左栏一份、手机底栏一份） */
export function 记导航(谁: 归, pathname: string, href: string) {
  if (pathname === 打不开) return;
  for (const [键, 根] of [[谁.左, 谁.左], [谁.底 && `m:${谁.底}`, 谁.底]]) {
    记一项(键, href);
    if (根 === pathname) 记一项(键 && `外:${键}`, href);
  }
}
/** 这一页打不开了：哪一项记着它都忘掉，下次点回列表 */
export function 忘导航(pathname: string) {
  打不开 = pathname;
  const 表 = 解析导航(导航快照());
  const 留 = Object.entries(表).filter(([, href]) => href.split("?")[0] !== pathname);
  if (留.length === Object.keys(表).length) return;
  写(导航键, JSON.stringify(Object.fromEntries(留)));
  for (const cb of 听的) cb();
}

/** 直达：最后一下点在不属于这一页的地方（搜索、通知、收藏、名单），打开的记录不算这一页点进去的。来时直达：换到现在这一页的那一下是不是这种（记进入 里存下，直达 随即清掉） */
let 直达 = false, 来时直达 = false;
export const 来时是直达 = (): boolean => 来时直达;
export const 记直达 = (v: boolean) => void (直达 = v);

const 归属表 = () => 解析<Record<string, Partial<归>>>(读(归属键));
function 存归属(pathname: string, 谁: 归) {
  const { [pathname]: _旧, ...其余 } = 归属表();
  写(归属键, JSON.stringify(Object.fromEntries([...Object.entries(其余).slice(-99), [pathname, 谁]])));
}
/** 首页是中转、设置和记录无关：从这两处点进去的记录按路径本来的那一项算 */
const 不留人 = new Set(["", "/dashboard", "/settings"]);
/** 这一页归哪一项（自然 = 按路径本来亮的）。换页那一下 记进入 可能还没报，两种都认（同 进来可还原） */
export function 归属(pathname: string, 自然: 归): 归 {
  if (!是记录页(pathname)) return 自然;
  const 定 = (栏: "左" | "底"): string => {
    if (路.现 === pathname) return 路.归[栏] || 自然[栏];
    if (对上(pathname)) return 待左栏!.栏 === 栏 ? 待左栏!.根 : 自然[栏];
    if (待后退 || (路.现 === null && 是刷新())) return 归属表()[pathname]?.[栏] || 自然[栏];
    return 直达 || 路.现 === null || 不留人.has(路.归[栏]) ? 自然[栏] : 路.归[栏];
  };
  return { 左: 定("左"), 底: 定("底") };
}

/** 点了左栏 / 底栏的一项（新开标签页的那种点法不要报） */
export function 记左栏去(href: string, 根: string, 栏: "左" | "底" = "左") {
  const path = href.split("?")[0];
  直达 = false;
  if (路.现 !== path) return void (待左栏 = { path, 根, 栏 });
  // 两项停在同一条记录上：地址不变，只换成归点的这一项、左栏跟着亮过去
  待左栏 = null;
  if (!是记录页(path)) return;
  路 = { ...路, 归: { ...路.归, [栏]: 根 } };
  存归属(path, 路.归);
  for (const cb of 听的) cb();
}
/** 点了别的站内链接（或跳去别处）：刚才点左栏那一下作废，新开的这页不归到那一项（新页慢、人又点了正文里另一位时） */
export function 改去(href: string) {
  if (待左栏 && 待左栏.path !== href.split(/[?#]/)[0]) 待左栏 = null;
}
/** 设置页有没存的改动时把点击拦在半路（SettingsView），左栏自己的 记左栏去 没跑到：先记下点的是哪一项，「放弃并离开」真走之前补报 */
let 拦下的: { 根: string; 栏: "左" | "底" } | null = null;
export function 拦左栏(a: Element) {
  const 根 = a.getAttribute("data-nav-key");
  拦下的 = 根 ? { 根, 栏: a.closest(".m-bottom-nav") ? "底" : "左" } : null;
}
export function 补左栏去(href: string) {
  if (拦下的) 记左栏去(href, 拦下的.根, 拦下的.栏);
  拦下的 = null;
}
/** 这一页是点左栏回到上次停的地方：回那一项的路径；不是就 null */
export const 左栏回来的根 = (pathname: string): string | null => (路.现 === pathname ? 路.左栏根 : 对上(pathname) ? 待左栏!.根 : null);
/** 记录打不开时送回哪：这一项最外层上次的完整地址（复盘、开票这些不在「列表种」里的也带着筛选），没记过才是光路径 */
export function 送回地址(根: string): string {
  const 栏 = 待左栏 ? 待左栏.栏 : 路.左栏栏;
  const 种 = 列表种of(根);
  return 解析导航(导航快照())[`外:${栏 === "底" ? "m:" : ""}${根}`] ?? (种 && 解析地址们(地址快照())[种]) ?? 根;
}

/** 「回到…」跟着这一项走：从公海那项回来的写「回到公海」，不写最近看过的别的列表 */
export function 改最近(根: string) {
  const 种 = 列表种of(根);
  const 表 = 解析地址们(地址快照());
  if (!种 || !表[种] || 表.最近 === 种) return;
  // 线索、联系人、跟进、项目四张都算在「客户」那一项里：最近看的是它们就不改
  if (种 === "客户" && 表.最近 !== "公海" && 表.最近 !== "渠道") return;
  记地址(种, 表[种]);
}

/** 记录页在电脑上一屏高、各栏自己滚：[第几个容器, 滚到多少] */
export type 内滚 = readonly [number, number];
const 内滚容器 = ".rec-page > .rec, .rec-rail, .rec-col, .rec-right, .rec-zone, .cd-zb, .cd-mid, .cd-side, .proj-2col, .proj-main, .proj-side, #project-follow-body";
export const 内滚位 = (): 内滚[] => [...document.querySelectorAll(内滚容器)].map((e, i) => [i, Math.round(e.scrollTop)] as const).filter(([, t]) => t > 0);
/** 都放到位了才回 true；内容还没撑够高的下一帧再放 */
function 放内滚(们: readonly 内滚[]): boolean {
  const 有 = document.querySelectorAll(内滚容器);
  let 全到 = true;
  for (const [i, t] of 们) {
    const e = 有[i];
    if (e) e.scrollTop = t;
    if (!e || Math.abs(e.scrollTop - t) > 2) 全到 = false;
  }
  return 全到;
}
/** 位置表的键：路径 + 查询串的摘要。搜索词、号码在查询串里，不原样留在这张表上（留最近 40 页，搜过的会攒着） */
function 页位名(href: string): string {
  const [path, 查 = ""] = href.split("?");
  if (!查) return path;
  let h = 0x811c9dc5;
  for (let i = 0; i < 查.length; i++) h = Math.imul(h ^ 查.charCodeAt(i), 0x01000193) >>> 0;
  return `${path}?${h.toString(36)}`;
}
/** 每个地址滚到哪（留最近 40 页） */
export function 记页位(地址: string, y: number, 内: 内滚[]) {
  const href = 页位名(地址);
  const { [href]: _旧, ...其余 } = 解析<Record<string, unknown>>(读(页位键));
  写(页位键, JSON.stringify(Object.fromEntries([...Object.entries(其余).slice(-39), [href, { y: Math.max(0, Math.round(y)), 内 }]])));
}
export function 读页位(href: string): { y: number; 内: 内滚[] } | null {
  const v = 解析<Record<string, { y?: unknown; 内?: unknown }>>(读(页位键))[页位名(href)];
  if (!v || typeof v.y !== "number" || !Number.isFinite(v.y) || v.y < 0) return null;
  const 内 = Array.isArray(v.内) ? v.内.filter((x): x is 内滚 => Array.isArray(x) && typeof x[0] === "number" && typeof x[1] === "number") : [];
  return { y: v.y, 内 };
}
