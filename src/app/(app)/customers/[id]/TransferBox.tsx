"use client";
/**
 * 客户转让一个框（dt.transfer，P-转-16、P-界面-40）：选接手人、会一起转走的项目、转让原因放进同一个框，不再三个框接力。
 *   - 负责人本人发起（转让要申请）：写明接手人确认后生效、确认前仍在你名下、几天不确认自动作废；发出后框里原地说一句，没有撤销
 *   - 直接转（实线上级、条线总管理、系统管理员）：成了关框，顶部撤销条由调用方给
 *   - 原因可不选；点「其他」原地变输入框，要写一句（P-界面-42）
 *   - 服务端挡了：原因写在框里，框不关、不报成功
 *   - 市场成员转「暂不分配」的客户（客户 11-17，给了 自动）：先选「指定分配 / 自动分配」。指定 = 上面这套；
 *     自动 = 不选人，服务端按新线索的自动分配挑销售（按客户区域定内贸 / 外贸、本月分得最少的优先），成了框里原地说分给了谁，没挑到人原因写在框里
 *   - 同一种客户（给了 定向，P-转-26 11-18）：「指定」也先定方向——摆方向格（默认同自动那份顺序、可改），下拉只列这个方向能接的人
 */
import ReasonWrite from "@/components/ReasonWrite";
import { useLineFix, LineFixKinds, LineFixForm, type 分错线入口 } from "@/components/LineFixPick";
import { useFormDraft } from "@/components/FormDraft";
import { 手填原因缺话, 规整手填原因, type 原因门槛 } from "@/lib/enterprise/reason-text";
import { 指定选项 } from "@/lib/enterprise/designate-options";
import { useEffect, useRef, useState } from "react";
import { Button, Input, Modal, Select, Tooltip } from "antd";
import { 其他项, 其他补充上限, 合其他 } from "@/lib/enterprise/dict-kinds";
import { hasVisibleText } from "@/lib/form-validation";
import { 原因缺话 } from "@/components/ReasonChips";
import { WhyOff } from "@/components/SchemeC";
import { 转让缺话 } from "@/lib/disabled-why";
import { 转走项目说法, type 转走项目预览 } from "@/lib/carry-over";
import { useCrossLine, type 跨线预看函数 } from "@/components/useCrossLine";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";
import { 逐项选块, 说明框, 默认选, 随转的, 含勾选, type 逐项选择 } from "../TransferItemized";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 登录失效话 } from "@/lib/login-expired";
import 失效复制钮 from "@/components/LoginExpiredCopy";
import { 自动分配说明, 自动分配生效话 } from "@/lib/enterprise/cust-auto-assign-words";
import { 方向来源说明, 区域未填提示, type 分配方向 } from "@/lib/enterprise/customer-region";
import type { 线 } from "@/lib/enterprise/lead-assign";
import { 按方向挑, 指定方向话, type 指定候选表 } from "@/lib/enterprise/assign-direction-pick-core";
import { 标收回 } from "@/lib/enterprise/pool-back-say";
import { 方向限制 } from "@/lib/enterprise/direction-label";
import { useScrollErr } from "@/lib/use-scroll-err";
import { smartTime } from "@/lib/utils";

export type 转让结果 = { ok: false; error: string } | { ok: true; 话?: string };
type 方式 = "指定" | "自动";
/** 「转给」那一格的说明、生效那句：和客户列表批量转让框同一套话 */
export { 自动分配说明 } from "@/lib/enterprise/cust-auto-assign-words";

