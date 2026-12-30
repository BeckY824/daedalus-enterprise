"use client";

/**
 * 提成公式的试算（T-0699）：点「试算」拿他名下的真实项目按正在拼的公式算（取值、算法和固定时同一份），列每项的值和币种、每行怎么算、夹前夹后；
 * 一个能算的项目都没有才让手填一组数。公式改过，上一次的结果就作废，要重新试算才能存
 */
import { useState } from "react";
import { Button, Select } from "antd";
import AmountInput from "@/components/AmountInput";
import { 金额 } from "@/lib/currency";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 算公式, 项的费用Id, type 公式, type 公式取值, type 公式快照, type 公式结果, type 公式费用项, type 公式项id } from "@/packs/finance/lib/commission-formula";
import { 公式项名, 快照行话, 快照限额话, 试算公式, 试算要填 } from "@/packs/finance/lib/commission-formula-words";
import type { 会固定数, 公式试算数, 试算项目 } from "@/packs/finance/lib/commission-formula-trial";

export type 读试算 = (f: 公式) => Promise<公式试算数 | { ok: false; error: string }>;
/** 看过的那一份：项目 = null 是手填的 */
export type 试算结果 = { 项目: string | null; 快照: 公式快照; 会固定: 会固定数 };

const 钱 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const 可空 = (x: 公式项id) => x === "居间费" || 项的费用Id(x) != null;

/** 一行行算式、夹前夹后：试算、保存确认框共用 */
export function 算式表({ 快照 }: { 快照: 公式快照 }) {
  const 限 = 快照限额话(快照, 钱);
  return (
    <>
      {快照.行.map((x, i) => <div key={i} className="pu-calc-ln"><span>第 {i + 1} 行</span><span className="pu-f-any">{快照行话(x, 钱)}</span><span>= {钱(x.提成)}</span></div>)}
      {快照.夹前合计 === 快照.合计 && <div className="pu-calc-ln">各行相加 {钱(快照.夹前合计)}</div>}
      {限.map((x) => <div key={x} className="pu-calc-ln">{x}</div>)}
      <div className="pu-calc-ln pu-calc-tot"><span>提成</span><span>= {钱(快照.合计)} {快照.币种}</span></div>
    </>
  );
}

/** 保存确认框里那句：存了当场固定几笔、合计多少；0 笔也写明为什么 */
export function 会固定话(v: 会固定数): string {
  if (!v.当场) return "保存后立刻固定 0 笔：他本来就按公式提成，这次改的只用在还没固定的项目上。";
  const 漏 = v.没数到 ? `另有 ${v.没数到} 个待固定的项目没数进来，实际可能更多。` : "";
  if (!v.条数) return `保存后立刻固定 0 笔：他名下现在没有能当场固定的项目。${漏}`;
  return `保存后立刻固定 ${v.条数} 笔，合计 ${v.合计.map((x) => 金额(x.数, x.币种)).join("、")}；固定后不随公式改动。${漏}`;
}

/** 公式用到的每一项在这个项目上是多少、什么币种 */
function 各项(f: 公式, v: 公式取值, 费用们: readonly 公式费用项[], 结算注?: string) {
  return 试算要填(f).map((x) => {
    const 费 = 项的费用Id(x);
    const 格 = x === "结算金额" ? { 值: v.结算金额, 币种: v.币种 } : 费 != null ? v.费用.get(费) : v[x as "底价" | "合同金额" | "可开票金额" | "居间费"];
    const 没 = 格?.值 == null || ((x === "结算金额" || x === "底价") && 格.值 <= 0);
    return { 名: 公式项名(x, 费用们), 话: 没 ? (可空(x) ? "没填，按 0 算" : "没填") : `${钱(格!.值!)} ${格!.币种 ?? "没记币种"}${x === "结算金额" && 结算注 ? `（${结算注}）` : ""}` };
  });
}

