/** 整份存的设置：读最新 → 和「打开时看到的」合 → 存，三步在同一个事务里（T-1594）。只在服务端用 */
import { 查完再写 } from "./check-then-write";
import { invalidateSettingsCache } from "./settings";
import { 三方合整份, 撞了话 } from "./settings-three-way";
import type { 格表 } from "./three-way";

export type 怎么合<T> = {
  /** 库里的原值 → 规整好的（没存过是 null） */
  读: (原: unknown) => T;
  /** 摊成按格比的表；一条算一格的用编号、日期作键 */
  摊: (v: T) => 格表;
  收: (合: 格表, 最新: T) => T;
  /** 撞的那格在页面上叫什么 */
  叫: (路: string[]) => string;
  /** 合出来的再验一遍（两人各加几条，合起来可能超上限） */
  验?: (新: T) => string | null;
  /** 存进库的样子，不给 = 原样 */
  存成?: (新: T) => unknown;
};

/** 看到的 不给（开着旧页面的）= 照旧拿交来的那份整个换 */
export async function 合着存设置<T>(key: string, 我: T, 看到的: T | undefined, 法: 怎么合<T>): Promise<{ 旧: T; 新: T } | { error: string }> {
  const r = await 查完再写(async (tx): Promise<{ 旧: T; 新: T } | { error: string }> => {
    const 行 = await tx.setting.findUnique({ where: { key }, select: { value: true } });
    let 原: unknown = null;
    try { 原 = 行 ? JSON.parse(行.value) : null; } catch { /* 坏的当没存过，同 getSetting */ }
    const 旧 = 法.读(原);
    const { 合, 撞 } = 看到的 === undefined ? { 合: 法.摊(我), 撞: [] } : 三方合整份(法.摊(看到的), 法.摊(我), 法.摊(旧));
    if (撞.length) return { error: 撞了话(撞.map(法.叫)) };
    const 新 = 法.收(合, 旧);
    const 错 = 法.验?.(新);
    if (错) return { error: 错 };
    const value = JSON.stringify(法.存成 ? 法.存成(新) : 新);
    await tx.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
    return { 旧, 新 };
  });
  invalidateSettingsCache();
  return r;
}
