"use client";
/**
 * 沟通附件区里那一行「有 1 条没挂上的录音 · 挂到这条」（T-1427）。一页上多条沟通合成一次请求；
 * 挂上一条，别的沟通上那一行跟着没。切回这个页面时再查一次（录音可能刚识别好）。
 */
import { useEffect, useState } from "react";
import { Button } from "antd";
import { fmtDateTime } from "@/lib/utils";
import type { 可挂录音 } from "@/lib/enterprise/follow-rec-attach";

const 接口 = "/api/coach-rec/follow/attach";
type 听 = (们: 可挂录音[]) => void;
const 在场 = new Map<string, 听>();
const 已挂 = new Set<string>();
let 排着 = false;

function 查() {
  if (排着) return;
  排着 = true;
  setTimeout(async () => {
    排着 = false;
    const ids = [...在场.keys()];
    if (!ids.length) return;
    try {
      const r = await fetch(`${接口}?${new URLSearchParams({ ids: ids.join(",") })}`, { cache: "no-store" });
      if (!r.ok) return;
      const { 们 } = (await r.json()) as { 们?: Record<string, 可挂录音[]> };
      for (const id of ids) 在场.get(id)?.((们?.[id] ?? []).filter((x) => !已挂.has(x.id)));
    } catch { /* 查不到就不摆 */ }
  }, 0);
}
const 刷掉 = () => { for (const 听 of 在场.values()) 听([]); 查(); };
const 长 = (毫秒: number) => { const 秒 = Math.max(1, Math.round(毫秒 / 1000)); return 秒 < 60 ? `${秒} 秒` : `${Math.floor(秒 / 60)} 分${秒 % 60 ? ` ${秒 % 60} 秒` : ""}`; };

export default function AttachPending({ followUpId, on挂上 }: { followUpId: string; on挂上?: () => void }) {
  const [们, set们] = useState<可挂录音[]>([]);
  const [忙, set忙] = useState<string | null>(null);
  const [错, set错] = useState<string | null>(null);
  useEffect(() => {
    在场.set(followUpId, set们);
    查();
    // 监听全页共用一份：第一行进来挂上，最后一行走了才摘
    if (在场.size === 1) window.addEventListener("focus", 查);
    return () => { 在场.delete(followUpId); if (!在场.size) window.removeEventListener("focus", 查); };
  }, [followUpId]);

  async function 挂(录音id: string) {
    set忙(录音id); set错(null);
    try {
      const r = await fetch(接口, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ followUpId, 录音id }) });
      if (!r.ok) {
        set错(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "没挂上，请重试");
        刷掉();
        return;
      }
      已挂.add(录音id);
      刷掉();
      on挂上?.();
    } catch {
      set错("网络断了，请重试");
    } finally {
      set忙(null);
    }
  }

  return (
    <>
      {们.map((x) => (
        <div key={x.id} className="follow-att-file" data-testid="follow-rec-attach">
          <span className="muted follow-att-tip">有 1 条没挂上的录音（{fmtDateTime(x.录于)} 录{x.时长毫秒 ? `、${长(x.时长毫秒)}` : ""}）</span>
          <Button size="small" type="link" loading={忙 === x.id} disabled={!!忙} onClick={() => void 挂(x.id)}>挂到这条</Button>
        </div>
      ))}
      {错 && <div className="att-note att-note-err" role="alert">{错}</div>}
    </>
  );
}
