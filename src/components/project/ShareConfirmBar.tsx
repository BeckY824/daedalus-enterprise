"use client";
/**
 * 共享确认的提示条（1213A-H10，lib/enterprise/share-confirm.ts）。首页待办和项目页顶部同一份：
 *   - 我是确认人（客户负责人 / 停用时的直属上级 / 系统管理员）：「某某想在你的客户 X 下建项目 Y · 还剩 N 小时」+ 同意 / 拒绝；
 *     同意不用理由；拒绝弹框，理由必填（不写不能点确定，服务端同样校验）
 *   - 我是建项目的人：「待某某确认 · 还剩 N 小时」；被拒绝 / 作废后换成原因，说明要换联系人重新建
 * 照 GiveUpHomeTodo 的浅色单行条（SchemeBar）；手机 390 宽文字省略不横滚。点了不另开页面
 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Input, Modal } from "antd";
import { useNavGo } from "@/lib/nav-pending";
import { SchemeAct, SchemeBar } from "@/components/SchemeC";
import ApproveNote from "@/components/ApproveNote";
import { 点开即读 } from "@/lib/enterprise/notice-seen";
import { 理由最长, 拒绝要写理由话, type 待确认行 } from "@/lib/enterprise/share-confirm-core";
import { 共享确认同意Action, 共享确认拒绝Action } from "@/actions/share-confirm-actions";

function ShareConfirmBar({ 行, 能处理, 处理后 }: { 行: 待确认行; 能处理: boolean; 处理后?: (话: string) => void }) {
  const router = useRouter();
  const { message } = App.useApp();
  const 去 = useNavGo();
  const [忙, set忙] = useState(false);
  const [拒开, set拒开] = useState(false);
  const [理由, set理由] = useState("");
  const [附言, set附言] = useState("");
  const [错, set错] = useState<string | null>(null);
  const 完 = (话: string) => {
    set拒开(false);
    if (处理后) 处理后(话);
    else router.refresh();
  };
  const 同意 = async () => {
    set忙(true); set错(null);
    const r = await 共享确认同意Action(行.projectId, 附言.trim() || undefined).catch(() => ({ ok: false as const, error: "没点成，刷新后再试" }));
    set忙(false);
    // 项目页上点的（没传 处理后）：处理人按项目权限看不到项目页了（客户负责人不是项目负责人）= 去客户详情的项目区，别刷成 404
    if (r.ok && !处理后 && r.去) { set拒开(false); message.success("已同意，项目已成立"); 去.push(r.去); }
    else if (r.ok) 完(`已同意：「${行.项目名}」正式成立`);
    else set错(r.error);
  };
  const 拒绝 = async () => {
    if (!理由.trim()) { set错(拒绝要写理由话); return; }
    set忙(true); set错(null);
    const r = await 共享确认拒绝Action(行.projectId, 理由).catch(() => ({ ok: false as const, error: "没点成，刷新后再试" }));
    set忙(false);
    if (r.ok) 完(`已拒绝：「${行.项目名}」作废，已告诉 ${行.建的人名}`); else set错(r.error);
  };
  if (行.状态 === "已拒绝") {
    return <SchemeBar kind="err" label="已拒绝" testid="share-confirm-bar" sub={行.拒绝理由 ? `理由：${行.拒绝理由}` : undefined}>项目「{行.项目名}」被拒绝作废，要换联系人重新建</SchemeBar>;
  }
  if (行.状态 === "已作废") {
    return <SchemeBar kind="idle" label="已作废" testid="share-confirm-bar">项目「{行.项目名}」{行.拒绝理由 ? `已作废：${行.拒绝理由}` : "满 24 小时没人确认，已自动作废"}，要建请重新建</SchemeBar>;
  }
  if (!能处理) {
    return <SchemeBar kind="warn" label="待确认" testid="share-confirm-bar" sub={行.剩余}>待 {行.确认人名} 确认后「{行.项目名}」才正式成立</SchemeBar>;
  }
  return (
    <>
      <SchemeBar
        kind="warn" label="待你确认" testid="share-confirm-bar" sub={行.剩余}
        actions={<>
          <ApproveNote 值={附言} 改={set附言} 忙={忙} />
          <SchemeAct onClick={同意} disabled={忙} testid="share-confirm-ok">同意</SchemeAct>
          <SchemeAct 次 onClick={() => { 点开即读("共享确认", 行.projectId); set错(null); set拒开(true); }} disabled={忙} testid="share-confirm-no">拒绝</SchemeAct>
        </>}
      >
        {行.建的人名} 想在你的客户「{行.客户名}」下建项目「{行.项目名}」{行.联系人名 ? `（用的联系人：${行.联系人名}）` : ""}
      </SchemeBar>
      {错 && !拒开 ? <div className="sc-bar-sub" role="alert" data-testid="share-confirm-err">{错}</div> : null}
      <Modal
        open={拒开} title="拒绝这个项目" okText="确定拒绝" cancelText="取消" onCancel={() => set拒开(false)} onOk={拒绝}
        okButtonProps={{ disabled: !理由.trim() || 忙, loading: 忙 }} destroyOnHidden width={420}
      >
        <p>拒绝后项目作废，{行.建的人名} 要换联系人重新建。请写一句理由：</p>
        <Input.TextArea value={理由} onChange={(e) => set理由(e.target.value)} maxLength={理由最长} rows={3} autoFocus data-testid="share-confirm-reason" placeholder="理由（必填）" />
        {错 ? <p role="alert" className="sc-bar-sub" data-testid="share-confirm-reason-err">{错}</p> : null}
      </Modal>
    </>
  );
}

/** 看别人视角时收起写入钮（只读管理员同一套收法） */
export default 看别人时收(ShareConfirmBar, { 能处理: false });
