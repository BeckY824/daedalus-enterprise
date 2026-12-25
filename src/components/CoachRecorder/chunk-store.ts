/**
 * 录音点评 · 录音片的本机暂存（F-071 第二批）：每片先写 IndexedDB，传成功再删；页面关了 / 崩了重开，草稿条按这里的片续传。
 * - 键 = 账号 + 录音编号 + 段号 + 片号；列出时只给本账号的（同一浏览器换账号登录看不到别人的未传片）
 * - 每片另记 项目（草稿条只比对 / 清理本项目的片）和 存入于（毫秒，注入时钟；过了草稿到期才清）；旧片没有这两项 = 永不自动清
 * - 只存音频片，不存账号信息（账号编号只是键的一部分）
 * - IndexedDB 不可用（隐私模式、旧浏览器）：所有方法安静地什么都不做，退回「只在内存里攒」的老样子，不报错
 * 存储接口可注入（测试用内存实现）。
 */
/** 待另存（T-0871）：传片被服务端拒过的片。哪一处自动清理都不清它，只有传上去了、或录的人自己点丢掉 / 删掉 / 保存已传的才没 */
export type 片键 = { 账号: string; 录音: string; 段: number; 片: number; 项目?: string; 存入于?: number; 待另存?: boolean };
/** 本机留下了待另存的片：面板发、项目页「没传上去的录音」那几行听到就重读 */
export const 暂存变了事件 = "crec-stash-changed";
export type 存的片 = 片键 & { 数据: Blob };
export type 片存储 = {
  存: (键: 片键, 数据: Blob) => Promise<void>;
  删: (键: 片键) => Promise<void>;
  /** 只列这个账号的（读失败安静地回空列表，给「顺手看看」的地方用） */
  列: (账号: string) => Promise<存的片[]>;
  /** 同上，但读失败要抛错（不吞成空列表）：失败后重读本机、要区分「读失败」和「一片不剩」的地方用；不给 = 退回 列 */
  列读?: (账号: string) => Promise<存的片[]>;
  /** 清掉这个账号这条录音的全部片 */
  清录音: (账号: string, 录音: string) => Promise<void>;
  /** 列出本机全部账号的片（登录后的外壳清到期用；不给 = 不做跨账号清理） */
  列全部?: () => Promise<存的片[]>;
};

const 库名 = "crec-chunks";
const 表名 = "chunks";
const 主键 = (k: 片键) => `${k.账号}|${k.录音}|${k.段}|${k.片}`;

/** 内存实现：测试用；也是 IndexedDB 不可用时的占位（那时不会被调用，队列拿到 null 就不暂存） */
export function 建内存片存储(): 片存储 & { 全部: () => 存的片[] } {
  const m = new Map<string, 存的片>();
  return {
    async 存(k, 数据) { m.set(主键(k), { ...k, 数据 }); },
    async 删(k) { m.delete(主键(k)); },
    async 列(账号) { return [...m.values()].filter((x) => x.账号 === 账号); },
    async 列读(账号) { return [...m.values()].filter((x) => x.账号 === 账号); },
    async 清录音(账号, 录音) { for (const [key, x] of m) if (x.账号 === 账号 && x.录音 === 录音) m.delete(key); },
    async 列全部() { return [...m.values()]; },
    全部: () => [...m.values()],
  };
}

const 包 = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

