/**
 * 「要跟的数」只有一个：Dock 上的、左栏「跟进」上的、手机顶栏铃铛上的（跟进记录页 11-15 删了，它那颗「计划」按钮一起没了）。
 * 2026-09-29 用户：Dock 上挂着 1，打开应用不知道去哪儿看、去哪儿处理——那时应用里没有任何地方写着这个 1，
 * 手机顶栏的铃铛倒有个数，数的却是「全部没做完的待办」，又是另一个意思。
 * 这里钉住：三处都走 lib/enterprise/reminders-db.ts 的 取提醒项 + lib/reminders.ts 的 算提醒，谁换了口径就红。
 * 左栏只要两个数，改在库里数（数提醒，和 算提醒 共用 今天界线）；两边数出来一样由 tests/reminder-count.test.ts 对拍。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (rel: string) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("要跟的数：一个口径、处处一样", () => {
  // Dock 的接口 api/desktop/reminders 在死代码第三批删了（只有桌面端的壳会问，企业版没有壳）
  it("页面布局和计划页取的是同一份（取提醒项 → 算提醒 / 数提醒，同一条今天界线），不再各数各的", () => {
    const 布局 = 读("src/app/(app)/layout.tsx");
    // 11-16 起左栏走 数角标（跟进的数 + 未读通知一句 SQL），数提醒 就是它去掉未读通知（同一条今天界线）
    expect(布局).toContain("数角标(user.id,");
    const 库 = 读("src/lib/enterprise/reminders-db.ts");
    expect(库).toMatch(/export async function 数提醒[\s\S]*今天界线\(now\)/);
    expect(读("src/lib/reminders.ts")).toMatch(/export function 算提醒[^]*?今天界线\(now\)/);
    // 原来铃铛数的是「全部没做完的待办」
    expect(布局).not.toMatch(/task\.count\(/);
  });

  it("左栏「跟进」、手机铃铛都挂它", () => {
    const 壳 = 读("src/components/AppShell.tsx");
    // 左栏哪一项挂红数看 挂要跟：别的版本是「跟进」，企业版项目模式跟进不在左栏，挂在「客户」上（lib/enterprise/nav.ts；10-29 起挂「项目」，11-12 C1 去掉「项目」后挪到「客户」）
    // 11-26 起这个数 layout 不等、晚一步到（components/LateCount.tsx）：红数包在 <晚到 值={要跟}> 里，到了 > 0 才画
    expect(壳).toMatch(/n\.挂要跟 && \(\s*<晚到 值=\{要跟\} 占=\{没要跟\}>[\s\S]{0,200}const \{ 数, 说法 \} = 要跟话\(v\);\s*return 数 > 0 && \(\s*<span className=\{数 > 99 \? "rail-count is-wide" : "rail-count"\}/);
    // 团队版左栏「跟进」直接进计划页（沟通记录主页 11-15 删了）
    expect(壳).toMatch(/key: "\/follow-ups\/plans", icon: <InteractionOutlined \/>, label: "跟进", 组: "主", 挂要跟: true/);
    expect(读("src/lib/enterprise/nav.ts")).toMatch(/key: "\/customers", label: 客户叫法, 图: "客户", 挂要跟: true/);
    expect(壳).toMatch(/<晚到 值=\{要跟\} 占=\{没要跟\}>[\s\S]{0,200}<Badge count=\{数\}[^\n]*\n\s*<Button type="text" icon=\{<CalendarOutlined \/>\}/);
    // 企业版项目首页只留看板、列表（U-项目-08，10-31）：页头不再摆「沟通记录」键，项目页不挂这个数
    expect(读("src/app/(app)/projects/ProjectsView.tsx")).not.toContain("useFollowDue()");
  });

  it("这个数一变就叫桌面端的壳马上再问，Dock 不用等下一分钟", () => {
    // 2026-10-03 起 Dock 上的数加过订单节点；2026-10-28 订单节点删了，又只剩跟进这一个数
    expect(读("src/components/AppShell.tsx")).toMatch(/上次要跟\.current !== 要跟数\) void window\.desktopReminders\?\.刷新\(\)/);
  });

  /*
    【下一版】回归核对 D-046：上面那条只在「要跟的数」变了才叫壳。记录页建一条明天上午的计划、或者今天稍后定了钟点的那种，
    要跟数不变 → 壳不知道，Dock 和到点提醒要等下一分钟那一问才跟上。跟进框、待办框、计划页已经各自叫了刷新；
    记录页的 PlanForm 保存、完成计划还没叫。最多晚一分钟、不丢提醒，排下一版；补上调用点后去掉 skip
  */
  it("D-046 记录页建计划 / 完成计划之后也马上叫壳再问", () => {
    expect(读("src/app/(app)/customers/[id]/PlanForm.tsx")).toContain("window.desktopReminders?.刷新()");
    const 记录页 = 读("src/app/(app)/customers/[id]/RecordView.tsx");
    const 段 = 记录页.slice(记录页.indexOf("async function 完成计划"), 记录页.indexOf("const fingerprint"));
    expect(段).toContain("window.desktopReminders?.刷新()");
  });
});
