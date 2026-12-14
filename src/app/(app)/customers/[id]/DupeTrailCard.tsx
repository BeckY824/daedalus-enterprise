/**
 * 客户详情「查重留痕」只读卡（二阶段 4.4，数据 lib/enterprise/dupe-trail.ts）：客户名下那一行，「历史变更」小方框后面一个折叠块。
 * 服务端渲染、不带按钮、不写库；只露键类型，不露号码 / 名字原文。开关关着或没权限时页面不渲染它
 */
import "./dupe-trail.css";
import { UseCountDetails } from "@/components/UseCount";
import { beijingWallIso } from "@/lib/business-clock";
import type { 留痕卡数据 } from "@/lib/enterprise/dupe-trail";

const 时间话 = (t: Date) => beijingWallIso(t).slice(0, 16).replace("T", " ");

export default function DupeTrailCard({ 数据 }: { 数据: 留痕卡数据 }) {
  return (
    <UseCountDetails 功能="dupe-trail-open" className="dt-card" data-testid="dupe-trail-card">
      <summary className="dt-sum">
        <span>查重留痕</span>
        <span className="dt-n">{数据.总数}</span>
      </summary>
      <div className="dt-body">
        {数据.近.length === 0 ? (
          <div className="dt-empty">暂无记录</div>
        ) : (
          <ul className="dt-list">
            {数据.近.map((r) => (
              <li key={r.id} className="dt-row">
                <span className="dt-t">{时间话(r.时间)}</span>
                <span className="dt-who">{r.谁 || "—"}</span>
                <span className="dt-k">{r.键类型 ? `按${r.键类型}撞上` : "—"}</span>
                <span className="dt-r">{r.结果 || "—"}{r.同组 ? "（同组）" : ""}</span>
                <span className="dt-e">{r.入口 || "—"}</span>
                {r.重复咨询 && <span className="dt-x">{r.重复咨询}</span>}
                {r.预警档 > 0 && <span className="dt-x">已触发预警</span>}
              </li>
            ))}
          </ul>
        )}
        {数据.总数 > 数据.近.length && <div className="dt-more">只显示最近 {数据.近.length} 条，共 {数据.总数} 条</div>}
      </div>
    </UseCountDetails>
  );
}
