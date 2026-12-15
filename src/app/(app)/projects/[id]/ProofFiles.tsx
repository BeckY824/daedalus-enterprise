"use client";

/**
 * 凭证 / 发票附件的小列表（金额第二刀 B2 单）：「看凭证（n）」点开列表、「传凭证」选文件上传、每个文件能看（新开页）、能删的才摆「删」。
 * 只收图片和 PDF（凭证accept / 凭证不收说明，服务端同一份规则再判）；大小上限沿用项目附件（附件上限字节）；
 * 失败说清原因，失败的文件留着、一点就重试；上传中不收第二下（防重复建）。能传 / 能删由父级按服务端旗给，这里不另判。
 */
import { useEffect, useRef, useState } from "react";
import { Button, Tooltip } from "antd";
import { useRouter } from "next/navigation";
import { 超限说明 } from "@/lib/attachment-rules";
import { 凭证accept, 凭证不收说明, 传凭证失败话 } from "@/lib/project/proof-card";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 退回原因选项 } from "@/lib/project/proof-card";
import { 列凭证Action, 删凭证Action, 退回凭证Action } from "./proof-actions";

type 挂 = { paymentId: string } | { invoiceId: string };
type 文 = { id: string; name: string; mime: string; size: number; 删得了: boolean; 已退回?: boolean; 退回原因?: string | null };
/** 没传上的一张：可重试 = 服务端拒、断网（再点一次可能就过）；格式不对、太大要换文件，重试没用，只列出来 */
type 没传上 = { file: File; 原因: string; 可重试: boolean };

const 按扩展认 = (名: string): string => {
  const e = /\.([a-z0-9]+)$/i.exec(名)?.[1]?.toLowerCase();
  return e === "pdf" ? "application/pdf" : e === "png" ? "image/png" : e === "gif" ? "image/gif" : e === "webp" ? "image/webp" : e === "bmp" ? "image/bmp" : e === "jpg" || e === "jpeg" ? "image/jpeg" : "";
};

