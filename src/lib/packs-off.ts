/**
 * 装机清单（T-1704）：服务器环境变量 CRM_PACKS_OFF 列出没装的包，不设或空 = 全装。
 * 服务端读环境变量；浏览器读根布局写在 <html data-packs-off> 上的那一份，两边同源。
 */
const 全部包 = ["财务", "教练", "飞书", "渠道", "看板"] as const;
/** 名单就在这里定：浏览器也引这份，不能从带数据库类型的 pack-slots.ts 取 */
export type 包名 = (typeof 全部包)[number];

export function 读没装(原: string | null | undefined): { 没装: ReadonlySet<包名>; 不认得: string[] } {
  const 没装 = new Set<包名>();
  const 不认得: string[] = [];
  for (const 名 of (原 ?? "").split(/[,，\s]+/)) {
    if (!名) continue;
    if ((全部包 as readonly string[]).includes(名)) 没装.add(名 as 包名);
    else 不认得.push(名);
  }
  return { 没装, 不认得 };
}

let 缓存: { 原: string; 没装: ReadonlySet<包名> } | null = null;

export function 没装的(): ReadonlySet<包名> {
  const 原 = (typeof document === "undefined" ? process.env.CRM_PACKS_OFF : document.documentElement.dataset.packsOff) ?? "";
  if (缓存?.原 !== 原) 缓存 = { 原, 没装: 读没装(原).没装 };
  return 缓存.没装;
}

/** 这个包没装。包里的动作、接口开头用它拒（不引装配表） */
export const 包没装 = (包: 包名): boolean => 没装的().has(包);

/**
 * 停付费（T-1813）：CRM_PACKS_PAUSED 列出停用的包，格式同 CRM_PACKS_OFF。停 ≠ 没装：页面和数据照样看得到，只是不能写
 * （写拦在 lib/prisma.ts）。浏览器读 <html data-packs-paused>。既没装又停的按没装算，不在这里
 */
let 停缓存: { 原: string; 没装: ReadonlySet<包名>; 停着: ReadonlySet<包名> } | null = null;

export function 停着的(): ReadonlySet<包名> {
  const 原 = (typeof document === "undefined" ? process.env.CRM_PACKS_PAUSED : document.documentElement.dataset.packsPaused) ?? "";
  const 没装 = 没装的();
  if (停缓存?.原 !== 原 || 停缓存.没装 !== 没装) 停缓存 = { 原, 没装, 停着: new Set([...读没装(原).没装].filter((包) => !没装.has(包))) };
  return 停缓存.停着;
}

export const 包停了 = (包: 包名): boolean => 停着的().has(包);

/** 停用时界面和服务端报的同一句。放这里：客户端组件能引（packs-paused 带 node:async_hooks） */
export const 停用话 = (包: 包名): string => `『${包}』已停用，以前的数据还能看；续费后接着用`;
