"use client";

/**
 * 记沟通弹窗底部「顺便排下次跟进」（T-0283，UI-1209 U-54）：3 天后 / 7 天后 / 自定义 + 主题，选填。
 * 只管摆和写进表单的三格（顺排选 / 顺排日 / 顺排主题）；换算与校验在 lib/project-core/follow-next-plan.ts，保存时由 FollowUpForm 经 saveFollowUp 附带.plan 同事务落库。
 */
import { Button, Checkbox, Form, Input, Space } from "antd";
import DatePicker from "@/components/BusinessDatePicker";
import type { FormInstance } from "antd";
import { dayjs, fmtDateTime } from "@/lib/utils";
import { 顺排预设, 顺排日, 顺排日已过, type 顺排选 } from "@/lib/project-core/follow-next-plan";

export function 顺排下次跟进({ form, 选, 改了 }: { form: FormInstance; 选: 顺排选 | undefined; 改了: () => void }) {
  const 点 = (值: 顺排选) => { form.setFieldsValue({ 顺排选: 选 === 值 ? undefined : 值, ...(值 === "自定义" ? {} : { 顺排日: undefined }) }); 改了(); };
  const 钮 = (值: 顺排选, 叫: string) => (
    <Button key={叫} size="small" type={选 === 值 ? "primary" : "default"} ghost={选 === 值} aria-pressed={选 === 值} onClick={() => 点(值)}>{叫}</Button>
  );
  return (
    <div className="fu-next" data-testid="fu-next-plan">
      <div className="fu-next-t">顺便排下次跟进（选填）</div>
      <Space size={4} wrap>
        {顺排预设.map((x) => 钮(x.天, x.叫))}
        {钮("自定义", "自定义")}
        {选 != null && 选 !== "自定义" && <span className="fu-next-day">{dayjs(顺排日(选, new Date())).format("M 月 D 日")}</span>}
      </Space>
      <Form.Item name="顺排选" hidden><Input /></Form.Item>
      {选 === "自定义" && (
        <Form.Item name="顺排日" className="fu-next-item"><DatePicker aria-label="下次跟进日期" className="fu-next-date" format="YYYY-MM-DD" disabledDate={(x) => 顺排日已过(x.format("YYYY-MM-DD"), new Date())} /></Form.Item>
      )}
      {选 != null && (
        <Form.Item name="顺排主题" className="fu-next-item"><Input aria-label="下次跟进主题" maxLength={60} placeholder="下次聊什么，如：确认报价" /></Form.Item>
      )}
    </div>
  );
}

/** AI 拆出的「下次跟进计划」那一行：手排了下次跟进（选了 3 天后 / 7 天后 / 自定义）就置灰，行尾说明这条不建（附带只有一个计划位，保存只落手排那条） */
export function AI计划行({ plan, 手排了, onChange }: { plan: { subject: string; plannedAt: string; method: string; checked: boolean }; 手排了: boolean; onChange: (v: boolean) => void }) {
  return (
    <Checkbox checked={plan.checked && !手排了} disabled={手排了} onChange={(e) => onChange(e.target.checked)} data-testid="fu-ai-plan">
      同时创建下次跟进计划：{plan.subject} · {fmtDateTime(plan.plannedAt)} · {plan.method}
      {手排了 && <span className="fu-next-day">　已手排下次跟进，这条不建</span>}
    </Checkbox>
  );
}
