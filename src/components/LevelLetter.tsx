/**
 * 企业版客户级别章（F-客户-01，10-31 会议只显示字母；12-25 改版第 14 条改圆章）：S / A / B / C 一枚字母章。
 * 项目级别不用它（12-25 总控定：项目级别保留星标）。悬停看档名，读屏念「客户级别 A 重点」
 */
import type { ReactNode } from "react";
import { 企业级别, 企业级别说明 } from "@/lib/enterprise/customer-v2";

export default function LevelLetter({ level, 空 = null }: { level: unknown; 空?: ReactNode }) {
  const 级 = 企业级别(level);
  if (!级) return <>{空}</>;
  const 读法 = `客户级别 ${企业级别说明[级]}`;
  return (
    <span className={`cust-level cust-level-${级}`} title={读法} aria-label={读法}>
      {级}
    </span>
  );
}

/** 客户级别下拉的选项和选中值：章 + 档名（「A 重点」的字照旧）；「没分级」「不填」这类原样 */
function 项(value: unknown, 原: ReactNode): ReactNode {
  const 级 = 企业级别(value);
  return 级 ? <><LevelLetter level={级} />{` ${企业级别说明[级].replace(/^\S+\s*/, "")}`}</> : 原;
}
export const 级别下拉 = {
  optionRender: (o: { value?: unknown; label?: ReactNode }) => 项(o.value, o.label),
  labelRender: (o: { value?: unknown; label?: ReactNode }) => 项(o.value, o.label),
};
