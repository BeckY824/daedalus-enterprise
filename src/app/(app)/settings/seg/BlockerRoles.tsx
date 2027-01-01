"use client";

import { useSaved, 存记 } from "@/lib/settings-draft";
import { useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Card, Segmented, Space, Switch } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { 角色名, 业务角色 as 业务角色们 } from "@/lib/role-policy";
import { 存卡点角色开关Action } from "@/app/(app)/projects/blocker-actions";
import { type 卡点角色开关, type 卡点范围 } from "@/lib/project-core/blocker-rules";
import { 存法 } from "@/components/settings/project-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

/**
 * 卡点按业务角色的两个开关（11-01 B6 / B7）：启用 / 停用；只看自己 / 可看全部。
 * 只看自己 = 创建人、创建人的直属上级、项目负责人和组员、认领人能看到；看得到就能认领。
 * 账号角色不算数，没设业务角色的人看不到卡点。只有总管理员能改
 */
export default function BlockerRolesCard({
  开关, 挡, 忙, 存,
}: {
  开关: 卡点角色开关; 挡: string | null; 忙: boolean; 存: 存法;
}) {
  const [草稿, set草稿] = useState<卡点角色开关>(开关);
  const [底, 记存] = useSaved(开关);
  const 改了 = 业务角色们.some((r) => 草稿.启用[r] !== 底.启用[r] || 草稿.范围[r] !== 底.范围[r]);
  const 保存 = () => 存记(() => 存(() => 存卡点角色开关Action(草稿)), () => 记存(草稿));
  useDirtyMark("seg-blocker-roles", 改了 ? 1 : 0, {
    名: "卡点：谁能用", 存: () => 保存(),
    弃: () => set草稿(底),
  });
  return (
    <Card title="卡点：谁能用" extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        按业务角色设。「只看自己」能看到自己发的、自己下属发的、自己负责或参与的项目上的、自己认领的卡点；「可看全部」看全公司。看得到就能认领。
      </div>
      <div className="blk-roles" role="table" aria-label="卡点角色开关">
        {业务角色们.map((r) => (
          <div key={r} className="blk-role-row" role="row">
            <span className="blk-role-name" role="cell">{角色名[r]}</span>
            <span role="cell">
              <Switch data-set-id="project.block_roles.switch"
                size="small" aria-label={`${角色名[r]}启用卡点`} disabled={!!挡}
                checked={草稿.启用[r]} checkedChildren="启用" unCheckedChildren="停用"
                onChange={(v) => set草稿((d) => ({ ...d, 启用: { ...d.启用, [r]: v } }))}
              />
            </span>
            <span role="cell">
              <Segmented data-set-id="project.block_roles.scope"
                size="small" aria-label={`${角色名[r]}数据范围`} disabled={!!挡 || !草稿.启用[r]}
                value={草稿.范围[r]}
                onChange={(v) => set草稿((d) => ({ ...d, 范围: { ...d.范围, [r]: v as 卡点范围 } }))}
                options={[{ value: "自己", label: "只看自己" }, { value: "全部", label: "可看全部" }]}
              />
            </span>
          </div>
        ))}
      </div>
      {!挡 && (
        <Space style={{ marginTop: 12 }}>
          {改了 && <Button data-set-id="project.act.projectsettingstab9" disabled={忙} onClick={() => set草稿(底)}>撤销修改</Button>}
          <CardSave><WhyOff why={!改了 && 没改话}><SaveButton disabled={忙 || !改了} 做={保存}>保存</SaveButton></WhyOff></CardSave>
        </Space>
      )}
    </Card>
  );
}
