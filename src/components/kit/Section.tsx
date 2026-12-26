/** 纸面分组：小标题 + 数 + 右侧小动作 + 一条细线，不套框 */
import type { ReactNode } from "react";

export default function Section({ 标题, 数, 动作, children, testid }: {
  标题: ReactNode;
  数?: number;
  动作?: ReactNode;
  children?: ReactNode;
  testid?: string;
}) {
  return (
    <section className="kit-sec" data-testid={testid}>
      <div className="kit-sec-h">
        <h2>{标题}</h2>
        {数 !== undefined && <span className="kit-sec-n">{数}</span>}
        {动作 && <span className="kit-sec-a">{动作}</span>}
      </div>
      {children}
    </section>
  );
}
