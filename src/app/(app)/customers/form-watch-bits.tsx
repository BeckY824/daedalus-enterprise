"use client";

/**
 * 客户表单里跟着打字变的两小块，各自监听那一格：监听放在表单顶层的话，每打一个字整张表单重画，手机上打字卡（T-1475）。
 */
import { Form, type FormInstance } from "antd";
import AttachEntry from "@/app/(app)/projects/new/AttachEntry";
import type { 撞号露出 } from "@/lib/enterprise/dupe-ledger";
import { 全称提示 } from "@/lib/enterprise/fullname-hint";

/** 全称那格下面的灰字（PR-7 摘来）：没填 → 列表上怎么显示；像人名 → 提醒写单位名称，不拦保存（P-抬头-13 / 16） */
export function FullnameHint({ form, 新建 }: { form: FormInstance; 新建: boolean }) {
  const 话 = 全称提示(Form.useWatch("name", form) as string | undefined, 新建);
  return 话 ? <span className="fullname-hint" data-testid="fullname-hint">{话}</span> : null;
}

/** 撞号的挂靠条：改备注时确认卡上「只带前 2000 字」跟着变（T-1274） */
export function RemarkAttachEntry({ form, 露出 }: { form: FormInstance; 露出: 撞号露出 }) {
  Form.useWatch("remark", form);
  return <AttachEntry 露出={露出} 取材料={() => ({ 原文: form.getFieldValue("remark") ?? null })} />;
}
