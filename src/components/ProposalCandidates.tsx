"use client";

import { useEffect, useRef, useState } from "react";
import { 取候选客户们, 取换人现值, type 候选客户们 } from "@/app/(app)/dashboard/candidates";
import type { Proposal } from "@/lib/agent/proposals";
import { 是项目卡 } from "@/lib/agent/project-proposals";

/**
 * T-0392 首页 AI 确认卡：命中的客户有重名 / 很像的几位时，卡上写客户编号并列出其余候选（最多 5 位，服务端按我看得见的范围给），可换人再确认。
 * 没重名什么都不画、不多一步。候选总是按最初出卡的那位取；换人后记着最初那位（换自），applyProposal 再核「这位还在候选里、我看得见」，
 * 写入以点的那位为准。现值（卡出来时那位的旧值）换人后作废，由服务端取新这位此刻的现值重新带上（取换人现值），改档案 / 改状态照旧核被同事改过。
 */
const 能换的种类 = ["set_status", "add_followup", "add_plan", "update_customer", "add_contract"];
export const 可换人的卡 = (p: Proposal): boolean => 能换的种类.includes(p.kind) && !!p.customerId;

/** 取候选最多等这么久：超时按「没查到有没有重名」放开，之后才回来的结果不再改卡 */
export const 取候选超时毫秒 = 8000;

/** 合并确认清单里：一张卡换了人，同一次回答里原来指同一位的卡跟着换（T-0411）。令 = 最近一次人点的那次换人 */
export type 换令 = { n: number; 来自: string; 原: string; 前: string; 前文: string; id: string; 文: string; 限?: readonly string[] };
export type 同换 = { 令: 换令 | null; 报换: (来自: string, 原: string, 前: string, 前文: string, id: string, 文: string) => void; 跟完: (id: string, 成?: boolean) => void; /** 还有卡在跟着换：先别再点换人，等它们落定 */ 在换?: boolean; 报取中?: (id: string, 取: boolean) => void };

