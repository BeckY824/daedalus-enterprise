"use client";

/**
 * 项目附件区的「上传附件」（T-0498）：一次选一个或多个文件 → 出清单，每个文件一行选类型（另有「全部设为」，没选类型不能传）。
 * 类型：合同、方案、验收、其它存成项目附件各格（走现有 /api/attachments，大小、格式、粘贴 / 拖放不变）；
 * 「财务管理」开着且对应开关开着、而且我有那边的权限时才多出「回款凭证」「发票」：回款凭证选一笔回款后走现有 /api/proof-attachments，
 * 发票排进发票卡的「新增发票」（识别、金额、确认照旧）。两项都不另造存法，没权限的人选项里没有。
 * 一个文件失败其余照传，失败的行写原因、一点就重试；传的时候整块锁住，重复点不会传两份。纯规则在 lib/project/attach-kind-rules.ts。
 */
import { useRef, useState } from "react";
import { Button, Select, Tooltip } from "antd";
import { InfoCircleOutlined, UploadOutlined } from "@/components/icons";
import { useViewAs } from "@/components/ViewAsContext";
import { 读大小, 超限说明 } from "@/lib/attachment-rules";
import { 传附件, 预备附件, type 备好的 } from "@/lib/attachment-upload";
import { 凭证不收说明, 按扩展认 } from "@/lib/project/proof-card";
import { 类型转分类, 是基础类型, 要选回款, type 附件类型 } from "@/lib/project/attach-kind-rules";
import { 在别处话, 查不了话, 重试前查, type 对比项, type 试过 } from "@/lib/project/attach-retry";
import { 排进发票录入 } from "./invoice-handoff";
import { 列凭证Action } from "./proof-actions";
import { 不算提交 } from "@/lib/stale-submit";
import { useHeldFiles } from "@/components/FormDraft";

export type 回款选项 = { id: string; 字: string };
type 行 = { key: number; file: File; 类型: 附件类型 | null; 回款: string | null; 态: "待" | "传中" | "错"; 错?: string };

/** 回款凭证列表（server action）转成比对用的一项；读不了回 null（不当成「没有」） */
async function 读凭证(paymentId: string): Promise<对比项[] | null> {
  try {
    const x = await 不算提交(列凭证Action, { paymentId });
    return x.ok ? x.附件们.map((a) => ({ name: a.name, size: a.size, sha256: a.sha256 ?? null, 已退回: a.已退回 })) : null;
  } catch { return null; }
}

/** 一个文件传一次：成了回 null，没成回原因（调用方一行一个原因） */
async function 传一行(projectId: string, r: 行, 推到: string[], 备们: Map<number, 备好的>, 试过们: 试过[]): Promise<string | null> {
  const t = r.类型 as 附件类型;
  const 本次: 试过 = { 类型: t, 回款: 要选回款(t) ? r.回款 : null };
  let 好: 备好的 | undefined;
  if (是基础类型(t)) {
    // 图片会被重画（名 / 大小都变），查重和上传都用同一份准备好的；重试时复用上次那份
    好 = 备们.get(r.key);
    if (!好) { try { 好 = await 预备附件(r.file); 备们.set(r.key, 好); } catch { /* 准备不了就让上传自己报错 */ } }
  }
  // 重试前先查：这一行传过的每个地方（含现在选的）有没有已经存上的；查不了就不盲目再传（第一次上传不用查）
  if (r.态 === "错" && t !== "发票") {
    const 查 = await 重试前查({ projectId, 名: 好?.名 ?? r.file.name, 体: 好?.体 ?? r.file, 本次, 试过们, 列凭证: 读凭证 });
    if (查.结果 === "已在当前") return null;
    if (查.结果 === "在别处") return 在别处话(查.类型);
    if (查.结果 === "查不了") return 查不了话;
  }
  if (t !== "发票" && !试过们.some((y) => y.类型 === 本次.类型 && y.回款 === 本次.回款)) 试过们.push(本次);
  if (是基础类型(t)) {
    const x = await 传附件({ projectId }, r.file, 类型转分类(t), null, 好).catch(() => ({ ok: false as const, error: "没传上，请检查网络后再试" }));
    if (!x.ok) return x.error;
    if (x.自动推到?.length) 推到.push(...x.自动推到);
    return null;
  }
  const 不收 = 凭证不收说明(r.file.name, r.file.type || 按扩展认(r.file.name)) ?? 超限说明(r.file.name, r.file.size);
  if (不收) return 不收;
  if (t === "发票") return null;
  try {
    const q = new URLSearchParams({ name: r.file.name, paymentId: r.回款 ?? "" });
    const res = await fetch(`/api/proof-attachments?${q}`, { method: "POST", headers: { "Content-Type": r.file.type || 按扩展认(r.file.name) }, body: r.file });
    if (res.ok) return null;
    return ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "服务器没接住，请稍后再试";
  } catch { return "网络断了或服务器没响应"; }
}

