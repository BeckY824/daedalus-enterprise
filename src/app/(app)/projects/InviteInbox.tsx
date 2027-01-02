"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useNavGo } from "@/lib/nav-pending";
import { Button, Card, Space, Tag, message } from "antd";
import { fmtDate } from "@/lib/utils";
import { 回项目邀请, 批项目入组申请 } from "@/actions/project-member-actions";
import { showUndo } from "@/components/UndoBar";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useViewAs } from "@/components/ViewAsContext";
import { 视图只读话 } from "@/lib/biz-core/view-as-words";
import { 点开即读 } from "@/lib/enterprise/notice-seen";
import RejectReasonRow from "@/components/RejectReasonRow";
import ApproveNote from "@/components/ApproveNote";
import { WhyOff } from "@/components/SchemeC";
import { useFocusFlash } from "@/lib/use-focus-flash";

const 名样式: React.CSSProperties = { flex: "1 1 240px", minWidth: 0 };
const 灰字样式: React.CSSProperties = { color: "var(--text-muted)", marginLeft: 8 };

export type 邀请行 = { id: string; projectId: string; 项目: string; 负责人: string; 邀请人: string; 角色: string | null; createdAt: string };

/**
 * 企业版：别人邀我进的项目组，在项目列表顶上等我点。同意前只露项目名、组长、谁邀的、角色；
 * 同意了直接打开项目；拒绝要先写一句理由（T-1853），交了这一条马上收起，8 秒内能撤销，8 秒后才真的记成没接受
 * （负责人那边显示「没接受」，邀请人收到带理由的通知）
 */
/** 教练申请入组、等项目负责人批的（12-03）：项目名、谁申请的、哪天 */
export type 申请行 = { id: string; projectId: string; 项目: string; 申请人: string; createdAt: string };

