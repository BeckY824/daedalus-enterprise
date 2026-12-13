/**
 * 「AI 复盘 / 战前速览」弹窗的「上次结果」（1213A 审后修）：只活在这个标签页的内存里，没有任何服务端存储。
 * 键 = 当前用户 id + 种 + 项目：同一个标签页换人登录，后一个人看不到前一个人的结果。
 * 退出登录 / 换人 / 视图换人（清会话偏好 里调 清AI卡上次结果）整个清掉，并把「代」加一：
 * 清之前发出去、清之后才回来的在途结果对不上代，不许写进来。
 * 没有 React / 服务端依赖，客户端、测试都能引。
 */
export type 存的结果 = { 种: "结果"; 复盘?: unknown; 速览?: unknown; 于: Date };

const 上次结果 = new Map<string, 存的结果>();
let 代 = 0;

export const AI卡键 = (用户id: string, 种: string, 项目id: string) => `${用户id}|${种}|${项目id}`;
export const 取上次结果 = (键: string) => 上次结果.get(键);
export const 当前代 = () => 代;
/** 在途结果只在「发出时的代」还是现在这一代时才写入；返回有没有写进去 */
export function 写上次结果(键: string, 值: 存的结果, 发出时的代: number): boolean {
  if (发出时的代 !== 代) return false;
  上次结果.set(键, 值);
  return true;
}
export function 清AI卡上次结果(): void {
  上次结果.clear();
  代 += 1;
}