/** 浏览器 IndexedDB 实现；用不了返回 null（调用方当没有暂存） */
export function 建浏览器片存储(): 片存储 | null {
  if (typeof indexedDB === "undefined") return null;
  let 开: Promise<IDBDatabase> | null = null;
  // open 失败（抛错、onerror、blocked）要把缓存的失败结果置回 null：下一次真的重新 open，不让一次失败卡死整个页面生命周期
  const 库 = () => (开 ??= new Promise<IDBDatabase>((ok, no) => {
    const 败 = (e: unknown) => { no(e); void Promise.resolve().then(() => { 开 = null; }); }; // 同步抛错时赋值在执行器之后，晚一个微任务再置空
    try {
      const q = indexedDB.open(库名, 1);
      q.onupgradeneeded = () => { q.result.createObjectStore(表名, { keyPath: "主键" }).createIndex("账号", "账号"); };
      q.onsuccess = () => ok(q.result);
      q.onerror = () => 败(q.error);
      q.onblocked = () => 败(new Error("blocked"));
    } catch (e) { 败(e); }
  }));
  const 安静 = async <T,>(f: (s: IDBObjectStore) => Promise<T>, 写: boolean, 无: T): Promise<T> => {
    try {
      const db = await 库();
      return await f(db.transaction(表名, 写 ? "readwrite" : "readonly").objectStore(表名));
    } catch {
      return 无;
    }
  };
  return {
    // 写入失败（配额满、隐私模式）要让调用方知道（面板提示「存不下暂存」），所以这里不吞错；读 / 删仍安静
    存: async (k, 数据) => {
      const db = await 库();
      const tx = db.transaction(表名, "readwrite");
      const 完 = new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error ?? new Error("abort")); });
      tx.objectStore(表名).put({ 主键: 主键(k), ...k, 数据 });
      await 完;
    },
    删: (k) => 安静(async (s) => { await 包(s.delete(主键(k))); }, true, undefined),
    列: (账号) => 安静(async (s) => ((await 包(s.index("账号").getAll(账号))) as 存的片[]), false, []),
    列读: async (账号) => {
      const db = await 库();
      return (await 包(db.transaction(表名, "readonly").objectStore(表名).index("账号").getAll(账号))) as 存的片[];
    },
    列全部: () => 安静(async (s) => ((await 包(s.getAll())) as 存的片[]), false, []),
    清录音: (账号, 录音) => 安静(async (s) => {
      const 们 = (await 包(s.index("账号").getAll(账号))) as 存的片[];
      for (const x of 们) if (x.录音 === 录音) await 包(s.delete(主键(x)));
    }, true, undefined),
  };
}

/** 草稿条用：本账号的未传片按录音编号分组，数「有几段」 */
export function 按录音分组(片们: 存的片[]): { 录音: string; 段数: number; 片数: number; 片们: 存的片[]; 项目?: string; 存入于?: number; 待另存?: boolean }[] {
  const g = new Map<string, 存的片[]>();
  for (const x of 片们) g.set(x.录音, [...(g.get(x.录音) ?? []), x]);
  return [...g].map(([录音, 们]) => ({ 录音, 段数: new Set(们.map((x) => x.段)).size, 片数: 们.length, 片们: [...们].sort((a, b) => a.段 - b.段 || a.片 - b.片), 项目: 们.find((x) => x.项目)?.项目, 存入于: 们.every((x) => typeof x.存入于 === "number") ? Math.max(...们.map((x) => x.存入于 as number)) : undefined, ...(们.some((x) => x.待另存) ? { 待另存: true } : {}) }));
}

export type 服务端状态 = "上传中" | "不在上传中" | "未知";

/**
 * 清死暂存（F-071 第二批 opus 复审）：只清「服务端明确已不在上传中」的录音，查不到 / 请求失败（未知）一律不清。
 *   - 本项目、不在草稿条里的片：服务端明说不在上传中（已完成、已作废、已删）才清（打开项目 B 不会动项目 A 的片；另一页正在录同一项目的，服务端还是上传中，不清）
 *   - 别的项目的片：只有存入时刻已过草稿到期（保留毫秒，用的是服务端 草稿保留天）、且服务端明说不在上传中才清（防堆积）
 *   - 旧片（没记项目 / 存入时刻）不清；被拒过、待另存的不清（T-0871）
 * 现在 由调用方传（注入时钟）。回：清掉的录音编号
 */
export async function 清死暂存(opt: {
  库: 片存储; 账号: string; 组们: ReturnType<typeof 按录音分组>; 项目: string; 在草稿: Set<string>; 现在: number; 保留毫秒: number;
  查: (录音: string) => Promise<服务端状态>;
}): Promise<string[]> {
  const 清了: string[] = [];
  for (const g of opt.组们) {
    if (!g.项目 || g.待另存 || opt.在草稿.has(g.录音)) continue;
    const 本项目 = g.项目 === opt.项目;
    const 过期 = typeof g.存入于 === "number" && opt.现在 - g.存入于 >= opt.保留毫秒;
    if (!本项目 && !过期) continue;
    let 状: 服务端状态 = "未知";
    try { 状 = await opt.查(g.录音); } catch { 状 = "未知"; }
    if (状 !== "不在上传中") continue;
    await opt.库.清录音(opt.账号, g.录音).catch(() => {});
    清存不下记号(opt.账号, g.录音);
    清了.push(g.录音);
  }
  return 清了;
}

