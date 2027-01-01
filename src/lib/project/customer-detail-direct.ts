import { type 谁 } from "@/lib/biz-core/permissions";
import { 带通知参数 } from "./customer-detail-href"; import { 项目页地址, 项目链接们 } from "@/lib/biz-core/project-links";

/** 给一批行补上 项目去（这一行项目的最终地址，同 项目链接们）；id 取不到的行不补 */
export async function 补项目去<T extends object>(me: 谁, 行们: readonly T[], id: (r: T) => string | null | undefined): Promise<(T & { 项目去?: string })[]> {
  if (!行们.length) return [...行们];
  const 链 = await 项目链接们(me, 行们.map(id));
  return 行们.map((r) => {
    const i = id(r);
    const 到 = i ? 链.get(i) : undefined;
    return 到 ? { ...r, 项目去: 到 } : r;
  });
}

/** 站内存着的链接（通知、看板待办的去处）里认得出的项目页：/projects/<id>，可带 ?查询、#落点 */
const 项目页链接 = /^\/projects\/([^/?#]+)(?:\?([^#]*))?(#.*)?$/;

/**
 * 存好的链接（通知等）里指向项目页的，换成项目页会跳去的最终地址；别的原样。
 * 同 projects/[id]/page.tsx 那条跳转（带通知参数）带过去认得的几样，别的参数丢；#落点 浏览器里才有，这里接回去
 */
export async function 改直达链接们<T extends string | null>(me: 谁, 链接们: readonly T[]): Promise<(T | string)[]> {
  const 项目of = (l: string | null): string | null => {
    const m = l ? 项目页链接.exec(l) : null;
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch { return null; }
  };
  const ids = 链接们.map(项目of);
  if (!ids.some(Boolean)) return [...链接们];
  const 链 = await 项目链接们(me, ids);
  return 链接们.map((l, i) => {
    const id = ids[i];
    const 到 = id ? 链.get(id) : undefined;
    if (!l || !id || !到 || 到 === 项目页地址(id)) return l;
    const [, , 查, 井 = ""] = 项目页链接.exec(l)!;
    return `${带通知参数(到, Object.fromEntries(new URLSearchParams(查 ?? "")))}${井}`;
  });
}
