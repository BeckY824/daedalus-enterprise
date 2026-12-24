"use client";
/** 「登录已失效，先复制写好的字」旁边的复制钮（T-1082）：别的话不摆 */
import { useState } from "react";
import { Button } from "antd";
import { 复制文字, 复制失败文案 } from "@/lib/clipboard";
import { 失效带字话, 写着的字 } from "@/lib/login-expired";

export default function LoginExpiredCopy({ 话 }: { 话: string | null }) {
  const [结果, set结果] = useState("");
  if (话 !== 失效带字话) return null;
  return (
    <Button type="link" size="small" data-testid="login-expired-copy" onClick={async () => set结果((await 复制文字(写着的字())) ? "已复制" : 复制失败文案)}>
      {结果 || "复制"}
    </Button>
  );
}
