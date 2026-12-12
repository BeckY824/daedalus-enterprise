import "./skill-score.css";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 读能力矩阵 } from "@/lib/enterprise/skill-score-db";
import { 能力们, 权重串 } from "@/lib/enterprise/skill-score-rules";
import { PageHead } from "@/components/ui";
import { InfoTip } from "@/components/SchemeC";

export const dynamic = "force-dynamic";

/**
 * 能力矩阵（6.3 第四块第一段）：我带的人 × 五项能力，格子「—」（打分录入随后）；销售只看自己一行。
 * 功能开关关着、不是企业版、没资格看的人都是 404（不暴露页面存在）。每人一行标「本月用哪套权重」。
 */
export default async function SkillScorePage() {
  const me = await requireUser();
  const 数据 = await 读能力矩阵(me);
  if (!数据) notFound();
  const { 参与方, 比例 } = 数据;
  const 谁评 = 参与方.上级评 && 参与方.自评 ? `上级评 ${比例.上级}% + 自评 ${比例.自评}%` : 参与方.上级评 ? "只有上级评" : "只有本人自评";
  return (
    <div className="ss-page">
      <PageHead title="能力矩阵" subtitle={`${数据.月} 月 · ${数据.只看自己 ? "只显示你自己" : `我带的人 ${数据.行们.length} 位`} · ${谁评} · 还没有打分，格子都是「—」`} />
      {数据.行们.length === 0 ? <p className="ss-empty">你名下还没有直属或虚线下属</p> : (
        <div className="ss-scroll">
          <table className="ss-table" aria-label="能力矩阵">
            <thead>
              <tr>
                <th scope="col">成员</th>
                <th scope="col">本月用的权重</th>
                {能力们.map((x) => <th key={x.键} scope="col">{x.名}<InfoTip text={x.说明} label={`${x.名}说明`} /></th>)}
                <th scope="col">合计</th>
              </tr>
            </thead>
            <tbody>
              {数据.行们.map((r) => (
                <tr key={r.id} data-testid="skill-score-row">
                  <th scope="row" className="ss-ell">{r.名}<span className="ss-src">{r.来源}</span></th>
                  <td className="ss-ell" data-testid="skill-score-set" data-tip={`${r.套.来源}：${权重串(r.套.权重)}（第 ${r.套.版本} 版）`}>{r.套.来源}<span className="ss-src">{权重串(r.套.权重)}</span></td>
                  {能力们.map((x) => <td key={x.键} className="ss-cell">{r.格子[x.键] ?? "—"}</td>)}
                  <td className="ss-cell">—</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