const 天毫秒 = 24 * 60 * 60 * 1000;

/**
 * 登录后的外壳每次打开页面最多跑一次（空闲时、失败静默、不挡首屏）：清本机暂存里放过头的片。
 *   - 别的账号的片：存入时刻早于「草稿保留天 + 1 天」（服务端草稿早已过期，留着没用）就直接清，不发请求（共用电脑上那个人不再登录也清得掉）；没到期的不动
 *   - 自己账号的片（不论到没到期）：先问服务端，答「上传中」或「未知」（断网、5xx、查不到）一律留；明确答「不在上传中」才清
 *     （续传过的录音第 9 天服务端仍可能在上传中；本机时钟被调快也不会丢刚存的片）
 *   - 旧片（没记存入时刻）：别的账号的不清；自己账号的照上一条问服务端；本机没有暂存时一个请求也不发
 *   - 被拒过、待另存的（T-0871）：不论谁的、到没到期都不清
 *   - 停用清理时（留旧，服务端读给页面的，T-1150）：别的账号的片一律不清
 * 退出登录不清（片要留着让人再登录接着传）。现在 由调用方传（注入时钟）。回：清掉的 { 账号, 录音 }
 */
export async function 清到期暂存(opt: {
  库: 片存储; 账号: string; 现在: number; 保留毫秒: number;
  查: (录音: string) => Promise<服务端状态>;
  /** 面板正在录 / 传时让开（每次动手前问一次） */
  在录?: () => boolean;
  /** 停用清理：别的账号的片不清 */
  留旧?: boolean;
}): Promise<{ 账号: string; 录音: string }[]> {
  const 全 = (await opt.库.列全部?.().catch(() => [] as 存的片[])) ?? [];
  if (!全.length) return [];
  const 组 = new Map<string, { 账号: string; 录音: string; 们: 存的片[] }>();
  for (const x of 全) {
    const k = `${x.账号}\u0000${x.录音}`;
    const g = 组.get(k) ?? { 账号: x.账号, 录音: x.录音, 们: [] };
    g.们.push(x);
    组.set(k, g);
  }
  const 线 = opt.现在 - (opt.保留毫秒 + 天毫秒);
  const 清了: { 账号: string; 录音: string }[] = [];
  const 清 = async (g: { 账号: string; 录音: string }) => { await opt.库.清录音(g.账号, g.录音).catch(() => {}); 清存不下记号(g.账号, g.录音); 清了.push({ 账号: g.账号, 录音: g.录音 }); };
  const 我的: typeof 清了 = [];
  for (const g of 组.values()) {
    if (g.们.some((x) => x.待另存)) continue;
    if (g.账号 === opt.账号) { 我的.push(g); continue; }
    const 全有时刻 = g.们.every((x) => typeof x.存入于 === "number");
    const 存入于 = 全有时刻 ? Math.max(...g.们.map((x) => x.存入于 as number)) : undefined;
    if (!opt.留旧 && 存入于 !== undefined && 存入于 < 线 && !opt.在录?.()) await 清(g);
  }
  for (const g of 我的) {
    if (opt.在录?.()) break;
    let 状: 服务端状态 = "未知";
    try { 状 = await opt.查(g.录音); } catch { 状 = "未知"; }
    if (状 === "不在上传中" && !opt.在录?.()) await 清(g);
  }
  return 清了;
}

/**
 * 「存不下」记号（F-071 补）：暂存写不进去的那一片记在 localStorage（小）；传上去了就划掉。
 * 页面又被杀、这片没传上去时，记号还在 → 续传完成后提醒「最后一小段没存上」。localStorage 也写不进（本机满了）就没有记号，不报错。
 */
