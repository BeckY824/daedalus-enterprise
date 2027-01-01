"use client";

import { useState } from "react";
import { useRead资料缺 } from "@/lib/profile-row";
import { 连体箭头 } from "@/components/project/ProjectFold";

/**
 * 手机单栏时「客户资料」卡的那一行开关（T-1107）：抬头下面，默认收起，露全称和分配方式。
 * 宽屏不显示（样式 .cd-profile-row）；收起与否只看样式，卡本身紧跟在这颗按钮后面。
 */
export default function ProfileRow({ 名, 全称, 分配方式, 看缺项 }: { 名: string; 全称: string; 分配方式: string; /** 有「还差 N 项」时展开这行：卡里没填的也一起展开 */ 看缺项: () => void }) {
  const [开, set开] = useState(false);
  const 缺 = useRead资料缺();
  return (
    <button type="button" className="cd-profile-row" data-testid="cust-profile-row" aria-expanded={开} onClick={() => {
      // 整行的点按层盖在「还差 N 项」上，点不出是哪一块；有缺项时展开就连没填的一起露出来
      if (!开 && 缺 > 0) 看缺项();
      set开(!开);
    }}>
      <span>{名}</span>
      <span className="cd-profile-name">{全称}</span>
      <span className="cd-profile-way">分配方式 {分配方式}</span>
      {缺 > 0 && <span className="cd-profile-miss">还差 {缺} 项</span>}
      {连体箭头}
    </button>
  );
}
