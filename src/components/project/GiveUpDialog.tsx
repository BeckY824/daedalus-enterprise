"use client";
/**
 * 「放弃（豁免）」那个框（32H；11-21 从 GiveUpBanner 拆出来）：原因三选一（外出 / 忙不过来 / 其他，其他要补一句），确认调 放弃线索Action。
 * 三处同一个框：项目页提示条（GiveUpBanner）、首页置顶条（dashboard/GiveUpHomeTodo）、铃铛里那颗按钮（components/NoticeBell）。
 * 能不能放弃、挑人、扣次数都在服务端（lib/enterprise/lead-giveup.ts 放弃线索）；这里只交原因、把失败那句写在框里。
 * 「去判无效」：项目页上直接打开「线索验证」；首页、铃铛里没有那个框，去项目页（判无效去）
 */
import ReasonWrite from "@/components/ReasonWrite";
import { 手填原因缺话, 规整手填原因 } from "@/lib/biz-core/reason-text";
import { useState, useRef } from "react";
import { hasVisibleText } from "@/lib/form-validation";
import { useShellNavGo } from "@/lib/nav-pending";
import { Alert, Button, Input, Modal, Radio, Space } from "antd";
import { 放弃原因们, 其他原因, 放弃补充上限, 走判无效话, 次数话, type 豁免次, type 放弃后客户 } from "@/lib/enterprise/lead-giveup-core";
import { 有效线索节点 } from "@/lib/biz-core/stage-gates";
import { 放弃线索Action } from "@/actions/giveup-actions";
import { 登录失效话 } from "@/lib/login-expired";
import 失效复制钮 from "@/components/LoginExpiredCopy";

export default function GiveUpDialog({ projectId, 开, 次, 关, 成, 打开判无效, 判无效去 }: {
  projectId: string;
  开: boolean;
  /** 本月次数、豁免后去哪；没带（老页面）只说通用话 */
  次?: 豁免次;
  关: () => void;
  /** 放弃成了：接手人名字；客户 = 这条的客户、客户去向（铃铛判当前页要不要离开） */
  成: (接手人: string, 客户: 放弃后客户) => void;
  /** 项目页：打开「线索验证」弹框；这条没有线索验证（还没走到那一步）不传 */
  打开判无效?: () => void;
  /** 首页、铃铛：「去判无效」去哪（项目页） */
  判无效去?: string;
}) {
  /** 去判无效：跳去项目详情，等新页时顶上的条亮（lib/nav-pending.ts）。用壳里那份：框先关、卸了，条照样挂到新页提交 */
  const 去页 = useShellNavGo();
  const [原因, set原因] = useState<string | null>(null);
  const [补充, set补充] = useState("");
  /** 原因填写开着（T-1041）：直接写整句 */
  const 门槛 = 次?.原因门槛;
  const [写, set写] = useState("");
  const 收草稿 = useRef<(() => void) | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const 收 = () => { if (!忙) { 关(); set错(null); } };
  const 交 = async () => {
    if (!门槛 && !原因) { set错("先选豁免原因"); return; }
    set忙(true); set错(null);
    try {
      const r = 门槛 ? await 放弃线索Action(projectId, 规整手填原因(写), "") : await 放弃线索Action(projectId, 原因!, 原因 === 其他原因 ? 补充 : "");
      if (!r.ok) { set错(r.error); return; }
      收草稿.current?.();
      成(r.接手人, { customerId: r.customerId, 客户去向: r.客户去向, ...(r.退待分配 ? { 退待分配: true } : {}) });
    } catch {
      set错((await 登录失效话()) ?? "网络没连上，这次没豁免，稍后再点");
    } finally {
      set忙(false);
    }
  };
  return (
    <Modal
      open={开} title="豁免这条线索" okText="确认豁免" cancelText="再想想"
      okButtonProps={{ danger: true, loading: 忙, disabled: 门槛 ? !!手填原因缺话(写, 门槛, "豁免") : !原因 || (原因 === 其他原因 && !hasVisibleText(补充)), ...{ "data-testid": "proj-giveup-ok" } }}
      onCancel={收} onOk={() => void 交()} destroyOnHidden
    >
      <p className="giveup-lead">{次数话(次)}。{次?.退待分配 ? "确认后这条线索退回待分配，由能分配的人重新分；你原来这条照算、不退名额。没退成时不扣次数。" : "确认后这条线索立即转给本线内另一位同事（本月分得最少的先给，接手人照记一次分配），你原来这条照算、不退名额，另给你记 1 条待补。转不出去时不扣次数。"}</p>
      {门槛 ? (
        <ReasonWrite 收草稿={收草稿} 写={写} disabled={忙} on写={(v) => { set写(v); set错(null); }}
          填写={{ 叫: "豁免原因", 门槛, 来源: "豁免", 提示: `写清为什么跟不了这条，至少 ${门槛.字} 个字`, 草稿键: `豁免:${projectId}` }} />
      ) : (
        <>
          <div className="giveup-label"><b>豁免原因</b>（必选）</div>
          <Radio.Group value={原因} onChange={(e) => { set原因(e.target.value as string); set补充(""); set错(null); }} data-testid="proj-giveup-reason">
            <Space orientation="vertical">
              {放弃原因们.map((r) => <Radio key={r} value={r}>{r}</Radio>)}
            </Space>
          </Radio.Group>
          {原因 === 其他原因 && (
            <Input.TextArea
              className="giveup-note" rows={2} maxLength={放弃补充上限} showCount placeholder="写一句为什么豁免" aria-label="豁免补充说明"
              value={补充} onChange={(e) => { set补充(e.target.value); set错(null); }} data-testid="proj-giveup-note"
            />
          )}
        </>
      )}
      <div className="giveup-hint" data-testid="proj-giveup-invalid-hint">
        {走判无效话}
        <Button type="link" size="small" data-testid="proj-giveup-to-invalid" onClick={() => {
          if (打开判无效) { 关(); set错(null); 打开判无效(); }
          else if (判无效去) { 关(); set错(null); 去页.push(判无效去); }
          else set错(`这条还没走到「线索·${有效线索节点}」：先把进程推到那一步，再在「线索验证」里判无效`);
        }}>去判无效</Button>
      </div>
      {错 && <Alert type="error" showIcon className="giveup-error" title={<>{错}<失效复制钮 话={错} /></>} data-testid="proj-giveup-error" />}
    </Modal>
  );
}
