"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Checkbox } from "antd";
import { 存话术库名单 } from "./actions";

/** 谁能用话术库（只有系统管理员看得到这块）：勾上的角色能看到入口、页面和接口；系统管理员不受限 */
export default function ScriptRolesCard({ 可选, 当前 }: { 可选: { 键: string; 名: string }[]; 当前: string[] }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [选, 设选] = useState<string[]>(当前);
  const [忙, 开始] = useTransition();
  return (
    <section className="sl-roles" aria-label="谁能用话术库">
      <span className="sl-roles-title">谁能用话术库</span>
      <Checkbox.Group value={选} options={可选.map((x) => ({ label: x.名, value: x.键 }))} onChange={(v) => 设选(v as string[])} />
      <Button
        size="small"
        loading={忙}
        onClick={() =>
          开始(async () => {
            const r = await 存话术库名单(选);
            if (r.ok) { message.success("已保存"); router.refresh(); } else message.error(r.error);
          })
        }
      >
        保存
      </Button>
    </section>
  );
}
