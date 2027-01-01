"use client";

import { useEffect, useState } from "react";
import { Form, Select, type FormInstance } from "antd";
import { 待办项目选项 } from "@/app/(app)/customers/[id]/todo-project-actions";

/** 客户页的默认项目：网址明确带着 project= 且就是当前页签那个才给；页面自己挑的页签不算人选的 */
export const 网址指明的项目 = (当前页签?: string) =>
  当前页签 && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("project") === 当前页签 ? 当前页签 : undefined;

/** 新建时框里先带哪个。指明了默认项目但它不在可选里（已结束等）就空着，不改带别的 */
export const 新建默认项目 = (全: readonly { id: string }[], 默认项目?: string) =>
  默认项目 ? 全.find((p) => p.id === 默认项目)?.id : 全.length === 1 ? 全[0].id : undefined;

/** 建 / 改待办框里选填的「项目」（T-1360）：只有一个没结束的项目默认带上、可清掉；没有可选的不占一行 */
export default function TodoProjectField({ form, open, customerId, 种, 记录id, 默认项目 }: {
  form: FormInstance;
  open: boolean;
  customerId?: string;
  种: "task" | "plan";
  记录id?: string;
  /** 从项目页加：默认就是这个项目 */
  默认项目?: string;
}) {
  // 带上问的是哪位客户：换了人、关了框，上一份就不算（不在 effect 里同步清）
  const [取到, set取到] = useState<{ 客: string; 项: { id: string; 名: string }[] } | null>(null);
  const 项 = open && 取到 && 取到.客 === customerId ? 取到.项 : [];
  useEffect(() => {
    if (!open || !customerId) return;
    let 作废 = false;
    待办项目选项(customerId, 记录id ? { 种, id: 记录id } : null).then((r) => {
      if (作废) return;
      const 全 = r.当前 && !r.可选.some((p) => p.id === r.当前!.id) ? [r.当前, ...r.可选] : r.可选;
      set取到({ 客: customerId, 项: 全 });
      const 现 = form.getFieldValue("tagProjectId") as string | null | undefined;
      // 草稿里带回来的、换了客户留下的，不在这一份里就清掉
      if (现 && !全.some((p) => p.id === 现)) form.setFieldsValue({ tagProjectId: undefined });
      if (form.getFieldValue("tagProjectId") !== undefined || form.isFieldTouched("tagProjectId")) return;
      const 默认 = 记录id ? r.当前?.id ?? null : 新建默认项目(全, 默认项目);
      form.setFieldsValue({ tagProjectId: 默认 });
    }, () => {});
    return () => { 作废 = true; };
  }, [open, customerId, 种, 记录id, 默认项目, form]);
  return (
    <Form.Item name="tagProjectId" label="项目（选填）" hidden={!项.length} normalize={(v) => v ?? null}>
      <Select allowClear placeholder="不选也能存" options={项.map((p) => ({ value: p.id, label: p.名 }))} />
    </Form.Item>
  );
}
