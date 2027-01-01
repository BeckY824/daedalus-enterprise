"use client";

/** 设置 → AI 接入「余额低于多少时提醒」（企业版，T-0925，空 = 关）。打开时自己取一遍；看不了的人取到 null，整块不出现；没读到写一句 */
import { CardSave, DirtyMark } from "@/components/settings/SaveBar";
import { useEffect, useState } from "react";
import { Flex, Input } from "antd";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 没改话 } from "@/lib/disabled-why";
import type { 余额提醒现状 } from "@/lib/enterprise/ai-balance-low";
import { 读余额提醒Action, 设余额提醒Action } from "./ai-balance-low-actions";

const 要大于零 = "请填大于 0 的数，不提醒就清空";
/** 填的字 → 提醒线；不自动改数，填错了就说 */
function 认填的(字: string): { 线: number | null } | { 错: string } {
  const t = 字.trim();
  if (!t) return { 线: null };
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  if (!(n > 0)) return { 错: 要大于零 };
  return Number.isSafeInteger(n) ? { 线: n } : { 错: n > Number.MAX_SAFE_INTEGER ? "这个数太大了，填小一点" : "请填整数，不提醒就清空" };
}

export default function AiBalanceLowCard() {
  const [现, set现] = useState<余额提醒现状 | null>(null);
  const [没读到, set没读到] = useState(false);
  const [字, set字] = useState("");
  useEffect(() => {
    let 在 = true;
    void 读余额提醒Action().then((x) => { if (在 && x) { set现(x); set字(x.线 === null ? "" : String(x.线)); } }, () => { if (在) set没读到(true); });
    return () => { 在 = false; };
  }, []);
  if (没读到) return (
    <div className="mcp-block" data-testid="ai-balance-low">
      <h4>余额低于多少时提醒</h4>
      <p role="status">没读到，刷新再试</p>
    </div>
  );
  if (!现) return null;
  const 填 = 认填的(字);
  const 错 = "错" in 填 ? 填.错 : null;
  const 线 = "错" in 填 ? null : 填.线;
  const 没改 = !错 && 线 === 现.线;
  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 设余额提醒Action(线);
      if (r.ok) set现((x) => x && { ...x, 线, 查不到: 线 !== null && x.查不到 });
      return r;
    } catch (e) {
      return { ok: false, error: 动作出错话(e, "没改成，请稍后再试") };
    }
  }
  return (
    <div className="mcp-block" data-testid="ai-balance-low">
      <h4>余额低于多少时提醒</h4>
      <p>AI 账户余额低于这个数时，给系统管理员发一条站内通知。留空表示不提醒。</p>
      <Flex gap={8} align="center" wrap>
        <Input data-set-id="ai.balance_low" aria-label="余额低于多少积分时提醒" inputMode="numeric" value={字} onChange={(e) => set字(e.target.value)} status={错 ? "error" : undefined} aria-invalid={!!错} aria-describedby={错 ? "ai-balance-low-err" : undefined} placeholder="不提醒" className="ai-balance-low-num" />
        <span className="muted">积分</span>
        <DirtyMark k="ai-balance-low" n={没改 ? 0 : 1} 动作={{ 名: "余额提醒", 存: () => (错 ? { ok: false, error: 错 } : 存()), 弃: () => set字(现.线 === null ? "" : String(现.线)) }} />
        <CardSave><WhyOff why={错 ?? (没改 && 没改话)}><SaveButton disabled={没改 || !!错} 未存={!没改} 做={存}>保存</SaveButton></WhyOff></CardSave>
      </Flex>
      {错 && <p id="ai-balance-low-err" className="mcp-hint" role="alert">{错}</p>}
      {!现.能查 ? <p className="mcp-hint">当前服务商查不到余额</p> : 现.查不到 && <p className="mcp-hint" role="status">没查到余额，现在提醒不了。要用团队管理员的 Key 才查得到</p>}
    </div>
  );
}
