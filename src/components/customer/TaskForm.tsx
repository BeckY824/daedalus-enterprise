"use client";

import DatePicker from "@/components/BusinessDatePicker";

import { requiredText, 没填好话, 是没填好话 } from "@/lib/form-validation";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal, Form, Input, Checkbox, Typography, Button } from "antd";
import SaveButton from "@/components/SaveButton";
import { isCalendarDate } from "@/lib/schedule-date";
import { dayjs } from "@/lib/utils";
import TodoProjectField from "@/components/customer/TodoProjectField";
import { saveTask } from "@/actions/customer-detail-actions";
import { 聚焦首项 } from "@/lib/modal-focus";
import { useFormGuard } from "@/components/form-guard";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useFormReject, type 字段对照 } from "@/components/form-reject";

/** 服务端拒绝对到哪一格：只认开头几个字；对不上的（没权限、别人改过、已删）写在按钮上方 */
const 待办字段对照: 字段对照 = [
  [/^请填写待办内容/, ["title"]],
  [/^截止(时间|日期)/, ["dueAt"]],
];

export default function TaskForm({
  open,
  onClose,
  onSaved,
  customerId,
  record = null,
  默认项目,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  customerId: string;
  默认项目?: string;
  /** 给了就是编辑这一条（计划页「改」，2026-10-02 排查 3-4：原来待办建了就改不了） */
  /** updatedAt：编辑时的版本号（J-105），保存时交回去当闸门 */
  record?: { id: string; title: string; dueAt: string | null; dueHasTime?: boolean | null; updatedAt?: string } | null;
}) {
  const [form] = Form.useForm();
  const router = useRouter();
  const hasTime = Form.useWatch("hasTime", form) ?? true;
  // 保存中：网慢时连点两下会建出两条一样的待办（2026-10-02 排查）
  const [存着, set存着] = useState(false);
  const 拒 = useFormReject(form, 待办字段对照);
  // 点外面不关、关前问一句、新建的草稿留在本机（2026-10-19 客户反馈，components/form-guard.tsx）
  const 守 = useFormGuard({ open, form, 草稿键: record ? `编辑待办:${record.id}` : `新建待办:${customerId}`, 编辑: !!record, 关: () => { 拒.清(); onClose(); }, 忙: 存着, afterOpenChange: 聚焦首项 });

  useEffect(() => {
    if (open) {
      form.resetFields();
      if (record) form.setFieldsValue({ title: record.title, dueAt: record.dueAt ? dayjs(record.dueAt) : null, hasTime: !record.dueAt || !isCalendarDate(record.dueAt) });
      else form.setFieldsValue({ hasTime: true, dueAt: dayjs().add(1, "day").hour(9).minute(0) });
      form.setFields([{ name: "hasTime", touched: false }, { name: "dueAt", touched: false }]);
    }
  }, [open, form, record]);

  /**
   * 保存（原型 g.save）：保存中 / 已保存 / 没存上都显示在保存键里，不弹顶部提示。
   * 回 { ok:false, error } = 没存上，原因写在那一格下面或按钮上方（lib/form-reject）；对勾放完（SaveButton 的 成了）才关框
   */
  /** 存上了、对勾还在放：这时点取消 / Esc 当「存好了关框」，照样交给页面刷新 */
  const 存上了 = useRef(false);
  function 收尾() {
    存上了.current = false;
    onSaved();
  }
  function 关或收尾() {
    if (存上了.current) 收尾();
    else 守.要关();
  }
  async function 提交(): Promise<{ ok: boolean; error?: string }> {
    /*
      和另外三个弹框一样先拦再校验（2026-10-04 J-107）：原来 set存着 在 validateFields 之后，
      校验那一下的空当里第二下点击还能进来，只靠按钮转圈挡着
    */
    if (存着) return { ok: false, error: "正在保存，请稍等" };
    set存着(true);
    拒.清();
    // 校验没过：红字在框里；焦点再跳到第一处没填好的格（D4 · M8-a，和新建沟通、新建卡点框一样；等红字画出来再挪，#402 实操）
    const v = await form.validateFields().catch((e: { errorFields?: { name: (string | number)[] }[] }) => {
      const 名 = e?.errorFields?.[0]?.name;
      if (名) window.setTimeout(() => form.focusField(名), 0);
      return null;
    });
    if (!v) { set存着(false); return { ok: false, error: 没填好话 }; }
    try {
      const r = await saveTask({
        id: record?.id,
        版本: record?.updatedAt,
        customerId,
        title: v.title,
        tagProjectId: v.tagProjectId,
        dueAt: v.dueAt ? v.hasTime ? v.dueAt.toISOString() : v.dueAt.format("YYYY-MM-DD") : null,
        dueHasTime: !record || record.dueHasTime != null || form.isFieldTouched("hasTime") || form.isFieldTouched("dueAt") ? Boolean(v.hasTime) : undefined,
      });
      if (!r.ok) {
        // 服务端那句话照说（打开之后这条又变过了 / 已经删了，J-105），原来一律「没存上，请重试」，人只会再点一次、再被拦
        if (record) router.refresh();
        const 因 = "error" in r && r.error ? r.error : "没存上，请重试";
        拒.落(因);
        return { ok: false, error: 因 };
      }
      void window.desktopReminders?.刷新();
      守.存好了();
      存上了.current = true;
      return { ok: true };
    } catch (出错) {
      const 因 = 动作出错话(出错, "没存上，请重试");
      拒.落(因);
      return { ok: false, error: 因 };
    } finally {
      set存着(false);
    }
  }

  return (
    <Modal
      {...守.弹窗}
      onCancel={关或收尾}
      open={open}
      title={record ? "改待办" : "新建待办"}
      footer={[
        拒.总错行,
        <Button key="取消" onClick={关或收尾}>取消</Button>,
        // 设计语言 D4 · M8-a（D14）：新建、修改提交键都叫「保存」（原新建叫「创建」）；一直能点，没填好在格子下报红（antd Form 校验）
        <SaveButton key="存" 做={提交} 已保存="已保存" 没保存="没存上" 原因在别处={(因) => 拒.原因在别处(因) || 是没填好话(因)} 成了={() => { if (存上了.current) 收尾(); }}>保存</SaveButton>,
      ]}
      destroyOnHidden
    >
      {守.提示}
      <Form form={form} layout="vertical" style={{ marginTop: 8 }} onValuesChange={(改) => { 拒.清(改); 守.改了(); }}>
        <Form.Item name="title" className="draft-tag-item" label={<>待办内容{守.标}</>} rules={[requiredText("请填写待办内容")]}>
          <Input placeholder="如：跟进预算审批进度" />
        </Form.Item>
        <TodoProjectField form={form} open={open} customerId={customerId} 种="task" 记录id={record?.id} 默认项目={默认项目} />
        <Form.Item name="hasTime" valuePropName="checked"><Checkbox>指定钟点并到点提醒</Checkbox></Form.Item>
        {record?.dueAt && record.dueHasTime == null && !isCalendarDate(record.dueAt) && <Typography.Paragraph type="secondary">旧记录未保存是否选了钟点；只改内容会保留原提醒方式，请核对后重新选择日期或钟点。</Typography.Paragraph>}
        <Form.Item name="dueAt" label="截止时间">
          <DatePicker showTime={hasTime} format={hasTime ? "YYYY-MM-DD HH:mm" : "YYYY-MM-DD"} style={{ width: "100%" }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
