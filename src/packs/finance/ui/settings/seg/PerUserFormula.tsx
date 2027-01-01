"use client";

import { useState } from "react";
import { Button, Modal, Select, Space } from "antd";
import { CloseOutlined } from "@/components/icons";
import AmountInput from "@/components/AmountInput";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import RateInput from "@/app/(app)/settings/seg/RateInput";
import FormulaUnfixed from "@/packs/finance/ui/settings/seg/FormulaUnfixed";
import { useFormulaTrial, 会固定话, 算式表, 试算块, type 试算结果, type 读试算 } from "@/packs/finance/ui/settings/seg/PerUserFormulaTrial";
import type { 存结果 } from "@/app/(app)/settings/seg/project-shared";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { 公式引用, 公式系统项们, 公式行上限, 公式项上限, 规整公式, 费用项id, type 公式, type 公式费用项, type 公式项id } from "@/packs/finance/lib/commission-formula";
import { 公式白话, 公式转草稿, 公式项名, 底价溢价公式, 空公式, 空行, 草稿问题, type 公式草稿, type 行草稿, type 项草稿 } from "@/packs/finance/lib/commission-formula-words";

/**
 * 按人的提成公式（T-0699）：一行 =（项 加减 项 …）× 比例，几行相加，可设最低、最高提成；全用下拉和数字框拼，下面念一句白话。
 * 哪一行不对写在那一行下面；存之前要拿他的真实项目试算过（PerUserFormulaTrial.tsx），公式再改就要重新试算。和不分公式的那些格分开存：公式和「按公式」这个口径要同一笔写
 */
export default function PerUserFormula({ 人, 名, 式, 改, 坏, 费用们, 看不到, 可抄, 模板比例, 改过, 撤销, 忙, 读, 存 }: {
  /** 这个人的账号 id */ 人: string; 名: string; 式: 公式草稿; 改: (f: 公式草稿) => void;
  /** 库里那份认不出来 */ 坏: boolean;
  费用们: readonly 公式费用项[]; /** 他自己看不到的费用项 id */ 看不到: readonly string[];
  可抄: readonly { id: string; name: string; 公式: 公式 }[]; 模板比例: { 底价: number | null; 溢价: number | null };
  改过: boolean; 撤销: () => void; 忙: boolean; 读: 读试算;
  /** 补固定 = 存的那一下当场固定了几笔 */ 存: (f: 公式) => Promise<存结果 & { 变了?: boolean; 补固定?: number }>;
}) {
  const [碰过, set碰过] = useState(false); // 离开过一格：没填好的话从灰变红
  const [确认, set确认] = useState<{ 式: 公式; 果: 试算结果 } | null>(null); // 点保存那一刻记下来：存成之后页面刷新，框里不跟着变
  const [存了, set存了] = useState<{ 固定: number; 变了: boolean; 第: number } | null>(null); // 刚存成的那一次固定了几笔、公式变没变；再改就收掉
  const 问题 = 草稿问题(式, 费用们);
  const 好 = 问题.首 ? null : 规整公式(式);
  const 试 = useFormulaTrial(好, 费用们, 读);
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
  const 不能存 = 问题.首 ?? (!改过 ? "公式没改过，改了才能保存" : 试.没好);
  const 存下 = async () => {
    if (!确认) return;
    const r = await 存(确认.式);
    if (r.ok) set存了((前) => ({ 固定: r.补固定 ?? 0, 变了: !!r.变了, 第: (前?.第 ?? 0) + 1 }));
    return r;
  };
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
                  {j > 0 && <Button data-set-id="project.commission.person_formula_del" type="link" size="small" aria-label={`删除${名}第 ${i + 1} 行第 ${j + 1} 项`} onClick={() => 改行(i, { 项们: 行.项们.filter((_, k) => k !== j) })} icon={<CloseOutlined />} />}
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
      <试算块 名={名} 好={好} 费用们={费用们} 态={试} />
      <Space wrap className="pu-f-act">
        <WhyOff why={忙 ? null : 不能存} placement="topLeft"><Button data-set-id="project.commission.person_formula_save" type="primary" disabled={忙 || !!不能存} onClick={() => { if (好 && 试.结果) set确认({ 式: 好, 果: 试.结果 }); }}>保存公式</Button></WhyOff>
        {改过 && <Button data-set-id="project.act.projectsettingstab14" disabled={忙} onClick={() => { set碰过(false); 撤销(); }}>撤销改动</Button>}
        {!改过 && 存了 != null && <span className="pu-muted" role="status">已保存，当场固定了 {存了.固定} 笔</span>}
      </Space>
      {!改过 && 存了?.变了 && <FormulaUnfixed key={存了.第} 人={人} />}
      <Modal
        open={!!确认} title={`保存${名}的提成公式`} onCancel={() => set确认(null)}
        footer={<Space><Button data-set-id="project.act.projectsettingstab14" onClick={() => set确认(null)}>取消</Button><SaveButton disabled={忙} 做={存下} 成了={() => set确认(null)}>确认保存</SaveButton></Space>}
      >
        {确认 && <>
          <div className="pu-f-any">{公式白话(确认.式, 费用们)}</div>
          <div className="pu-calc"><div className="pu-muted">{确认.果.项目 == null ? "试算（手填的数）" : `试算：${确认.果.项目}`}</div><算式表 快照={确认.果.快照} /></div>
          <div className="pu-tier" data-testid="formula-will-fix">{会固定话(确认.果.会固定)}</div>
          <div className="pu-muted">已经固定的提成不变；其余还没固定的项目以后按这个公式算。</div>
        </>}
      </Modal>
    </div>
  );
}
