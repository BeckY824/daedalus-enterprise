"use client";

/**
 * 项目详情「合同」卡（金额第二刀 H 单）：一个项目多份合同（主合同 + 补充协议）。
 * 只在「多合同」+「财务管理」开着、且有权看合同金额的人面前由 load.ts 给数据（p.合同卡），关着整块不存在。
 * 写在 contract-actions.ts（服务端判权限）；这里只管摆：列、合计、新建 / 改 / 作废、保存失败不丢内容。
 */
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Select } from "antd";
import type { DefaultOptionType } from "antd/es/select";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { useViewAs } from "@/components/ViewAsContext";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { 金额重填话 } from "@/lib/disabled-why";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 问同款合同再录, 没录话 } from "@/components/pay-dup-confirm";
import { 币种选项, 金额, 默认币种 } from "@/lib/currency";
import { 合同类型们 } from "@/lib/project-core/contracts";
import { 刚有人改过话, 合同金额字, 合同排序, 结算已确认提示, 发起变更事件, 变更卡落点, type 合同卡条, type 合同卡数据 } from "@/lib/project/contract-card";
import { 作废原因选项 } from "@/lib/project-core/contract-card";
import { useCardName } from "@/components/project/card-names";
import { ContractNoForm } from "./ContractNoForm";
import { 计数题 } from "@/components/project/ProjectFold";
import { 定位到模块 } from "./ProjectFillRequired";
import { 去价卡 } from "@/packs/price-cards";
import { useContractOcr } from "@/packs/contract-ocr";
import { 建合同Action, 改合同Action, 作废合同Action } from "./contract-actions";

export const 合同卡落点 = "project-contracts-fold";

/** 项目上的「合同金额」那一格在有合同行时的样子：只读，金额是合计；点一下跳到合同卡（不许两处各改各的） */
export function 合同格(金额字: ReactNode, 份数: number) {
  return (
    <span className="pc-cell">
      <span className="num pc-amt">{金额字}</span>
      <Button type="link" size="small" className="pc-jump" data-testid="contract-cell-jump" aria-label={份数 ? `合同金额取自 ${份数} 份合同，去合同卡` : "这个项目的合同都作废了，去合同卡"} onClick={() => 定位到模块(合同卡落点)}>{份数 ? `${份数} 份合同` : "这个项目的合同都作废了"}</Button>
    </span>
  );
}

type 草稿 = { 号: string; kind: string; 减: boolean; 数: number | null; 币: string };
const 空草稿 = (币: string): 草稿 => ({ 号: "", kind: "主合同", 减: false, 数: null, 币 });
const 草稿of = (c: 合同卡条): 草稿 => ({ 号: c.contractNo ?? "", kind: c.kind, 减: c.amount < 0, 数: Math.abs(c.amount), 币: c.currency });
const 提交of = (d: 草稿) => ({ contractNo: d.号.trim() || null, kind: d.kind, amount: d.数 == null ? undefined : (d.kind === "补充协议" && d.减 ? -d.数 : d.数), currency: d.币 });
const 期望of = (c: 合同卡条) => ({ contractNo: c.contractNo, kind: c.kind, amount: c.amount, currency: c.currency, status: c.status });

function 表单({ 值, 改, 能存, 做, 取消, 说明, 存字, 合同币, 拦话, 币话 }: { 值: 草稿; 改: (d: 草稿, 选了币?: boolean) => void; 能存: boolean; 做: () => Promise<{ ok: boolean; error?: string } | void>; 取消: () => void; 说明: boolean; 存字: string; 合同币: string[]; 拦话?: string | null; 币话?: string | null }) {
  const 缺 = 值.数 == null || (值.数 === 0 && 值.kind !== "补充协议") || 金额认不出(值.数);
  // 减少只能用合同里有的币种；原来选的不在里面就换成主币种，数清掉，不让旧数字换了单位还留着
  const 只列 = 值.kind === "补充协议" && 值.减 && 合同币.length > 0;
  const 收币 = (d: 草稿): 草稿 => (d.减 && d.币 && 合同币.length && !合同币.includes(d.币) ? { ...d, 币: 合同币[0], 数: null } : d);
  // 两支一组是分组、一组是平铺，显式标成下拉项类型
  const 币项: DefaultOptionType[] = 只列 ? 币种选项().flatMap((g) => g.options).filter((o) => 合同币.includes(o.value)) : 币种选项();
  return (
    <div className="pc-form" data-testid="contract-form">
      {说明 && <div role="status" className="pc-note" data-testid="contract-settled-note">{结算已确认提示}</div>}
      <div className="pc-form-row">
        <Select aria-label="合同类型" value={值.kind} options={合同类型们.map((k) => ({ value: k, label: k }))} onChange={(v: string) => 改({ ...值, kind: v, 减: v === "补充协议" ? 值.减 : false })} />
        <Input aria-label="合同号" placeholder="合同号（可不填）" maxLength={60} value={值.号} onChange={(e) => 改({ ...值, 号: e.target.value })} />
      </div>
      <div className="pc-form-row">
        {值.kind === "补充协议" && <Select aria-label="增减" value={值.减 ? "减" : "增"} options={[{ value: "增", label: "+ 增加" }, { value: "减", label: "− 减少" }]} onChange={(v: string) => 改(收币({ ...值, 减: v === "减" }))} />}
        <AmountInput 原因在格下 aria-label="合同金额" min={值.kind === "补充协议" ? 0 : 0.01} max={1e12} precision={2} placeholder={值.kind === "补充协议" ? "不改金额就填 0" : "合同金额"} currency={值.币} value={值.数} onChange={(v) => 改({ ...值, 数: v })} />
        <Select aria-label="合同币种" showSearch optionFilterProp="label" placeholder="选币种" value={值.币 || undefined} options={币项} onSelect={(v: string) => 改({ ...值, 币: v }, true)} />
      </div>
      {币话 && <div role="status" className="cocr-warn" data-testid="contract-cur-why">{币话}</div>}
      <div className="pc-form-row">
        <Button onClick={取消}>取消</Button>
        <WhyOff why={缺 ? (金额认不出(值.数) ? 金额重填话 : "先填合同金额，才能存") : 拦话}><SaveButton disabled={!能存 || 缺 || !!拦话} 做={做} 已保存="已保存">{存字}</SaveButton></WhyOff>
      </div>
    </div>
  );
}

