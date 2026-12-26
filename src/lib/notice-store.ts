/** 铃铛和手机菜单「消息」那一行共用的两样（单放一个小文件：外壳不直接依赖铃铛组件里的东西） */

/** 手机菜单抽屉里点「消息」：让顶栏那只铃铛开面板 */
export const 开通知事件 = "notice:open";

let 值 = 0;
const 听 = new Set<() => void>();
export const 读未读 = () => 值;
export function 记未读(n: number) {
  if (值 === n) return;
  值 = n;
  听.forEach((f) => f());
}
export function 订未读(f: () => void) {
  听.add(f);
  return () => void 听.delete(f);
}
