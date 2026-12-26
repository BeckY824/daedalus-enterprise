"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Skeleton } from "antd";
import { SideDrawer } from "@/components/kit";
import { useRouter } from "next/navigation";
import { 改项目下一步时间 } from "@/app/(app)/projects/actions";
import PlansView, { type 页签名 } from "./PlansView";
import { 补计划详情 } from "./plan-rows";
import { 取抽屉计划 } from "./plans-drawer-actions";
import type { 计划页属性 } from "./load";
import { 记一次使用 } from "@/lib/use-count-client";
import { 抽屉里, 记抽屉去, type 抽屉回程 } from "@/lib/drawer-return";

/**
 * 客户页右侧「跟进计划」抽屉（UI-1208e B1）：点页头入口原地滑出，点遮罩 / 关闭回到原来的筛选列表，不跳页。
 * 内容就是 /follow-ups/plans 整页那份（PlansView 嵌入模式），抽屉里只看我的待办，底部「看全部计划」带着页签去整页。
 */
export default function PlansDrawer({ open, onClose, 回 }: { open: boolean; onClose: () => void; 回?: 抽屉回程 | null }) {
  const [数据, set数据] = useState<计划页属性 | null>(null);
  const [错, set错] = useState(false);
  const [页签, set页签] = useState<页签名 | undefined>(回?.页签);
  const [n, setN] = useState<string | undefined>(回?.n);
  const [第几次, set第几次] = useState(0);
  useEffect(() => { if (open) 记一次使用("plans-drawer"); }, [open]);
  // T-1071：项目组「再看」条数、滚动位置；从客户页回来照原样摆（回 只在开回那一次给）
  const [项目显] = useState<Record<string, number>>(() => ({ ...回?.项目显 }));
  const 内容 = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const 时段参 = 页签 === "逾期" || 页签 === "今天" ? `&when=${encodeURIComponent(页签)}` : "";
  const 整页 = `/follow-ups/plans?scope=mine${时段参}`;
  const 滚过 = useRef(false);
  const 滚框 = () => 内容.current?.closest(".ant-drawer-body");
  useEffect(() => {
    if (!数据 || !回 || 滚过.current) return;
    const 帧 = requestAnimationFrame(() => {
      const 框 = 滚框();
      if (框) { 框.scrollTop = 回.y; 滚过.current = true; }
    });
    return () => cancelAnimationFrame(帧);
  }, [数据, 回]);
  useEffect(() => {
    if (!open) return;
    let 停 = false;
    取抽屉计划(n, 项目显).then((r) => { if (!停) { set数据(r); set错(false); } }).catch(() => { if (!停) set错(true); });
    return () => { 停 = true; };
  }, [open, n, 第几次, 项目显]);
  return (
    <SideDrawer
      open={open}
      onClose={onClose}
      模块="名单"
      rootClassName="plans-drawer"
      destroyOnHidden
      title="跟进计划"
      footer={<Button href={整页} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onClose(); router.push(`/follow-ups/plans?scope=mine${时段参}`); }}>看全部计划</Button>}
    >
      {错 ? (
        <div className="plans-drawer-err" role="alert">没取到跟进计划。<Button type="link" size="small" onClick={() => set第几次((v) => v + 1)}>重试</Button></div>
      ) : !数据 ? (
        <Skeleton active paragraph={{ rows: 6 }} />
      ) : (
        <div ref={内容} onClickCapture={(e) => 记抽屉去(e, { y: 滚框()?.scrollTop ?? 0, n, 项目显, 页签 })}>
          <抽屉里.Provider value={项目显}>
            <PlansView {...数据} 嵌入 页签={页签} set页签={set页签} 刷新={(新n) => { if (新n && 新n !== n) setN(新n); else set第几次((v) => v + 1); }} 存下一步={改项目下一步时间} {...(数据.每组 || 数据.项目轻 ? { 补详情: 补计划详情 } : {})} />
          </抽屉里.Provider>
        </div>
      )}
    </SideDrawer>
  );
}

