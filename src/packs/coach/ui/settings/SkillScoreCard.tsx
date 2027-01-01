"use client";

/**
 * 设置 → 业务配置 →「能力打分」（企业版，二阶段 6.3 第四块第一段，E-1201 / E-1203）：
 * 整块功能开关（默认关）+ 公司默认的五项权重 + 可按人另设一套 + 上级评 / 自评开关与比例。每套五项合计必须 100。
 * 系统管理员改，别人只读；改完留痕。打分录入在能力矩阵页。打开时自己取一遍，页签不用多传。
 */
import { CardSave, DirtyMark } from "@/app/(app)/settings/SaveBar";
import { useEffect, useState } from "react";
import { Button, Card, InputNumber, Select, Switch } from "antd";
import RateInput from "@/app/(app)/settings/seg/RateInput";
import { 比例格问题, type 比例格 } from "@/lib/project-core/rate-input";
import SaveButton from "@/components/SaveButton";
import { InfoTip, WhyOff } from "@/components/SchemeC";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 参与基准, 打分设置概况 } from "@/packs/coach/lib/skill-score-db";
import { 能力们, 权重合计, type 权重 } from "@/packs/coach/lib/skill-score-rules";
import { 读打分设置, 设打分开关, 设打分公司权重, 设打分个人权重, 设打分参与方 } from "@/packs/coach/ui/settings/skill-score-actions";
import { 没改话, 没改放弃话 } from "@/lib/disabled-why";
import { useFlip } from "@/app/(app)/settings/use-flip";

const 好 = (x: unknown): 打分设置概况 | null => {
  const o = x as 打分设置概况 | null;
  return o && typeof o === "object" && o.存档 && o.参与方 && typeof o.开 === "boolean" ? o : null;
};
type 草 = Record<string, number | null>;
const 转草 = (w: 权重): 草 => ({ ...w });
const 合计话 = (d: 草) => {
  const 整 = 能力们.every(({ 键 }) => typeof d[键] === "number" && Number.isInteger(d[键]));
  const 和 = 能力们.reduce((a, { 键 }) => a + (d[键] ?? 0), 0);
  const 合格 = 整 && 和 === 权重合计;
  return { 合格, 话: `合计 ${整 ? `${和}%` : "—"}${合格 ? "" : `，要正好 ${权重合计}%${整 ? `（${和 < 权重合计 ? "还差" : "多了"} ${Math.abs(权重合计 - 和)}）` : "，每项填 0 以上的整数"}`}` };
};

function WeightSet({ 草, 改, 禁, 前缀 }: { 草: 草; 改: (k: string, v: number | null) => void; 禁: boolean; 前缀: "公司" | "个人" }) {
  const { 合格, 话 } = 合计话(草);
  return (
    <>
      <ul className="cdc-list">
        {能力们.map(({ 键, 名, 说明 }) => (
          <li key={键} className="cdc-row">
            <span className="cdc-name"><span className="cdc-ell">{名}</span><InfoTip text={`${名}：${说明}`} label={`${名}说明`} /></span>
            <span className="cdc-days">
              {前缀 === "公司"
                ? <InputNumber data-set-id="business.skill_score_weights" aria-label={`${前缀}${名}权重`} min={0} max={权重合计} step={1} precision={0} value={草[键]} disabled={禁} onChange={(v) => 改(键, typeof v === "number" ? v : null)} />
                : <InputNumber data-set-id="business.skill_score_person" aria-label={`${前缀}${名}权重`} min={0} max={权重合计} step={1} precision={0} value={草[键]} disabled={禁} onChange={(v) => 改(键, typeof v === "number" ? v : null)} />}
              <span className="muted">%</span>
            </span>
          </li>
        ))}
      </ul>
      <div className={合格 ? "muted cdc-note" : "cdc-err"} role="status" data-testid={`${前缀}合计`}>{话}</div>
    </>
  );
}

