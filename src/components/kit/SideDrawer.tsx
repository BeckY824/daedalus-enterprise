"use client";
/** 右侧抽屉壳：电脑上浮起圆角面板 + 极轻遮罩，手机全屏。宽五档（920 给对照原件用） */
import { Drawer, type DrawerProps } from "antd";
import { useNarrow } from "@/lib/roster";
import { useCloseFocus } from "@/lib/close-focus";

export default function SideDrawer({ 宽 = 400, 贴边 = false, 模块 = false, children, rootClassName, styles, ...rest }: Omit<DrawerProps, "placement" | "size" | "width" | "styles"> & {
  宽?: 400 | 480 | 560 | 640 | 920;
  /** 正文不留内边距（清单行自己带） */
  贴边?: boolean;
  /** 正文整个收进一块白色圆角模块；"名单" = 整个抽屉就一块名单，不套卡、直接铺在抽屉上。分多块的自己挂 wmod kit-mod */
  模块?: boolean | "名单";
  styles?: Extract<DrawerProps["styles"], object>;
}) {
  const 窄 = useNarrow("(max-width: 767px)");
  const s = styles as { body?: React.CSSProperties } | undefined;
  const 焦 = useCloseFocus(!!rest.open);
  return (
    <Drawer
      {...rest}
      focusable={{ ...rest.focusable, focusTriggerAfterClose: 焦.可还 && (rest.focusable?.focusTriggerAfterClose ?? true) }}
      placement="right"
      size={窄 ? "100%" : `min(${宽}px, calc(100vw - 16px))`}
      rootClassName={["side-drawer kit-drawer", 贴边 && "kit-flush", 模块 === "名单" && "kit-list", 焦.类, rootClassName].filter(Boolean).join(" ")}
      styles={贴边 ? { ...s, body: { padding: 0, ...s?.body } } : styles}
    >
      {模块 ? <div className={模块 === "名单" ? "kit-mod-list" : "wmod kit-mod"}>{children}</div> : children}
    </Drawer>
  );
}