export function ProjectAttachUpload({ projectId, 类型们, 回款们, 完成, 说明 }: { 说明: string; projectId: string; 类型们: 附件类型[]; 回款们: 回款选项[]; 完成: (推到: string[]) => void }) {
  const 视图中 = useViewAs();
  const 选 = useRef<HTMLInputElement>(null);
  const 锁 = useRef(false);
  const 号 = useRef(0);
  const 备们 = useRef(new Map<number, 备好的>());
  const 试过们 = useRef(new Map<number, 试过[]>());
  const [行们, set行们] = useState<行[]>([]);
  useHeldFiles(行们.length);
  const [忙, set忙] = useState(false);
  const [话, set话] = useState<string | null>(null);
  if (视图中) return null;

  const 类型选项 = 类型们.map((t) => ({ value: t, label: t }));
  const 缺 = (r: 行) => !r.类型 || (要选回款(r.类型) && !r.回款);
  const 改行 = (key: number, 改: Partial<行>) => set行们((l) => l.map((r) => (r.key === key ? { ...r, ...改 } : r)));
  const 全部设为 = (t: 附件类型) => set行们((l) => l.map((r) => ({ ...r, 类型: t, 回款: 要选回款(t) ? (r.回款 ?? (回款们.length === 1 ? 回款们[0].id : null)) : null })));

  async function 提交(只这行?: number) {
    if (锁.current) return;
    const 要传 = 行们.filter((r) => (只这行 === undefined || r.key === 只这行) && !缺(r));
    if (!要传.length || (只这行 === undefined && 行们.some(缺))) return;
    锁.current = true; set忙(true); set话(null);
    const 成了 = new Set<number>();
    const 推到: string[] = [];
    const 发票们: File[] = [];
    try {
      for (const r of 要传) {
        改行(r.key, { 态: "传中", 错: undefined });
        const 这行试过 = 试过们.current.get(r.key) ?? [];
        试过们.current.set(r.key, 这行试过);
        const 错 = await 传一行(projectId, r, 推到, 备们.current, 这行试过);
        if (错) { 改行(r.key, { 态: "错", 错 }); continue; }
        成了.add(r.key);
        if (r.类型 === "发票") 发票们.push(r.file);
      }
      if (发票们.length) 排进发票录入(projectId, 发票们);
      成了.forEach((k) => { 备们.current.delete(k); 试过们.current.delete(k); });
      set行们((l) => l.filter((r) => !成了.has(r.key)));
      if (成了.size) {
        set话(`已处理 ${成了.size} 个${发票们.length ? `，其中 ${发票们.length} 张发票已带到「发票」卡的新增发票，核对后点保存` : ""}${推到.length ? `；必填齐了，自动推进到 ${推到.join(" → ")}` : ""}`);
        完成(推到);
      }
    } finally { 锁.current = false; set忙(false); }
  }

  const 失败数 = 行们.filter((r) => r.态 === "错").length;
  return (
    <div className="akind" data-testid="attach-kind">
      <div className="akind-bar">
        <Button className="akind-pick" icon={<UploadOutlined />} disabled={忙} data-testid="attach-kind-pick" onClick={() => 选.current?.click()}>上传附件</Button>
        <input ref={选} type="file" multiple hidden data-testid="attach-kind-input"
          onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; set话(null); set行们((l) => [...l, ...fs.map((file) => ({ key: ++号.current, file, 类型: null, 回款: null, 态: "待" as const }))]); }} />
        <Tooltip title={说明} trigger={["hover", "focus"]}><Button type="text" className="att-h-i" icon={<InfoCircleOutlined />} aria-label={说明} data-testid="att-card-hint" /></Tooltip>
      </div>
      {话 && <div role="status" className="akind-said" data-testid="attach-kind-said">{话}</div>}
      {行们.length > 0 && (
        <div className="akind-list" data-testid="attach-kind-list">
          <div className="akind-all">
            <span className="muted">全部设为</span>
            <Select className="akind-sel" size="large" aria-label="全部设为" placeholder="选类型" disabled={忙} options={类型选项} value={null} onChange={(v: 附件类型) => 全部设为(v)} data-testid="attach-kind-all" />
          </div>
          {行们.map((r) => (
            <div key={r.key} className="akind-row" data-testid="attach-kind-row" data-state={r.态}>
              <span className="akind-name">{r.file.name}<span className="muted"> · {读大小(r.file.size)}</span></span>
              <Select className="akind-sel" size="large" aria-label={`${r.file.name} 的类型`} placeholder="选类型" disabled={忙} options={类型选项} value={r.类型}
                onChange={(v: 附件类型) => 改行(r.key, { 类型: v, 回款: 要选回款(v) ? (r.回款 ?? (回款们.length === 1 ? 回款们[0].id : null)) : null })} data-testid="attach-kind-type" />
              {要选回款(r.类型) && (
                <Select className="akind-sel" size="large" aria-label={`${r.file.name} 归到哪笔回款`} placeholder={回款们.length ? "选回款" : "还没有可传凭证的回款"} disabled={忙 || !回款们.length}
                  options={回款们.map((p) => ({ value: p.id, label: p.字 }))} value={r.回款} onChange={(v: string) => 改行(r.key, { 回款: v })} data-testid="attach-kind-pay" />
              )}
              {r.态 === "传中" && <span className="muted" role="status">正在传</span>}
              {r.态 === "错" && <span role="alert" className="akind-err" data-testid="attach-kind-err">{r.错}</span>}
              {r.态 === "错" && <Button className="akind-btn" disabled={忙} data-testid="attach-kind-retry" onClick={() => void 提交(r.key)}>重试</Button>}
              {r.态 !== "传中" && <Button className="akind-btn" type="text" disabled={忙} aria-label={`去掉 ${r.file.name}`} onClick={() => set行们((l) => l.filter((x) => x.key !== r.key))}>去掉</Button>}
            </div>
          ))}
          <div className="akind-acts">
            <Button className="akind-btn" disabled={忙} onClick={() => set行们([])}>清空</Button>
            <Button className="akind-btn" type="primary" disabled={忙 || 行们.some(缺)} loading={忙} data-testid="attach-kind-submit" onClick={() => void 提交()}>{失败数 ? `上传（${行们.length}，含失败 ${失败数}）` : `上传（${行们.length}）`}</Button>
            {行们.some(缺) && <span className="muted" role="status" data-testid="attach-kind-need">每个文件都要选好类型{行们.some((r) => 要选回款(r.类型) && !r.回款) ? "，回款凭证还要选是哪一笔回款" : ""}才能传</span>}
          </div>
        </div>
      )}
    </div>
  );
}
