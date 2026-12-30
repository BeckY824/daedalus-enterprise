import "@/packs/coach/ui/skill-score/skill-score.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 读能力矩阵 } from "@/packs/coach/lib/skill-score-db";
import { 分数范围, 挪月, 能力们, 权重串 } from "@/packs/coach/lib/skill-score-rules";
import { PageHead } from "@/components/ui";
import { InfoTip } from "@/components/SchemeC";
import ScoreEditor from "@/packs/coach/ui/skill-score/ScoreEditor";

export const dynamic = "force-dynamic";

const 时间文 = (iso: string) => new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/**
 * 能力矩阵（6.3 第四块）：我带的人 × 五项能力，格子显示合成后的真分，没打的「—」；销售只看自己一行。
 * 上级评 / 自评各按开关；本人开着自评时交了自评才看得到上级给的分（没开自评 / 过了月直接看得到）；只有直属上级能打；只能打当月；看旧月时不写现行比例、没分的人权重标「—」，过了月只读；切换视图只读。
 * 功能开关关着、不是企业版、没资格看的人都是 404（不暴露页面存在）。每人一行标「本月用哪套权重」（已有分的月份 = 当月锁定的那套）。
 */
export default async function SkillScorePage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const me = await requireUser();
  const { m } = await searchParams;
  const 数据 = await 读能力矩阵(me, new Date(), typeof m === "string" ? m : undefined);
  if (!数据) notFound();
  const { 参与方, 比例 } = 数据;
  const 谁评 = 参与方.上级评 && 参与方.自评 ? `上级评 ${比例.上级}% + 自评 ${比例.自评}%` : 参与方.上级评 ? "只有上级评" : "只有本人自评";
  const 本人不见上级分 = 数据.行们.some((r) => r.上级分待自评);
  const 有分 = 数据.行们.some((r) => r.上级 || r.自评);
  return (
    <div className="ss-page wmod-page">
      <PageHead 副题明写 title="能力矩阵" subtitle={`${数据.月} 月 · ${数据.只看自己 || 数据.本人无分 ? "只显示你自己" : `${数据.行们.length} 位`} · ${数据.当月 ? `${谁评} · ` : ""}每项 ${分数范围.最小}–${分数范围.最大} 分${本人不见上级分 ? " · 交了自评才能看到上级的分" : 有分 ? "" : " · 这个月还没有人打分，格子是「—」"}${数据.视图中 ? " · 切换视图中，只读" : ""}`} extra={
        <nav className="ss-month" aria-label="换月份">
          {!数据.当月 && <span className="ss-src">过了月的分只能看，不能改</span>}
          <Link href={`?m=${挪月(数据.月, -1)}`} data-testid="skill-score-prev">上个月</Link>
          {!数据.当月 && <Link href={`?m=${挪月(数据.月, 1)}`} data-testid="skill-score-next">下个月</Link>}
        </nav>
      } />
      <div className="ss-block wmod wmod-pad">
      {数据.行们.length === 0 ? <p className="ss-empty">{数据.本人无分 ? "这个月没有你的分" : "你名下还没有直属或虚线下属"}</p> : (
        <div className="ss-scroll">
          <table className="ss-table" aria-label="能力矩阵">
            <thead>
              <tr>
                <th scope="col">成员</th>
                <th scope="col">本月用的权重</th>
                {能力们.map((x) => <th key={x.键} scope="col">{x.名}<InfoTip text={x.说明} label={`${x.名}说明`} /></th>)}
                <th scope="col">综合分</th>
                <th scope="col">打分</th>
              </tr>
            </thead>
            <tbody>
              {数据.行们.map((r) => (
                <tr key={r.id} data-testid="skill-score-row">
                  <th scope="row" className="ss-ell">{r.名}<span className="ss-src">{r.来源}</span></th>
                  <td className="ss-ell" data-label="本月用的权重" data-testid="skill-score-set" data-tip={r.套可显示 ? `${r.套.来源}：${权重串(r.套.权重)}（第 ${r.套.版本} 版）` : undefined}>{r.套可显示 ? <>{r.套.来源}<span className="ss-src">{权重串(r.套.权重)}</span></> : "—"}</td>
                  {能力们.map((x) => <td key={x.键} className="ss-cell" data-label={x.名} data-testid="skill-score-cell">{r.格子[x.键] ?? "—"}</td>)}
                  <td className="ss-cell" data-label="综合分" data-testid="skill-score-total" data-tip={r.仅 ? `只有${r.仅 === "自评" ? "自评" : "上级评"}打了，按已打的算` : undefined}>{r.上级分待自评 ? <span className="ss-src" data-testid="skill-score-wait-self">交了自评才能看到上级的分</span> : <>{r.合计 ?? "—"}</>}{r.仅 && <span className="ss-src">仅{r.仅 === "自评" ? "自评" : "上级评"}</span>}</td>
                  <td className="ss-act" data-label="打分" data-testid="skill-score-state"><div className="ss-act-in">
                    <span className="ss-state">
                      <span data-testid="skill-score-mode" data-tip={r.来源 === "本人" ? "按你自评那一刻的设置，可能和上级看到的不同" : "每个月第一次有人打分时锁定，之后改设置要到下个月才生效"}>本月按：{r.本月按}</span>
                      {r.无人能打 && <span data-testid="skill-score-no-rater">上级评 直属上级不能打分</span>}
                      {r.来源 !== "本人" && !r.无人能打 && (参与方.上级评 || r.上级) && <span data-tip={r.上级 ? `${r.上级.打分人} · ${时间文(r.上级.于)}` : undefined}>上级评 {r.上级 ? "已打" : "—"}{r.上级?.不计入 && <span className="ss-src" data-testid="skill-score-excluded">本月不计入综合分</span>}</span>}
                      {r.自评已锁 && <span className="ss-src" data-testid="skill-score-self-locked">已看到上级的分，自评不能再改</span>}
                      {(参与方.自评 || r.自评) && <span data-tip={r.自评 ? `${r.自评.打分人} · ${时间文(r.自评.于)}` : undefined}>自评 {r.自评 ? "已打" : "—"}{r.自评?.不计入 && <span className="ss-src" data-testid="skill-score-excluded">本月不计入综合分</span>}</span>}
                    </span>
                    <ScoreEditor 被评人={r.id} 名={r.名} 月={数据.月} 能={r.能} 已有={{ 上级: r.上级 && { 分: r.上级.分, 次: r.上级.次 }, 自评: r.自评 && { 分: r.自评.分, 次: r.自评.次 } }} />
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </div>
  );
}
