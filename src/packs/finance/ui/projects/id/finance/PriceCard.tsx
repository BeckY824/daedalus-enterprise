"use client";
/**
 * 项目页「参考底价」卡（T-1056）。数据由 finance/load.ts 在服务端按身份给：看不了价的人只有「已附同意」。
 * 这里只管摆和收草稿；谁能写、比价都在服务端判。
 */
import { useViewAs } from "@/components/ViewAsContext";
import { useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Image, Input, InputNumber, Select } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import SaveButton from "@/components/SaveButton";
import { InfoTip } from "@/components/SchemeC";
import { 连着才刷新 } from "@/lib/refresh-online";
import { useFormDraft } from "@/components/FormDraft";
import { usePasteUpload, 粘贴标记 } from "@/lib/paste-upload";
import { 币种选项, 金额, 默认币种 } from "@/lib/currency";
import { fmtDateTime } from "@/lib/utils";
import type { 建议价页 } from "@/packs/finance/lib/board/price-db";
import { 超限说明, 每条最多, 收的类型, 是图片 } from "@/lib/attachment-rules";
import AskFinance from "@/packs/finance/ui/projects/id/finance/AskFinance";
import { 建议价落点 } from "@/lib/project/finance-board/price-words";
import { useLinkFocus, 指着, 落过的币 } from "@/lib/link-focus";
import { 存建议价Action, 存比价汇率Action } from "@/packs/finance/ui/projects/id/finance/price-actions";

type 全页 = Extract<建议价页, { 能看: true }>;

/** 无跳转 = 摆在财务待办面板里：打开就是表单，存成调 办完 */
function SetPrice表单({ projectId, 价, 成交币, 无跳转, 办完 }: { projectId: string; 价: 全页["价"]; 成交币: string; 无跳转?: boolean; 办完?: () => void }) {
  const router = useRouter();
  const 起 = { price: 价?.price ?? null, currency: 价?.currency ?? 成交币, quotedBy: 价?.quotedBy ?? "" };
  const [值, set值] = useState<{ price: number | null; currency: string; quotedBy: string }>(起);
  const [开, set开] = useState(!!无跳转);
  // 打开表单那一刻看到的价；别人改过时换成他的，再点一次才盖
  const [看到, set看到] = useState(价);
  const [刚变, set刚变] = useState(false);
  const 草 = useFormDraft({ 键: `建议成交价:${projectId}`, 开, 值, 带回: (v) => set值((x) => ({ ...x, ...v })) });
  if (!开) return <Button size="small" onClick={() => { set值(起); set看到(价); set刚变(false); set开(true); }}>{价 ? "改价" : "填参考底价"}</Button>;
  const 能存 = 值.price != null && 值.price > 0 && !金额认不出(值.price) && !!值.quotedBy.trim();
  return (
    <div className="pc-form" data-testid="price-form">
      {草.提示}
      <div className="pc-form-row">
        <AmountInput 原因在格下 aria-label="参考底价" min={0.01} max={1e12} precision={2} placeholder="参考底价" currency={值.currency} value={值.price} onChange={(v) => set值({ ...值, price: v })} />
        <Select aria-label="参考底价币种" showSearch optionFilterProp="label" value={值.currency} options={币种选项()} onChange={(v: string) => set值({ ...值, currency: v })} />
        <Input aria-label="谁报的" placeholder="谁报的价" maxLength={50} value={值.quotedBy} onChange={(e) => set值({ ...值, quotedBy: e.target.value })} />
      </div>
      <div className="pc-form-row">
        <SaveButton
          disabled={!能存}
          做={async () => {
            const r = await 存建议价Action(projectId, { ...值, 看到的: 看到 && { price: 看到.price, currency: 看到.currency, quotedBy: 看到.quotedBy ?? "" } });
            if (r.ok) { 草.存好了(); if (办完) 办完(); else { set开(false); 连着才刷新(router); } }
            else if ("刚填" in r && r.刚填 !== undefined) { set看到(r.刚填); set刚变(true); }
            return r;
          }}
        >
          {刚变 ? "换成我的" : "保存"}
        </SaveButton>
        {!无跳转 && <Button onClick={() => { 草.丢掉(); set开(false); }}>取消</Button>}
      </div>
    </div>
  );
}

