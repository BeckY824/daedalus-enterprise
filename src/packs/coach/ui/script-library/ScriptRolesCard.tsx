"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, Checkbox, Flex } from "antd";
import SaveButton from "@/components/SaveButton";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 存话术库名单 } from "@/packs/coach/ui/script-library/actions";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

/** 谁能用话术库（只有系统管理员看得到这块）：勾上的角色能看到入口、页面和接口；系统管理员不受限；一个都不勾存不了 */
export default function ScriptRolesCard({ 可选, 当前 }: { 可选: { 键: string; 名: string }[]; 当前: string[] }) {
  const router = useRouter();
  const [选, 设选] = useState<string[]>(当前);
  const [存的, 设存的] = useState<string[]>(当前);
  const 改了 = 可选.map((x) => x.键).filter((k) => 选.includes(k)).join() !== 可选.map((x) => x.键).filter((k) => 存的.includes(k)).join();
  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 存话术库名单(选);
      if (!r.ok) return r;
      设存的(选);
      router.refresh();
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    }
  }
  return (
    <Card title="谁能用话术库" size="small" className="wmod slib-roles" data-testid="script-roles">
      <Flex vertical gap={12}>
        <div><Checkbox.Group aria-label="谁能用话术库" value={选} options={可选.map((x) => ({ label: x.名, value: x.键 }))} onChange={(v) => 设选(v as string[])} /></div>
        <div><WhyOff why={!改了 ? 没改话 : 选.length === 0 && "至少选一个角色"}><SaveButton disabled={!改了 || 选.length === 0} data-testid="script-roles-save" 做={存}>保存</SaveButton></WhyOff></div>
      </Flex>
    </Card>
  );
}
