"use client";

import { useSaved, 存记 } from "@/lib/settings-draft";
import { useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Card, Select } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { 存卡点默认Action } from "@/app/(app)/projects/blocker-actions";
import { 卡点类型们, 影响等级们, type 卡点默认 } from "@/lib/project-core/blocker-rules";
import { 存法 } from "@/components/settings/project-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

/**
 * 卡点默认值（企业版）：发布时默认选的类型和影响（类型、影响都单选，各四个固定值）。
 * 11-01 定稿：卡点不设解决时限（库里的时限列留着，界面不显示、不让填）；阻碍原因改成下面的字典卡，多选。
 * 只有总管理员能改
 */
export default function BlockerDefaultsCard({
  默认, 挡, 忙, 存,
}: {
  默认: 卡点默认; 挡: string | null; 忙: boolean; 存: 存法;
}) {
  const [类型, set类型] = useState(默认.默认类型);
  const [影响, set影响] = useState(默认.默认影响);
  const [底, 记存] = useSaved(默认);
  const 改了 = 类型 !== 底.默认类型 || 影响 !== 底.默认影响;
  const 保存 = () => 存记(() => 存(() => 存卡点默认Action({ 默认类型: 类型, 默认影响: 影响 })), () => 记存({ ...默认, 默认类型: 类型, 默认影响: 影响 }));
  useDirtyMark("seg-blocker-defaults", 改了 ? 1 : 0, {
    名: "卡点默认值", 存: () => 保存(),
    弃: () => { set类型(底.默认类型); set影响(底.默认影响); },
  });
  const 行 = { display: "flex", gap: 8, alignItems: "center", marginBottom: 8, flexWrap: "wrap" as const };

  return (
    <Card title="卡点默认值" extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        在项目沟通记录上新建卡点时默认选中的类型和影响；卡点不设解决时限，只记从出现到解决用了几天。
      </div>
      <div style={行}>
        <span style={{ width: 72 }}>默认类型</span>
        <Select data-set-id="project.block_type" aria-label="默认卡点类型" style={{ width: 160 }} disabled={!!挡} value={类型} onChange={set类型} options={卡点类型们.map((t) => ({ value: t, label: t }))} />
      </div>
      <div style={行}>
        <span style={{ width: 72 }}>默认影响</span>
        <Select data-set-id="project.block_impact" aria-label="默认影响" style={{ width: 160 }} disabled={!!挡} value={影响} onChange={set影响} options={影响等级们.map((t) => ({ value: t, label: t }))} />
      </div>
      {!挡 && (
        <CardSave><WhyOff why={!改了 && 没改话}><SaveButton style={{ marginTop: 4 }} disabled={忙 || !改了} 做={保存}>保存</SaveButton></WhyOff></CardSave>
      )}
    </Card>
  );
}