/** 试算的状态。结果 = null 就还不能存，原因在 没好 */
export function useFormulaTrial(好: 公式 | null, 费用们: readonly 公式费用项[], 读: 读试算) {
  const [试过, set试过] = useState<{ 键: string; 数: 公式试算数 } | null>(null);
  const [错, set错] = useState<{ 键: string; 话: string } | null>(null);
  const [在试, set在试] = useState(false);
  const [选, set选] = useState<string | null>(null);
  const [填, set填] = useState<Partial<Record<公式项id, number | null>>>({});
  const 键 = 好 ? JSON.stringify(好) : "";
  const 数 = 好 && 试过?.键 === 键 ? 试过.数 : null;
  const 们: (试算项目 & { 果: 公式结果 })[] = 好 && 数 ? 数.项目们.map((p) => ({ ...p, 果: 算公式({ 版本: 1, ...好 }, p.取值) })) : [];
  const 手填 = !!数 && !们.some((p) => p.果.ok);
  const 项目 = 们.find((p) => p.id === 选) ?? 们.find((p) => p.果.ok) ?? 们[0] ?? null;
  const 手果 = 好 && 手填 ? 试算公式(好, 填, 费用们) : null;
  const 快照 = 手填 ? (手果?.ok ? 手果.快照 : null) : 项目?.果.ok ? 项目.果.快照 : null;
  const 结果: 试算结果 | null = 快照 && 数?.会固定 ? { 项目: 手填 ? null : 项目!.名, 快照, 会固定: 数.会固定 } : null;
  const 没好 = 结果 ? null : 在试 ? "正在试算" : !数 ? (试过 ? "公式改过了，重新试算、看过结果再保存" : "先试算一次，看过结果再保存") : 手填 ? "先在试算里填几个数，算出结果再保存" : "这个项目算不出来，换一个项目试算";
  const 试 = async () => {
    if (!好 || 在试) return;
    set在试(true); set错(null);
    try {
      const r = await 读(好);
      if (r.ok) set试过({ 键, 数: r }); else set错({ 键, 话: r.error });
    } catch (e) { set错({ 键, 话: 动作出错话(e, "没试算成，请稍后再试") }); }
    set在试(false);
  };
  return { 数, 们, 项目, 手填, 手果, 填, set填, set选, 在试, 试, 错: 错?.键 === 键 ? 错.话 : null, 旧了: !!试过 && !数, 结果, 没好 };
}

export function 试算块({ 名, 好, 费用们, 态: t }: { 名: string; 好: 公式 | null; 费用们: readonly 公式费用项[]; 态: ReturnType<typeof useFormulaTrial> }) {
  const 果 = t.项目?.果;
  return (
    <div className="pu-calc" data-testid="formula-trial">
      {!好 ? <div className="pu-muted">拼好公式后在这里拿他的项目试算</div> : (
        <>
          <div className="pu-tier">
            <Button data-set-id="project.commission.person_formula_trial" size="small" aria-label={`${名} 试算`} loading={t.在试} onClick={t.试}>{t.旧了 ? "重新试算" : "试算"}</Button>
            {t.项目 && <Select<string> data-set-id="project.commission.person_formula_trial" aria-label={`${名} 试算用的项目`} className="pu-f-proj" popupMatchSelectWidth={false} showSearch optionFilterProp="label" value={t.项目.id} onChange={t.set选}
              options={t.们.map((p) => ({ value: p.id, label: `${p.名}（${p.阶段}${p.果.ok ? "" : "，算不出来"}）` }))} />}
            {!!t.数?.没列出 && <span className="pu-muted">只列最近动过的 {t.们.length} 个，还有 {t.数.没列出} 个没列</span>}
          </div>
          <div aria-live="polite">
            {t.错 ? <div className="pu-err">{t.错}</div> : !t.数 && <div className="pu-muted">{t.旧了 ? "公式改过了，上次的结果不算数，请重新试算" : "点「试算」，拿他名下的项目按这个公式算一遍"}</div>}
            {t.项目 && <div data-testid="formula-trial-items">{各项(好, t.项目.取值, 费用们, t.项目.结算注).map((x) => <div key={x.名} className="pu-calc-ln"><span className="pu-f-any">{x.名}</span><span>{x.话}</span></div>)}</div>}
            {果 && (果.ok ? <算式表 快照={果.快照} /> : <div className="pu-err">算不出来：{果.话}</div>)}
          </div>
          {t.手填 && (
            <>
              <div className="pu-muted">{t.项目 ? "他名下的项目现在都算不出来，先手填一组数试算（按人民币）" : "他名下没有在推的项目，先手填一组数试算（按人民币）"}</div>
              <div className="pu-tier">
                {试算要填(好).map((x) => (
                  <span key={x} className="pu-inline"><span className="pu-f-any">{公式项名(x, 费用们)}</span>
                    <AmountInput data-set-id="project.commission.person_formula_trial" aria-label={`${名} 试算${公式项名(x, 费用们)}`} className="pu-w150" min={0} precision={2} currency="CNY" placeholder={可空(x) ? "不填按 0" : "填一个数"} value={t.填[x] ?? null} onChange={(v) => t.set填((o) => ({ ...o, [x]: v }))} />
                  </span>
                ))}
              </div>
              <div aria-live="polite" data-testid="formula-trial-hand">{t.手果?.ok ? <算式表 快照={t.手果.快照} /> : <div className="pu-muted">{t.手果?.话}</div>}</div>
            </>
          )}
        </>
      )}
    </div>
  );
}
