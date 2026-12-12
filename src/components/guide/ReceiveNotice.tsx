"use client";
import { useEffect } from "react";
import { notification } from "antd";
import { 接收提示话 } from "@/lib/enterprise/receive-notice-text";
import { 已看接收提示 } from "@/app/(app)/guide-actions";

/**
 * 新成员首次登录提示一次（E-1240）：antd 通知，宽度随屏（手机不超出）、不盖遮罩、不抢焦点。
 * 一挂上就让服务器消掉「待提示」格，所以关掉、刷新、换设备都不再弹（即使没点关）。
 */
export default function ReceiveNotice() {
  useEffect(() => {
    notification.open({ message: 接收提示话.标题, description: 接收提示话.说明, duration: 0, placement: "bottomRight", key: "receive-notice" });
    已看接收提示().catch(() => {});
  }, []);
  return null;
}