export default function ProposalCandidates({ 原, 现, 忙, 换, 报忙, 自己, 同换, 报文 }: { 原: string; 现: Proposal; 忙: boolean; 换: (p: Proposal) => void; 报忙?: (忙: boolean, 没查到?: boolean) => void; 自己?: string; 同换?: 同换; 报文?: (文: string | null) => void }) {
  const [候选, set候选] = useState<候选客户们 | null>(null);
  /** 候选还没取回来：这段时间不许确认（不知道有没有重名，点了可能写错人） */
  const [取候选中, set取候选中] = useState(true);
  const [候选没查到, set候选没查到] = useState(false);
  const [取中, set取中] = useState(false);
  const [话, set话] = useState("");
  /** 连点两位：只认最后一次点的，先回来的旧结果不许盖掉新的 */
  const 序 = useRef(0);
  /** 卡上最新的样子：取现值回来时在这上面改，不用点之前的旧样子盖掉期间改的格 */
  const 现Ref = useRef(现);
  useEffect(() => { 现Ref.current = 现; });
  useEffect(() => {
    let 完 = false;
    const 收 = (做: () => void) => { if (完) return; 完 = true; clearTimeout(钟); 做(); };
    const 钟 = setTimeout(() => 收(() => { set候选没查到(true); set取候选中(false); }), 取候选超时毫秒);
    取候选客户们(原).then(
      (r) => 收(() => { set候选(r); set取候选中(false); }),
      () => 收(() => { set候选没查到(true); set取候选中(false); }),
    );
    return () => { 完 = true; clearTimeout(钟); };
  }, [原]);
  const 在忙 = 取候选中 || 取中;
  useEffect(() => { 报忙?.(在忙, 候选没查到); }, [在忙, 候选没查到, 报忙]);
  useEffect(() => () => 报忙?.(false, false), [报忙]);
  const 要现值 = 现.kind === "update_customer" || 现.kind === "set_status";
  async function 换成(id: string, 文: string, 跟随 = false) {
    if (现.kind === "add_lead" || 现.kind === "update_channel" || 是项目卡(现.kind)) return false;
    const 我的序 = ++序.current;
    set话("");
    const 前 = 现Ref.current.customerId ?? 原;
    const 前文 = (候选 ? [{ id: 原, 文: 候选.本人 }, ...候选.候选] : []).find((c) => c.id === 前)?.文 ?? "";
    /** 在卡上此刻的样子上换人（取现值要等一会儿，期间人可能改了别的格，不能拿点之前的旧样子盖回去） */
    const 换后 = (底: Proposal) => {
      const { 现值: _现值, ...余 } = 底 as Proposal & { 现值?: unknown };
      void _现值;
      const 新 = { ...余, customerId: id, customerName: 文.split(" · ")[0] } as Proposal & { 换自?: string; projectId?: string };
      if (id === 原) delete 新.换自;
      else 新.换自 = 原;
      delete 新.projectId; // 关联项目是按客户取的，换人要重选
      return 新;
    };
    let 新 = 换后(现Ref.current);
    // 改档案 / 改状态：换人后由服务端取这位此刻的现值带上，写入前照旧核「出卡后被同事改过」（换回最初那位也重取，保证是此刻的）
    if (要现值) {
      set取中(true);
      const 结果 = await 取换人现值(原, id).catch(() => null);
      if (我的序 !== 序.current) return false; // 后点的那位在途：这次的结果作废
      set取中(false);
      if (!结果 || !("值" in 结果)) {
        set话(结果 && "话" in 结果 ? `没换成，还是原来那位：${结果.话}` : "没换成，还是原来那位");
        return false;
      }
      新 = 换后(现Ref.current);
      (新 as Proposal & { 现值?: Record<string, string> }).现值 = 结果.值;
    }
    换(新);
    if (!跟随 && 自己) 同换?.报换(自己, 原, 前, 前文, id, 文);
    return true;
  }
  const 报取中 = 同换?.报取中;
  useEffect(() => { if (!自己 || !取中) return; 报取中?.(自己, true); return () => 报取中?.(自己, false); }, [自己, 取中, 报取中]);
  const 换成Ref = useRef(换成);
  useEffect(() => { 换成Ref.current = 换成; });
  const 全们 = 候选 ? [{ id: 原, 文: 候选.本人 }, ...候选.候选] : [];
  const 当前文 = 候选 ? (全们.find((c) => c.id === 现.customerId) ?? 全们[0]).文 : null;
  useEffect(() => { 报文?.(当前文); }, [当前文, 报文]);
  useEffect(() => () => 报文?.(null), [报文]);
  /** 同一次回答里别的卡换了人、原来指的和我是同一位：我也换（还没确认的才换；换不成只在我这张上说明） */
  const 同换Ref = useRef(同换);
  useEffect(() => { 同换Ref.current = 同换; });
  useEffect(() => () => { if (自己) 同换Ref.current?.跟完(自己); }, [自己]);
  const 令 = 同换?.令;
  const 跟过 = useRef(同换?.令?.n ?? 0); // 确认后撤销会重新挂上：之前那次换人不算给它的
  const 忙卡 = 忙;
  useEffect(() => {
    if (!令 || !自己 || 令.n === 跟过.current) return;
    // 只跟「最初指同一位」且「现在和点的那张换之前指同一位」的卡；回退令还限定在当时跟过的那几张
    if (令.来自 === 自己 || 令.原 !== 原 || 现.customerId !== 令.前 || (令.限 && !令.限.includes(自己))) { 跟过.current = 令.n; 同换?.跟完(自己); return; }
    const 完 = (成 = false) => 同换?.跟完(自己, 成);
    if (取候选中) return; // 候选还在取：取回来再跟
    跟过.current = 令.n;
    if (忙卡) { 完(); return; }
    if (!候选) { if (候选没查到) queueMicrotask(() => set话("这张卡没跟着换：没查到有没有重名")); 完(); return; }
    if (现.customerId === 令.id) { 完(true); return; }
    if (!全们.some((c) => c.id === 令.id)) { queueMicrotask(() => set话("这张卡没跟着换：这位不在这张卡的候选里")); 完(); return; }
    void 换成Ref.current(令.id, 令.文, true).then(完, () => 完());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [令, 候选, 候选没查到, 取候选中]);
  if (!候选) return 候选没查到 ? <div className="prop-cand-hint" data-testid="prop-cand-fail">没查到有没有重名</div> : null;
  const 全 = [{ id: 原, 文: 候选.本人 }, ...候选.候选];
  const 当前 = 全.find((c) => c.id === 现.customerId) ?? 全[0];
  const 其余 = 全.filter((c) => c.id !== 当前.id);
  return (
    <div className="prop-cand" data-testid="prop-cand">
      <div className="prop-cand-now" data-testid="prop-cand-now">客户：{当前.文}</div>
      <div className="prop-cand-hint">还有 {其余.length} 位重名 / 很像的，不是这位可以换：</div>
      {其余.map((c) => (
        <button key={c.id} type="button" className="cli-link prop-cand-pick" data-testid="prop-cand-pick" disabled={忙 || 同换?.在换} onClick={() => 换成(c.id, c.文)}>
          {c.文}
        </button>
      ))}
      {话 && <div className="prop-err prop-err-inline" data-testid="prop-cand-fail">{话}</div>}
    </div>
  );
}
