"use client";

import { useState } from "react";
import { Button, Modal, Select, Space } from "antd";
import AmountInput from "@/components/AmountInput";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import RateInput from "./RateInput";
import type { 做的结果 } from "@/lib/confirm-result";
import { 结算底价名 } from "@/lib/project/settle-names";
import { 公式引用, 公式系统项们, 公式行上限, 公式项上限, 规整公式, 费用项id, 项的费用Id, type 公式, type 公式快照, type 公式费用项, type 公式项id } from "@/lib/project/commission-formula";
import { 公式白话, 公式转草稿, 公式项名, 底价溢价公式, 快照行话, 快照限额话, 空公式, 空行, 草稿问题, 试算公式, 试算要填, type 公式草稿, type 行草稿, type 项草稿 } from "@/lib/project/commission-formula-words";

const 钱 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** 一行行算式和合计：试算、保存确认框共用 */
function 算式表({ 快照 }: { 快照: 公式快照 }) {
  return (
    <>
      {快照.行.map((x, i) => <div key={i} className="pu-calc-ln"><span>第 {i + 1} 行</span><span className="pu-f-any">{快照行话(x, 钱)}</span><span>= {钱(x.提成)}</span></div>)}
      {快照限额话(快照, 钱).map((x) => <div key={x} className="pu-calc-ln">{x}</div>)}
      <div className="pu-calc-ln pu-calc-tot"><span>提成</span><span>= {钱(快照.合计)}</span></div>
    </>
  );
}

/**
 * 按人的提成公式（T-0699）：一行 =（项 加减 项 …）× 比例，几行相加，可设最低、最高提成；全用下拉和数字框拼，下面念一句白话、填几个数当场试算。
 * 哪一行不对写在那一行下面；没试算出结果不能存。和不分公式的那些格分开存：公式和「按公式」这个口径要同一笔写
 */
