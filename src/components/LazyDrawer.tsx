"use client";
/** antd 抽屉拆成单独一包，不压首页首屏 JS（速度闸门）。用的地方第一次点开才挂（要 forceRender 的除外：水合完就取） */
import dynamic from "next/dynamic";
import type { DrawerProps } from "antd";

export default dynamic<DrawerProps>(() => import("./antd-drawer"), { ssr: false });
