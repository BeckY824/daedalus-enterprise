/**
 * 录音点评 · 录音片的本机暂存（F-071 第二批）：每片先写 IndexedDB，传成功再删；页面关了 / 崩了重开，草稿条按这里的片续传。
 * - 键 = 账号 + 录音编号 + 段号 + 片号；列出时只给本账号的（同一浏览器换账号登录看不到别人的未传片）
 * - 每片另记 项目（草稿条只比对 / 清理本项目的片）和 存入于（毫秒，注入时钟；过了草稿到期才清）；旧片没有这两项 = 永不自动清
 * - 只存音频片，不存账号信息（账号编号只是键的一部分）
 * - IndexedDB 不可用（隐私模式、旧浏览器）：所有方法安静地什么都不做，退回「只在内存里攒」的老样子，不报错
 * 存储接口可注入（测试用内存实现）。
 */
export type 片键 = { 账号: string; 录音: string; 段: number; 片: number; 项目?: string; 存入于?: number };
export type 存的片 = 片键 & { 数据: Blob };
export type 片存储 = {
  存: (键: 片键, 数据: Blob) => Promise<void>;
  删: (键: 片键) => Promise<void>;
  /** 只列这个账号的 */
  列: (账号: string) => Promise<存的片[]>;
  /** 清掉这个账号这条录音的全部片 */
  清录音: (账号: string, 录音: string) => Promise<void>;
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
    async 清录音(账号, 录音) { for (const [key, x] of m) if (x.账号 === 账号 && x.录音 === 录音) m.delete(key); },
    全部: () => [...m.values()],
  };
}

const 包 = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

/** 浏览器 IndexedDB 实现；用不了返回 null（调用方当没有暂存） */
export function 建浏览器片存储(): 片存储 | null {
  if (typeof indexedDB === "undefined") return null;
  let 开: Promise<IDBDatabase> | null = null;
  const 库 = () => (开 ??= new Promise<IDBDatabase>((ok, no) => {
    try {
      const q = indexedDB.open(库名, 1);
      q.onupgradeneeded = () => { q.result.createObjectStore(表名, { keyPath: "主键" }).createIndex("账号", "账号"); };
      q.onsuccess = () => ok(q.result);
      q.onerror = () => no(q.error);
      q.onblocked = () => no(new Error("blocked"));
    } catch (e) { no(e); }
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
    清录音: (账号, 录音) => 安静(async (s) => {
      const 们 = (await 包(s.index("账号").getAll(账号))) as 存的片[];
      for (const x of 们) if (x.录音 === 录音) await 包(s.delete(主键(x)));
    }, true, undefined),
  };
}

/** 草稿条用：本账号的未传片按录音编号分组，数「有几段」 */
export function 按录音分组(片们: 存的片[]): { 录音: string; 段数: number; 片数: number; 片们: 存的片[]; 项目?: string; 存入于?: number }[] {
  const g = new Map<string, 存的片[]>();
  for (const x of 片们) g.set(x.录音, [...(g.get(x.录音) ?? []), x]);
  return [...g].map(([录音, 们]) => ({ 录音, 段数: new Set(们.map((x) => x.段)).size, 片数: 们.length, 片们: [...们].sort((a, b) => a.段 - b.段 || a.片 - b.片), 项目: 们.find((x) => x.项目)?.项目, 存入于: 们.every((x) => typeof x.存入于 === "number") ? Math.max(...们.map((x) => x.存入于 as number)) : undefined }));
}

export type 服务端状态 = "上传中" | "不在上传中" | "未知";

/**
 * 清死暂存（F-071 第二批 opus 复审）：只清「服务端明确已不在上传中」的录音，查不到 / 请求失败（未知）一律不清。
 *   - 本项目、不在草稿条里的片：服务端明说不在上传中（已完成、已作废、已删）才清（打开项目 B 不会动项目 A 的片；另一页正在录同一项目的，服务端还是上传中，不清）
 *   - 别的项目的片：只有存入时刻已过草稿到期（保留毫秒，用的是服务端 草稿保留天）、且服务端明说不在上传中才清（防堆积）
 *   - 旧片（没记项目 / 存入时刻）不清
 * 现在 由调用方传（注入时钟）。回：清掉的录音编号
 */
export async function 清死暂存(opt: {
  库: 片存储; 账号: string; 组们: ReturnType<typeof 按录音分组>; 项目: string; 在草稿: Set<string>; 现在: number; 保留毫秒: number;
  查: (录音: string) => Promise<服务端状态>;
}): Promise<string[]> {
  const 清了: string[] = [];
  for (const g of opt.组们) {
    if (!g.项目 || opt.在草稿.has(g.录音)) continue;
    const 本项目 = g.项目 === opt.项目;
    const 过期 = typeof g.存入于 === "number" && opt.现在 - g.存入于 >= opt.保留毫秒;
    if (!本项目 && !过期) continue;
    let 状: 服务端状态 = "未知";
    try { 状 = await opt.查(g.录音); } catch { 状 = "未知"; }
    if (状 !== "不在上传中") continue;
    await opt.库.清录音(opt.账号, g.录音).catch(() => {});
    清了.push(g.录音);
  }
  return 清了;
}