function Agree表单({ projectId, 币 }: { projectId: string; 币: string }) {
  const router = useRouter();
  const 空 = { moment: "填预计金额", amount: null as number | null, reason: "" };
  const [值, set值] = useState(空);
  const [图们, set图们] = useState<File[]>([]);
  const [开, set开] = useState(false);
  // 首张传上去就有了记录；后面哪张没传上，再点提交接着补进这一条。改了上面的内容就另起一条
  const [记录号, set记录号] = useState("");
  const 改 = (新: Partial<typeof 空>) => { set记录号(""); set值({ ...值, ...新 }); };
  const 草 = useFormDraft({ 键: `低价同意:${projectId}`, 开, 值, 附件数: 图们.length, 带回: (v) => set值((x) => ({ ...x, ...v })) });
  const 根 = useRef<HTMLDivElement>(null);
  const 选 = useRef<HTMLInputElement>(null);
  const 加 = (新: File[]) => set图们((旧) => [...旧, ...新.filter((f) => 是图片(f.type))].slice(0, 每条最多));
  usePasteUpload(根, 开, 加);
  if (!开) return <Button size="small" className="pc-agree" onClick={() => set开(true)}>低于参考底价，附同意</Button>;
  const 能交 = 值.amount != null && 值.amount > 0 && !金额认不出(值.amount) && !!值.reason.trim() && 图们.length > 0;
  return (
    <div className="pc-form" data-testid="price-agree-form" ref={根} data-paste-scope {...{ [粘贴标记]: "" }} tabIndex={-1}>
      {草.提示}
      <div className="pc-form-row">
        <Select aria-label="哪一步" value={值.moment} options={[{ value: "填预计金额", label: "填预计金额" }, { value: "签合同", label: "签合同" }]} onChange={(v: string) => 改({ moment: v })} />
        <AmountInput 原因在格下 aria-label="成交金额" min={0.01} max={1e12} precision={2} placeholder="成交金额" currency={币} value={值.amount} onChange={(v) => 改({ amount: v })} />
      </div>
      <Input.TextArea aria-label="低价原因" placeholder="为什么低于参考底价" maxLength={500} autoSize={{ minRows: 2 }} value={值.reason} onChange={(e) => 改({ reason: e.target.value })} />
      <div className="pc-form-row">
        <Button size="small" onClick={() => 选.current?.click()}>传同意截图</Button>
        <span className="muted">也可以直接粘贴截图</span>
        <input ref={选} type="file" accept={收的类型} multiple hidden aria-label="同意截图" onChange={(e) => { 加(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>
      {图们.map((f, i) => (
        <div key={i} className="pc-form-row">
          <span>{f.name}</span>
          <Button type="link" size="small" aria-label={`去掉 ${f.name}`} onClick={() => set图们((旧) => 旧.filter((_, j) => j !== i))}>去掉</Button>
        </div>
      ))}
      <div className="pc-form-row">
        <SaveButton
          disabled={!能交}
          做={async () => {
            const 超 = 图们.map((f) => 超限说明(f.name, f.size)).find(Boolean);
            if (超) return { ok: false, error: 超 };
            let 号 = 记录号;
            for (const f of 图们) {
              const q = new URLSearchParams({ projectId, name: f.name || "同意截图.png", ...(号 ? { logId: 号 } : { currency: 币, moment: 值.moment, amount: String(值.amount), reason: 值.reason }) });
              const res = await fetch(`/api/finance/price-agree?${q}`, { method: "POST", headers: { "Content-Type": f.type }, body: f });
              const r = (await res.json().catch(() => ({ ok: false, error: "没传上去，请再试一次" }))) as { ok?: boolean; error?: string; 记录号?: string };
              if (!r.ok || !r.记录号) return { ok: false, error: r.error ?? "没传上去，请再试一次" };
              号 = r.记录号;
              set记录号(号);
              set图们((旧) => 旧.filter((x) => x !== f));
            }
            草.存好了(); set值(空); set图们([]); set记录号(""); set开(false); router.refresh();
            return { ok: true };
          }}
        >
          提交
        </SaveButton>
        <Button onClick={() => { 草.丢掉(); set值(空); set图们([]); set记录号(""); set开(false); router.refresh(); }}>取消</Button>
      </div>
    </div>
  );
}

/** 比价用汇率：1 外币 = 几人民币。通知链过来（?bj=）的币种和这单对不上的币种先摆出空行 */
function RateBlock({ projectId, 价币, 成交币, 汇率, 赢单, 能填 }: { projectId: string; 价币: string | null; 成交币: string; 汇率: Record<string, number>; 赢单: Record<string, number>; 能填: boolean }) {
  const router = useRouter();
  const 链币 = useSyncExternalStore(() => () => {}, () => { const u = new URLSearchParams(window.location.search); return u.get("bj") ?? u.get(落过的币) ?? ""; }, () => "");
  const [改, set改] = useState<Record<string, number | null>>({});
  const 要 = 链币.split(",").filter((c) => /^[A-Z]{3}$/.test(c));
  const 对不上 = 价币 && 价币 !== 成交币 ? [价币, 成交币] : [];
  const 行 = [...new Set([...Object.keys(汇率), ...要, ...对不上, ...Object.keys(改)])].filter((c) => c !== 默认币种);
  const 缺 = 要.filter((c) => c !== 默认币种 && !汇率[c] && !赢单[c]);
  if (!能填) return (
    <>
      {行.filter((c) => 赢单[c] ?? 汇率[c]).map((c) => <div key={c} className="muted">比价用汇率：1 {c} = {赢单[c] ?? 汇率[c]} 人民币{赢单[c] ? "（赢单登记的汇率）" : ""}</div>)}
      {缺.length > 0 && <div className="pc-form-row"><AskFinance projectId={projectId} 币种={缺} /></div>}
    </>
  );
  const 变 = Object.entries(改).filter(([c, v]) => (汇率[c] ?? null) !== v).map(([币种, 率]) => ({ 币种, 率, 原: 汇率[币种] ?? null }));
  return (
    <div className="pc-form" data-testid="price-rates">
      <div className="muted">比价用汇率 <InfoTip text="只用来和参考底价比，不进应收、回款、提成和报表。这单已登记赢单汇率的币种，以登记的为准。" /></div>
      {行.map((c) => 赢单[c] ? (
        <div key={c} className="pc-form-row pc-rate-row">
          <span className="num">1 {c} = {赢单[c]} 人民币</span>
          <span className="muted">赢单登记的汇率</span>
        </div>
      ) : (
        <div key={c} className="pc-form-row pc-rate-row">
          <span className="num">1 {c} =</span>
          <InputNumber aria-label={`${c} 比价用汇率`} min={0.000001} max={1e6} value={c in 改 ? 改[c] : 汇率[c] ?? null} onChange={(v) => set改({ ...改, [c]: v })} />
          <span>人民币</span>
        </div>
      ))}
      <div className="pc-form-row">
        <Select aria-label="加一个币种" showSearch optionFilterProp="label" placeholder="加一个币种" value={null} options={币种选项()} onChange={(c: string | null) => c && set改({ ...改, [c]: 汇率[c] ?? null })} />
        {行.length > 0 && (
          <SaveButton disabled={!变.length} 做={async () => {
            const r = await 存比价汇率Action(projectId, 变);
            if (r.ok) set改({});
            router.refresh();
            return r;
          }}>保存汇率</SaveButton>
        )}
      </div>
    </div>
  );
}

export default function PriceCard({ projectId, 数据, 无跳转, 办完 }: { projectId: string; 数据: 建议价页; 无跳转?: boolean; 办完?: () => void }) {
  const 看 = useViewAs();
  // 通知、链接点进来带 #project-price、?card= 或 ?bj=（服务端跳转丢了锚点时只剩后两样）
  useLinkFocus(建议价落点, projectId, (u) => 指着(u, 建议价落点) || u.searchParams.has("bj"));
  if (!数据.能看) {
    return (
      <Card size="small" title="参考底价" data-testid="price-card">
        <span>{数据.已附同意 ? "低于参考底价，已附同意" : "没有附过低价同意"}</span>
        {数据.话 && <div className="muted">{数据.话}</div>}
      </Card>
    );
  }
  const { 价, 记录, 提示, 办法, 能填, 缺财务 } = 数据;
  return (
    <Card
      size="small"
      data-testid="price-card"
      title={<>参考底价 <InfoTip text={`只有项目负责人、财务和系统管理员能看，只有财务能填。成交金额低于它时，${办法 === "一律不能低于" ? "不能继续" : "要写原因、附定价人同意的截图才能继续"}。`} /></>}
    >
      {价 ? (
        <div>
          <b className="num">{金额(价.price, 价.currency)}</b>
          <span className="muted">　{价.quotedBy} 报的</span>
        </div>
      ) : <div className="muted">{数据.话 ?? (缺财务 ? "还没设财务，请系统管理员在设置里加" : 能填 ? "还没填" : "还没填，等财务填参考底价")}</div>}
      {提示 && <div role="status" className="pc-note" data-testid="price-note">{提示}</div>}
      {价 && <RateBlock projectId={projectId} 价币={价.currency} 成交币={数据.成交.currency} 汇率={数据.汇率} 赢单={数据.赢单汇率} 能填={!看 && 能填} />}
      {!看 && 能填 && <SetPrice表单 projectId={projectId} 价={价} 成交币={数据.成交.currency} 无跳转={无跳转} 办完={办完} />}
      {!看 && 价 && 办法 === "附同意可继续" && <Agree表单 projectId={projectId} 币={价.currency} />}
      {记录.length > 0 && (
        <div data-testid="price-logs">
          <div className="muted">改价记录</div>
          {记录.map((r) => (
            <div key={r.id}>
              <span className="muted">{fmtDateTime(r.createdAt)}　</span>
              {r.kind === "汇率" ? (r.price == null ? `去掉了 ${r.currency} 的比价用汇率` : `比价用汇率改为 1 ${r.currency} = ${r.price} 人民币`) : r.kind === "低价"
                ? <>{r.moment}：成交 <span className="num">{金额(r.dealAmount, r.currency ?? undefined)}</span> 低于参考底价，原因：{r.reason}</>
                : <>参考底价改为 <span className="num">{金额(r.price, r.currency ?? undefined)}</span>，{r.quotedBy} 报的</>}
              {r.图.length > 0 && (
                <Image.PreviewGroup>
                  <div className="pc-form-row">
                    {r.图.map((id) => <Image key={id} src={`/api/attachments/${id}`} alt="同意截图" width={64} height={64} className="fin-proof" />)}
                  </div>
                </Image.PreviewGroup>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
