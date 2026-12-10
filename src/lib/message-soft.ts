/**
 * antd 的 maxCount 不分类型，一条 success 会把还没读完的 error 顶掉。
 * 做法：maxCount 放到 3 只作兜底，success / info 全站共用同一个 key——后来的替换前面的（同一时刻只留一条成功 / 提示），
 * error / warning 不碰，不被成功顶掉。静态 message 和 App.useApp() 的 message 都过一遍（幂等）。
 */
export const 软提示键 = "fb-soft";

type 调 = (...a: unknown[]) => unknown;
type 口 = Record<string, unknown>;

export function 软提示合并<T extends object>(api: T): T {
  const o = api as unknown as 口;
  if (o.__软合并) return api;
  for (const 类 of ["success", "info"]) {
    const 原 = o[类] as 调 | undefined;
    if (typeof 原 !== "function") continue;
    o[类] = (...a: unknown[]) => {
      const [头, 时, 回] = a;
      if (头 && typeof 头 === "object" && !Array.isArray(头) && "content" in (头 as object)) {
        return 原.call(api, { key: 软提示键, ...(头 as object) }, ...a.slice(1));
      }
      if (typeof 头 === "string" || typeof 头 === "number") {
        return 原.call(api, { key: 软提示键, content: 头, ...(时 !== undefined ? { duration: 时 } : {}), ...(typeof 回 === "function" ? { onClose: 回 } : {}) });
      }
      return 原.apply(api, a);
    };
  }
  o.__软合并 = true;
  return api;
}