export function ProjectContractsCard({ 数据 }: { 数据: 合同卡数据 }) {
  const 卡名 = useCardName();
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const 默认币 = 数据.项目格.币 ?? 默认币种;
  const [新, set新] = useState<草稿 | null>(null);
  const [改中, set改中] = useState<{ id: string; 值: 草稿 } | null>(null);
  // 签约后直接写会被服务端拦：能直接写的几个钮收起，换成「发起变更」
  const 变更 = 数据.变更;
  const 直接写 = 数据.能写 && !变更;
  const 看别人 = useViewAs();
  // 签约后改合同号、类型不动合计，服务端照收：只有一份生效合同时钮摆在「发起变更」旁，多份时摆在各行上（要指明改哪份）
  const 能改号 = !!变更 && 数据.能写 && !看别人;
  const [改号, set改号] = useState<string | null>(null);
  const 识 = useContractOcr({ projectId: 数据.projectId, 识别: 直接写 ? 数据.识别 : undefined, 新, set新, 空草稿: () => 空草稿(默认币) });
  const 排好 = 合同排序(数据.合同们);
  const 生效们 = 数据.合同们.filter((c) => c.status === "生效");
  const 生效数 = 生效们.length;
  const 改号钮 = (id: string, 类?: string) => <Button type="link" size="small" className={类} onClick={() => set改号(id)}>改合同号</Button>;

  /** 失败不丢草稿：结果原样回给保存键显示原因；「刚有人改过」顺手刷新底下的列表，草稿留着，再点一次就是按最新的覆盖 */
  const [拦话, set拦话] = useState<string | null>(null);
  async function 收(r: { ok: boolean; error?: string }) {
    set拦话(r.ok ? null : r.error ?? null);
    if (r.ok) { router.refresh(); return r; }
    if (r.error === 刚有人改过话) router.refresh();
    return r;
  }

  async function 问作废(c: 合同卡条) {
    await 问后果({
      题: "作废这份合同",
      补充: <b className="num">{c.contractNo ? `${c.contractNo} · ` : ""}{合同金额字(c)}</b>,
      后果: [
        { 标: "会发生", 话: "作废的合同不再计入合计，留在列表最后（灰显），不能再改", 级: "警" },
        { 标: "找不回", 话: "作废不能恢复，要恢复请重新录一份", 级: "危" },
        ...(数据.结算已确认 ? [{ 标: "不影响", 话: 结算已确认提示, 级: "常" as const }] : []),
      ],
      ...(数据.原因门槛
        ? { 填写: { 叫: "作废原因", 门槛: 数据.原因门槛, 来源: "作废合同" as const, 提示: `写清为什么作废、接下来怎么处理，至少 ${数据.原因门槛.字} 个字`, 草稿键: `作废合同:${c.id}` } }
        : { 原因: { 选项: 作废原因选项, 叫: "作废原因" } }),
      是: "作废合同",
      做: async (原因) => {
        const r = await 作废合同Action(c.id, 原因 ?? "", 期望of(c));
        if (!r.ok && r.error === 刚有人改过话) router.refresh();
        if (r.ok) router.refresh();
        return r;
      },
    });
  }

  return (
    <Card title={计数题(卡名("合同"), 生效数)} data-testid="project-contracts-card">
      {数据.合计.length > 0 ? (
        <div className="pc-sum" data-testid="contract-sum">
          <span className="pc-k">合计</span>
          <span className="pc-sum-v">{数据.合计.map((x) => <b key={x.币种} className="num pc-amt" data-cur={x.币种}>{金额(x.数, x.币种)}</b>)}</span>
        </div>
      ) : 数据.合同们.length === 0 ? (
        <div className="pc-empty" role="status">
          {数据.项目格.数 != null ? `还没有合同，项目上登记的合同金额是 ${金额(数据.项目格.数, 数据.项目格.币 ?? 默认币种)}` : "还没有合同"}
        </div>
      ) : (
        <div className="pc-empty" role="status">合同都已作废，合计为 —</div>
      )}
      {排好.map((c) => {
        const 作废 = c.status !== "生效";
        if (直接写 && 改中?.id === c.id) {
          return (
            <div key={c.id} className="pc-row is-editing">
              <表单
                合同币={数据.合计.filter((x) => x.数 > 0).map((x) => x.币种)}
                值={改中.值} 改={(v) => set改中({ id: c.id, 值: v })} 能存 说明={数据.结算已确认} 存字="保存"
                做={async () => 收(await 改合同Action(c.id, 提交of(改中.值), 期望of(c)))}
                取消={() => set改中(null)}
              />
            </div>
          );
        }
        if (能改号 && !作废 && 改号 === c.id) {
          return (
            <div key={c.id} className="pc-row is-editing">
              <ContractNoForm
                号={c.contractNo ?? ""} kind={c.kind}
                做={async (contractNo, kind) => {
                  const r = await 收(await 改合同Action(c.id, { contractNo, kind, amount: c.amount, currency: c.currency }, 期望of(c)));
                  if (r.ok) set改号(null);
                  return r;
                }}
                取消={() => set改号(null)}
              />
            </div>
          );
        }
        return (
          <div key={c.id} className={`pc-row${作废 ? " is-void" : ""}`} data-testid="contract-row" data-status={c.status}>
            <span className="pc-no">{c.contractNo ?? "未编号"}</span>
            <span className="pc-kind">{c.kind}</span>
            <span className="num pc-amt">{合同金额字(c)}</span>
            <span className="pc-cur">{c.currency}</span>
            <span className="pc-st">{作废 ? "作废" : "生效"}</span>
            {直接写 && !作废 && (
              <span className="pc-ops">
                <Button type="link" size="small" onClick={() => { 识.清(); set新(null); set改中({ id: c.id, 值: 草稿of(c) }); }}>改</Button>
                <Button type="link" size="small" danger onClick={() => void 问作废(c)}>作废</Button>
              </span>
            )}
            {能改号 && !作废 && 生效数 > 1 && <span className="pc-ops">{改号钮(c.id)}</span>}
          </div>
        );
      })}
      {变更 && (数据.能写 || 变更.可发起) && !看别人 && (
        <>
          {变更.等 && <div role="status" className="pc-note" data-testid="contract-change-wait">{变更.等}</div>}
          <div className="pc-change-row">
            <WhyOff why={变更.灰 ?? 变更.等}>
              <Button className="pc-add" disabled={!!(变更.灰 || 变更.等)} onClick={() => { window.dispatchEvent(new CustomEvent(发起变更事件, { detail: 数据.projectId })); 定位到模块(变更卡落点); }}>发起变更</Button>
            </WhyOff>
            {能改号 && 生效数 === 1 && !改号 && 改号钮(生效们[0].id, "pc-add")}
          </div>
        </>
      )}
      {直接写 && !新 && !改中 && (
        <Button className="pc-add" onClick={() => set新(空草稿(默认币))}>新增合同</Button>
      )}
      {直接写 && !改中 && 识.条}
      {直接写 && 新 && (
        <表单
          拦话={识.拦存}
          币话={识.币话}
          合同币={数据.合计.filter((x) => x.数 > 0).map((x) => x.币种)}
          值={识.值!} 改={识.改} 能存 说明={数据.结算已确认} 存字="保存"
          做={async () => {
            const 记录 = 识.记录();
            const x = 提交of(识.值!);
            // 认过的合同：金额、币种按「确认过」的样子交（认出的确认过才进得了表单，其余是人自己填的；币种空着时保存是灰的）
            const 交 = 记录 ? {
              ...x,
              ...(x.amount !== undefined ? { amount: { 值: x.amount, 已确认: true as const } } : {}),
              ...(x.currency ? { currency: { 值: x.currency, 已确认: true as const } } : {}),
            } : x;
            const 答 = await 问同款合同再录(问后果, (照记) => 建合同Action(数据.projectId, 交, 记录, 照记));
            const r = await 收(答 ?? { ok: false, error: 没录话 });
            if (r.ok) { 识.存好了(); set新(null); }
            return r;
          }}
          取消={() => { 识.清(); set新(null); }}
        />
      )}
      <去价卡 话={拦话} projectId={数据.projectId} />
      {后果框}
    </Card>
  );
}
