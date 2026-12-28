/**
 * 分配 / 转让名单上「谁名下刚收回过」那一句（T-1269、T-1330）。纯函数，浏览器里用。
 * 数据由 pool-just-released.ts 给（天数按后台冷却设置，导入来的不算）；这里只管怎么写在名单上。
 */
/** 名 = 空串：看的人不该知道是谁放回的哪位（负责人本人转自己的客户），只说选不了 */
export const 收回话 = (名: string) => (名 ? `刚从 TA 名下收回：${名}` : "冷却期内，暂时不能接这位客户");

/** 下拉项：收回过的在名字后面写原因；禁 = 只分一个对象时选不了（一批里别的照分，只标不禁；服务端另拦） */
export function 标收回<T extends { value: string; label: string; disabled?: boolean }>(项: T[], 放回过: Record<string, string> | undefined, 禁: boolean): T[] {
  if (!放回过) return 项;
  return 项.map((o) => (放回过[o.value] !== undefined ? { ...o, label: `${o.label}（${收回话(放回过[o.value])}）`, ...(禁 ? { disabled: true } : {}) } : o));
}