export function ProofFiles({ 挂, projectId, 数, 被退回 = 0, 能传, 能看 = true, 名 = "凭证", 自动传, 已取走 }: { 挂: 挂; projectId: string; /** 全部凭证个数（含被退回的） */ 数: number; /** 其中被退回的个数 */ 被退回?: number; 能传: boolean; 能看?: boolean; 名?: string; /** 发票新增时选的文件：挂上就自动传一次（走下面同一条路，失败同样列「有 1 张没传上」可重试） */ 自动传?: File; 已取走?: () => void }) {
  const router = useRouter();
  const 选 = useRef<HTMLInputElement>(null);
  const 锁 = useRef(false);
  const [开, set开] = useState(false);
  const [列, set列] = useState<文[] | null>(null);
  const [个数, set个数] = useState(数);
  const [退回数, set退回数] = useState(被退回);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const [失败们, set失败们] = useState<没传上[]>([]);
  const [本批多张, set本批多张] = useState(false);
  const [能退回, set能退回] = useState(false);
  const [问后果, 后果框] = useConsequence();

  async function 取() {
    const r = await 列凭证Action(挂);
    if (!r.ok) { set错(r.error); return; }
    set列(r.附件们 as 文[]);
    set能退回(!!r.能退回);
    // 个数按全部凭证（被退回的也算，留着作痕迹），被退回的另标一个数
    set个数(r.附件们.length);
    set退回数(r.附件们.filter((a) => (a as 文).已退回).length);
  }
  async function 看() {
    const 下 = !开;
    set开(下);
    set错("");
    if (下) await 取();
  }
  /**
   * 一次传一批：一张不行（格式、太大、服务端拒、断网）记下来接着传后面的，传完统一列出哪几张没传上和原因；
   * 成功的不再碰。重试只带「没传上、且重试有可能过」的；格式 / 太大的留在清单里，等换文件
   */
  async function 传批(files: File[], 留下: 没传上[] = [], 当多张 = false) {
    if (锁.current || !files.length) return;
    锁.current = true; set忙(true); set错("");
    const 败: 没传上[] = [...留下];
    set本批多张(当多张 || files.length + 留下.length > 1);
    let 成 = 0;
    try {
      for (const file of files) {
        const 不收 = 凭证不收说明(file.name, file.type || 按扩展认(file.name));
        const 超 = 超限说明(file.name, file.size);
        if (不收 || 超) { 败.push({ file, 原因: (不收 ?? 超) as string, 可重试: false }); continue; }
        try {
          const q = new URLSearchParams({ name: file.name, ...("paymentId" in 挂 ? { paymentId: 挂.paymentId } : { invoiceId: 挂.invoiceId }) });
          const res = await fetch(`/api/proof-attachments?${q}`, { method: "POST", headers: { "Content-Type": file.type || 按扩展认(file.name) }, body: file });
          const j = (await res.json().catch(() => ({}))) as { error?: string };
          if (!res.ok) 败.push({ file, 原因: j.error ?? "服务器没接住，请稍后再试", 可重试: true });
          else 成++;
        } catch {
          败.push({ file, 原因: "网络断了或服务器没响应", 可重试: true });
        }
      }
      set失败们(败);
      // 有传上的：展开列表、重取、刷新一次（全传完再去点「财务确认」，E-1298）
      if (成) {
        set开(true);
        // 已传上、只是重取列表断网：单独说清，不让人以为没传上而重传
        try { await 取(); router.refresh(); } catch { set错("已传上，列表没刷新，请稍后刷新页面"); }
      }
    } finally { 锁.current = false; set忙(false); }
  }
  const 自动过 = useRef(false);
  useEffect(() => {
    if (!自动传 || 自动过.current) return;
    自动过.current = true;
    void 传批([自动传], [], true);
    已取走?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [自动传]);
  const 能重试的 = 失败们.filter((f) => f.可重试);
  const 重试 = () => void 传批(能重试的.map((f) => f.file), 失败们.filter((f) => !f.可重试), 本批多张);
  const 问退回 = (f: 文) => 问后果({
    题: "退回这个凭证",
    补充: <b>{f.name}</b>,
    后果: [
      { 标: "会发生", 话: "凭证留在记录里并标「已退回」，不再算有效凭证；上传的人会收到通知，请他重传", 级: "警" },
    ],
    原因: { 选项: 退回原因选项, 叫: "退回原因" },
    是: "退回",
    做: async (原因) => {
      const r = await 退回凭证Action(f.id, 原因 ?? "");
      if (r.ok) { await 取(); router.refresh(); }
      return r;
    },
  });
  async function 删(f: 文) {
    if (锁.current) return;
    锁.current = true; set忙(true); set错("");
    try {
      const r = await 删凭证Action(f.id, projectId);
      if (!r.ok) { set错(r.error); return; }
      await 取();
      router.refresh();
    } finally { 锁.current = false; set忙(false); }
  }

  if (!能看 && !能传) return null;
  return (
    <div className="pf" data-testid="proof-files">
      <div className="pf-bar">
        {能看 && 个数 > 0 && <Button type="link" size="small" className="pf-btn" aria-expanded={开} data-testid="proof-view" onClick={() => void 看()}>{开 ? `收起${名}` : `看${名}（${个数}）`}</Button>}
        {能看 && 退回数 > 0 && <span className="pf-returned" data-testid="proof-returned-count">{退回数} 个被退回</span>}
        {能传 && <Button type="link" size="small" className="pf-btn" disabled={忙} loading={忙} data-testid="proof-upload" onClick={() => 选.current?.click()}>{`传${名}`}</Button>}
        {能传 && <input ref={选} type="file" hidden accept={凭证accept} data-testid="proof-file-input" multiple onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; if (fs.length) void 传批(fs); }} />}
      </div>
      {(错 || 失败们.length > 0) && (
        <div role="alert" className="pf-err" data-testid="proof-error">
          {错 && <span>{错}</span>}
          {失败们.length === 1 && !本批多张 && <span>{传凭证失败话(失败们[0].原因)}</span>}
          {(失败们.length > 1 || (失败们.length === 1 && 本批多张)) && (
            <>
              <span>有 {失败们.length} 张没传上：</span>
              <ul className="pf-fails" data-testid="proof-fails">
                {失败们.map((f, i) => <li key={`${f.file.name}-${i}`} data-testid="proof-fail-item">{f.原因.includes(f.file.name) ? f.原因 : `${f.file.name}：${f.原因}`}</li>)}
              </ul>
            </>
          )}
          {能重试的.length > 0 && <Button type="link" size="small" className="pf-btn" disabled={忙} data-testid="proof-retry" onClick={重试}>{失败们.length > 1 ? `重试（${能重试的.length} 张）` : "重试"}</Button>}
        </div>
      )}
      {开 && 列 && (
        <ul className="pf-list" data-testid="proof-list">
          {列.length === 0 && <li className="pf-empty">还没有{名}</li>}
          {列.map((f) => (
            <li key={f.id} className="pf-item" data-testid="proof-item">
              <a className="pf-name" href={`/api/attachments/${f.id}`} target="_blank" rel="noopener noreferrer" aria-label={`看${名}：${f.name}`}>{f.name}</a>
              {f.已退回 && <Tooltip title={f.退回原因 || undefined}><span className="pf-returned" data-testid="proof-returned">已退回{f.退回原因 ? `：${f.退回原因}` : ""}</span></Tooltip>}
              {能退回 && !f.已退回 && <Button type="link" size="small" danger className="pf-btn" disabled={忙} data-testid="proof-return" onClick={() => void 问退回(f)}>退回</Button>}
              {f.删得了 && <Button type="link" size="small" danger className="pf-btn" disabled={忙} data-testid="proof-del" onClick={() => void 删(f)}>删</Button>}
            </li>
          ))}
        </ul>
      )}
      {后果框}
    </div>
  );
}