export default function TransferBox({
  open,
  客户名,
  候选,
  无候选话 = null,
  放回过,
  定向,
  标签线 = null,
  要申请,
  要审核 = false,
  提醒 = null,
  作废天数,
  原因选项, 门槛, 草稿键,
  取预览,
  做,
  跨线,
  自动,
  最近,
  分错线,
  同事不给 = null,
  onClose,
}: {
  open: boolean;
  客户名: string;
  候选: { value: string; label: string }[];
  /** 1212A-70c：同线筛完没有可选的人时写的原因（「没有外贸线的可选同事」） */
  无候选话?: string | null;
  /** 名下刚收回过这位客户的人（T-1330）：名单里写原因、选不了 */
  放回过?: Record<string, string>;
  /** 市场成员转暂不分配的客户（P-转-26）：指定分配也按方向挑人。候选表 = 每个方向能接的人（已叠参与正常），默认方向同自动那份 */
  定向?: { 候选表: 指定候选表; 暂停候选表?: 指定候选表; 默认方向: 分配方向 };
  /** 1212A-70ui：这位客户自己标的业务线（内贸 / 外贸；没标 = null）。手选方向和它相反的那条线不能选，写明原因（服务端同样拒） */
  标签线?: 线 | null;
  要申请: boolean;
  /** 负责人本人转自己的、还要先过直属上级审核（条线总管理转自己的不用审） */
  要审核?: boolean;
  /** 转之前要先知道的一句（正在离职交接）；只提示，不拦 */
  提醒?: string | null;
  作废天数: number;
  /** 字典「转让原因」；空 = 不问原因 */
  原因选项: readonly string[];
  /** 原因填写开着（T-1041）：原因直接写（必填），带门槛；没给 = 照旧点选 */
  门槛?: 原因门槛;
  草稿键?: string;
  取预览: (接手人: string, 换线?: { 确认?: boolean; 随转?: string[] }) => Promise<转走项目预览 | null | undefined>;
  /** T-1752：给了 = 接手人别线时框里做「业务线确认」 */
  跨线?: { 客户: string; 预看: 跨线预看函数 };
  做: (o: { value: string; label: string }, 原因: string | null, 方向?: 线, 逐项?: { 说明?: string; 随转?: string[]; 确认?: 线确认[]; 留组?: boolean }) => Promise<转让结果>;
  /** 市场成员转暂不分配的客户才给：摆「指定分配 / 自动分配」。取预览 = 还没挑人时会一起转走的项目 */
  自动?: {
    做: (原因: string | null, 方向?: 线) => Promise<转让结果>; 取预览: () => Promise<转走项目预览 | null | undefined>;
    /** 分配方向的默认值和来源（11-18）：框里摆成可改的「内贸 / 外贸」，改了才交；没有 = 不摆这一格 */
    默认方向?: 分配方向 | null;
    /** 选「指定分配」时接手人下拉只列这些人（参与状态正常，审核 11-18 追加；服务端 市场分配指定挡 同口径）；没给 = 不筛 */
    可指定?: string[];
    暂停可指定?: string[];
  };
  /** 这位客户最近一次沟通，只作参考（原因仍由人写）。调用方给的是详情页上这个人看得到的那份，看不到就没有、整行不出 */
  最近?: { occurredAt: string; ownerName: string; content: string; title: string } | null;
  /** T-0435：分错业务线；没给 = 不摆 */
  分错线?: 分错线入口 | null;
  /** 转给同事这会儿用不了的原因（只为报分错业务线开的框） */
  同事不给?: string | null;
  onClose: () => void;
}) {
  const [谁, set谁] = useState<string | undefined>();
  const [预览, set预览] = useState<{ 谁: string; 说: ReturnType<typeof 转走项目说法>; 原?: 转走项目预览 | null; 没取到?: boolean } | null>(null);
  /** 12-22 逐项选：同事在推的项目各选保留 / 随转，默认全保留；上级直接转必填的原因和选人前那格是同一个 写（T-1102：换框字不丢） */
  const [逐项, set逐项] = useState<逐项选择>({});
  const [选, set选] = useState<string | null>(null);
  const [写, set写] = useState("");
  const [忙, set忙] = useState(false);
  /** 原负责人留在项目组（T-1752）：默认不勾 */
  const [留, set留] = useState(false);
  const [错, set错] = useState("");
  const 错条 = useScrollErr<HTMLDivElement>(错);
  const [发出, set发出] = useState<string | null>(null);
  const [法, set法] = useState<方式>("指定");
  /** 分配方向（11-18）：人改了才有；没改 = 按默认（不交，服务端同顺序算） */
  const [向, set向] = useState<线 | null>(null);
  /** 自动分配那份「一起转」：还没挑人，打开选了自动才取一次 */
  const [自动预览, set自动预览] = useState<{ 说: ReturnType<typeof 转走项目说法> } | null>(null);
  const 写框 = useRef<HTMLInputElement>(null);

  // 每次打开从头来
  const [上次开, set上次开] = useState(open);
  if (open !== 上次开) {
    set上次开(open);
    if (open) { set谁(undefined); set预览(null); set逐项({}); set选(null); set写(""); set忙(false); set错(""); set发出(null); set法("指定"); set自动预览(null); set向(null); set留(false); }
  }
  const 自动中 = !!自动 && 法 === "自动";
  /** 市场分配（摆了「指定 / 自动」）选指定：只列能被指定的；普通转让照旧 */
  const 列的人 = 自动 ? 指定选项(候选, 自动.可指定, null, 谁, 自动.暂停可指定) : 候选;
  /** 指定分配也定方向（P-转-26）：这次按哪条线挑人；判不出 = null（两条线都列） */
  const 定向中 = !自动中 && !!定向;
  const 限 = 方向限制({ 内贸: 标签线 === "内贸" ? 1 : 0, 外贸: 标签线 === "外贸" ? 1 : 0 });
  const 指定线 = 定向中 ? 限.唯一线 ?? 向 ?? 定向!.默认方向.线 : null;
  const 可挑 = 定向中 ? new Set([...按方向挑(定向!.候选表, 指定线), ...(定向!.暂停候选表 ? 按方向挑(定向!.暂停候选表, 指定线) : [])]) : null;
  const 列的候选 = 可挑 ? 列的人.filter((o) => 可挑.has(o.value)) : 列的人;

  useEffect(() => {
    if (!谁) return;
    let 作废 = false;
    取预览(谁).then((x) => { if (!作废) { set预览({ 谁, 说: 转走项目说法(x), 原: x }); set逐项(默认选(x)); } }, () => { if (!作废) set预览({ 谁, 说: null, 没取到: true }); });
    return () => { 作废 = true; };
  }, [谁, 取预览]);

  useEffect(() => {
    if (!open || !自动中 || 自动预览 || !自动) return;
    let 作废 = false;
    自动.取预览().then((x) => { if (!作废) set自动预览({ 说: 转走项目说法(x) }); }, () => { if (!作废) set自动预览({ 说: null }); });
    return () => { 作废 = true; };
  }, [open, 自动中, 自动预览, 自动]);

  /** 两种原因框共用这一份草稿（按客户＋本人账号分开）：换框、关窗、出错都留着，转成才删 */
  const 稿 = useFormDraft({ 键: 草稿键 ?? null, 开: open, 值: { 写 }, 带回: (v) => set写(v.写 ?? "") });
  /** 「其他」那一格字数短：框里摆的和交出去的一样截，草稿里的整句不动 */
  const 补 = 写.slice(0, 其他补充上限);
  // 预览取失败：不知道是不是上级直转，原因框照样摆出来先要填（负责人本人转时服务端不看这句），不等服务端回「请写原因」
  const 没取到 = !!预览 && 预览.谁 === 谁 && !!预览.没取到;
  const 要说明 = !自动中 && !!谁 && !!预览 && 预览.谁 === 谁 && (!!预览.原?.要说明 || 没取到);
  const 说明预览: 转走项目预览 | null | undefined = 没取到 ? { 项目数: 0, 项目: [], 要说明: true } : 预览?.原;
  const 最近话 = 最近 ? `你看得到的最近跟进 ${smartTime(最近.occurredAt)} ${最近.ownerName}：${(最近.content.trim() || 最近.title).split("\n")[0]}` : null;
  const 重复次数 = !自动中 && 预览 && 预览.谁 === 谁 ? 预览.原?.重复咨询 : undefined;
  const 手填缺 = 门槛 ? 手填原因缺话(写, 门槛, "转让") : null;
  const 原因齐 = 门槛 ? !手填缺 : !选 || 选 !== 其他项 || hasVisibleText(写);
  /** 接手人选好了、预览没回来：原因区只显示加载态，预览说了算是单选还是必填输入框（已选 / 已填的留着） */
  const 等预览 = !自动中 && !!谁 && !(!!预览 && 预览.谁 === 谁);
  const 跨 = useCrossLine({ 开: open, 预看: 跨线?.预看, 接手人: 自动中 ? undefined : 谁, 客户: 跨线 ? [跨线.客户] : [], 随转: 随转的(逐项), 忙 });
  // 业务线选齐了按换线后的规则重取一次「一起转」；只换预览，不重置逐项（重置会和上面的预看来回打）
  const 带线 = 跨.齐 && 谁 ? JSON.stringify([谁, 随转的(逐项)]) : null;
  useEffect(() => {
    if (!带线) return;
    let 作废 = false;
    const [人, 随转] = JSON.parse(带线) as [string, string[]];
    取预览(人, { 确认: true, 随转 }).then((x) => { if (!作废) set预览({ 谁: 人, 说: 转走项目说法(x), 原: x }); }, () => {});
    return () => { 作废 = true; };
  }, [带线, 取预览]);
  const 原能发 = (自动中 || !!谁) && !等预览 && 原因齐 && (!要说明 || hasVisibleText(写));
  const 能发 = 原能发 && !忙 && !跨.缺话;
  /** 确认键为什么灰（T-0456）：和 能发 同一组条件 */
  const 灰因 = 忙 || 能发 ? null : 原能发 ? 跨.缺话 : 转让缺话({ 要选人: !自动中 && !谁, 等预览, 原因缺: 原因齐 ? null : 手填缺 ?? 原因缺话({ 选项: 原因选项, 叫: "转让原因" }, 选, 写), 要说明, 说明: 写 });
  const 说 = 自动中 ? 自动预览?.说 ?? null : 预览 && 预览.谁 === 谁 ? (预览.原 ? 转走项目说法(含勾选(预览.原, 逐项)) : 预览.说) : null;
  /** 「一起转」那格：还在取 / 取到了 */
  const 取到了 = 自动中 ? !!自动预览 : !!预览 && 预览.谁 === 谁;
  /** 原负责人自己有项目跟着走才给勾「留在项目组」 */
  const 可留 = !自动中 && !!预览 && 预览.谁 === 谁 && !!预览.原?.可留组;

  const 错线 = useLineFix(open, 分错线);
  async function 发错线() {
    const 话 = await 错线.交();
    if (话) set发出(话);
  }
  const 关着忙 = 忙 || 错线.忙;

  async function 发() {
    if (同事不给) return;
    const o = 列的候选.find((x) => x.value === 谁);
    if (!能发 || (!自动中 && !o)) return;
    set忙(true);
    set错("");
    let r: 转让结果;
    const 基 = 要说明 || 跨.确认.length ? { ...(要说明 ? { 说明: 写.trim(), 随转: 随转的(逐项) } : { 随转: 随转的(逐项) }), ...(跨.确认.length ? { 确认: 跨.确认 } : {}) } : undefined;
    const 因 = 要说明 ? null : 门槛 ? 规整手填原因(写) || null : 原因选项.length ? 合其他(选, 补) : null;
    try {
      r = 自动中 && 自动 ? await 自动.做(因, 向 ?? undefined) : await 做(o!, 因, 定向中 ? 向 ?? 限.唯一线 ?? undefined : undefined, 可留 && 留 ? { ...基, 留组: true } : 基);
    } catch (出错) {
      r = { ok: false, error: (await 登录失效话()) ?? 动作出错话(出错, "没转成，请稍后再试") };
    }
    set忙(false);
    if (!r.ok) { 跨.重查(); return void set错(r.error); }
    稿.存好了();
    if (r.话) return void set发出(r.话);
    onClose();
  }

  return (
    <Modal
      open={open}
      title={`客户转让 · ${客户名}`}
      width={480}
      onCancel={() => { if (!关着忙) onClose(); }}
      maskClosable={!关着忙}
      destroyOnHidden
      className="csq cd-transfer"
      footer={
        <div className="csq-foot">
          {发出 ? (
            <Button type="primary" onClick={onClose}>知道了</Button>
          ) : (
            <>
              <Button onClick={onClose} disabled={关着忙}>取消</Button>
              {错线.中 ? <Button type="primary" loading={错线.忙} disabled={!错线.理由.trim()} onClick={() => void 发错线()}>{错线.忙 ? "提交中" : "提交确认"}</Button> : <WhyOff why={灰因} placement="topRight"><Button type="primary" loading={忙} disabled={(!能发 && !忙) || !!同事不给} onClick={() => void 发()}>{自动中 ? "自动分配" : 要申请 ? "发起转让" : "转让"}</Button></WhyOff>}
            </>
          )}
        </div>
      }
    >
      {发出 ? (
        <div role="status" className="cd-transfer-sent">{发出}</div>
      ) : (
        <div className="cd-transfer-body">
          <LineFixKinds 态={错线} 停={关着忙} />
          {错线.中 ? <LineFixForm 态={错线} 停={错线.忙} /> : <>
          {同事不给 && <div className="cd-transfer-mut" data-testid="transfer-colleague-off">{同事不给}</div>}
          {提醒 && <div className="csq-err" role="note" data-testid="transfer-offboard-note">{提醒}</div>}
          {自动 && (
            <div className="cd-transfer-row">
              <span className="cd-transfer-k">方式</span>
              <div className="cd-transfer-v csq-chips" role="radiogroup" aria-label="分配方式">
                {(["指定", "自动"] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={法 === m} className="csq-chip" disabled={忙}
                    onClick={() => { set法(m); set错(""); }}>
                    {m}分配
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="cd-transfer-row">
            <span className="cd-transfer-k">转给</span>
            {自动中 ? (
              <div className="cd-transfer-v" data-testid="transfer-auto-note"><span className="cd-transfer-mut">{自动分配说明}</span></div>
            ) : !列的候选.length && 无候选话 ? (
              <div className="cd-transfer-v" data-testid="transfer-no-candidate"><span className="cd-transfer-mut">{无候选话}</span></div>
            ) : (
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="选接手人"
              options={标收回(列的候选, 放回过, true)}
              value={谁}
              onChange={(v: string) => { set谁(v); set逐项({}); }}
              aria-label="转给谁"
              disabled={忙}
              className="cd-transfer-v"
            />
            )}
          </div>
          {/* 指定分配的方向（P-转-26，11-18）：同下面自动那格，默认同一顺序、可改；换了方向，挑的人不在新方向里就清掉 */}
          {定向中 && (() => {
            const 默认 = 定向!.默认方向;
            return (
              <div className="cd-transfer-row">
                <span className="cd-transfer-k">分配方向</span>
                <div className="cd-transfer-v">
                  <Select className="dir-select-w120" placeholder="内贸 / 外贸" aria-label="分配方向" data-testid="transfer-direction" disabled={忙}
                    value={指定线 ?? undefined} options={(["内贸", "外贸"] as const).map((v) => ({ value: v, label: v, disabled: !!限.拦[v] }))}
                    onChange={(v: 线) => { set向(v); if (谁 && !按方向挑(定向!.候选表, v).includes(谁)) set谁(undefined); }} />
                  <div className={指定线 ? "cd-transfer-mut" : "cd-transfer-mut cd-transfer-warn"} data-testid="transfer-direction-why">
                    {向 && 向 !== 默认.线 ? `你改成了${向}（默认${默认.线 ? 方向来源说明(默认) : "不限"}）` : 默认.线 ? 方向来源说明(默认) : 区域未填提示}；{指定方向话(指定线)}
                  </div>
                  {限.唯一线 && <div className="cd-transfer-mut cd-transfer-warn" data-testid="transfer-direction-label">{限.拦[限.唯一线 === "内贸" ? "外贸" : "内贸"]}，{限.唯一线 === "内贸" ? "外贸" : "内贸"}不能选</div>}
                </div>
              </div>
            );
          })()}
          {/* 分配方向（11-18）：默认按客户区域 → 电话 → 我的事业部，可以改；改了才交，没改服务端按同一顺序算 */}
          {自动中 && 自动?.默认方向 !== undefined && (() => {
            const 默认 = 自动.默认方向 ?? { 线: null, 来源: "不限" as const };
            return (
              <div className="cd-transfer-row">
                <span className="cd-transfer-k">分配方向</span>
                <div className="cd-transfer-v">
                  <Select className="dir-select-w120" placeholder="内贸 / 外贸" aria-label="分配方向" data-testid="transfer-direction" disabled={忙}
                    value={限.唯一线 ?? 向 ?? 默认.线 ?? undefined} options={(["内贸", "外贸"] as const).map((v) => ({ value: v, label: v, disabled: !!限.拦[v] }))} onChange={(v: 线) => set向(v)} />
                  <div className={向 || 默认.线 ? "cd-transfer-mut" : "cd-transfer-mut cd-transfer-warn"} data-testid="transfer-direction-why">
                    {向 && 向 !== 默认.线 ? `你改成了${向}（默认${默认.线 ? 方向来源说明(默认) : "不限"}）` : 默认.线 ? 方向来源说明(默认) : 区域未填提示}
                  </div>
                  {限.唯一线 && <div className="cd-transfer-mut cd-transfer-warn" data-testid="transfer-direction-label">{限.拦[限.唯一线 === "内贸" ? "外贸" : "内贸"]}，{限.唯一线 === "内贸" ? "外贸" : "内贸"}不能选</div>}
                </div>
              </div>
            );
          })()}
          <div className="cd-transfer-row">
            <span className="cd-transfer-k">一起转</span>
            <div className="cd-transfer-v" data-testid="transfer-carry">
              {!自动中 && !谁 ? <span className="cd-transfer-mut">选了接手人再看</span> : !取到了 ? <span className="cd-transfer-mut">在看名下项目</span> : !说 ? (
                <span className="cd-transfer-mut">名下没有要一起转的项目</span>
              ) : (
                <>
                  <div className="cd-transfer-t">{说.标题}</div>
                  <ul className="cd-transfer-list">{说.行.map((l, i) => <li key={i} title={l}>{l}</li>)}</ul>
                  {说.还有 && <div className="cd-transfer-mut">{说.还有}</div>}
                  {说.留公海 && <div className="cd-transfer-mut">{说.留公海}</div>}
                  {说.留别线 && <div className="cd-transfer-mut">{说.留别线}</div>}
                  {说.同事 && <div className="cd-transfer-mut">{说.同事}</div>}
                  {说.同事行.length > 0 && <ul className="cd-transfer-list" data-testid="carry-colleague-list">{说.同事行.map((l, i) => <li key={i}>{l}</li>)}</ul>}
                  {说.同事还有 && <div className="cd-transfer-mut">{说.同事还有}</div>}
                </>
              )}
              {可留 && <button type="button" role="checkbox" aria-checked={留} className="csq-chip" disabled={忙} onClick={() => set留(!留)}>{要申请 ? "我留在项目组" : "原负责人留在项目组"}</button>}
            </div>
          </div>
          {(最近话 || 重复次数 !== undefined) && (
            <div className="cd-transfer-row" data-testid="transfer-ref">
              <span className="cd-transfer-k">参考</span>
              <ul className="cd-transfer-v cd-transfer-list cd-transfer-ref">
                {最近话 && <li><Tooltip title={最近话}><span>{最近话}</span></Tooltip></li>}
                {重复次数 !== undefined && <li>重复咨询 {重复次数} 次</li>}
              </ul>
            </div>
          )}
          {跨.块}
          {要说明 && (
            <div className="cd-transfer-row">
              <span className="cd-transfer-k">同事项目</span>
              <div className="cd-transfer-v">
                {预览?.原?.同事在推?.length ? <逐项选块 预览={预览.原} 选={逐项} 改={set逐项} 忙={忙} /> : <span className="cd-transfer-mut">没有同事在推的项目要选</span>}
              </div>
            </div>
          )}
          {要说明 && (
            <div className="cd-transfer-row">
              <span className="cd-transfer-k">原因</span>
              <div className="cd-transfer-v">{稿.提示}<说明框 缺={手填缺} 预览={最近话 && 说明预览 ? { ...说明预览, 最近跟进: undefined } : 说明预览} 值={写} 改={(v) => { set写(v); set错(""); }} 忙={忙} onEnter={() => void 发()} /></div>
            </div>
          )}
          {!自动中 && 谁 && 预览 && 预览.谁 === 谁 && !预览.原?.要说明 && !预览.没取到 && 要申请 && (
            <div className="cd-transfer-row">
              <span className="cd-transfer-k">同事项目</span>
              <div className="cd-transfer-v cd-transfer-mut" data-testid="transfer-colleague-note">同事在推的项目不随客户转；要带请上级在转让时勾。</div>
            </div>
          )}
          {等预览 && !门槛 && 原因选项.length > 0 && (
            <div className="cd-transfer-row" data-testid="transfer-why-pending">
              <span className="cd-transfer-k">原因</span>
              <div className="cd-transfer-v"><span className="cd-transfer-mut" aria-busy>正在确认原因怎么填</span></div>
            </div>
          )}
          {门槛 && !要说明 && (
            <div className="cd-transfer-row">
              <span className="cd-transfer-k">原因</span>
              <div className="cd-transfer-v">
                {稿.提示}
                <ReasonWrite 写={写} disabled={忙} on写={(v) => { set写(v); set错(""); }}
                  填写={{ 叫: "转让原因（必填）", 门槛, 来源: "转让", 提示: `写清为什么转，至少 ${门槛.字} 个字`, 草稿键: null /* 草稿由本框的 useFormDraft 留（稿），这里不另存 */ }} />
              </div>
            </div>
          )}
          {!门槛 && 原因选项.length > 0 && !要说明 && !等预览 && (
            <div className="cd-transfer-row">
              <span className="cd-transfer-k">原因</span>
              <div className="cd-transfer-v csq-why" role="radiogroup" aria-label="转让原因（可不选）">
                <div className="csq-chips">
                  {原因选项.map((o) => (
                    <button key={o} type="button" role="radio" aria-checked={选 === o} className="csq-chip" disabled={忙}
                      onClick={() => { set选(选 === o ? null : o); set错(""); if (o === 其他项) requestAnimationFrame(() => 写框.current?.focus()); }}>
                      {o}
                    </button>
                  ))}
                </div>
                {选 === 其他项 && 稿.提示}
                {选 === 其他项 && (
                  <Input ref={(r) => { 写框.current = r?.input ?? null; }} className="csq-other" maxLength={其他补充上限} showCount disabled={忙}
                    placeholder="具体是什么（必填）" aria-label="转让原因：其他的具体内容" value={补} onChange={(e) => set写(e.target.value)} />
                )}
              </div>
            </div>
          )}
          <div className="cd-transfer-cq">
            {自动中
              ? 自动分配生效话
              : 要申请 ? `${要审核 ? "先由直属上级审核，" : ""}接手人确认后生效，之前仍在你名下；${作废天数} 天不确认自动作废` : "转了马上换负责人，几秒内可以撤销"}
          </div>
          {错 && <div ref={错条} className="csq-err" role="alert">{错}<失效复制钮 话={错} /></div>}
          </>}
        </div>
      )}
    </Modal>
  );
}
