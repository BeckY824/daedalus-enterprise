import { 币种名 } from "@/lib/currency";

/** 「另有 50 人民币」：多份合同里主币种以外的那几份（不折算、不相加），两种以上写全 */
export const 别币话 = (别币?: readonly { 币种: string; 数: number }[]): string =>
  别币?.length ? `另有 ${别币.map((x) => `${x.数.toLocaleString("zh-CN")} ${币种名(x.币种)}`).join("、")}` : "";

/** 合同合计下面那行小字；一行放不下省略号，悬停看全（全站 TruncTip）。没有别币什么都不画 */
export default function OtherCurrency({ 别币 }: { 别币?: readonly { 币种: string; 数: number }[] }) {
  const 话 = 别币话(别币);
  if (!话) return null;
  return <span data-testid="other-currency" className="other-currency">{话}</span>;
}
