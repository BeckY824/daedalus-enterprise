/** 铃铛、手机菜单「消息」那一行、消息页共用的未读数（单放一个小文件：外壳不直接依赖铃铛组件里的东西） */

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