export default function PerUserFormula({ 名, 式, 改, 坏, 费用们, 看不到, 可抄, 模板比例, 改过, 撤销, 忙, 存 }: {
  名: string; 式: 公式草稿; 改: (f: 公式草稿) => void;
  /** 库里那份认不出来 */ 坏: boolean;
  费用们: readonly 公式费用项[]; /** 他自己看不到的费用项 id */ 看不到: readonly string[];
  可抄: readonly { id: string; name: string; 公式: 公式 }[]; 模板比例: { 底价: number | null; 溢价: number | null };
  改过: boolean; 撤销: () => void; 忙: boolean; 存: (f: 公式) => 做的结果 | Promise<做的结果>;
}) {
  const [碰过, set碰过] = useState(false); // 离开过一格：没填好的话从灰变红
  const [填, set填] = useState<Partial<Record<公式项id, number | null>>>({});
  const [确认, set确认] = useState<{ 式: 公式; 快照: 公式快照 } | null>(null); // 点保存那一刻记下来：存成之后页面刷新，框里不跟着变
  const 问题 = 草稿问题(式, 费用们);
  const 好 = 问题.首 ? null : 规整公式(式);
  const 试 = 好 && 试算公式(好, 填, 费用们);
  const 改行 = (i: number, v: Partial<行草稿>) => 改({ ...式, 行: 式.行.map((x, k) => (k === i ? { ...x, ...v } : x)) });
  const 改项 = (i: number, j: number, v: Partial<项草稿>) => 改行(i, { 项们: 式.行[i].项们.map((x, k) => (k === j ? { ...x, ...v } : x)) });
  const 换整张 = (f: 公式草稿) => { set碰过(false); 改(f); };
  const 选项 = (行: 行草稿, j: number) => {
    const 能挑: 公式项id[] = [...公式系统项们, ...费用们.filter((f) => f.enabled && !f.不可选).map((f) => 费用项id(f.id))];
    const 现 = 行.项们[j].项;
    return [
      ...能挑.map((x) => ({ value: x, label: 公式项名(x, 费用们), disabled: 行.项们.some((y, k) => k !== j && y.项 === x) })),
      ...(现 && !能挑.includes(现) ? [{ value: 现, label: `${公式项名(现, 费用们)}（不能用了）`, disabled: true }] : []), // 停用、删掉的：留着名字好认，换走就没了
    ];
  };
  const 引 = 好 ? 公式引用(好) : null;
  const 他看不到 = (引?.费用Ids ?? []).filter((x) => 看不到.includes(x)).map((x) => 公式项名(费用项id(x), 费用们));
  const 不能存 = 问题.首 ?? (!改过 ? "公式没改过，改了才能保存" : !试?.ok ? "先在试算里填几个数，算出结果再保存" : null);
  return (
    <div className="pu-tiers" onBlur={() => set碰过(true)} data-testid="commission-formula" role="group" aria-label={`${名} 提成公式`}>
      {坏 && <div className="pu-tier pu-err">存着的公式认不出来，提成先不算，请重新配</div>}
      {式.行.map((行, i) => (
        <div key={i}>
          <div className="pu-tier" data-testid="formula-line">
            <span className="pu-tier-k">{i === 0 ? "提成 =" : "再加上"}</span>
            <span className="pu-inline">
              {行.项们.length > 1 && <span aria-hidden>（</span>}
              {行.项们.map((x, j) => (
                <span key={j} className="pu-inline pu-f-item">
                  {j > 0 && <Select<"+" | "-"> data-set-id="project.commission.person_formula_op" aria-label={`${名} 第 ${i + 1} 行 第 ${j + 1} 项加还是减`} className="pu-f-op" value={x.号} onChange={(v) => 改项(i, j, { 号: v })} options={[{ value: "+", label: "加" }, { value: "-", label: "减" }]} />}
                  <Select<公式项id> data-set-id="project.commission.person_formula_item" aria-label={`${名} 第 ${i + 1} 行 第 ${j + 1} 项`} className="pu-w150" placeholder="选要算的项" popupMatchSelectWidth={false}
                    value={x.项 ?? undefined} onChange={(v) => 改项(i, j, { 项: v })} options={选项(行, j)} />
                  {j > 0 && <Button data-set-id="project.commission.person_formula_del" type="link" size="small" aria-label={`删除${名}第 ${i + 1} 行第 ${j + 1} 项`} onClick={() => 改行(i, { 项们: 行.项们.filter((_, k) => k !== j) })}>✕</Button>}
                </span>
              ))}
              {行.项们.length > 1 && <span aria-hidden>）</span>}
              {行.项们.length < 公式项上限 && <Button data-set-id="project.commission.person_formula_add" type="link" size="small" aria-label={`${名} 第 ${i + 1} 行加一项`} onClick={() => 改行(i, { 项们: [...行.项们, { 项: null, 号: "-" }] })}>＋ 加减一项</Button>}
            </span>
            <span className="pu-inline">×
              <RateInput data-set-id="project.commission.person_formula_rate" aria-label={`${名} 第 ${i + 1} 行比例`} className="pu-w120" value={行.比例} 改={(v) => 改行(i, { 比例: v })} />
            </span>
            {式.行.length > 1 && <Button data-set-id="project.commission.person_formula_del" type="link" size="small" aria-label={`删除${名}第 ${i + 1} 行`} onClick={() => 改({ ...式, 行: 式.行.filter((_, k) => k !== i) })}>删掉这行</Button>}
          </div>
          {/* 比例填错时框旁边已经说了，不重复一句 */}
          {问题.行[i] && !(typeof 行.比例 === "string" && 问题.行[i]!.startsWith("比例")) && <div className={碰过 ? "pu-err" : "pu-muted"} data-testid="formula-line-err">第 {i + 1} 行：{问题.行[i]}</div>}
        </div>
      ))}
      <div className="pu-tier">
        {式.行.length < 公式行上限 && <Button data-set-id="project.commission.person_formula_add" type="link" size="small" aria-label={`${名} 再加一行`} onClick={() => 改({ ...式, 行: [...式.行, 空行()] })}>＋ 再加一行</Button>}
        <Button data-set-id="project.commission.person_formula_tpl" type="link" size="small" onClick={() => 换整张(底价溢价公式(模板比例.底价, 模板比例.溢价))}>套用「底价 + 溢价」</Button>
        <Button data-set-id="project.commission.person_formula_tpl" type="link" size="small" onClick={() => 换整张(空公式())}>清空重拼</Button>
        {可抄.length > 0 && <Select<string> data-set-id="project.commission.person_formula_copy" aria-label={`${名} 从别人那里复制公式`} className="pu-w150" placeholder="复制某人的公式" value={null} showSearch optionFilterProp="label" popupMatchSelectWidth={false}
          onChange={(id) => { const x = 可抄.find((y) => y.id === id); if (x) 换整张(公式转草稿(x.公式)); }} options={可抄.map((x) => ({ value: x.id, label: x.name }))} />}
      </div>
      <div className="pu-tier">
        <span className="pu-inline">最低提成
          <AmountInput data-set-id="project.commission.person_formula_limit" aria-label={`${名} 最低提成`} className="pu-w120" min={0} precision={2} currency="CNY" placeholder="不设" value={式.下限} onChange={(v) => 改({ ...式, 下限: v })} />
        </span>
        <span className="pu-inline">最高提成
          <AmountInput data-set-id="project.commission.person_formula_limit" aria-label={`${名} 最高提成`} className="pu-w120" min={0} precision={2} currency="CNY" placeholder="不设" value={式.上限} onChange={(v) => 改({ ...式, 上限: v })} />
        </span>
        <span className="pu-muted">人民币，可不填</span>
      </div>
      {问题.限额 && <div className="pu-err">{问题.限额}</div>}
      {好 && <div className="pu-f-any" data-testid="formula-words" aria-live="polite">{公式白话(好, 费用们)}</div>}
      {好 && <div className="pu-muted">每行括号里不够减时按 0 算。{引?.用底价 && `结算金额低于${结算底价名}时，算法和「按${结算底价名}」不同；要那种折算请选「按${结算底价名}」。`}</div>}
      {他看不到.length > 0 && <div className="pu-muted">{名}看不到费用项「{他看不到.join("、")}」，提成卡上只给他合计。</div>}
      <div className="pu-calc" data-testid="formula-trial">
        {!好 ? <div className="pu-muted">拼好公式后在这里填几个数试算</div> : (
          <>
            <div className="pu-tier">
              <span className="pu-tier-k">试算</span>
              {试算要填(好).map((x) => (
                <span key={x} className="pu-inline"><span className="pu-f-any">{公式项名(x, 费用们)}</span>
                  <AmountInput data-set-id="project.commission.person_formula_trial" aria-label={`${名} 试算${公式项名(x, 费用们)}`} className="pu-w150" min={0} precision={2} currency="CNY" placeholder={x === "居间费" || 项的费用Id(x) != null ? "不填按 0" : "填一个数"} value={填[x] ?? null} onChange={(v) => set填((o) => ({ ...o, [x]: v }))} />
                </span>
              ))}
            </div>
            <div aria-live="polite">{试?.ok ? <算式表 快照={试.快照} /> : <div className="pu-muted">{试?.话}</div>}</div>
          </>
        )}
      </div>
      <Space wrap className="pu-f-act">
        <WhyOff why={忙 ? null : 不能存} placement="topLeft"><Button data-set-id="project.commission.person_formula_save" type="primary" disabled={忙 || !!不能存} onClick={() => { if (好 && 试?.ok) set确认({ 式: 好, 快照: 试.快照 }); }}>保存公式</Button></WhyOff>
        {改过 && <Button data-set-id="project.act.projectsettingstab14" disabled={忙} onClick={() => { set碰过(false); 撤销(); }}>撤销改动</Button>}
      </Space>
      <Modal
        open={!!确认} title={`保存${名}的提成公式`} onCancel={() => set确认(null)}
        footer={<Space><Button data-set-id="project.act.projectsettingstab14" onClick={() => set确认(null)}>取消</Button><SaveButton disabled={忙} 做={() => (确认 ? 存(确认.式) : undefined)} 成了={() => set确认(null)}>确认保存</SaveButton></Space>}
      >
        {确认 && <>
          <div className="pu-f-any">{公式白话(确认.式, 费用们)}</div>
          <div className="pu-calc"><算式表 快照={确认.快照} /></div>
          <div className="pu-muted">他名下还没固定的项目以后按这个公式算；已经固定的提成不变，固定后也不随公式改动。</div>
        </>}
      </Modal>
    </div>
  );
}
