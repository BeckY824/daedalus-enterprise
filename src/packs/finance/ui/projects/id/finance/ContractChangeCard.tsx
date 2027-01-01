"use client";

/**
 * 项目页「合同变更」卡（T-1056）。数据和能点什么都由服务端给（contract-change-read.ts）。
 * 写一半不丢：ChangeForm接草稿；没交成内容都留着。
 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useEffect, useState } from "react";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Select } from "antd";
import type { DefaultOptionType } from "antd/es/select";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import SaveButton from "@/components/SaveButton";
import ApproveNote from "@/components/ApproveNote";
import { 读缺汇率话 } from "@/lib/project/finance-board/price-words";
import { 去价卡 } from "@/packs/finance/ui/projects/id/finance/PriceJump";
import { useFormDraft } from "@/components/FormDraft";
import { 币种选项 } from "@/lib/currency";
import { 发起变更事件, 变更卡落点 } from "@/lib/project/contract-card";
import { 附件上限字节, 超限说明, 读大小 } from "@/lib/attachment-rules";
import type { 变更卡数据, 变更条 } from "@/packs/finance/lib/board/contract-change-read";
import { 发起变更Action, 撤回变更Action, 审变更Action } from "@/packs/finance/ui/projects/id/finance/contract-change-actions";

const 时刻字 = (t: number) => new Date(t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const 状态字: Record<string, string> = { 待审: "等财务审", 已同意: "财务同意了，等传签好件", 已拒绝: "财务没同意", 待重审: "签回金额不同，等财务重审", 已生效: "已生效", 已撤回: "已撤回" };

const 提示们 = ({ 话 }: { 话: string[] }) => <>{话.map((h) => <div key={h} role="status" className="pc-note" data-testid="change-hint">{h}</div>)}</>;

function ChangeForm({ projectId, 数据, 完 }: { projectId: string; 数据: 变更卡数据; 完: (提示: string[]) => void }) {
  const [拦, set拦] = useState("");
  // 被拦原因表单里留一行（T-1357），改了数、币种、种类或合同就收起；缺汇率那句带着按钮，只在这一行写、不再浮
  const 接拦 = (x: string) => { set拦(x); return !!读缺汇率话(x); };
  const [kind, setKind] = useState("改金额");
  const [合同, set合同] = useState(数据.合同们[0]?.id ?? "");
  const [减, set减] = useState(false);
  const [数, set数] = useState<number | null>(null);
  const [币, set币] = useState(数据.合同们[0]?.币 ?? 数据.币);
  const [原因, set原因] = useState("");
  const 稿 = useFormDraft({
    键: `合同变更:${projectId}`, 值: { kind, 合同, 减, 数, 币, 原因 },
    带回: (v) => {
      if (v.kind !== undefined) setKind(v.kind);
      if (v.合同 !== undefined) set合同(v.合同);
      if (v.减 !== undefined) set减(v.减);
      if (v.数 !== undefined) set数(v.数);
      if (v.币 !== undefined) set币(v.币);
      if (v.原因 !== undefined) set原因(v.原因);
    },
  });
  const 要钱 = kind !== "作废";
  // 减少只能用合同里有的币种；原来选的不在里面就换成主币种，数清掉，不让旧数字换了单位还留着
  const 合同币 = [...new Set(数据.合同们.map((c) => c.币))];
  if (!合同币.length) 合同币.push(数据.币);
  const 收币 = (种: string, 是减: boolean) => {
    if (种 !== "补充协议" || !是减 || 合同币.includes(币)) return;
    set币(合同币.includes(数据.币) ? 数据.币 : 合同币[0]);
    set数(null);
  };
  // 选中的合同已有变更在走：不等填完提交才说
  const 在走 = kind !== "补充协议" && !!数据.合同们.find((c) => c.id === 合同)?.在走;
  const 缺 = 在走 || !原因.trim() || (要钱 && (数 == null || (数 === 0 && kind !== "补充协议") || 金额认不出(数)));
  // 两支一组是分组、一组是平铺，显式标成下拉项类型
  const 币项: DefaultOptionType[] = kind === "补充协议" && 减 ? 币种选项().flatMap((g) => g.options).filter((o) => 合同币.includes(o.value)) : 币种选项();
  return (
    <div className="pc-form" data-testid="change-form">
      {稿.提示}
      {数据.建议价 && <div className="pc-note">参考底价 {数据.建议价}</div>}
      <div className="pc-form-row">
        <Select aria-label="变更种类" value={kind} options={["改金额", "补充协议", "作废"].map((k) => ({ value: k, label: k }))} onChange={(v: string) => { set拦(""); setKind(v); 收币(v, 减); }} />
        {kind !== "补充协议" && <Select aria-label="改哪份合同" value={合同} options={数据.合同们.map((c) => ({ value: c.id, label: c.名 }))} onChange={(v: string) => { set拦(""); set合同(v); set币(数据.合同们.find((c) => c.id === v)?.币 ?? 币); }} />}
      </div>
      {要钱 && (
        <div className="pc-form-row">
          {kind === "补充协议" && <Select aria-label="增减" value={减 ? "减" : "增"} options={[{ value: "增", label: "+ 增加" }, { value: "减", label: "− 减少" }]} onChange={(v: string) => { set减(v === "减"); 收币(kind, v === "减"); }} />}
          <AmountInput 原因在格下 aria-label={kind === "补充协议" ? "增减金额" : "改后金额"} min={kind === "补充协议" ? 0 : 0.01} max={1e12} precision={2} placeholder={kind === "补充协议" ? "不改金额就填 0" : "改后金额"} currency={币} value={数} onChange={(v) => { if (v !== 数) set拦(""); set数(v); }} />
          <Select aria-label="币种" showSearch optionFilterProp="label" value={币} options={币项} onChange={(v: string) => { set拦(""); set币(v); }} />
        </div>
      )}
      {在走 && <div role="status" className="pc-note" data-testid="change-running">这份合同已经有一份变更在走，要改先撤回；要加钱减钱可以选「补充协议」</div>}
      <Input.TextArea aria-label="为什么改" placeholder="为什么改（必填）" maxLength={500} autoSize={{ minRows: 2 }} value={原因} onChange={(e) => set原因(e.target.value)} />
      <div className="pc-form-row">
        <SaveButton disabled={缺} 原因在别处={接拦} 做={async () => {
          set拦("");
          const r = await 发起变更Action(projectId, { kind, contractId: kind === "补充协议" ? null : 合同 || null, amount: 数 == null ? undefined : kind === "补充协议" && 减 ? -数 : 数, currency: 币, reason: 原因 });
          if (r.ok) { 稿.存好了(); 完(r.提示 ?? []); }
          return 回(r);
        }} 已保存="已发起">发起变更</SaveButton>
        <Button onClick={() => { 稿.丢掉(); 完([]); }}>取消</Button>
      </div>
      {拦 && <div className="proj-inline-err" role="alert">{拦}<去价卡 话={拦} projectId={projectId} /></div>}
    </div>
  );
}

/** 动作结果里的 提示 是一串连带事项（卡上另画），确认键只要成没成和原因 */
const 回 = (r: { ok: boolean; error?: string }) => ({ ok: r.ok, error: r.error });

