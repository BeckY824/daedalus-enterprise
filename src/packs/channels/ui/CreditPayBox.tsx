"use client";

/** 归属名单上方的撞单奖励比例和金额（T-1629）：能改的人点开小弹窗填，别人只看一行现值；谁能改在服务端判 */
import { useCallback, useEffect, useState } from "react";
import { Button, Modal, Space } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import SaveButton from "@/components/SaveButton";
import { useFormDraft } from "@/components/FormDraft";
import { useViewAs } from "@/components/ViewAsContext";
import { 合计文字 } from "@/lib/currency";
import type { readCreditPay, saveCreditPay } from "@/packs/channels/ui/credit-actions";
import type { 奖励设置 } from "@/packs/channels/lib/credit-pay";

export type 奖励动作 = { 读: typeof readCreditPay; 存: typeof saveCreditPay };

const 格们 = [["提成比例", "渠道提成比例（%）"], ["贡献奖", "贡献奖（元）"], ["协助奖", "协助奖（元）"], ["小额奖", "小额奖（元）"]] as const;
const 空: 奖励设置 = { 提成比例: null, 贡献奖: null, 协助奖: null, 小额奖: null };
const 元 = (n: number | null) => (n === null ? "—" : 合计文字([{ 币种: "CNY", 合计: n }]));

export default function CreditPayBox({ 读, 存, 存了 }: 奖励动作 & { 存了: () => void }) {
  const 视图中 = useViewAs();
  const [现, set现] = useState<{ 设置: 奖励设置; 能改: boolean } | null>(null);
  const [读错, set读错] = useState(false);
  const [开, set开] = useState(false);
  const [值, set值] = useState<奖励设置>(空);
  const [错, set错] = useState("");
  const 稿 = useFormDraft({ 键: "撞单奖励设置", 开, 值, 起始: 现?.设置, 带回: (v) => set值((旧) => ({ ...旧, ...v })) });

  const 取现值 = useCallback(async () => {
    set读错(false);
    try {
      const r = await 读();
      if (r.ok) set现(r);
      else set读错(true);
    } catch {
      set读错(true);
    }
  }, [读]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 抽屉打开时取一次现值
  useEffect(() => { void 取现值(); }, [取现值]);

  if (读错) return <Space size={8} className="chan-credit-pay"><span>比例和金额没读出来</span><Button size="small" onClick={() => void 取现值()}>重试</Button></Space>;
  if (!现) return null;
  const { 设置 } = 现;
  const 能改 = 现.能改 && !视图中;
  const 全空 = 格们.every(([格]) => 设置[格] === null);

  async function 保存() {
    set错("");
    if (格们.some(([格]) => 金额认不出(值[格]))) {
      set错("有一格认不出，只填数字");
      return { ok: false, error: "有一格认不出，只填数字" };
    }
    const r = await 存(值).catch(() => ({ ok: false as const, error: "没连上，再点一次保存" }));
    if (!r.ok) {
      set错(r.error);
      return r;
    }
    稿.存好了();
    set现({ 设置: 值, 能改: true });
    存了();
    return r;
  }

  return (
    <div className="chan-credit-pay">
      {能改 && <Button size="small" onClick={() => { set值(设置); set错(""); set开(true); }}>设比例和金额</Button>}
      {全空 ? (
        <div className="muted">还没填比例和金额，只出名单、不算钱</div>
      ) : !能改 && (
        <div className="muted">
          渠道提成 {设置.提成比例 === null ? "—" : `${设置.提成比例}%`} · 贡献奖 {元(设置.贡献奖)} · 协助奖 {元(设置.协助奖)} · 小额奖 {元(设置.小额奖)}
        </div>
      )}
      <Modal
        open={开 && 能改}
        title="设比例和金额"
        width={360}
        onCancel={() => set开(false)}
        destroyOnHidden
        footer={<Space size={8}><Button onClick={() => { 稿.丢掉(); set开(false); }}>取消</Button><SaveButton 做={保存} 成了={() => set开(false)} 原因在别处={() => true}>保存</SaveButton></Space>}
      >
        {稿.提示}
        {格们.map(([格, 名]) => (
          <label key={格} className="chan-credit-pay-cell">
            <span>{名}</span>
            <AmountInput aria-label={名} placeholder="不填" min={0} precision={2} currency={格 === "提成比例" ? undefined : "CNY"} value={值[格]} onChange={(v) => set值((旧) => ({ ...旧, [格]: v }))} />
          </label>
        ))}
        {错 && <div role="alert" className="chan-credit-pay-err">{错}</div>}
      </Modal>
    </div>
  );
}
