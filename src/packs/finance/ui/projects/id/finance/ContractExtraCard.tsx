"use client";

/**
 * 项目页「合同补充」卡（T-1056）：无定金、订单确认、财务退回 / 请重传。数据和能点什么都由服务端给（contract-extra-db.ts）。
 * 没办成的原因一直留在卡里，填过的不清。
 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { 合同补充落点 } from "@/lib/biz-core/proof-card";
import { 连着才刷新 } from "@/lib/refresh-online";
import { Button, Card, Input, Select, Switch, Typography } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import SaveButton from "@/components/SaveButton";
import { 去价卡 } from "@/packs/finance/ui/projects/id/finance/PriceJump";
import { useFormDraft } from "@/components/FormDraft";
import { 币种选项 } from "@/lib/currency";
import { 超限说明 } from "@/lib/attachment-rules";
import type { 合同补充卡数据 } from "@/packs/finance/lib/board/contract-extra-db";
import { 设无定金Action, 确认订单Action, 退回订单确认Action, 请重传合同Action } from "@/packs/finance/ui/projects/id/finance/contract-extra-actions";
import { 编辑项目 } from "@/actions/project-edit-actions";

const 出错 = ({ 话 }: { 话: string }) => (话 ? <div role="alert" className="pc-note fin-err">{话}</div> : null);

/** 点开写原因再确定；原因没写按钮灰 */
function Reason动作({ projectId, 键, 名, 做 }: { projectId: string; 键: string; 名: string; 做: (原因: string) => Promise<{ ok: boolean; error?: string }> }) {
  const router = useRouter();
  const [开, set开] = useState(false);
  const [原因, set原因] = useState("");
  const [话, set话] = useState("");
  const 稿 = useFormDraft({ 键: `${键}:${projectId}`, 开, 值: { 原因 }, 带回: (v) => v.原因 !== undefined && set原因(v.原因) });
  if (!开) return <Button size="small" onClick={() => set开(true)}>{名}</Button>;
  return (
    <div className="pc-form">
      {稿.提示}
      <Input.TextArea aria-label={`${名}原因`} placeholder="原因" maxLength={500} autoSize={{ minRows: 2 }} value={原因} onChange={(e) => { set原因(e.target.value); set话(""); }} />
      <出错 话={话} />
      <div className="pc-form-row">
        <SaveButton
          disabled={!原因.trim()}
          原因在别处={(x) => { set话(x); return true; }}
          做={async () => {
            set话("");
            const r = await 做(原因);
            if (r.ok) { 稿.存好了(); set原因(""); set开(false); }
            router.refresh();
            return r;
          }}
        >
          {`确定${名}`}
        </SaveButton>
        <Button onClick={() => { 稿.丢掉(); set原因(""); set话(""); set开(false); }}>取消</Button>
      </div>
    </div>
  );
}

function Order表单({ projectId, 数据 }: { projectId: string; 数据: 合同补充卡数据 }) {
  const router = useRouter();
  const 订单 = 数据.订单!;
  const [开, set开] = useState(数据.展开);
  const [值, set值] = useState({ amount: 订单.金额, currency: 订单.币 });
  const [话, set话] = useState("");
  const [传中, set传中] = useState(false);
  const 选 = useRef<HTMLInputElement>(null);
  const 稿 = useFormDraft({ 键: `订单确认:${projectId}`, 开, 值, 带回: (v) => set值((x) => ({ ...x, ...v })) });
  if (!开) return <Button size="small" onClick={() => set开(true)}>没有合同，用订单确认</Button>;
  async function 传(f: File) {
    const 超 = 超限说明(f.name, f.size);
    if (超) return set话(超);
    set话("");
    set传中(true);
    let 抛: unknown;
    try {
      const q = new URLSearchParams({ projectId, name: f.name, tag: "其它" });
      const res = await fetch(`/api/attachments?${q}`, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
      if (!res.ok) set话(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "没传上去，请再试一次");
    } catch (e) {
      抛 = e;
      set话("没传上去，请再试一次");
    }
    set传中(false);
    连着才刷新(router, 抛);
  }
  const 能交 = 值.amount != null && 值.amount >= 0 && !金额认不出(值.amount) && 数据.件们.length > 0 && !传中;
  return (
    <div className="pc-form" data-testid="order-confirm-form">
      {稿.提示}
      <div className="pc-form-row">
        <AmountInput 原因在格下 aria-label="订单确认金额" min={0} max={1e12} precision={2} placeholder="订单确认金额" currency={值.currency} value={值.amount} onChange={(v) => { set值({ ...值, amount: v }); set话(""); }} />
        <Select aria-label="订单确认币种" showSearch optionFilterProp="label" value={值.currency} options={币种选项()} onChange={(v: string) => set值({ ...值, currency: v })} />
      </div>
      <div className="pc-form-row">
        <Button size="small" loading={传中} onClick={() => 选.current?.click()}>传订单确认件</Button>
        <input ref={选} type="file" hidden aria-label="订单确认件" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void 传(f); }} />
        {数据.件们.length > 0 && <Typography.Text type="secondary" ellipsis>{数据.件们.join("、")}</Typography.Text>}
      </div>
      <出错 话={话} />
      <去价卡 话={话} projectId={projectId} />
      <div className="pc-form-row">
        <SaveButton
          disabled={!能交}
          原因在别处={(x) => { set话(x); return true; }}
          做={async () => {
            set话("");
            const r = await 确认订单Action(projectId, { ...值, 看到的: 数据.版 });
            if (r.ok) 稿.存好了();
            router.refresh();
            return r;
          }}
        >
          以订单确认为准
        </SaveButton>
      </div>
    </div>
  );
}