function ChangeRow({ projectId, c, 完, 撤了 }: { projectId: string; c: 变更条; 完: (提示: string[]) => void; 撤了: () => void }) {
  const [拦, set拦] = useState("");
  // 被拦原因表单里留一行（T-1357），改了数、币种或文件就收起；缺汇率那句带着按钮，只在这一行写、不再浮
  const 接拦 = (x: string) => { set拦(x); return !!读缺汇率话(x); };
  const [原因, set原因] = useState("");
  const [附言, set附言] = useState("");
  const [数, set数] = useState<number | null>(null);
  const [币, set币] = useState(c.新币 ?? "CNY");
  const [文件, set文件] = useState<File | null>(null);
  const 要钱 = c.kind !== "作废";
  const 审 = (同意: boolean) => async () => {
    const r = await 审变更Action(projectId, c.id, { 同意, 原因, ...(同意 ? { 附言 } : {}), 看到的: c.status, 看到的钱: { 金额: c.新数, 币种: c.新币 } });
    if (r.ok) 完([]);
    return 回(r);
  };
  const 传 = async () => {
    const f = 文件!;
    const q = new URLSearchParams({ id: c.id, name: f.name, ...(要钱 ? { amount: String(c.kind === "补充协议" && (c.新数 ?? 0) < 0 ? -数! : 数), currency: 币 } : {}) });
    const res = await fetch(`/api/finance/contract-change?${q}`, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
    const r = (await res.json().catch(() => ({ ok: false, error: "没传上去，请再试一次" }))) as { ok?: boolean; error?: string; 提示?: string[] };
    if (r.ok) 完(r.提示 ?? []);
    return { ok: !!r.ok, error: r.error };
  };
  const 超 = 文件 ? 超限说明(文件.name, 文件.size) : null;
  return (
    <div className="pc-row" data-testid="change-row">
      <div><b>{c.kind}</b>{c.合同名 === c.kind || c.合同名.startsWith(`${c.kind} `) ? c.合同名.slice(c.kind.length) : ` · ${c.合同名}`} · {c.作废了 ? "财务同意了" : (状态字[c.status] ?? c.status)}</div>
      <div className="num">{c.旧 && <>{c.旧} → </>}{c.kind !== "作废" && c.kind !== "补充协议" ? c.新 : null}（{c.差}）</div>
      <div>{c.发起人} {时刻字(c.发起时间)} 发起：{c.原因}</div>
      {c.审人 && <div>{c.审人} 审过{c.审备注 ? `：${c.审备注}` : ""}</div>}
      {c.签件们.map((a) => <div key={a.id}><a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">第 {a.版} 版 {a.name}</a> · {a.谁} {时刻字(a.时间)} 上传</div>)}
      {c.停 && <div role="status" className="pc-note">{c.停}</div>}
      <提示们 话={c.提示} />
      {c.能审 && (
        <div className="pc-form-row">
          <Input aria-label="审核原因" placeholder="不同意要写原因" maxLength={500} value={原因} onChange={(e) => set原因(e.target.value)} />
          {!c.停 && <SaveButton 做={审(true)} 已保存="已同意">同意</SaveButton>}
          {!c.停 && <ApproveNote 值={附言} 改={set附言} />}
          <SaveButton disabled={!原因.trim()} 做={审(false)} 已保存="已处理">不同意</SaveButton>
        </div>
      )}
      {c.能传 && (
        <div className="pc-form-row">
          {要钱 && <AmountInput 原因在格下 aria-label="签好件上的金额" min={0} max={1e12} precision={2} placeholder="签好件上的金额" currency={币} value={数} onChange={(v) => { if (v !== 数) set拦(""); set数(v); }} />}
          {要钱 && <Select aria-label="签好件币种" showSearch optionFilterProp="label" value={币} options={币种选项()} onChange={(v: string) => { set拦(""); set币(v); }} />}
          {要钱 && <span className="pc-note pc-hint" data-testid="sign-amount-hint">{c.kind === "补充协议"
            ? `签好件上的金额：这份补充协议的金额（只填这次增减的数，不是合同总额）${(c.新数 ?? 0) < 0 ? "。这份是减少的，填正数，系统按减少记" : ""}`
            : "签好件上的金额：这份合同改后的总额（不是增减的数，也不含别的合同）"}</span>}
          <input type="file" aria-label="签好件" onChange={(e) => { set拦(""); set文件(e.target.files?.[0] ?? null); }} />
          <span className="pc-note">{超 ?? `单个文件最多 ${读大小(附件上限字节)}`}</span>
          <SaveButton disabled={!文件 || !!超 || (要钱 && (数 == null || 金额认不出(数)))} 原因在别处={接拦} 做={() => { set拦(""); return 传(); }} 已保存="已上传">传签好件</SaveButton>
        </div>
      )}
      {拦 && <div className="proj-inline-err" role="alert">{拦}<去价卡 话={拦} projectId={projectId} /></div>}
      {c.能撤 && <SaveButton 做={async () => { const r = await 撤回变更Action(projectId, c.id, c.status); if (r.ok) { 撤了(); 完([]); } return 回(r); }} 已保存="已撤回">撤回</SaveButton>}
    </div>
  );
}

function ContractChangeCard({ projectId, 数据 }: { projectId: string; 数据: 变更卡数据 }) {
  const router = useRouter();
  const [开, set开] = useState(false);
  const [刚提示, set刚提示] = useState<string[]>([]);
  const 完 = (提示: string[]) => { set开(false); set刚提示(提示); router.refresh(); };
  useEffect(() => {
    const 开表 = (e: Event) => { if ((e as CustomEvent).detail === projectId) set开(true); };
    window.addEventListener(发起变更事件, 开表);
    return () => window.removeEventListener(发起变更事件, 开表);
  }, [projectId]);
  // 撤回成了就按已撤回画、收掉按钮，不等整页重取（已撤回是终态，记着不会过时）
  const [撤过, set撤过] = useState<string[]>([]);
  useLinkFocus(变更卡落点, projectId, (u) => 指着(u, 变更卡落点));
  const 变更们 = 数据.变更们.map((c): 变更条 => (撤过.includes(c.id) ? { ...c, status: "已撤回", 停: undefined, 提示: [], 能审: false, 能传: false, 能撤: false } : c));
  return (
    <Card id={变更卡落点} size="small" title="合同变更" data-testid="contract-change-card">
      {数据.缺多合同 && <div role="status" className="pc-note">要先在设置里打开「多合同」，才能走改合同</div>}
      {数据.不能发起话 && <div role="status" className="pc-note">{数据.不能发起话}</div>}
      <提示们 话={[...new Set([...刚提示, ...数据.提示])]} />
      {变更们.map((c) => <ChangeRow key={`${c.id}:${c.status}`} projectId={projectId} c={c} 完={完} 撤了={() => set撤过((s) => [...s, c.id])} />)}
      {数据.可发起 && (开
        ? <ChangeForm projectId={projectId} 数据={数据} 完={完} />
        : <Button size="small" onClick={() => set开(true)}>发起变更</Button>)}
    </Card>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(ContractChangeCard, ({ 数据 }) => ({ 数据: { ...数据, 可发起: false, 变更们: 数据.变更们.map((c) => ({ ...c, 能审: false, 能传: false, 能撤: false })) } }));
