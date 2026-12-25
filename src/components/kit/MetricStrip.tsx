"use client";
/** 数字条：一排数字是一条、不做成一张张卡。标签在上、数字在下，相邻一条细竖线；点得动的悬停才变蓝 */
import type { ReactNode } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { InfoTip } from "@/components/SchemeC";

export type Metric = {
  key: string;
  标签: string;
  数: ReactNode;
  /** 可点时读屏念的数（数传的是节点时用）；不给就用文字 / 数字的 数 */
  读数?: string;
  /** 数字下面一行淡字 */
  注?: ReactNode;
  /** 标签旁的 ⓘ */
  说明?: ReactNode;
  /** 给 href 或 点 就能点；都没有 = 只能看 */
  href?: string;
  点?: () => void;
  /** 逾期红、留意橙；数是 0 时不上色、自动变淡 */
  语气?: "逾期" | "留意" | "淡";
  选中?: boolean;
  testid?: string;
};

export default function MetricStrip({ 项, label }: { 项: Metric[]; /** 这一条数字叫什么（读屏） */ label?: string }) {
  return (
    <div className="kit-metrics">
      <ul className="kit-metrics-l" aria-label={label}>
        {项.map((m) => {
          const 语气 = m.数 === 0 || m.数 === "0" ? "淡" : m.语气;
          const 数话 = m.读数 ?? (typeof m.数 === "string" || typeof m.数 === "number" ? m.数 : undefined);
          const 读 = 数话 === undefined ? m.标签 : `${m.标签} ${数话}`;
          return (
            <li key={m.key} className="kit-metric" data-tone={语气} data-on={m.选中 || undefined} data-testid={m.testid}>
              <span className="kit-metric-k">{m.标签}{m.说明 && <InfoTip text={m.说明} />}</span>
              {m.href ? (
                <Link href={m.href} className="kit-metric-v kit-metric-go" aria-label={读} aria-current={m.选中 ? "true" : undefined} onClick={m.点}>{m.数}<LinkPending /></Link>
              ) : m.点 ? (
                <button type="button" className="kit-metric-v kit-metric-go" aria-label={读} aria-pressed={!!m.选中} onClick={m.点}>{m.数}</button>
              ) : (
                <span className="kit-metric-v">{m.数}</span>
              )}
              {m.注 && <span className="kit-metric-n">{m.注}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
