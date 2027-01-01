"use client";

import { Tag, Tooltip } from "antd";
import { 记未计入条, 内容摘要 } from "@/lib/not-counted-dialog";
import { 无效原因话, 醒目无效话, 未计入of, type 无效沟通原因 } from "@/lib/enterprise/tri-state-quota";

/**
 * 有效沟通二期（P-沟通-16）：所有不算有效沟通的沟通（二期三条，也包括一期那几条：太短、占位词、只有链接、没有文字——
 * 含 P-沟通-14 那 4 个只提示入口存进来的），在记录列表里标「未计入」，悬停按各自的原因说；只标二期启用时刻以后写入的。
 * 同一个原因文案 无效原因话 + 醒目无效话，和保存时的提示一句话不差
 */
export function 未计入标({ 原因, AI没看成, testId }: { 原因: 无效沟通原因; AI没看成?: boolean; testId?: string }) {
  // 太短送了 AI 却没看成（超时、出错）：换成告诉人怎么办的一句，手机上点标签也出
  const 没看成 = 原因 === "太短" && AI没看成;
  return (
    <Tooltip title={没看成 ? "AI 没看成，暂不算，补够字数就行" : `${无效原因话[原因]}。${醒目无效话}`} trigger={没看成 ? ["hover", "click"] : "hover"}>
      <Tag color="warning" variant="filled" data-testid={testId ?? "follow-not-counted"}>未计入</Tag>
    </Tooltip>
  );
}

/** AI 复核后改判有效的沟通：悬浮写「AI 复核：算有效」（列表 / 客户页 / 项目页共用） */
export function AI算有效标({ testId }: { testId?: string }) {
  return (
    <Tooltip title="AI 复核：算有效">
      <Tag variant="filled" data-testid={testId ?? "follow-ai-valid"}>AI 复核</Tag>
    </Tooltip>
  );
}

/** 沟通行上的判定小标：判成不算有效出「未计入」，否则 AI 复核改判有效的出「AI 复核」（记录列表 / 客户页 / 项目页共用） */
export function 沟通判定标({ 未计入, AI算有效, AI没看成, testId }: { 未计入?: 无效沟通原因; AI算有效?: boolean; AI没看成?: boolean; testId?: string }) {
  if (未计入) return <未计入标 原因={未计入} AI没看成={AI没看成} testId={testId} />;
  return AI算有效 ? <AI算有效标 /> : null;
}

/**
 * 保存那一下的醒目提示（T-0460 起是弹窗，不再是 8 秒的 message）：保存动作回来的结果里带「不算有效」的原因（二期三条 + 整词重复），
 * 交给全站那个弹窗（NotCountedDialog，只有「知道了」能关）。沟通已经存下了，所以保存本身不拦；批量时由 批开始 / 批结束 合成一次。
 * 名 = 批量时区分是哪一条的称呼（单条入口不传）
 */
/** 服务端保存返回值带 AI复核中: true = 这条真的排了 AI 复核（没排的不说「AI 正在复核」） */
const AI复核中of = (res: unknown): boolean => !!res && typeof res === "object" && (res as { AI复核中?: unknown }).AI复核中 === true;

export function 提醒未计入(res: unknown, 名?: string, 内容?: string | null): boolean {
  const 原因 = 未计入of(res);
  if (!原因) return false;
  const 摘 = 内容摘要(内容);
  记未计入条({ 原因, ...(名 ? { 名 } : {}), ...(摘 ? { 内容: 摘 } : {}), ...(AI复核中of(res) ? { AI复核中: true } : {}) });
  return true;
}

/**
 * 回收预警「记一条沟通」专用：E-1358 第 4 条「一定要直接弹窗提醒」——记了不算有效的沟通（三态那句 / 未计入 / 超时短沟通）一律弹，标题不变；
 * 只有服务端带了「超时短沟通」（超时未跟进计时中的线索，E-259）才说「也不会重置超时计时」，其余去掉这半句（回收不看有效沟通）
 */
export function 提醒超时未计入(res: unknown, 名?: string, 内容?: string | null): boolean {
  const 原因 = 未计入of(res);
  if (!原因) return false;
  const 有超时 = !!res && typeof res === "object" && "超时短沟通" in res && (res as { 超时短沟通: unknown }).超时短沟通 !== undefined;
  const 摘 = 内容摘要(内容);
  记未计入条({ 原因, ...(名 ? { 名 } : {}), ...(摘 ? { 内容: 摘 } : {}), ...(有超时 ? {} : { 不提超时: true }), ...(AI复核中of(res) ? { AI复核中: true } : {}) });
  return true;
}
