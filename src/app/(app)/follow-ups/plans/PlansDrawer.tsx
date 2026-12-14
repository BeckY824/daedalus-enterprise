"use client";

import { useEffect, useState } from "react";
import { Button, Drawer, Skeleton } from "antd";
import Link from "next/link";
import { useNarrow } from "@/lib/roster";
import { 改项目下一步时间 } from "@/app/(app)/projects/actions";
import PlansView from "./PlansView";
import { 补计划详情 } from "./plan-rows";
import { 取抽屉计划 } from "./plans-drawer-actions";
import type { 计划页属性 } from "./load";
import { 记一次使用 } from "@/lib/use-count-client";

/** 抽屉宽：桌面 560，767 以下全宽（断点同 globals.css） */
export const 抽屉宽 = 560;

/**
 * 客户页右侧「跟进计划」抽屉（UI-1208e B1）：点页头入口原地滑出，点遮罩 / 关闭回到原来的筛选列表，不跳页。
 * 内容就是 /follow-ups/plans 整页那份（PlansView 嵌入模式），整页路由仍可直达；抽屉头给「打开整页」。
 */
export default function PlansDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const 窄 = useNarrow("(max-width: 767px)");
  const [数据, set数据] = useState<计划页属性 | null>(null);
  const [错, set错] = useState(false);
  const [n, setN] = useState<string | undefined>(undefined);
  const [第几次, set第几次] = useState(0);
  useEffect(() => { if (open) 记一次使用("plans-drawer"); }, [open]);
  useEffect(() => {
    if (!open) return;
    let 停 = false;
    取抽屉计划(n).then((r) => { if (!停) { set数据(r); set错(false); } }).catch(() => { if (!停) set错(true); });
    return () => { 停 = true; };
  }, [open, n, 第几次]);
  return (
    <Drawer
      placement="right"
      open={open}
      onClose={onClose}
      size={窄 ? "100%" : 抽屉宽}
      rootClassName="plans-drawer"
      destroyOnHidden
      title="跟进计划"
      extra={
        <Link className="plans-drawer-full" href="/follow-ups/plans?scope=mine" onClick={onClose}>打开整页</Link>
      }
    >
      {错 ? (
        <div className="plans-drawer-err" role="alert">没取到跟进计划。<Button type="link" size="small" onClick={() => set第几次((v) => v + 1)}>重试</Button></div>
      ) : !数据 ? (
        <Skeleton active paragraph={{ rows: 6 }} />
      ) : (
        <PlansView {...数据} 嵌入 刷新={(新n) => { if (新n && 新n !== n) setN(新n); else set第几次((v) => v + 1); }} 存下一步={改项目下一步时间} {...(数据.每组 ? { 补详情: 补计划详情 } : {})} />
      )}
    </Drawer>
  );
}

