"use client";

import { useSaved } from "@/lib/settings-draft";
import { useState } from "react";
import { Button, Card, Checkbox, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { 设置项, 设置项们, 谁能改, type 改权限配置, type 能改的人, type 设置项名 } from "@/lib/biz-core/edit-perm-table";
import { 设改权限 } from "../org-actions";
import { useDirtyMark } from "@/lib/settings-dirty";
import type { OrgCtx } from "./org-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话, 没改放弃话 } from "@/lib/disabled-why";

/** 「后台设置谁能改」表的列 */
const 人列: readonly 能改的人[] = ["总管理员", "销售管理", "市场管理", "直属上级", "虚线上级"];
/** 表头显示的叫法：存的值还是「总管理员」（老配置都按这个存），界面统一叫总管理（D2-2） */
const 人列名 = (p: 能改的人) => (p === "总管理员" ? "总管理" : p);
export default function EditPermCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 能改, 忙, 存, 只看 } = ctx;
  // 「后台设置谁能改」的草稿：同上，页面上的表变了就作废
  const [底, 记存] = useSaved(value.改权限);
  const 页面改权限 = JSON.stringify(底);
  const [权限草稿, set权限草稿] = useState<{ 基于: string; 表: 改权限配置 } | null>(null);
  const 改权限 = 权限草稿 && 权限草稿.基于 === 页面改权限 ? 权限草稿.表 : 底;
  const 改权限改了 = JSON.stringify(改权限) !== 页面改权限;
  const 勾 = (项: 设置项名, 人: 能改的人, v: boolean) => {
    const 现在 = 谁能改(改权限, 项);
    const 可选: readonly 能改的人[] = 设置项[项].可选;
    const 新 = 可选.filter((p) => (p === 人 ? v : 现在.includes(p)));
    set权限草稿({ 基于: 页面改权限, 表: { ...改权限, [项]: 新 } });
  };
  // 存成了：交出去的就是新底；途中又改了的草稿改挂到新底上，仍算没保存
  const 存草 = async () => {
    const r = await 存("改权限", () => 设改权限(改权限, 底));
    if (r.ok) {
      记存(改权限);
      set权限草稿((x) => (x && x.表 !== 改权限 ? { ...x, 基于: JSON.stringify(改权限) } : null));
    }
    return r;
  };
  useDirtyMark("org-edit-perm", 改权限改了 ? 1 : 0, {
    名: "后台设置谁能改", 存: () => 存草(),
    弃: () => set权限草稿(null),
  });
  // 没开通每人每月限额（T-0834）：「线索分配配额」那行收起；一行都不剩时整张卡不摆
  const 行们 = 设置项们.filter((项) => 设置项[项].可选.length > 0 && !(value.没限额 && 项 === "线索配额"));
  if (!行们.length) return null;
  return (
      <Card title="后台设置谁能改" extra={只看}>
        <p className="muted">
          勾上的人能改，没勾的只能看。系统管理员都能改，不在表里；项目模式的其它设置只有系统管理员能改。
          「直属上级」「虚线上级」只能给自己的下属设。
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="org-field-perm" data-testid="org-edit-perm">
            <thead>
              <tr>
                <th>设置</th>
                {人列.map((p) => <th key={p}>{人列名(p)}</th>)}
              </tr>
            </thead>
            <tbody>
              {行们.map((项) => {
                const 谁 = 谁能改(改权限, 项);
                const 可选: readonly 能改的人[] = 设置项[项].可选;
                return (
                  <tr key={项} data-testid={`org-edit-perm-${项}`}>
                    <th scope="row">{设置项[项].名}</th>
                    {人列.map((p) => (
                      <td key={p}>
                        {可选.includes(p) ? (
                          <Checkbox data-set-id="org.settings_who" checked={谁.includes(p)} disabled={!能改 || 忙("改权限")} aria-label={`${人列名(p)} 能改「${设置项[项].名}」`}
                            onChange={(e) => 勾(项, p, e.target.checked)} />
                        ) : <span className="muted">—</span>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {能改 && (
          <Space wrap style={{ marginTop: 12 }}>
            <WhyOff why={!改权限改了 && 没改放弃话}><Button data-set-id="org.act.orgtab1" disabled={!改权限改了 || 忙("改权限")} onClick={() => set权限草稿(null)}>放弃修改</Button></WhyOff>
            <CardSave><WhyOff why={!改权限改了 && 没改话}><SaveButton disabled={!改权限改了 || 忙("改权限")} data-testid="org-edit-perm-save" 做={存草}>保存</SaveButton></WhyOff></CardSave>
          </Space>
        )}
      </Card>
  );
}
