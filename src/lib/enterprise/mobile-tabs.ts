/**
 * 手机底部导航（二阶段 10.3 小单 A）：≤767px 屏底一条四格——待办 / 客户 / 速记 / 工作台。
 * 开关 mobile-bottom-nav（新功能开着，默认关；故意不登进 capability-data.ts 的能力表）；关着或没有任何格时不画底栏。
 * 纯函数，不碰界面：AppShell 小屏那支按它的结果画。
 *   - 工作台 = 首页 /dashboard
 *   - 待办 = 跟进计划 /follow-ups/plans
 *   - 客户 = 客户列表（叫法跟业务配置）；当前角色的左栏里没有「客户」入口就不给这一格
 *   - 速记 = 先指向跟进计划页的新建入口（?new=1）；速记页（小单 B）做好后改指 /m/note
 * 选中态认路径：计划页算「待办」（速记和待办同一路径，待办优先）；客户、联系人、项目、新线索算「客户」；首页算「工作台」；别的页都不亮。
 */

/** 开关的 key：字符串常量，不进能力表（进了表在 c2 现状模式下永远打不开，还会被场景包带开） */
export const 手机底栏开关 = "mobile-bottom-nav";

export type 底栏格 = { key: "todo" | "customers" | "note" | "home"; label: string; href: string; 选中: boolean };

const 在 = (p: string, k: string) => p === k || p.startsWith(k + "/");

export function 手机底栏格(o: { 开着: boolean; 路径: string; 左栏键: string[]; 客户叫法: string }): 底栏格[] {
  if (!o.开着) return [];
  const 路径 = o.路径;
  const 待办 = 在(路径, "/follow-ups/plans");
  const 客户亮 = !待办 && (在(路径, "/customers") || 在(路径, "/contacts") || 在(路径, "/projects") || 在(路径, "/leads"));
  const 格: 底栏格[] = [{ key: "todo", label: "待办", href: "/follow-ups/plans", 选中: 待办 }];
  if (o.左栏键.includes("/customers")) 格.push({ key: "customers", label: o.客户叫法, href: "/customers", 选中: 客户亮 });
  格.push({ key: "note", label: "速记", href: "/follow-ups/plans?new=1", 选中: false });
  格.push({ key: "home", label: "工作台", href: "/dashboard", 选中: 在(路径, "/dashboard") });
  return 格;
}
