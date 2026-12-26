"use client";
import type { 发货进度数据 } from "@/lib/project/finance-board/ship-steps";

const 点名 = ["备好", "要发货", "财务放行", "发运", "签收"];

/** 项目页顶上一行五点：这单到哪了（T-1078） */
export default function ShipSteps({ 数据 }: { projectId: string; 数据: 发货进度数据 }) {
  if (数据.补录) return <div className="ship-steps muted" data-testid="ship-steps">历史补录</div>;
  const { 批, 亮, 当前, 话, 没同意, 原因 } = 数据;
  return (
    <div className="ship-steps" data-testid="ship-steps">
      {批 && <div className="muted ship-steps-nth">第 {批} 批</div>}
      <ol className="ship-steps-row">
        {点名.map((名, i) => (
          <li key={名} className={[亮[i] ? "is-on" : "", i === 当前 ? (没同意 ? "is-now is-no" : "is-now") : ""].join(" ").trim()} aria-current={i === 当前 ? "step" : undefined}>
            <span className="ship-steps-dot" aria-hidden="true" />
            <span>{名}</span>
            {i === 当前 && <span className="ship-steps-say">{话}</span>}
          </li>
        ))}
      </ol>
      {原因 && <div className="ship-steps-why">原因：{原因}</div>}
    </div>
  );
}
