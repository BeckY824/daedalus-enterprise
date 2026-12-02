"use client";

import { Tag, Tooltip, message } from "antd";
import { 二期无效原因, 无效原因话, 醒目无效话, type 无效沟通原因 } from "@/lib/enterprise/tri-state-quota";

/**
 * 有效沟通二期（P-沟通-16）：所有不算有效沟通的沟通（二期三条，也包括一期那几条：太短、占位词、只有链接、没有文字——
 * 含 P-沟通-14 那 4 个只提示入口存进来的），在记录列表里标「未计入」，悬停按各自的原因说；只标二期启用时刻以后写入的。
 * 同一个原因文案 无效原因话 + 醒目无效话，和保存时的提示一句话不差
 */
export function 未计入标({ 原因, testId }: { 原因: 无效沟通原因; testId?: string }) {
  return (
    <Tooltip title={`${无效原因话[原因]}。${醒目无效话}`}>
      <Tag color="warning" variant="filled" data-testid={testId ?? "follow-not-counted"}>未计入</Tag>
    </Tooltip>
  );
}

/**
 * 保存那一下的醒目提示：保存动作回来的结果里带二期三条之一，弹一条 warning 级提示停留 8 秒（不是角落一行灰字）。
 * 选 message 而不是 Modal：沟通已经存下了，记沟通是高频动作，Modal 要多点一下；warning 条停得久、颜色醒目，且不挡着继续写
 */
export function 提醒未计入(res: unknown): boolean {
  const k = res && typeof res === "object" ? ((res as Record<string, unknown>).超时短沟通 ?? (res as Record<string, unknown>).短沟通) : null;
  if (typeof k !== "string" || !二期无效原因.includes(k as 无效沟通原因)) return false;
  message.warning({ content: `${无效原因话[k as 无效沟通原因]}。${醒目无效话}`, duration: 8, key: "follow-not-counted" });
  return true;
}
