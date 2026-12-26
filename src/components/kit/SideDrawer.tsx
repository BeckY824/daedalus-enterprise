"use client";
/** 右侧抽屉壳：电脑上浮起圆角面板 + 极轻遮罩，手机全屏。宽三档 */
import { Drawer, type DrawerProps } from "antd";
import { useNarrow } from "@/lib/roster";

export default function SideDrawer({ 宽 = 400, 贴边 = false, rootClassName, styles, ...rest }: Omit<DrawerProps, "placement" | "size" | "width" | "styles"> & {
  宽?: 400 | 480 | 640;
  /** 正文不留内边距（清单行自己带） */
  贴边?: boolean;
  styles?: Extract<DrawerProps["styles"], object>;
}) {
  const 窄 = useNarrow("(max-width: 767px)");
  const s = styles as { body?: React.CSSProperties } | undefined;
  return (
    <Drawer
      {...rest}
      placement="right"
      size={窄 ? "100%" : `min(${宽}px, calc(100vw - 16px))`}
      rootClassName={["side-drawer kit-drawer", 贴边 && "kit-flush", rootClassName].filter(Boolean).join(" ")}
      styles={贴边 ? { ...s, body: { padding: 0, ...s?.body } } : styles}
    />
  );
}
