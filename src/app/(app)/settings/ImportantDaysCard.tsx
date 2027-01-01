"use client";
/** 重要日子提醒（T-0754）：总开关、法定节假日逐个设提前几天、生日一个总的、自定义日期 */
import { useEffect, useState } from "react";
import { Button, Card, Input, InputNumber, Space, Switch } from "antd";
import dayjs from "dayjs";
import BusinessDatePicker from "@/components/BusinessDatePicker";
import SaveButton from "@/components/SaveButton";
import { useViewAs } from "@/components/ViewAsContext";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 节日名们, 提前上限, type 提前项, type 重要日子设置 } from "@/lib/enterprise/important-days-words";
import { DirtyMark, CardSave } from "@/components/settings/SaveBar";
import { 读重要日子, 存重要日子, type 重要日子现状 } from "./important-days-actions";


/** 退格清空时先空着等人输，不跳回旧值（跳回了再按 5 会变成 15、35）；空着离开就回到原来的天数 */
function DaysInput({ 念, 值, disabled, 改 }: { 念: string; 值: number; disabled: boolean; 改: (n: number) => void }) {
  const [空着, set空着] = useState(false);
  return (
    <InputNumber data-set-id="business.important_days_item" size="small" aria-label={念} min={0} max={提前上限} precision={0} className="imp-num" value={空着 ? null : 值} disabled={disabled}
      onChange={(n) => { set空着(n == null); if (n != null) 改(n); }} onBlur={() => set空着(false)} />
  );
}

export default function ImportantDaysCard() {
  const [现状, set现状] = useState<重要日子现状 | null>(null);
  // 看 = 动手改时页面上的样子，存的时候带上，别人刚改的不盖掉（T-1594）
  const [草稿, set草稿] = useState<{ 看: 重要日子设置; 表: 重要日子设置 } | null>(null);
  const 看别人 = useViewAs();
  const 取 = () => 读重要日子().then((x) => set现状(x?.ok && x.设置 ? x : null), () => set现状(null));
  useEffect(() => {
    void 取();
  }, []);
  if (!现状) return null;
  const 设 = 草稿?.表 ?? 现状.设置, 看到的 = 草稿?.看 ?? 现状.设置;
  const 能改 = 现状.能改 && !看别人;
  const 改了 = !!草稿 && JSON.stringify(草稿.表) !== JSON.stringify(看到的);
  const 改 = (x: Partial<重要日子设置>) => set草稿({ 看: 看到的, 表: { ...设, ...x } });
  const 改日 = (i: number, x: Partial<重要日子设置["自定义"][number]>) => 改({ 自定义: 设.自定义.map((c, j) => (j === i ? { ...c, ...x } : c)) });
  const 存 = async () => {
    try {
      const r = await 存重要日子(设, 看到的);
      if (!r.ok) return r;
      await 取();
      set草稿((x) => (x === 草稿 || !x ? null : { ...x, 看: 设 })); // 存的途中又改了的留着
      return r;
    } catch (e) {
      return { ok: false as const, error: 动作出错话(e, "没存成，请再试一次") };
    }
  };
  const 提前行 = (名: string, v: 提前项, 存回: (v: 提前项) => void, 念 = 名) => (
    <div key={名} className="imp-row">
      <span className="imp-name">{名}</span>
      <Switch data-set-id="business.important_days_item" size="small" aria-label={`${念}提醒`} checked={v.开} disabled={!能改} onChange={(开) => 存回({ ...v, 开 })} />
      提前
      <DaysInput 念={`${念}提前几天`} 值={v.提前} disabled={!能改 || !v.开} 改={(提前) => 存回({ ...v, 提前 })} />
      天
    </div>
  );
  return (
    <Card data-set-id="business.important_days" title="重要日子提醒" className="imp-card">
      <DirtyMark k="important-days" n={改了 ? 1 : 0} 动作={{ 名: "重要日子提醒", 存, 弃: () => set草稿(null) }} />
      <Space orientation="vertical" className="imp-fill">
        <div className="imp-row">
          <Switch data-set-id="business.important_days_on" aria-label="重要日子提醒总开关" checked={设.开} disabled={!能改} onChange={(开) => 改({ 开 })} />
          开启。节假日和自定义日期提醒名下有客户的同事，生日提醒客户负责人；赶上周末或放假提前到上一个工作日。
        </div>
        {节日名们.map((名) => 提前行(名, 设.节假日[名], (v) => 改({ 节假日: { ...设.节假日, [名]: v } })))}
        {!现状.明年已公布 && <div className="imp-muted">{现状.明年} 年的节假日安排还没公布，公布录入前那一年不提醒节假日。</div>}
        {提前行("联系人生日", 设.生日, (生日) => 改({ 生日 }))}
        <div>自定义日期</div>
        {设.自定义.map((c, i) => (
          <div key={c.id} className="imp-row">
            <Input data-set-id="business.important_days_item" aria-label="日期名称" placeholder="名称" maxLength={30} className="imp-input" value={c.名} disabled={!能改} onChange={(e) => 改日(i, { 名: e.target.value })} />
            <BusinessDatePicker data-set-id="business.important_days_item" aria-label="日期" value={c.日 ? dayjs(c.日) : null} disabled={!能改} onChange={(d) => 改日(i, { 日: d ? d.format("YYYY-MM-DD") : "" })} />
            <Switch data-set-id="business.important_days_item" checkedChildren="每年" unCheckedChildren="一次" aria-label="每年重复" checked={c.每年} disabled={!能改} onChange={(每年) => 改日(i, { 每年 })} />
            {提前行("提醒", c, (v) => 改日(i, v), c.名 || `第 ${i + 1} 个日期`)}
            {能改 && <Button data-set-id="business.important_days_item" size="small" type="text" onClick={() => 改({ 自定义: 设.自定义.filter((_, j) => j !== i) })}>删除</Button>}
          </div>
        ))}
        {能改 && <Button data-set-id="business.important_days_item" onClick={() => 改({ 自定义: [...设.自定义, { id: `d${Date.now().toString(36)}`, 名: "", 日: "", 每年: true, 开: true, 提前: 1 }] })}>添加日期</Button>}
        {能改 && <CardSave><SaveButton disabled={改了 ? undefined : true} 做={存}>保存</SaveButton></CardSave>}
      </Space>
    </Card>
  );
}
