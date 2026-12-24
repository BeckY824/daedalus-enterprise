"use client";
/**
 * 项目页「建议成交价」卡（T-1056）。数据由 finance/load.ts 在服务端按身份给：看不了价的人只有「已附同意」。
 * 这里只管摆和收草稿；谁能写、比价都在服务端判。
 */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Image, Input, Select } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import SaveButton from "@/components/SaveButton";
import { InfoTip } from "@/components/SchemeC";
import { useFormDraft } from "@/components/FormDraft";
import { usePasteUpload, 粘贴标记 } from "@/lib/paste-upload";
import { 币种选项, 金额, 默认币种 } from "@/lib/currency";
import { fmtDateTime } from "@/lib/utils";
import type { 建议价页 } from "@/lib/project/finance-board/price-db";
import { 存建议价Action, 附同意Action } from "./price-actions";

type 全页 = Extract<建议价页, { 能看: true }>;

/** 一次提交服务端默认只收约 1 MB：几张图加起来超了就先缩成 JPEG */
const 一次上限 = 900 * 1024;
async function 缩图(f: File): Promise<File> {
  const 位图 = await createImageBitmap(f);
  const 比 = Math.min(1, 1600 / Math.max(位图.width, 位图.height));
  const 布 = document.createElement("canvas");
  布.width = Math.round(位图.width * 比);
  布.height = Math.round(位图.height * 比);
  const 笔 = 布.getContext("2d")!;
  笔.fillStyle = "#fff";
  笔.fillRect(0, 0, 布.width, 布.height);
  笔.drawImage(位图, 0, 0, 布.width, 布.height);
  const 块 = await new Promise<Blob | null>((好) => 布.toBlob(好, "image/jpeg", 0.8));
  return 块 && 块.size < f.size ? new File([块], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
}

function SetPrice表单({ projectId, 价 }: { projectId: string; 价: 全页["价"] }) {
  const router = useRouter();
  const 起 = { price: 价?.price ?? null, currency: 价?.currency ?? 默认币种, quotedBy: 价?.quotedBy ?? "" };
  const [值, set值] = useState<{ price: number | null; currency: string; quotedBy: string }>(起);
  const [开, set开] = useState(false);
  const 草 = useFormDraft({ 键: `建议成交价:${projectId}`, 开, 值, 带回: (v) => set值((x) => ({ ...x, ...v })) });
  if (!开) return <Button size="small" onClick={() => { set值(起); set开(true); }}>{价 ? "改价" : "填建议成交价"}</Button>;
  const 能存 = 值.price != null && 值.price > 0 && !金额认不出(值.price) && !!值.quotedBy.trim();
  return (
    <div className="pc-form" data-testid="price-form">
      {草.提示}
      <div className="pc-form-row">
        <AmountInput 原因在格下 aria-label="建议成交价" min={0.01} max={1e12} precision={2} placeholder="建议成交价" currency={值.currency} value={值.price} onChange={(v) => set值({ ...值, price: v })} />
        <Select aria-label="建议成交价币种" showSearch value={值.currency} options={币种选项()} onChange={(v: string) => set值({ ...值, currency: v })} />
        <Input aria-label="谁报的" placeholder="谁报的价" maxLength={50} value={值.quotedBy} onChange={(e) => set值({ ...值, quotedBy: e.target.value })} />
      </div>
      <div className="pc-form-row">
        <SaveButton
          disabled={!能存}
          做={async () => {
            const r = await 存建议价Action(projectId, 值);
            if (r.ok) { 草.存好了(); set开(false); router.refresh(); }
            return r;
          }}
        >
          保存
        </SaveButton>
        <Button onClick={() => { 草.丢掉(); set开(false); }}>取消</Button>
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
  const 草 = useFormDraft({ 键: `低价同意:${projectId}`, 开, 值, 附件数: 图们.length, 带回: (v) => set值((x) => ({ ...x, ...v })) });
  const 根 = useRef<HTMLDivElement>(null);
  const 选 = useRef<HTMLInputElement>(null);
  const 加 = (新: File[]) => set图们((旧) => [...旧, ...新.filter((f) => f.type.startsWith("image/"))].slice(0, 9));
  usePasteUpload(根, 开, 加);
  if (!开) return <Button size="small" onClick={() => set开(true)}>低于建议价，附同意</Button>;
  const 能交 = 值.amount != null && 值.amount > 0 && !金额认不出(值.amount) && !!值.reason.trim() && 图们.length > 0;
  return (
    <div className="pc-form" data-testid="price-agree-form" ref={根} data-paste-scope {...{ [粘贴标记]: "" }} tabIndex={-1}>
      {草.提示}
      <div className="pc-form-row">
        <Select aria-label="哪一步" value={值.moment} options={[{ value: "填预计金额", label: "填预计金额" }, { value: "签合同", label: "签合同" }]} onChange={(v: string) => set值({ ...值, moment: v })} />
        <AmountInput 原因在格下 aria-label="成交金额" min={0.01} max={1e12} precision={2} placeholder="成交金额" currency={币} value={值.amount} onChange={(v) => set值({ ...值, amount: v })} />
      </div>
      <Input.TextArea aria-label="低价原因" placeholder="为什么低于建议成交价" maxLength={500} autoSize={{ minRows: 2 }} value={值.reason} onChange={(e) => set值({ ...值, reason: e.target.value })} />
      <div className="pc-form-row">
        <Button size="small" onClick={() => 选.current?.click()}>传同意截图</Button>
        <span className="muted">也可以直接粘贴截图</span>
        <input ref={选} type="file" accept="image/*" multiple hidden aria-label="同意截图" onChange={(e) => { 加(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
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
            const 超 = 图们.reduce((n, f) => n + f.size, 0) > 一次上限;
            const 交 = 超 ? await Promise.all(图们.map(缩图)) : 图们;
            if (交.reduce((n, f) => n + f.size, 0) > 一次上限) return { ok: false, error: "图太大，一次传不上去：少传几张，或截小一点" };
            const 表单 = new FormData();
            for (const [k, v] of Object.entries({ projectId, currency: 币, moment: 值.moment, amount: String(值.amount), reason: 值.reason })) 表单.set(k, v);
            for (const f of 交) 表单.append("图", f);
            const r = await 附同意Action(表单);
            if (r.ok) { 草.存好了(); set值(空); set图们([]); set开(false); router.refresh(); }
            return r;
          }}
        >
          提交
        </SaveButton>
        <Button onClick={() => { 草.丢掉(); set值(空); set图们([]); set开(false); }}>取消</Button>
      </div>
    </div>
  );
}

export default function PriceCard({ projectId, 数据 }: { projectId: string; 数据: 建议价页 }) {
  if (!数据.能看) {
    return (
      <Card size="small" title="建议成交价" data-testid="price-card">
        <span>{数据.已附同意 ? "低于建议成交价，已附同意" : "没有附过低价同意"}</span>
      </Card>
    );
  }
  const { 价, 记录, 提示, 办法 } = 数据;
  return (
    <Card
      size="small"
      data-testid="price-card"
      title={<>建议成交价 <InfoTip text={`只有项目负责人、财务和系统管理员能看。成交金额低于它时，${办法 === "一律不能低于" ? "不能继续" : "要写原因、附定价人同意的截图才能继续"}。`} /></>}
    >
      {价 ? (
        <div>
          <b className="num">{金额(价.price, 价.currency)}</b>
          <span className="muted">　{价.quotedBy} 报的</span>
        </div>
      ) : <div className="muted">还没填</div>}
      {提示 && <div role="status" className="pc-note" data-testid="price-note">{提示}</div>}
      <SetPrice表单 projectId={projectId} 价={价} />
      {价 && 办法 === "附同意可继续" && <Agree表单 projectId={projectId} 币={价.currency} />}
      {记录.length > 0 && (
        <div data-testid="price-logs">
          <div className="muted">改价记录</div>
          {记录.map((r) => (
            <div key={r.id}>
              <span className="muted">{fmtDateTime(r.createdAt)}　</span>
              {r.kind === "低价"
                ? <>{r.moment}：成交 <span className="num">{金额(r.dealAmount, r.currency ?? undefined)}</span> 低于建议价，原因：{r.reason}</>
                : <>建议价改为 <span className="num">{金额(r.price, r.currency ?? undefined)}</span>，{r.quotedBy} 报的</>}
              {r.图.length > 0 && (
                <Image.PreviewGroup>
                  <div className="pc-form-row">
                    {r.图.map((id) => <Image key={id} src={`/api/attachments/${id}`} alt="同意截图" width={64} height={64} style={{ objectFit: "cover" }} />)}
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
