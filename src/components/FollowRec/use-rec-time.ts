"use client";
/**
 * 新记的沟通选中了录音时的「发生时间」（T-1427）：系统里直接录的默认填录音开始那一刻；传的文件不改，只提一句。
 * 时间不是打开表单时的默认值（人改过、暂存带回来的、AI 填的）就不动。
 */
import { useCallback, useRef, useState } from "react";
import type { FormInstance } from "antd";
import dayjs from "dayjs";

export const 传的文件时间话 = "录音文件是哪天录的，请核对沟通时间";

/** 时间用什么存都行：读现在的值、写回、把一个时刻换成同一种写法 */
function useCore(读: () => string | undefined, 写: (v: string) => void, 格: (t: dayjs.Dayjs) => string, 初值: string | null) {
  const 默认 = useRef<string | null>(初值);
  const 填的 = useRef<string | null>(null);
  const [提示, set提示] = useState<string | null>(null);
  const 记默认 = useCallback((v: string) => { 默认.current = v; 填的.current = null; }, []);
  const 选到 = (d: { sourceKind: string; 开始于: string } | null) => {
    set提示(d?.sourceKind === "上传" ? 传的文件时间话 : null);
    const 现 = 读();
    if (现 === undefined || 默认.current === null || 现 !== (填的.current ?? 默认.current)) return;
    const 录于 = d && d.sourceKind !== "上传" ? 格(dayjs(d.开始于)) : null;
    if (录于 === null && 填的.current === null) return;
    填的.current = 录于;
    写(录于 ?? 默认.current);
  };
  return { 提示, 记默认, 选到 };
}

/** 时间在 antd 表单里（客户页记沟通） */
export function useRecTime(form: FormInstance) {
  const { 提示, 记默认, 选到 } = useCore(
    () => (form.getFieldValue("occurredAt") as dayjs.Dayjs | undefined)?.valueOf().toString(),
    (v) => form.setFieldsValue({ occurredAt: dayjs(Number(v)) }), (t) => String(t.valueOf()), null);
  const 默认时刻 = useCallback(() => { const t = dayjs(); 记默认(String(t.valueOf())); return t; }, [记默认]);
  return { 提示, 默认时刻, 选到 };
}

/** 时间是一个字符串状态（项目页记沟通）：第一次渲染的值就是默认值 */
export function useRecTimeText(值: string, set: (v: string) => void, 格式: string) {
  // 选到 由录音框在换了选中的那次渲染之后调，拿到的就是这次的值
  const { 提示, 选到 } = useCore(() => 值, set, (t) => t.format(格式), 值);
  return { 提示, 选到 };
}
