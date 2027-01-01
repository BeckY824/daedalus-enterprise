"use client";

/**
 * 记回款时传到账截图（T-1182）。选完图表单一格都不变；图下面列「图上看到的」金额、日期和原文，点「用这个」才填那一格。
 * 点填过的格记着点之前的值：移除、换图、记成功时退回；人后来敲过的留着（敲过金额，移除、换图时币种跟着那个数留下，记成功后仍退回）。
 * 选了图不落库；点「记一笔」成功后才把原图传成这笔的凭证。识别结果不记、不比对。
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "antd";
import { 金额, 是币种 } from "@/lib/currency";
import type { 收款认到 } from "@/packs/finance/lib/local-ocr/receipt";

type 参 = { projectId: string; 开: boolean; 数: number | null; set数: (v: number | null) => void; 币: string; set币: (v: string) => void; 日: string | null; set日: (v: string | null) => void };
type 值型 = { 数: number | null; 币: string; 日: string | null };
type 格名 = keyof 值型;
type 带来 = { [K in 格名]?: { 前: 值型[K]; 后: 值型[K] } };

export function useReceiptShot(p: 参) {
  const 现 = useRef(p);
  useEffect(() => { 现.current = p; });
  const 带 = useRef<带来>({});
  /** 跟着留下的金额走的币种、日期：移除、换图不动它，这里只记一开始的默认值，记成功才退回 */
  const 底 = useRef<{ 币?: { 前: string }; 日?: { 前: string | null } }>({});
  const 序 = useRef(0);
  const 框 = useRef<HTMLInputElement>(null);
  const [可用, set可用] = useState(false);
  const [图, set图] = useState<File | null>(null);
  const [认到, set认到] = useState<收款认到 | null>(null);
  const [话, set话] = useState("");
  const [忙, set忙] = useState(false);
  const [没传上, set没传上] = useState("");

  // 开关关着接口 404，就没有入口
  useEffect(() => {
    if (!p.开) return;
    let 还在 = true;
    void fetch(`/api/receipt-ocr?projectId=${encodeURIComponent(p.projectId)}`)
      .then((r) => { if (还在) set可用(r.ok); })
      .catch(() => undefined);
    return () => { 还在 = false; };
  }, [p.开, p.projectId]);

  function 清() {
    序.current++;
    set图(null); set认到(null); set话(""); set忙(false);
  }

  function 写<K extends 格名>(k: K, v: 值型[K]) {
    if (k === "数") 现.current.set数(v as number | null);
    else if (k === "币") 现.current.set币(v as string);
    else 现.current.set日(v as string | null);
    现.current = { ...现.current, [k]: v };
  }
  /** 填一格并记下点之前的值（连着点只记最早那个） */
  function 填<K extends 格名>(k: K, v: 值型[K]) {
    const r = 带.current[k];
    带.current[k] = { 前: r ? r.前 : 现.current[k], 后: v } as 带来[K];
    写(k, v);
  }
  function 退<K extends 格名>(k: K) {
    const r = 带.current[k];
    if (r && 现.current[k] === r.后) 写(k, r.前 as 值型[K]);
    delete 带.current[k];
  }
  /** 当成人敲的留下，只记第一次的默认值 */
  function 留(k: "币" | "日") {
    const r = 带.current[k];
    if (r) 底.current = { [k]: { 前: r.前 }, ...底.current };
    delete 带.current[k];
  }
  /** 金额没了或记成了：又能退，退到默认值 */
  function 放(k: "币" | "日") {
    const d = 底.current[k];
    if (d) 带.current = { ...带.current, [k]: { 前: d.前, 后: 现.current[k] } };
    delete 底.current[k];
  }
  const 退回 = () => { 退("数"); 退("币"); 退("日"); };

  async function 选(file: File) {
    const 号 = ++序.current;
    退回();
    set图(file); set认到(null); set话(""); set没传上(""); set忙(true);
    let j: { 认到?: 收款认到 | null; 提示?: string; error?: string };
    try {
      const res = await fetch(`/api/receipt-ocr?projectId=${encodeURIComponent(现.current.projectId)}`, { method: "POST", body: file });
      j = (await res.json()) as typeof j;
      if (!res.ok) j = { 提示: `没认出，请手填${j.error ? `（${j.error}）` : ""}` };
    } catch {
      j = { 提示: "没认出，请手填" };
    }
    if (号 !== 序.current) return;
    set认到(j.认到 ?? null); set话(j.提示 ?? ""); set忙(false);
  }

  /** 记成功后调：金额框由调用方清，币种、日期退回点之前的值；原图传成这一笔的凭证。存的那会儿人又改了金额（和交的不一样）：币种、日期跟着那个数留下（T-1897） */
  async function 传(paymentId: string, 交的数: number | null) {
    const file = 图, 留着 = 现.current.数 !== null && 现.current.数 !== 交的数;
    清();
    delete 带.current.数;
    for (const k of ["币", "日"] as const) {
      if (留着) 留(k); // 再传图、移除都不退，下一笔记成才退
      else { 放(k); 退(k); }
    }
    if (!file) return;
    let 错 = "";
    try {
      const q = new URLSearchParams({ name: file.name, paymentId });
      const res = await fetch(`/api/proof-attachments?${q}`, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      if (!res.ok) 错 = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "服务器没接住";
    } catch {
      错 = "网络断了或服务器没响应";
    }
    if (错) set没传上(`回款记下了，截图没传上（${错}），请在这一笔下面「传凭证」再传`);
  }

  const 认得 = (c: string | null) => (c && 是币种(c) ? c : null);
  /** 币种没紧挨着金额写明：只填数字，币种清成「请选」，不带着默认币记下去 */
  const 用金额 = (v: number, c: string | null) => { 填("数", v); 填("币", 认得(c) ?? ""); };
  const 行样: React.CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 8, overflowWrap: "anywhere" };

  return {
    /** 人自己改了这一格：这格算人敲的；改了金额，点填的币种跟着这个数 */
    碰: (k: 格名, 有 = true) => {
      delete 带.current[k];
      if (k !== "数") delete 底.current[k];
      else if (有) 留("币");
      else { 放("币"); 放("日"); }
    },
    /** 草稿带回：框里换了一套值，点填记录作废 */
    丢: () => { 带.current = {}; 底.current = {}; },
    传,
    框: !p.开 || !可用 ? null : (
      <div data-testid="receipt-shot">
        <div style={行样}>
          <input ref={框} type="file" hidden data-testid="receipt-file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void 选(f); }} />
          <Button onClick={() => 框.current?.click()} loading={忙}>传到账截图</Button>
          {图 ? <><span className="muted">{图.name}</span><Button type="link" size="small" onClick={() => { 退回(); 清(); }}>移除</Button></> : <span className="muted">认出金额和日期，点了才填</span>}
        </div>
        {话 && <div role="status" className="pay-short-hint">{话}</div>}
        {认到?.可疑 && <div role="status" className="pay-short-hint">看着不像已到账，请核对</div>}
        {认到 && (认到.金额们.length > 0 || 认到.日期们.length > 0) && (
          <div data-testid="receipt-found">
            <div className="muted receipt-found-h">图上看到的</div>
            {认到.金额们.map((x, i) => (
              <div key={`钱${i}`} style={行样} data-testid="receipt-amount">
                {x.值 !== null && <b className="num">{认得(x.币) ? 金额(x.值, 认得(x.币)!) : x.值.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</b>}
                <span className="muted">{x.原文}</span>
                {x.值 !== null && <Button size="small" onClick={() => 用金额(x.值!, x.币)}>用这个</Button>}
              </div>
            ))}
            {认到.日期们.map((x, i) => (
              <div key={`日${i}`} style={行样} data-testid="receipt-date">
                <b className="num">{x.值}</b>
                <span className="muted">{x.原文}</span>
                <Button size="small" onClick={() => 填("日", x.值)}>用这个</Button>
              </div>
            ))}
          </div>
        )}
        {没传上 && <div role="alert" className="pay-short-hint">{没传上}</div>}
      </div>
    ),
  };
}