/** 合同金额是 0：就在这句话下面改 */
function Zero表单({ projectId, 币 }: { projectId: string; 币: string }) {
  const router = useRouter();
  const [数, set数] = useState<number | null>(null);
  return (
    <div>
      <div className="pc-note">合同金额是 0，先改合同金额</div>
      <div className="pc-form-row">
        <AmountInput 原因在格下 aria-label="改合同金额" min={0} max={1e12} precision={2} placeholder="合同金额" currency={币} value={数} onChange={set数} />
        <SaveButton
          disabled={!数 || 金额认不出(数)}
          做={async () => {
            const r = await 编辑项目(projectId, { contractAmount: 数, contractCurrency: 币 });
            router.refresh();
            return r;
          }}
        >
          保存合同金额
        </SaveButton>
      </div>
    </div>
  );
}

function ContractExtraCard({ projectId, 数据 }: { projectId: string; 数据: 合同补充卡数据 }) {
  const router = useRouter();
  useLinkFocus(合同补充落点, projectId, (u) => 指着(u, 合同补充落点)); // 「订单确认被退回」「合同请重传」的消息点进来
  const [拨中, set拨中] = useState(false);
  const [话, set话] = useState("");
  async function 拨(是: boolean) {
    set拨中(true);
    set话("");
    try {
      const r = await 设无定金Action(projectId, 是);
      if (!r.ok) set话(("error" in r && r.error) || "没保存上");
      router.refresh();
    } catch {
      // 断网或服务端抛错：开关跟着服务端的值走，收起转圈就复原了
      set话("没保存上，请再试一次");
    } finally {
      set拨中(false);
    }
  }
  return (
    <Card id={合同补充落点} size="small" title="合同补充" data-testid="contract-extra">
      <div className="pc-form">
        {数据.重传原因 && <div className="pc-note">财务请重传合同：{数据.重传原因}</div>}
        {数据.能设无定金 && (
          <div className="pc-form-row">
            <span>无定金</span>
            <Switch aria-label="无定金" checked={数据.无定金} loading={拨中} onChange={(v) => void 拨(v)} />
          </div>
        )}
        {!数据.能设无定金 && 数据.无定金 && <div>无定金</div>}
        <出错 话={话} />
        {数据.零合同 && <Zero表单 projectId={projectId} 币={数据.零合同.币} />}
        {数据.订单?.已确认 && <div data-testid="order-confirmed">订单确认 {数据.订单.字}</div>}
        {数据.退回原因 && <div className="pc-note">{数据.财务看 ? "已退回" : "财务退回订单确认"}：{数据.退回原因}</div>}
        {数据.能确认 && 数据.订单 && <Order表单 key={数据.版} projectId={projectId} 数据={数据} />}
        {数据.能退回 && <Reason动作 projectId={projectId} 键="订单确认退回" 名="退回订单确认" 做={(原因) => 退回订单确认Action(projectId, 原因, 数据.版)} />}
        {数据.能请重传 && <Reason动作 projectId={projectId} 键="请重传合同" 名="请重传合同" 做={(原因) => 请重传合同Action(projectId, 原因, 数据.重传版)} />}
      </div>
    </Card>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(ContractExtraCard, ({ 数据 }) => ({ 数据: { ...数据, 能设无定金: false, 零合同: undefined, 能确认: false, 能退回: false, 能请重传: false } }));
