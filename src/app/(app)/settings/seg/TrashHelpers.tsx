"use client";

import { useSaved } from "@/lib/settings-draft";
import { useState } from "react";
import { Button, Card, Select, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { 设回收站副手 } from "../org-actions";
import { useDirtyMark } from "@/lib/settings-dirty";
import type { OrgCtx } from "./org-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话, 没改放弃话 } from "@/lib/disabled-why";

export default function TrashHelpersCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 能改, 忙, 存, 人选项, 只看 } = ctx;
  const [底, 记存] = useSaved(value.回收站副手 ?? []);
  const 页面副手 = JSON.stringify(底);
  const [副手草稿, set副手草稿] = useState<{ 基于: string; 人: string[] } | null>(null);
  const 副手 = 副手草稿 && 副手草稿.基于 === 页面副手 ? 副手草稿.人 : 底;
  const 副手改了 = JSON.stringify(副手) !== 页面副手;
  // 存成了：交出去的就是新底；途中又改了的草稿改挂到新底上，仍算没保存
  const 存草 = async () => {
    const r = await 存("副手", () => 设回收站副手(副手, 底));
    if (r.ok) {
      记存(副手);
      set副手草稿((x) => (x && x.人 !== 副手 ? { ...x, 基于: JSON.stringify(副手) } : null));
    }
    return r;
  };
  useDirtyMark("org-trash-helpers", 副手改了 ? 1 : 0, {
    名: "回收站副手", 存: () => 存草(),
    弃: () => set副手草稿(null),
  });
  return (
      <Card title="回收站副手" extra={只看} data-testid="org-trash-helpers">
        <p className="muted">系统管理员之外，这些人也能看回收站、恢复删掉的数据（只看得到平时看得到的）；彻底删除仍只有系统管理员。</p>
        <Select data-set-id="org.trash_helpers" mode="multiple" allowClear style={{ width: "100%", maxWidth: 480 }} aria-label="回收站副手" disabled={!能改 || 忙("副手")}
          placeholder="没有" optionFilterProp="label"
          value={副手} onChange={(v: string[]) => set副手草稿({ 基于: 页面副手, 人: v })}
          options={人选项} />
        {能改 && (
          <Space wrap style={{ marginTop: 12 }}>
            <WhyOff why={!副手改了 && 没改放弃话}><Button data-set-id="org.act.orgtab1" disabled={!副手改了 || 忙("副手")} onClick={() => set副手草稿(null)}>放弃修改</Button></WhyOff>
            <CardSave><WhyOff why={!副手改了 && 没改话}><SaveButton disabled={!副手改了 || 忙("副手")} data-testid="org-trash-helpers-save" 做={存草}>保存</SaveButton></WhyOff></CardSave>
          </Space>
        )}
      </Card>
  );
}
