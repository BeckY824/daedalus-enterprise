"use client";

import { useSaved } from "@/lib/settings-draft";
import { useCallback, useState } from "react";
import { Button, Card, Select, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { 角色名, 业务角色 } from "@/lib/role-policy";
import { 规则 } from "@/lib/biz-core/rules-table";
import { 字段, 字段名们, 字段级别of, 推荐字段配置, 教练字段级别, type 字段配置, type 字段名 } from "@/lib/biz-core/field-perm-table";
import { 设字段权限 } from "../org-actions";
import { useDirtyMark } from "@/lib/settings-dirty";
import type { OrgCtx } from "./org-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话, 没改放弃话 } from "@/lib/disabled-why";

const 级别名 = { 改: "能改", 看: "只能看", 藏: "看不到" } as const;
export default function FieldPermCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 字段权限挡, 忙, 存 } = ctx;
  // 字段权限的草稿同理：记下起草时页面上的表，页面上的表变了（保存成功、别人改了）草稿作废，显示新的
  const [底, 记存] = useSaved(value.字段权限);
  const 页面表 = JSON.stringify(底);
  const [草稿, set草稿] = useState<{ 基于: string; 表: 字段配置 } | null>(null);
  const 表 = 草稿 && 草稿.基于 === 页面表 ? 草稿.表 : 底;
  const 表改了 = JSON.stringify(表) !== 页面表;
  const 设格 = (f: 字段名, r: 业务角色, v: keyof typeof 级别名) => {
    const 行 = { ...表[f] };
    if (v === "改") delete 行[r];
    else 行[r] = v;
    const { [f]: _旧, ...别的 } = 表;
    set草稿({ 基于: 页面表, 表: Object.keys(行).length ? { ...别的, [f]: 行 } : 别的 });
  };
  // 存成了：交出去的就是新底；途中又改了的草稿改挂到新底上，仍算没保存
  const 存草 = async () => {
    const r = await 存("字段权限", () => 设字段权限(表, 底));
    if (r.ok) {
      记存(表);
      set草稿((x) => (x && x.表 !== 表 ? { ...x, 基于: JSON.stringify(表) } : null));
    }
    return r;
  };
  useDirtyMark("org-field-perm", 表改了 ? 1 : 0, {
    名: "字段权限", 存: () => 存草(),
    弃: () => set草稿(null),
  });
  // 放不下（手机、窄窗）时：首列固定；右边还有没露出来的列就在右缘渐隐
  const [能滚, set能滚] = useState({ 放不下: false, 右: false });
  const 量 = useCallback((框: HTMLDivElement | null) => {
    if (!框) return;
    const 看滚 = () => {
      const 放不下 = 框.scrollWidth > 框.clientWidth + 1;
      const 右 = 框.scrollLeft + 框.clientWidth < 框.scrollWidth - 1;
      set能滚((o) => (o.放不下 === 放不下 && o.右 === 右 ? o : { 放不下, 右 }));
    };
    const 看 = new ResizeObserver(看滚);
    看.observe(框);
    if (框.firstElementChild) 看.observe(框.firstElementChild);
    框.addEventListener("scroll", 看滚, { passive: true });
    return () => { 看.disconnect(); 框.removeEventListener("scroll", 看滚); };
  }, []);
  return (
      <Card title="字段权限" data-set-find="教练 销售教练 教练字段" extra={字段权限挡 && <span style={{ color: "var(--text-muted)" }}>{字段权限挡}</span>}>
        <p className="muted">
          打开上面的「{规则.字段权限.名}」才生效。每格是这个角色对这个字段能做什么：能改、只能看；电话还能选看不到（页面、导出、AI 助手里都打码；沟通正文里手写的号码只对销售教练打码）。
          没动过的格都是能改。总管理不受限。「用推荐表」填的是我们建议的默认（成交段渠道、市场只能看，项目组员只改备注），保存后再打开规则。
        </p>
        <div ref={量} className={`org-field-perm-wrap${能滚.放不下 ? " is-over" : ""}${能滚.右 ? " fade-r" : ""}`}>
          <table className="org-field-perm" data-testid="org-field-perm">
            <thead>
              <tr>
                <th>字段</th>
                {业务角色.map((r) => <th key={r}>{角色名[r]}</th>)}
              </tr>
            </thead>
            <tbody>
              {字段名们.map((f) => (
                <tr key={f}>
                  <th scope="row">{字段[f].名}<div className="muted">{字段[f].用在}</div></th>
                  {业务角色.map((r) => r === "coach" ? (
                    // 销售教练的字段级别固定（Q9，field-perm-table.ts 教练字段级别）：不进配置表
                    <td key={r} className="muted" data-testid={`org-field-perm-coach-${f}`}>{级别名[教练字段级别(f)]}</td>
                  ) : (
                    <td key={r}>
                      <Select data-set-id="org.field_perm" size="small" className="org-field-perm-sel" aria-label={`${角色名[r]} 对「${字段[f].名}」`} disabled={!!字段权限挡 || 忙("字段权限")}
                        value={字段级别of(表, f, r)} onChange={(v) => 设格(f, r, v)}
                        options={(字段[f].能藏 ? (["改", "看", "藏"] as const) : (["改", "看"] as const)).map((x) => ({ value: x, label: 级别名[x] }))} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!字段权限挡 && (
          <Space wrap style={{ marginTop: 12 }}>
            <Button data-set-id="org.act.orgtab2" disabled={忙("字段权限")} data-testid="org-field-perm-suggest" onClick={() => set草稿({ 基于: 页面表, 表: 推荐字段配置 })}>用推荐表</Button>
            <WhyOff why={!表改了 && 没改放弃话}><Button data-set-id="org.act.orgtab1" disabled={!表改了 || 忙("字段权限")} onClick={() => set草稿(null)}>放弃修改</Button></WhyOff>
            <CardSave><WhyOff why={!表改了 && 没改话}><SaveButton disabled={!表改了 || 忙("字段权限")} data-testid="org-field-perm-save" 做={存草}>保存字段权限</SaveButton></WhyOff></CardSave>
          </Space>
        )}
      </Card>
  );
}
