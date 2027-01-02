"use client";
/** 把页面件交给外壳和助手浮窗（components/page-parts.ts）。模块一加载就登记，不等 useEffect；import() 保持动态，不进首屏包 */
import { 登记页面件 } from "@/components/page-parts";

登记页面件({
  对话: () => import("./dashboard/HomeChat"),
  预取详情: (要项目) => {
    void import("./customers/[id]/RecordView").catch(() => {});
    if (要项目) void import("./projects/[id]/ProjectDetail").catch(() => {});
  },
});

/** 摆在 (app)/layout.tsx 的 AppShell 前面，好让这一包先于外壳用到时加载 */
export default function PageParts() {
  return null;
}
