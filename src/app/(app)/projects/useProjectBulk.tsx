"use client";

import { Button } from "antd";
import { ThunderboltOutlined } from "@/components/icons";
import { useNarrow } from "@/lib/roster";
import { useViewAs } from "@/components/ViewAsContext";
import type { 可选成员 } from "@/lib/utils";
import type { 项目行 } from "@/lib/project/board";
import { useBulkRelease } from "./useBulkRelease";
import { useBulkTransfer } from "./useBulkTransfer";

/** 项目列表的批量动作，电脑批量条和手机卡片批量条共用。手机不摆退回（P-界面-79）。看别人视角时一颗都不给，勾选框也就不出。自动分 = 不给就不摆「自动分配」 */
export function useProjectBulk({ 行, users, 自动分 }: {
  行: 项目行[];
  users: 可选成员[];
  自动分?: (选中: string[], 清空: () => void, 选中行: 项目行[]) => unknown;
}) {
  const 看别人 = !!useViewAs();
  const 手机 = useNarrow("(max-width: 767px)");
  const 批量退回钮 = useBulkRelease();
  const 批量转让 = useBulkTransfer(users);
  const 批量钮 = !看别人 && (自动分 || 行.some((r) => r.能批量转)) ? (选中: string[], 清空: () => void, 选中行: 项目行[]) => (
    <>
      {自动分 && <Button size="small" icon={<ThunderboltOutlined />} onClick={() => void 自动分(选中, 清空, 选中行)}>自动分配</Button>}
      {批量转让.钮(选中, 清空, 选中行)}
    </>
  ) : undefined;
  const 电脑批量钮 = 批量钮 || (!看别人 && 行.some((r) => r.能退回)) ? (选中: string[], 清空: () => void, 选中行: 项目行[]) => (
    <>{批量钮?.(选中, 清空, 选中行)}{!手机 && 批量退回钮(选中, 清空, 选中行)}</>
  ) : undefined;
  return { 批量钮, 电脑批量钮, 批量框: 批量转让.框 };
}
