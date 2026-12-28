/**
 * 断着网时 router.refresh() 会变成整页跳转，停在浏览器的断网页，框里填的全没了（T-1412）。
 * 动作抛错或收尾要刷新的地方用这个：断网就留在本页，连上后本人再点一次。
 * e：动作抛出来的错。连不上时浏览器抛 TypeError；连着路由器但出不去时 navigator.onLine 仍是真，要靠它认。
 */
export const 断着网 = (e?: unknown): boolean => (typeof navigator !== "undefined" && navigator.onLine === false) || e instanceof TypeError;

export function 连着才刷新(router: { refresh: () => void }, e?: unknown): void {
  if (!断着网(e)) router.refresh();
}
