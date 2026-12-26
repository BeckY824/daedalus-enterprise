"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button, Spin } from "antd";
import { DeleteOutlined, PaperClipOutlined } from "@/components/icons";
import { 规整文件名, 超限说明 } from "@/lib/attachment-rules";
import { 凭证提示话 } from "@/lib/enterprise/invalid-attach-texts";

export type 已传凭证 = { id: string; attachmentId: string; name: string };

/** 没提交就丢掉的凭证（关弹框、换了原因）：服务端只删没挂上的，已挂上的删不掉也无妨；不等结果、不报错 */
export function 丢弃凭证(v: 已传凭证 | null | undefined): void {
  if (!v) return;
  void fetch(`/api/attachments/${v.attachmentId}`, { method: "DELETE" }).catch(() => {});
}

/** 开它的那个框是第几次：开合一变、或整个卸掉就加一。传给下面的控件，传完时对不上 = 那次框已经关了 */
export function useBoxGen(开: boolean): RefObject<number> {
  const 代 = useRef(0);
  useLayoutEffect(() => () => { 代.current++; }, [开]);
  return 代;
}

/**
 * 「上传客户终止凭证」控件（E-637 阶段 2）：后果框里选了「销售自述客户终止、无沟通佐证」时出现在原因框下。
 * 查询 = 「customerId=…」或「projectId=…」，POST /api/invalid-proof?{查询}&name=；传完显示文件名、可删（DELETE /api/attachments/{attachmentId}，
 * 只有没提交的才删得掉）；凭证 id 交给外面，提交标无效时带上。一次只留一份，换一份要先删
 */
export default function InvalidProofUpload({ 查询, 框代, 值, on改, disabled = false }: { 查询: string; 框代: RefObject<number>; 值: 已传凭证 | null; on改: (v: 已传凭证 | null) => void; disabled?: boolean }) {
  const [传着, set传着] = useState(false);
  const [错, set错] = useState("");
  // 原生选文件：antd Upload 会把 rc-upload 一整串带进所有页面共用的首屏包（后果框全站共用，速度闸门首页首屏 JS +17KB）
  const 选文件 = useRef<HTMLInputElement>(null);

  async function 传(f: File) {
    const 名 = 规整文件名(f.name);
    const 超 = 超限说明(名, f.size);
    if (超) return void set错(超);
    set传着(true);
    set错("");
    const 代 = 框代.current;
    try {
      const r = await fetch(`/api/invalid-proof?${查询}&name=${encodeURIComponent(名)}`, { method: "POST", body: f, headers: { "Content-Type": f.type || "application/octet-stream" } });
      const j = (await r.json().catch(() => ({}))) as { error?: string; 凭证?: { id: string; name: string; attachmentId: string } };
      // 中途关了框：结果丢掉（传上去的那份删掉），不落进下一次，也不报错
      if (代 !== 框代.current) return void (j.凭证 && 丢弃凭证(j.凭证));
      if (!r.ok || !j.凭证) return void set错(j.error ?? `「${名}」没传上去（${r.status}）`);
      on改({ id: j.凭证.id, attachmentId: j.凭证.attachmentId, name: j.凭证.name });
    } catch {
      if (代 === 框代.current) set错(`「${名}」没传上去，请检查网络后再试`);
    } finally {
      set传着(false);
    }
  }

  async function 删() {
    if (!值) return;
    set传着(true);
    set错("");
    const 代 = 框代.current;
    try {
      const r = await fetch(`/api/attachments/${值.attachmentId}`, { method: "DELETE" });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (代 !== 框代.current) return;
      if (r.ok) on改(null);
      else set错(j.error ?? "没删掉");
    } catch {
      if (代 === 框代.current) set错("没删掉，请检查网络后再试");
    } finally {
      set传着(false);
    }
  }

  return (
    <div className="csq-proof" data-testid="invalid-proof">
      <div className="csq-why-h">客户终止凭证</div>
      {值 ? (
        <div className="csq-proof-file">
          <PaperClipOutlined />
          <span className="csq-proof-name" title={值.name}>{值.name}</span>
          <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`删掉 ${值.name}`} disabled={disabled || 传着} onClick={() => void 删()} />
        </div>
      ) : (
        <div className="csq-proof-add">
          <input ref={选文件} type="file" accept="image/*,.pdf,application/pdf" hidden disabled={disabled || 传着} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void 传(f); }} />
          <Button size="small" icon={<PaperClipOutlined />} disabled={disabled || 传着} onClick={() => 选文件.current?.click()}>上传客户终止凭证</Button>
          {传着 && <span className="muted"><Spin size="small" /> 正在传…</span>}
        </div>
      )}
      <div className="csq-more">{凭证提示话}</div>
      {错 && <div className="csq-err" role="alert">{错}</div>}
    </div>
  );
}
