// 录音面板（HoldToTalkPanel.tsx）里不依赖组件状态的小工具，拆出来是为了那个文件不超行数基线。
export type 录法式 = "按住" | "点按";
const 式键 = "crec-rec-mode";
export function 读式(): 录法式 {
  try {
    return localStorage.getItem(式键) === "点按" ? "点按" : "按住";
  } catch {
    return "按住";
  }
}
export function 记式(x: 录法式) {
  try {
    localStorage.setItem(式键, x);
  } catch {
    /* 记不住就下次再选 */
  }
}

export const 读秒 = (毫秒: number) => {
  const 秒 = Math.max(0, Math.floor(毫秒 / 1000));
  return 秒 >= 3600 ? `${Math.floor(秒 / 3600)}:${String(Math.floor((秒 % 3600) / 60)).padStart(2, "0")}:${String(秒 % 60).padStart(2, "0")}` : `${Math.floor(秒 / 60)}:${String(秒 % 60).padStart(2, "0")}`;
};
export async function 调(url: string, 体?: unknown, 超时?: number): Promise<{ ok: boolean; 状态: number; 体: Record<string, unknown> }> {
  const 停 = 超时 ? new AbortController() : null;
  const 计时 = 停 ? setTimeout(() => 停.abort(), 超时) : undefined;
  try {
    const r = await fetch(url, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(体 ?? {}), ...(停 ? { signal: 停.signal } : {}) });
    return { ok: r.ok, 状态: r.status, 体: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } finally {
    clearTimeout(计时);
  }
}
