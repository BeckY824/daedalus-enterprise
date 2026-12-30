"use client";
/** 岗位账号改自己的密码（T-1056）：进不了设置页，在发货待办页上开 */
import { useState } from "react";
import dynamic from "next/dynamic";
import { Button } from "antd";
import { 可重试, 没取到 } from "@/components/retry-lazy";

// 点开才取：这个壳挂在整个应用的 layout 上，静态引会让每一页首屏都带上改密码表单连同表格
const PasswordTab = 可重试(() => dynamic(() => import("@/app/(app)/settings/PasswordTab").catch(() => 没取到("改密码")), {
  loading: () => <p className="muted" role="status">正在打开改密码…</p>,
}));

export default function PostPassword() {
  const [开, set开] = useState(false);
  return (
    <>
      <Button type="link" size="small" data-testid="post-password-open" aria-expanded={开} onClick={() => set开(!开)}>{开 ? "收起" : "改密码"}</Button>
      {开 && <PasswordTab 机器={null} />}
    </>
  );
}
