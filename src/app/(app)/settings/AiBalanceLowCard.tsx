"use client";

/** 设置 → AI 接入「余额低于多少时提醒」（企业版，T-0925，空 = 关）。打开时自己取一遍；看不了的人取到 null，整块不出现 */
import { useEffect, useState } from "react";
import { Flex, InputNumber } from "antd";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 没改话 } from "@/lib/disabled-why";
import type { 余额提醒现状 } from "@/lib/enterprise/ai-balance-low";
import { 读余额提醒Action, 设余额提醒Action } from "./ai-balance-low-actions";

export default function AiBalanceLowCard() {
  const [现, set现] = useState<余额提醒现状 | null>(null);
  const [线, set线] = useState<number | null>(null);
  useEffect(() => {
    let 在 = true;
    void 读余额提醒Action().then((x) => { if (在 && x) { set现(x); set线(x.线); } }, () => {});
    return () => { 在 = false; };
  }, []);
  if (!现) return null;
  const 没改 = 线 === 现.线;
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
        <InputNumber data-set-id="ai.balance_low" aria-label="余额低于多少积分时提醒" min={1} max={Number.MAX_SAFE_INTEGER} precision={0} value={线} onChange={(v) => set线(v)} placeholder="不提醒" className="ai-balance-low-num" />
        <span className="muted">积分</span>
        <WhyOff why={没改 && 没改话}><SaveButton disabled={没改} 做={存}>保存</SaveButton></WhyOff>
      </Flex>
      {!现.能查 ? <p className="mcp-hint">当前服务商查不到余额</p> : 现.查不到 && <p className="mcp-hint" role="status">余额查不到</p>}
    </div>
  );
}
