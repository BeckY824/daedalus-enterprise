/**
 * 预热「登录后页面」用到的服务端模块（T-0629 第 2 轮）：不建内部账号、不带会话、不查业务数据，
 * 只把首页 / 客户列表 / 公海 / 项目页共用的服务端库提前 import 进本进程（Next 生产构建里页面本身是按路由打的包，
 * 无法按路径单独装载；页面共用的库模块在服务端 chunk 里，动态 import 能把它们装进内存，首个真实用户进来就不再冷加载）。
 * 说明：页面 / 布局自己的编译产物仍由部署脚本 curl 登录页等路径触发；本列表只覆盖能单独装载的共享模块。
 */
export const 预热模块: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
  ["auth", () => import("@/lib/auth")],
  ["business", () => import("@/lib/business")],
  ["business-config", () => import("@/lib/business-config")],
  ["currency", () => import("@/lib/currency")],
  ["customers-view-pref", () => import("@/lib/customers-view-pref")],
  ["enterprise/switch", () => import("@/lib/enterprise/switch")],
  ["enterprise/brand", () => import("@/lib/enterprise/brand")],
  ["enterprise/channel-options", () => import("@/lib/enterprise/channel-options")],
  ["enterprise/customer-follow-feed", () => import("@/lib/enterprise/customer-follow-feed")],
];

const 已装载 = new Set<string>();
export function 已装载模块(): string[] { return [...已装载].sort(); }

export async function 装载预热模块(): Promise<Record<string, { ms: number; ok: boolean }>> {
  const 各模块: Record<string, { ms: number; ok: boolean }> = {};
  for (const [名, 装] of 预热模块) {
    const t0 = Date.now();
    try { await 装(); 已装载.add(名); 各模块[名] = { ms: Date.now() - t0, ok: true }; }
    catch { 各模块[名] = { ms: Date.now() - t0, ok: false }; }
  }
  return 各模块;
}
