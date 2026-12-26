"use client";
/**
 * 条件条「只看：… ×」：别处点数字进列表时挂在筛选行里，× 清掉这个条件。
 * 样子和旁边的筛选框一样：同高、同字号、同圆角，细边、没有底色。全站同类条件条都用这一个
 */
import type { ReactNode } from "react";
import { Tag, Tooltip } from "antd";
import { CloseOutlined } from "@/components/icons";

export default function FilterChip({ children, 清掉, 清掉话, title, className }: {
  children: ReactNode;
  清掉: () => void;
  /** × 的读屏名，说清清掉的是哪个条件 */
  清掉话: string;
  title?: string;
  className?: string;
}) {
  const 条 = (
    <Tag
      className={["kit-chip", className].filter(Boolean).join(" ")}
      closable
      // 条件在地址上，清掉由调用方改地址；不让 antd 自己先把条子藏起来
      onClose={(e) => { e.preventDefault(); 清掉(); }}
      closeIcon={<CloseOutlined aria-label={清掉话} />}
    >
      {children}
    </Tag>
  );
  return title ? <Tooltip title={title}>{条}</Tooltip> : 条;
}
