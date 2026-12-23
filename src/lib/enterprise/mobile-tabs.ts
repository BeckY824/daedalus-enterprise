/**
 * 手机底部导航（二阶段 10.3 小单 A）：≤767px 屏底一条四格——待办 / 客户 / 速记 / 首页。
 * 开关 mobile-bottom-nav（新功能开着，默认关；已登记能力表，T-0818）；关着或没有任何格时不画底栏。
 * 纯函数，不碰界面：AppShell 小屏那支按它的结果画。
 *   - 首页 = /dashboard（和左栏同名，T-0908）
 *   - 待办 = 跟进计划 /follow-ups/plans
 *   - 客户 = 客户列表（叫法跟业务配置）；当前角色的左栏里没有「客户」入口就不给这一格
 *   - 速记（小单 B）= 点了不跳页，弹一张挑客户的底部卡（MobileNoteSheet）：挑中跳客户页，那里顶部本来就有速记框，写入还是它那条路；
 *     没有「客户」入口的角色（左栏没有客户）看不到客户页，所以这一格也不给
 *   - 待办（小单 C）= 角标写「要跟」条数（逾期 + 今天到期的计划和待办，和左栏角标同一个数），0 不显
 * 选中态认路径：计划页算「待办」；客户、联系人、项目、新线索算「客户」；首页算「首页」；别的页都不亮。
 */

/** 开关的 key（已登记能力表，不入场景包） */
export const 手机底栏开关 = "mobile-bottom-nav";

export type 底栏格 = { key: "todo" | "customers" | "note" | "home"; label: string; href: string; 选中: boolean; 动作?: "挑客户速记"; 角标?: number };

const 在 = (p: string, k: string) => p === k || p.startsWith(k + "/");

/** 按路径本来亮哪一格（那一格的去处）；都不亮回空串 */
export function 底栏亮根(路径: string): string {
  if (在(路径, "/follow-ups/plans")) return "/follow-ups/plans";
  if (["/customers", "/contacts", "/projects", "/leads"].some((k) => 在(路径, k))) return "/customers";
  return 在(路径, "/dashboard") ? "/dashboard" : "";
}

/** 亮 = 现在归哪一格（记录页归从哪点进去的，T-0903）；不给就按路径 */
export function 手机底栏格(o: { 开着: boolean; 路径: string; 亮?: string; 左栏键: string[]; 客户叫法: string; 要跟数?: number }): 底栏格[] {
  if (!o.开着) return [];
  const 亮 = o.亮 ?? 底栏亮根(o.路径);
  const 数 = Math.max(0, Math.floor(o.要跟数 ?? 0));
  const 格: 底栏格[] = [{ key: "todo", label: "待办", href: "/follow-ups/plans", 选中: 亮 === "/follow-ups/plans", ...(数 > 0 ? { 角标: 数 } : {}) }];
  const 有客户入口 = o.左栏键.includes("/customers");
  if (有客户入口) 格.push({ key: "customers", label: o.客户叫法, href: "/customers", 选中: 亮 === "/customers" });
  if (有客户入口) 格.push({ key: "note", label: "速记", href: "/customers", 选中: false, 动作: "挑客户速记" });
  格.push({ key: "home", label: "首页", href: "/dashboard", 选中: 亮 === "/dashboard" });
  return 格;
}