export default function InviteInbox({ 邀请们, 申请们 = [] }: { 邀请们: 邀请行[]; 申请们?: 申请行[] }) {
  const router = useRouter();
  /** 去别的页 / 详情：等新页时顶上的条亮（lib/nav-pending.ts） */
  const 去页 = useNavGo();
  /** 切换视图（只读）中：写一律被服务端拒，「同意」「拒绝」灰着写原因 */
  const 视图中 = useViewAs();
  const [忙, set忙] = useState<string | null>(null);
  // 没回成的原因写在那一行下面（原型 g.notice：不弹顶部提示），再点一次时清掉
  const [错, set错] = useState<Record<string, string>>({});
  const 记错 = (id: string, 话: string | null) => set错((m) => { const n = { ...m }; if (话) n[id] = 话; else delete n[id]; return n; });
  const [收起的, set收起的] = useState<ReadonlySet<string>>(() => new Set());
  useFocusFlash((v) => (v.startsWith("invite:") ? `[data-focus="${CSS.escape(v)}"]` : null));
  // 点了「拒绝」、正在写理由的那一行
  const [写理由, set写理由] = useState<string | null>(null);
  // 通过时附的一句，按行记（T-1853）
  const [附, set附] = useState<Record<string, string>>({});
  const 记附 = (id: string) => (v: string) => set附((m) => ({ ...m, [id]: v }));
  const 摆着 = 邀请们.filter((r) => !收起的.has(r.id));
  const 申请摆着 = 申请们.filter((r) => !收起的.has(r.id));
  if (!摆着.length && !申请摆着.length) return null;
  const 摆回 = (id: string) => set收起的((s) => { const n = new Set(s); n.delete(id); return n; });
  const 同意 = async (r: 邀请行) => {
    set忙(r.id);
    记错(r.id, null);
    try {
      const 句 = 附[r.id]?.trim();
      const x = await (句 ? 回项目邀请(r.id, true, undefined, 句) : 回项目邀请(r.id, true));
      // 同意了直接打开项目，项目页本身就是「已加入」的回执，不再弹顶部提示
      if (!x.ok) 记错(r.id, x.error ?? "没回成，请稍后再试");
      else 去页.push(("去" in x && x.去) || `/projects/${r.projectId}`);
    } catch (出错) {
      记错(r.id, 动作出错话(出错, "没回成，请稍后再试"));
    } finally {
      set忙(null);
    }
  };
  const 拒绝 = (r: 邀请行, 理由: string) => {
    set写理由(null);
    // 点了就算看过：拒绝要过 8 秒撤销期才真交，这期间消息不该还是未读
    点开即读("邀请", r.projectId);
    set收起的((s) => new Set(s).add(r.id));
    记错(r.id, null);
    // 顶部撤销条（PR5a）：到点才交；没交成撤销条上写原因，这一条摆回来
    // 只交一次：UndoBar 11-15 起已保证到点只调一次（收起动画里来新的一条、鼠标进出都不再重调），这里的 交过 只是双保险
    let 交过 = false;
    showUndo({
      话: `已拒绝「${r.项目}」`,
      撤销: () => 摆回(r.id),
      到点: async () => {
        if (交过) return;
        交过 = true;
        try {
          const x = await 回项目邀请(r.id, false, 理由);
          if (x.ok) router.refresh(); else { 摆回(r.id); 记错(r.id, x.error ?? "没回成，请稍后再试"); }
          return x;
        } catch (e) { 摆回(r.id); 记错(r.id, 动作出错话(e, "没回成，请稍后再试")); throw e; }
      },
    });
  };
  // 批申请：同意一步完成；拒绝要写理由（没有撤销条；拒绝后对方可以再申请）
  const 批 = async (r: 申请行, 同意: boolean, 理由?: string) => {
    set忙(r.id);
    记错(r.id, null);
    try {
      const 句 = 同意 ? 附[r.id]?.trim() : "";
      const x = await (句 ? 批项目入组申请(r.id, true, undefined, 句) : 批项目入组申请(r.id, 同意, 理由));
      if (!x.ok && "已清掉" in x && x.已清掉) { message.warning(x.error ?? "这条申请已作废"); set收起的((s) => new Set(s).add(r.id)); router.refresh(); } // 行已被服务端清掉：卡片不再留「同意 / 拒绝」
      else if (!x.ok) 记错(r.id, x.error ?? "没批成，请稍后再试");
      else { set收起的((s) => new Set(s).add(r.id)); router.refresh(); }
    } catch (出错) {
      记错(r.id, 动作出错话(出错, "没批成，请稍后再试"));
    } finally {
      set忙(null);
    }
  };
  return (
    <>
    {!!申请摆着.length && (
      <Card title={`待我批的入组申请（${申请摆着.length}）`} size="small" className="wmod proj-inbox">
        {申请摆着.map((r) => (
          <div key={r.id} className="proj-inbox-row">
            <span style={名样式}>
              <b>{r.申请人}</b> 申请加入 <b>{r.项目}</b>
              <span style={灰字样式}>{fmtDate(r.createdAt)} · 7 天没处理自动作废</span>
            </span>
            {!视图中 && <ApproveNote 值={附[r.id] ?? ""} 改={记附(r.id)} 忙={!!忙} />}
            <WhyOff why={视图中 && 视图只读话}><Space>
              <Button disabled={!!忙 || 视图中} onClick={() => set写理由(r.id)}>拒绝</Button>
              <Button type="primary" loading={忙 === r.id} disabled={!!忙 || 视图中} onClick={() => void 批(r, true)}>同意</Button>
            </Space></WhyOff>
            {写理由 === r.id && !视图中 && <RejectReasonRow 忙={忙 === r.id} 交={(t) => { set写理由(null); void 批(r, false, t); }} 取消={() => set写理由(null)} />}
            {错[r.id] && <div role="alert" className="cd-task-err">{错[r.id]}</div>}
          </div>
        ))}
      </Card>
    )}
    {!!摆着.length && (
    <Card title={`待我回的项目组邀请（${摆着.length}）`} size="small" className="wmod proj-inbox">
      {摆着.map((r) => (
        <div key={r.id} data-focus={`invite:${r.projectId}`} className="proj-inbox-row">
          <span style={{ flex: "1 1 240px", minWidth: 0 }}>
            <b>{r.项目}</b>
            <span style={{ color: "var(--text-muted)", marginLeft: 8 }}>项目负责人 {r.负责人} · {r.邀请人} 邀请 · {fmtDate(r.createdAt)}</span>
            {r.角色 && <Tag style={{ marginLeft: 8 }}>{r.角色}</Tag>}
          </span>
          {!视图中 && <ApproveNote 值={附[r.id] ?? ""} 改={记附(r.id)} 忙={!!忙} />}
          <WhyOff why={视图中 && 视图只读话}><Space>
            <Button disabled={!!忙 || 视图中} onClick={() => set写理由(r.id)}>拒绝</Button>
            <Button type="primary" loading={忙 === r.id} disabled={!!忙 || 视图中} onClick={() => void 同意(r)}>同意</Button>
          </Space></WhyOff>
          {写理由 === r.id && !视图中 && <RejectReasonRow 交={(t) => 拒绝(r, t)} 取消={() => set写理由(null)} />}
          {错[r.id] && <div role="alert" className="cd-task-err">{错[r.id]}</div>}
        </div>
      ))}
    </Card>
    )}
    </>
  );
}
