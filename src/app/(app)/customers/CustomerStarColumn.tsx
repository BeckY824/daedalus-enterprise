"use client";

import { Button, Tooltip } from "antd";
import { StarFilled, StarOutlined, ArrowDownOutlined } from "@/components/icons";
import FavoriteStar, { 星标话 } from "@/components/FavoriteStar";
import { NextStepTimeButton, type 存下一步时间 } from "@/components/NextStepTimeButton";
import type { 列 } from "@/components/DataList";
import type { 下一步 } from "@/lib/enterprise/customer-star-list";

/** 客户列表的星标件（T-0553）。写库的动作由页面（服务端）传进来，这里不引 server action */
export type 切星 = (customerId: string, 要亮?: boolean) => Promise<{ ok: true; 收藏了: boolean } | { ok: false; error: string }>;
type 行 = { id: string; 星?: boolean; 下一步?: 下一步 | null };

/** 勾选框和客户名之间那一列。手机卡片用同一个 render（手机卡.前） */
export function 星列<T extends 行>({ 切, 排前, 换排 }: { 切?: 切星; 排前: boolean; 换排: (开: boolean) => void }): 列<T> {
  return {
    key: "star", width: 40, 并勾选: 52, 常驻: true, fixed: "left", className: "cust-star-col",
    title: (
      <Tooltip title={排前 ? "恢复原来的排序" : "星标排最前"}>
        <Button type="text" size="small" className={`cust-star-head${排前 ? " on" : ""}`} aria-label="星标排前" aria-pressed={排前} onClick={() => 换排(!排前)}>
          {排前 ? <><StarFilled /><span className="cust-star-down"><ArrowDownOutlined aria-hidden /></span></> : <StarOutlined />}
        </Button>
      </Tooltip>
    ),
    render: (_, r) =>
      切 ? (
        // 点不动的按钮（切换视图）上的点击不能冒到行 / 卡片上进客户页
        <span className="cust-star" onClick={(e) => e.stopPropagation()}>
          <FavoriteStar 初值={!!r.星} 话={星标话} 切换={(要) => 切(r.id, 要)} />
        </span>
      ) : null,
  };
}

/** 只看星标时出的一列：进行中项目的下一步时间；没有进行中项目的留空 */
export function 下一步列<T extends 行>(开: boolean, 存?: 存下一步时间): 列<T>[] {
  if (!开) return [];
  return [{
    title: "下一步时间", key: "starNextStep", width: 132, 常驻: true,
    render: (_, r) =>
      r.下一步 ? (
        <span onClick={(e) => e.stopPropagation()}>
          <NextStepTimeButton key={`${r.下一步.projectId} ${r.下一步.墙钟}`} projectId={r.下一步.projectId} 墙钟={r.下一步.墙钟} 能改={r.下一步.能改} 存={存} 空字={<span className="cust-next-none">{r.下一步.有话 ? "没填时间" : "没排下一步"}</span>} />
        </span>
      ) : null,
  }];
}

/** 手机卡片多出的那一行，和表格那一列同一个开关、同一个格 */
export const 下一步附 = (开: boolean) => (开 ? [{ 标: "下一步", 格: "starNextStep" }] : []);

/** 收 = 窄屏只留星形图标 */
export function 只看星标钮({ 开, 换, 收 }: { 开: boolean; 换: (开: boolean) => void; 收?: boolean }) {
  return (
    <Tooltip title={收 ? "只看星标" : undefined}>
      <Button className={`cust-star-only${开 ? " on" : ""}`} aria-label="只看星标" aria-pressed={开} icon={开 ? <StarFilled /> : <StarOutlined />} onClick={() => 换(!开)}>
        {收 ? null : "只看星标"}
      </Button>
    </Tooltip>
  );
}

export function 没星标话({ keyword, 名, 别的筛选 }: { keyword?: string; 名: string; 别的筛选?: boolean }) {
  return (
    <div className="list-none">
      {keyword || 别的筛选 ? `星标的${名}里没有对得上的，换个条件或点「重置」看全部` : `还没有点过星标的${名}。关掉「只看星标」，点${名}名字前面的星`}
    </div>
  );
}