export default function SkillScoreCard() {
  const [概况, set概况] = useState<打分设置概况 | null>(null);
  const [公司草, set公司草] = useState<草 | null>(null);
  const [人, set人] = useState<string | null>(null);
  const [人草, set人草] = useState<草 | null>(null);
  const [参草, set参草] = useState<{ 上级评: boolean; 自评: boolean; 上级比例: 比例格 } | null>(null);
  // 草稿第一次产生时记住当时的基准 / 版本号：保存交这份，不取最新概况（别处刚改过就该被拒，不能被后来的刷新悄悄放过）；保存成功才清
  const [参基, set参基] = useState<参与基准 | null>(null);
  const [公司版, set公司版] = useState<number | null>(null);
  const [人版, set人版] = useState<number | null>(null);
  const [错, set错] = useState<string | null>(null);

  const [显, 先变] = useFlip();

  useEffect(() => {
    let 还在 = true;
    void 读打分设置().then((x) => 还在 && set概况(好(x)), () => {});
    return () => {
      还在 = false;
    };
  }, []);

  if (!概况) return null;
  const 禁 = !概况.能改;
  const 收 = (x: unknown) => set概况(好(x));
  const 待 = 概况.待权重;
  const 公司值 = 公司草 ?? 转草(待 ? 待.公司 : 概况.存档.公司);
  const 现用公司 = 概况.存档.公司;
  const 原占比 = 概况.待比例?.上级比例 ?? 概况.参与方.上级比例;
  const 参值 = 参草 ?? { ...概况.参与方, 上级比例: 原占比 };
  const 两边 = 参值.上级评 && 参值.自评;
  // 填错的是原文字符串、清空是 null（T-0749）。只开一方时占比那格收起来，填错的不挡保存，交原来的
  const 占比对 = typeof 参值.上级比例 === "number" && !比例格问题(参值.上级比例, "", true);
  const 参合格 = (参值.上级评 || 参值.自评) && (占比对 || !两边);
  const 交占比 = 占比对 ? (参值.上级比例 as number) : 原占比;
  const 目标 = 待 ?? 概况.存档;
  const 人的现值: 草 | null = 人 ? 转草(目标.按人[人] ?? 目标.公司) : null;
  const 人现用 = 人 ? (概况.存档.按人[人] ?? 概况.存档.公司) : null;
  const 说起用 = (现: 权重, 新: 权重) => `这个月仍用 ${能力们.map(({ 键 }) => 现[键]).join(" / ")}，${待?.起 ?? "下个月"} 起用 ${能力们.map(({ 键 }) => 新[键]).join(" / ")}`;
  const 人值 = 人草 ?? 人的现值;

  async function 做(f: () => Promise<{ ok: boolean; error?: string; 概况?: unknown }>, 完: (新版: number | null) => void): Promise<{ ok: boolean; error?: string }> {
    set错(null);
    try {
      const r = await f();
      if (!r.ok) return r;
      收(r.概况);
      完(好(r.概况)?.存档.版本 ?? null);
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    }
  }
  async function 切开关(开: boolean) {
    const r = await 先变(!开, 开, () => 做(() => 设打分开关(开), () => {}));
    if (!r.ok) set错(r.error ?? "没改成");
  }
  const 改公司草 = (v: 草) => { if (公司草 == null) set公司版(概况.存档.版本); set公司草(v); };
  // 公司 / 个人权重共用一个版本号：自己存成一处后，另一处草稿记的版本若正是这次交出去的、且库里只涨了这一版（=只有自己这一下），就跟着推到新版；其余保持旧版、照样被拒
  const 推 = (设: (f: (v: number | null) => number | null) => void, 交: number, 新: number | null) => 设((v) => (v !== null && v === 交 && 新 === 交 + 1 ? 新 : v));
  const 重读 = () => void 读打分设置().then(收, () => {});
  const 清公司草 = () => { set公司草(null); set公司版(null); };
  const 放弃公司 = () => { 清公司草(); 重读(); };
  const 改人草 = (v: 草) => { if (人草 == null) set人版(概况.存档.版本); set人草(v); };
  const 清人草 = () => { set人草(null); set人版(null); };
  const 放弃人 = () => { 清人草(); 重读(); };
  const 改参草 = (v: { 上级评: boolean; 自评: boolean; 上级比例: 比例格 }) => { if (参草 == null) set参基(概况.参与基准); set参草(v); };
  const 清参草 = () => { set参草(null); set参基(null); };
  const 放弃参 = () => { 清参草(); 重读(); };
  // 存的途中又改了的草稿留着：只清交出去那一份；版本号照 推() 跟到新版
  const 存公司 = () => { const 交 = 公司版 ?? 概况.存档.版本; const 交草 = 公司草; return 做(() => 设打分公司权重(公司值 as 权重, 交), (新) => { set公司草((x) => (x === 交草 ? null : x)); 推(set公司版, 交, 新); 推(set人版, 交, 新); }); };
  const 存人 = (who: string) => { const 交 = 人版 ?? 概况.存档.版本; const 交草 = 人草; return 做(() => 设打分个人权重(who, 人值 as 权重, 交), (新) => { set人草((x) => (x === 交草 ? null : x)); 推(set人版, 交, 新); 推(set公司版, 交, 新); }); };
  const 存参 = () => { const 交草 = 参草; return 做(() => 设打分参与方({ 上级评: 参值.上级评, 自评: 参值.自评, 上级比例: 交占比 }, 参基 ?? 概况.参与基准), () => { set参草((x) => (x === 交草 ? null : x)); set参基(null); }); };
  const 带名 = 概况.候选.map((c) => ({ value: c.id, label: c.单独一套 ? `${c.名}（已单独设）` : c.名 }));

  return (
    <Card
      title="能力打分"
      data-testid="skill-score-card"
      data-set-find="能力打分 五项能力 权重 能力矩阵 上级评 自评"
      extra={禁 && <span className="muted">{概况.只读原因 === "视图" ? "切换视图中不能改" : "只有系统管理员能改"}</span>}
    >
      <p className="muted cdc-note">
        打开后，销售管理、总管理、销售教练等能在左栏看到「能力矩阵」，销售只能看到自己那一行；关着时没有入口、地址直开也是 404。
        只有角色里含「销售」的人才被打分、才自评；只有直属上级能打分（总管理是直属上级的也一样），其他人只能看。
        改权重、改上级占比都从下个月起生效：这个月所有人（打过的、没打的）仍用原来那一套；同一个月改几次，以最后一次为准。上级评、自评两个开关马上生效，已打的分按当时的设置。
      </p>
      <div className="cdc-master">
        <Switch data-set-id="business.skill_score" aria-label="能力打分开关" checked={显(概况.开)} disabled={禁} onChange={(v) => void 切开关(v)} />
        <span>{显(概况.开) ? "已打开" : "已关闭（默认）"}</span>
      </div>
      {(概况.开 || !概况.开过) && (
        <>
          <h4>公司默认权重（第 {概况.存档.版本} 版）</h4>
          {待 && <p className="cdc-note" data-testid="skill-score-pending-company">{说起用(现用公司, 待.公司)}（五项依次为认知力 / 专业力 / 关系力 / 谈判力 / 执行力）</p>}
          {!待 && 概况.开过 && <p className="muted cdc-note">改了从下个月起生效，这个月仍用现在这一套。</p>}
          <WeightSet 草={公司值} 改={(k, v) => 改公司草({ ...公司值, [k]: v })} 禁={禁} 前缀="公司" />
          {概况.能改 && (
            <div className="cdc-save">
              <WhyOff why={公司草 == null && 没改放弃话}><Button data-set-id="business.act.skillscorecard1" disabled={公司草 == null} onClick={放弃公司}>放弃修改</Button></WhyOff>
              <DirtyMark k="skill-company" n={公司草 == null ? 0 : 1} 动作={{ 名: "能力打分 · 公司默认权重", 存: () => (合计话(公司值).合格 ? 存公司() : { ok: false, error: 合计话(公司值).话 }), 弃: 放弃公司 }} />
              <CardSave><WhyOff why={公司草 == null ? 没改话 : !合计话(公司值).合格 && 合计话(公司值).话}><SaveButton data-set-id="business.skill_score_weights" disabled={公司草 == null || !合计话(公司值).合格} data-testid="skill-score-save-company"
                做={存公司}>保存</SaveButton></WhyOff></CardSave>
            </div>
          )}

          <h4>按人单独设一套</h4>
          <p className="muted cdc-note">没单独设的人用公司默认。矩阵上每个人都会标出本月用的是哪一套。</p>
          <Select
            data-set-id="business.skill_score_person" aria-label="选一个人" className="ssc-select" showSearch optionFilterProp="label" placeholder="选一个人"
            value={人} options={带名} onChange={(v) => { set人(v); 清人草(); }}
          />
          {人 && 人值 && (
            <>
              {待 && 人现用 && 人的现值 && 能力们.some(({ 键 }) => 人现用[键] !== 人的现值[键]) && <p className="cdc-note" data-testid="skill-score-pending-person">{说起用(人现用, 人的现值 as 权重)}</p>}
              <WeightSet 草={人值} 改={(k, v) => 改人草({ ...人值, [k]: v })} 禁={禁} 前缀="个人" />
              {概况.能改 && (
                <div className="cdc-save">
                  <WhyOff why={人草 == null && 没改放弃话}><Button data-set-id="business.act.skillscorecard3" disabled={人草 == null} onClick={放弃人}>放弃修改</Button></WhyOff>
                  <DirtyMark k="skill-person" n={人草 == null ? 0 : 1} 动作={{ 名: "能力打分 · 个人权重", 存: () => (合计话(人值).合格 ? 存人(人) : { ok: false, error: 合计话(人值).话 }), 弃: 放弃人 }} />
                  <CardSave><WhyOff why={人草 == null ? 没改话 : !合计话(人值).合格 && 合计话(人值).话}><SaveButton disabled={人草 == null || !合计话(人值).合格} data-testid="skill-score-save-person"
                    做={() => 存人(人)}>保存这个人的一套</SaveButton></WhyOff></CardSave>
                  <WhyOff why={!目标.按人[人] && "这个人用的就是公司默认"}><Button data-set-id="business.act.skillscorecard2" disabled={!目标.按人[人]} onClick={() => { const 交 = 概况.存档.版本; void 做(() => 设打分个人权重(人, null, 交), (新) => { 清人草(); 推(set公司版, 交, 新); }).then((r) => !r.ok && set错(r.error ?? "没改成")); }}>改回公司默认</Button></WhyOff>
                </div>
              )}
            </>
          )}

          <h4>谁来打分</h4>
          <p className="muted cdc-note" data-testid="skill-score-parties-note">上级评、自评两个开关马上生效，已打过的分按当时的设置；两边都开时的上级占比从下个月起生效，这个月仍用 {概况.参与方.上级比例}%。</p>
          {概况.待比例 && <p className="cdc-note" data-testid="skill-score-pending-ratio">这个月仍用上级占 {概况.参与方.上级比例}%，{概况.待比例.起} 起用上级占 {概况.待比例.上级比例}%</p>}
          <ul className="cdc-list">
            <li className="cdc-row"><span className="cdc-name">上级评</span>
              <Switch data-set-id="business.skill_score_parties" aria-label="上级评" checked={参值.上级评} disabled={禁} onChange={(v) => 改参草({ ...参值, 上级评: v })} /></li>
            <li className="cdc-row"><span className="cdc-name">本人自评</span>
              <Switch data-set-id="business.skill_score_parties" aria-label="本人自评" checked={参值.自评} disabled={禁} onChange={(v) => 改参草({ ...参值, 自评: v })} /></li>
            {两边 && (
              <li className="cdc-row"><span className="cdc-name">两边都开时，上级占</span>
                <span className="cdc-days">
                  <RateInput data-set-id="business.skill_score_parties" aria-label="上级占比" className="pu-w120" 整 value={参值.上级比例} disabled={禁} 改={(v) => 改参草({ ...参值, 上级比例: v })} />
                  <span className="muted">自评占 {typeof 参值.上级比例 === "number" ? 100 - 参值.上级比例 : "—"}%</span>
                </span></li>
            )}
          </ul>
          {两边 && 参值.上级比例 === null && <div className="cdc-err" role="alert">上级占比要填一个数</div>}
          {!参值.上级评 && !参值.自评 && <div className="cdc-err" role="alert">上级评和自评至少开一个</div>}
          {概况.能改 && (
            <div className="cdc-save">
              <WhyOff why={参草 == null && 没改放弃话}><Button data-set-id="business.act.skillscorecard4" disabled={参草 == null} onClick={放弃参}>放弃修改</Button></WhyOff>
              <DirtyMark k="skill-parties" n={参草 == null ? 0 : 1} 动作={{ 名: "能力打分 · 谁来打分", 存: () => (参合格 ? 存参() : { ok: false, error: 两边 ? "上级占比没填对，改对才能保存" : "上级评和自评至少开一个" }), 弃: 放弃参 }} />
              <CardSave><WhyOff why={参草 == null ? 没改话 : !参合格 && (两边 ? "上级占比没填对，改对才能保存" : "上级评和自评至少开一个")}><SaveButton disabled={参草 == null || !参合格} data-testid="skill-score-save-parties"
                做={存参}>保存</SaveButton></WhyOff></CardSave>
            </div>
          )}
        </>
      )}
      {错 && <div className="cdc-err" role="alert">{错}</div>}
    </Card>
  );
}