type 记号库 = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const 记号键 = (账号: string, 录音: string) => `crec-nostash:${账号}:${录音}`;
const 默认记号库 = (): 记号库 | null => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } };
function 读记号(库: 记号库, 账号: string, 录音: string): string[] {
  try { const v = JSON.parse(库.getItem(记号键(账号, 录音)) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
}
/**
 * 记号的「这次录音的号」：每清一次这条录音的记号 +1。暂存写入发起时取一次号，迟到的失败带着它来记：号对不上（中间被清过）就不记，
 * 免得清掉暂存之后、慢写入才报错，又把记号记回去（下次续传白报「最后一小段没存上」）。
 */
const 记号代 = new Map<string, number>();
export const 取记号代 = (账号: string, 录音: string): number => 记号代.get(记号键(账号, 录音)) ?? 0;
export function 记存不下(账号: string, 录音: string, 段: number, 片: number, 库: 记号库 | null = 默认记号库(), 代?: number): void {
  if (!库) return;
  if (代 !== undefined && 代 !== 取记号代(账号, 录音)) return;
  try { const 们 = new Set(读记号(库, 账号, 录音)); 们.add(`${段}/${片}`); 库.setItem(记号键(账号, 录音), JSON.stringify([...们])); } catch { /* 记号也写不下：不做 */ }
}
export function 划掉存不下(账号: string, 录音: string, 段: number, 片: number, 库: 记号库 | null = 默认记号库()): void {
  if (!库) return;
  try {
    const 们 = new Set(读记号(库, 账号, 录音));
    if (!们.delete(`${段}/${片}`)) return;
    if (们.size) 库.setItem(记号键(账号, 录音), JSON.stringify([...们]));
    else 库.removeItem(记号键(账号, 录音));
  } catch { /* 忽略 */ }
}
export function 有存不下记号(账号: string, 录音: string, 库: 记号库 | null = 默认记号库()): boolean {
  return !!库 && 读记号(库, 账号, 录音).length > 0;
}
export function 清存不下记号(账号: string, 录音: string, 库: 记号库 | null = 默认记号库()): void {
  记号代.set(记号键(账号, 录音), 取记号代(账号, 录音) + 1);
  try { 库?.removeItem(记号键(账号, 录音)); } catch { /* 忽略 */ }
  清进度(账号, 录音, 库);
}

/**
 * 「录到哪了」记号（1214A）：网页录每秒记一次心跳 + 已经交出去的片对应的毫秒。页面被强杀、没切出来的那一小段（最多一片 = 15 秒）只在内存里，
 * 重开后用「最后心跳 - 开录时刻」对「已交出片的毫秒」算大约丢了几秒。正常结束写 完 = true（不出提示）；取消 / 丢掉 / 保存走 清存不下记号 一起清。
 * 只写 localStorage（小），不碰服务端；写不进就没有记号 = 不出这句。
 */
export type 录音进度 = { 段: number; 起: number; 心跳: number; 已存毫秒: number; 完?: boolean };
const 进度键 = (账号: string, 录音: string) => `crec-prog:${账号}:${录音}`;
export function 记进度(账号: string, 录音: string, v: 录音进度, 库: 记号库 | null = 默认记号库()): void {
  try { 库?.setItem(进度键(账号, 录音), JSON.stringify(v)); } catch { /* 忽略 */ }
}
export function 清进度(账号: string, 录音: string, 库: 记号库 | null = 默认记号库()): void {
  try { 库?.removeItem(进度键(账号, 录音)); } catch { /* 忽略 */ }
}
/** 草稿条上那句：算得出 = 「最后约 N 秒没存上」；算不出 = 「最后一小段可能没存上」；正常结束 / 没记号 / 差不到 1 秒 = null */
export function 尾丢话(账号: string, 录音: string, 库: 记号库 | null = 默认记号库()): string | null {
  if (!库) return null;
  let v: Partial<录音进度> | null = null;
  try { v = JSON.parse(库.getItem(进度键(账号, 录音)) ?? "null"); } catch { v = null; }
  if (!v || typeof v !== "object" || v.完) return null;
  const { 起, 心跳, 已存毫秒 } = v;
  const 好 = typeof 起 === "number" && typeof 心跳 === "number" && typeof 已存毫秒 === "number" && [起, 心跳, 已存毫秒].every(Number.isFinite) && 心跳 >= 起 && 已存毫秒 >= 0;
  if (!好) return "最后一小段可能没存上";
  const 录到 = (心跳 as number) - (起 as number);
  const 差 = 录到 - (已存毫秒 as number);
  if (差 < -2_000) return "最后一小段可能没存上"; // 存下的反而比录的长：时钟对不上，算不出
  const 秒 = Math.round(差 / 1000);
  return 秒 >= 1 ? `最后约 ${秒} 秒没存上` : null;
}
