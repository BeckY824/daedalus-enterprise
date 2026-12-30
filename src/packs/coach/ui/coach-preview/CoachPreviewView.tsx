"use client";

import BackToList from "@/components/BackToList";
import { useState } from "react";
import { PageHead } from "@/components/ui";
import { 复制文字, 复制失败文案 } from "@/lib/clipboard";
import {
  教练块们, 示例下属们, 示例录音们, 示例话术们, 示例场景们, 能力维度们, 能力权重,
  type 教练块键,
} from "@/packs/coach/lib/coach-preview";

/**
 * 组织内教练预览（6.3）。四块各一页签；所有状态只在本页内存里，刷新即回原样；「我的选择」只复制成文字，不存。
 * 示例数据（五项能力名称已定、权重占位）：不连真数据，Even 看过再定做哪块
 */
type 选择 = "做" | "先不做" | "改";
const 分档 = (n: number) => (n >= 80 ? "hi" : n >= 65 ? "mid" : "lo");

function BenchTab() {
  const [开, set开] = useState<string | null>(示例下属们[0].名);
  return (
    <div className="cp-bench">
      <ul className="cp-list" aria-label="我带的人">
        {示例下属们.map((u) => (
          <li key={u.名}>
            <button type="button" className={`cp-row${开 === u.名 ? " on" : ""}`} onClick={() => set开(u.名)}>
              <span className="cp-ell cp-name">{u.名}</span>
              <span className="cp-meta">在推 {u.在推项目}</span>
              {u.本周教练 > 0 ? <span className="cp-chip">本周待教练 {u.本周教练}</span> : <span className="cp-meta">本周无</span>}
            </button>
          </li>
        ))}
      </ul>
      {示例下属们.filter((u) => u.名 === 开).map((u) => (
        <section key={u.名} className="cp-card cp-in wmod-in" aria-label="下属详情">
          <h3 className="cp-h">{u.名}</h3>
          <p className="cp-line"><span className="cp-meta">当前卡点</span><span className="cp-ell">{u.卡点}</span></p>
          <p className="cp-line"><span className="cp-meta">在推项目</span><span>{u.在推项目}</span></p>
          <div className="cp-actions">
            <button type="button" className="cp-btn">看最近三通录音</button>
            <button type="button" className="cp-btn primary">发起教练主题</button>
          </div>
        </section>
      ))}
    </div>
  );
}

function RecTab() {
  const [精, set精] = useState<Set<string>>(() => new Set(示例录音们.filter((r) => r.初始加精).map((r) => r.id)));
  const 点 = (id: string) => set精((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div>
      <p className="cp-meta">已加精 {精.size} 条，会出现在话术库里</p>
      <ul className="cp-list">
        {示例录音们.map((r) => (
          <li key={r.id} className="cp-rec wmod-in">
            <div className="cp-rec-main">
              <span className="cp-ell cp-name">{r.标题}</span>
              <span className="cp-meta cp-ell">{r.谁} · {r.时长} · {r.要点}</span>
            </div>
            <button type="button" className={`cp-btn${精.has(r.id) ? " on" : ""}`} aria-pressed={精.has(r.id)} onClick={() => 点(r.id)}>
              {精.has(r.id) ? "已加精" : "加精"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LibTab() {
  const [词, set词] = useState("");
  const [场景, set场景] = useState<string>("全部");
  const 行们 = 示例话术们.filter((s) => (场景 === "全部" || s.场景 === 场景) && (!词.trim() || (s.标题 + s.内容).includes(词.trim())));
  return (
    <div>
      <input className="cp-input" placeholder="搜话术（新人用）" aria-label="搜话术" value={词} onChange={(e) => set词(e.target.value)} />
      <div className="cp-chips" role="group" aria-label="场景">
        {["全部", ...示例场景们].map((c) => (
          <button key={c} type="button" className={`cp-chip btn${场景 === c ? " on" : ""}`} aria-pressed={场景 === c} onClick={() => set场景(c)}>{c}</button>
        ))}
      </div>
      {行们.length === 0 ? <p className="cp-empty">没有匹配的话术</p> : (
        <ul className="cp-list">
          {行们.map((s) => (
            <li key={s.id} className="cp-card cp-in wmod-in">
              <h3 className="cp-h cp-ell">{s.标题}</h3>
              <p className="cp-body">{s.内容}</p>
              <p className="cp-meta">{s.场景} · 来源：{s.来源}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MatrixTab() {
  return (
    <div>
      <p className="cp-meta">五项能力的名称已定；权重先各 {能力权重}% 占位，后台可配（示例分数，不连真数据）</p>
      <div className="cp-scroll">
        <table className="cp-matrix">
          <thead>
            <tr><th scope="col">成员</th>{能力维度们.map((d) => <th key={d} scope="col">{d}</th>)}<th scope="col">合计</th></tr>
          </thead>
          <tbody>
            {示例下属们.map((u) => (
              <tr key={u.名}>
                <th scope="row" className="cp-ell">{u.名}</th>
                {u.分.map((n, i) => <td key={i}><span className={`cp-score ${分档(n)}`}>{n}</span></td>)}
                <td><span className="cp-score total">{Math.round(u.分.reduce((a, b) => a + b, 0) / u.分.length)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CoachPreviewView() {
  const [块, set块] = useState<教练块键>("bench");
  const [选, set选] = useState<Partial<Record<教练块键, 选择>>>({});
  const [复制, set复制] = useState<string | null>(null);
  const 文字 = 教练块们.map((b) => `${b.名}：${选[b.键] ?? "没选"}`).join("；");
  return (
    <div className="cp-page wmod-page wmod-stack">
      <PageHead 返回={<BackToList 不看最近 />} title="组织内教练（预览）" subtitle="只有样子：示例数据，不连真数据，不影响现网" />
      <div className="cp-tabs" role="tablist">
        {教练块们.map((b) => (
          <button key={b.键} type="button" role="tab" aria-selected={块 === b.键} className={`cp-tab${块 === b.键 ? " on" : ""}`} onClick={() => set块(b.键)}>{b.名}</button>
        ))}
      </div>
      <div className="cp-panel wmod wmod-pad" role="tabpanel">
        <p className="cp-meta">{教练块们.find((b) => b.键 === 块)?.说明}</p>
        {块 === "bench" ? <BenchTab /> : 块 === "rec" ? <RecTab /> : 块 === "lib" ? <LibTab /> : <MatrixTab />}
      </div>
      <section className="cp-card cp-pick wmod wmod-pad" aria-label="我的选择">
        <h3 className="cp-h">这块要不要做</h3>
        {教练块们.map((b) => (
          <div key={b.键} className="cp-line">
            <span className="cp-name">{b.名}</span>
            <span role="radiogroup" aria-label={b.名} className="cp-chips">
              {(["做", "先不做", "改"] as 选择[]).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={选[b.键] === v} className={`cp-chip btn${选[b.键] === v ? " on" : ""}`} onClick={() => set选((s) => ({ ...s, [b.键]: v }))}>{v}</button>
              ))}
            </span>
          </div>
        ))}
        <div className="cp-actions">
          <button type="button" className="cp-btn primary" onClick={() => { void 复制文字(文字).then((ok) => set复制(ok ? 文字 : 复制失败文案)); }}>复制我的选择</button>
          {复制 ? <span className="cp-meta" role="status">{复制}</span> : null}
        </div>
      </section>
    </div>
  );
}
