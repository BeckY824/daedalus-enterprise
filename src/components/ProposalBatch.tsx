"use client";

import { 批开始, 批结束 } from "@/lib/not-counted-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Checkbox } from "antd";
import { CheckOutlined, CloseOutlined, RightOutlined } from "@/components/icons";
import { motion } from "motion/react";
import { useSwapStore } from "@/components/swap-store";
import { 按日期近到远, 归改期 } from "@/lib/agent/plan-order";
import { 批能确认, 行标 } from "@/lib/swap-state";
import SwapBar from "@/components/SwapBar";
import ProposalCard, { 自动分整句, type 卡况, type 卡句柄 } from "@/components/ProposalCard";
import Shortcut from "@/components/Shortcut";
import { describeProposal, 可改字段表, type Proposal } from "@/lib/agent/proposals";
import { useBusiness } from "@/lib/business-client";
import { 建议结果 } from "@/lib/ai-jobs";
import { useMotionTheme } from "@/components/MotionTheme";
import { 真回车 } from "@/lib/enter-key";

/** 只有「换负责人」一格、企业版只能去客户页转让的卡：卡上办不了，不默认勾、也勾不上，免得挡住同批别的（T-1556） */
const 卡上办不了 = (p: Proposal) => p.kind === "update_customer" && !!p.换人须转让 && p.changes.every((c) => c.field === "salesOwnerName");

/**
 * 合并确认（2026-11-15）：同一轮回答出了 ≥2 张建议卡，收成一张「待确认 N 项」清单。
 *
 *   每行  一个勾 + 一行摘要（放不下省略号 + 悬停）+「改」：展开就是原来那张卡，字段就地改
 *   底部  「确认选中 N 项」（⌘↵），逐张调用卡片自己那套确认（applyProposal），不并发、不绕路
 *   写完  收成一行「已写入 N 项 · 撤销」；撤销逐张调用卡片自己那套撤销（undoProposal，只认本人、限时，规则一行没动）
 *
 * **人的决定一次都没少**：每一项写不写由那个勾说了算，底部那一下是人点的；没勾的那几张留着待确认，
 * 清单收成「已写入 N 项 · 还有 K 项待确认」，剩下的照样能勾、能确认。只有点「全部忽略」才算忽略。只有 1 张卡时不走这里，照旧单张确认（TurnView）。
 *
 * 卡片一直挂着（收起时只是藏起来）：草稿里改过的字段、记号恢复的状态都在卡里，卸掉就丢了。
 */
export default function ProposalBatch({ proposals: 原卡, 记号前缀, 报, 对话截图, 自动确认卡id }: {
  proposals: Proposal[];
  记号前缀: string;
  /** 首页粘贴直写认出的那一张跟进卡的 id：只有它自己点确认，同一轮的待办卡等人点（和单卡时一样，按卡 id 认） */
  自动确认卡id?: string;
  报?: (id: string, 况: 卡况) => void;
  /** 这一问带的截图原件（11-18）：只有一张新线索卡时交给它（几张新线索卡分不清截图是谁的，不猜） */
  对话截图?: File[];
}) {
  const b = useBusiness();
  const proposals = useMemo(() => 归改期(原卡), [原卡]); // 同一件下一步只让一张改日子（T-1418）
  /** 上一次「确认」里没写进去的项数：清单头下面就地说一句 */
  const [没写, set没写] = useState(0);
  const [跳过, set跳过] = useState(0);
  /** 这次确认里被服务端退回、换了卡面等人再点的（T-1373）：说「要再看」，不说跳过 */
  const [再看, set再看] = useState({ 记: 0, 看: 0, 留: 0 });
  const { 曲线, 时长 } = useMotionTheme();
  const 字段表 = 可改字段表(b);
  const 记号 = useCallback((p: Proposal) => `${记号前缀}:${p.id}`, [记号前缀]);
  const 只一张新线索 = proposals.filter((p) => p.kind === "add_lead").length === 1;
  /* 卡片报上来之前先按任务表里记着的结果画，免得重挂时清单闪一下 */
  const [况们, set况们] = useState<Record<string, 卡况>>(() =>
    Object.fromEntries(
      proposals.map((p) => {
        const 结果 = 建议结果(记号(p));
        return [p.id, { 状态: 结果 ?? "idle", 能确认: true, 缺: "", 能撤: false, 不可撤销: false } satisfies 卡况];
      }),
    ),
  );
  const [勾, set勾] = useState<Set<string>>(() => new Set(proposals.filter((p) => !卡上办不了(p)).map((p) => p.id)));
  const [展开, set展开] = useState<Set<string>>(() => new Set());
  const [看回执, set看回执] = useState(false);
  const [忙, set忙] = useState<"写入" | "撤销" | null>(null);
  const 句柄们 = useRef(new Map<string, 卡句柄>());
  const 报Ref = useRef(报);
  useEffect(() => {
    报Ref.current = 报;
  });

  const 交句柄 = useCallback((id: string, h: 卡句柄 | null) => {
    if (h) 句柄们.current.set(id, h);
    else 句柄们.current.delete(id);
  }, []);
  /* 同一位客户的卡一起换（T-0411）：换人状态收成一份（lib/swap-state），这里只发事件、读状态 */
  const 库 = useSwapStore(useMemo(() => proposals.map((p) => ({ id: p.id, kind: p.kind, customerId: p.customerId, 写: 建议结果(记号(p)) ?? undefined })), [proposals, 记号]));
  const { 状态: 换状态 } = 库;
  const 已占客户 = useRef(new Set<string>());
  const 已占项目 = useRef(new Map<string, string>());
  const 批 = useMemo(() => {
    const 计划卡 = new Set(proposals.filter((p) => p.kind === "add_plan").map((p) => p.id));
    // 按现在写给哪位客户数（换过的按换后的），忽略掉的不算
    const 同客多张 = (客户: string) => 库.读().卡们.filter((c) => 计划卡.has(c.id) && c.现 === 客户 && c.写 !== "denied").length > 1;
    return { 交句柄, 同换: 库, 已占客户, 已占项目, 同客多张 };
  }, [交句柄, 库, proposals]);
  const 收况 = useCallback((id: string, 况: 卡况) => {
    set况们((m) => ({ ...m, [id]: 况 }));
    报Ref.current?.(id, 况);
  }, []);

  const 况 = (p: Proposal) => 况们[p.id];
  const 在 = proposals.filter((p) => 况(p)?.状态 !== "denied");
  const 待 = 在.filter((p) => 况(p)?.状态 === "idle" || 况(p)?.状态 === "saving");
  const 写了 = 在.filter((p) => 况(p)?.状态 === "done");
  const 选中 = 待.filter((p) => 勾.has(p.id));
  const 选中缺 = 选中.filter((p) => !况(p)?.能确认);
  const 选中后果 = 选中.filter((p) => 况(p)?.后果);
  const 能确认 = !忙 && 批能确认(换状态, 选中.map((p) => p.id)) && 选中缺.length === 0;
  const 可撤 = 写了.filter((p) => 况(p)?.能撤);

  async function 确认() {
    if (!能确认) return;
    const 这批 = 按日期近到远(选中, (p) => p); // 近的先写进项目下一步（T-1364）
    set忙("写入");
    批开始(); // 这批里不算有效的沟通攒着，写完一起弹一次（T-0460）
    /** 按 提交() 的返回值认失败的那几张：渲染时的状态这会儿还没更新，靠不住 */
    const 败: string[] = [];
    const 跳: string[] = []; // 人在卡上取消了（如终止确认点「再想想」）：不算没写进去
    const 看: string[] = [];
    const 停客 = new Set<string>(); // 这位客户有计划卡被退回：同批其余计划卡这次不写（T-1418）
    const 留: string[] = [];
    try {
      // 逐张、按顺序：每张走它自己的 applyProposal，服务端每张各判一次权限
      for (const p of 这批) {
        const h = 句柄们.current.get(p.id);
        let 成 = false;
        const 客 = 库.读().卡们.find((c) => c.id === p.id)?.现; // 换过人的卡按现在选的那位认
        if (p.kind === "add_plan" && 客 && 停客.has(客)) { 留.push(p.id); continue; }
        try {
          const 果 = h ? await h.提交() : false;
          if (果 === "跳过") { 跳.push(p.id); continue; }
          if (果 === "再看") { 看.push(p.id); if (p.kind === "add_plan" && 客) 停客.add(客); continue; }
          成 = !!果;
        } catch {
          成 = false; // 卡片自己已经接住并写了原因；这里兜底，后面的卡照样往下走
        }
        if (!成) 败.push(p.id);
      }
    } finally {
      set忙(null);
      批结束();
    }
    // 没勾的不动：留着待确认，人可以接着勾、接着确认；只有点「全部忽略」才算忽略
    set展开(new Set([...败, ...跳, ...看, ...留]));
    // 没写进去的几项：清单头下面就地写一句，原因各写在卡上（原型 g.notice：不弹顶部提示）
    set没写(败.length);
    set跳过(跳.length);
    set再看({ 记: 这批.length - 败.length - 跳.length - 看.length - 留.length, 看: 看.length, 留: 留.length });
  }

  async function 撤销() {
    // 后写的先撤：同一个项目先后写了两次下一步的，倒着退才能一次退回原样
    const 这批 = 可撤.slice().reverse();
    if (!这批.length) return;
    set忙("撤销");
    let 成 = 0;
    try {
      for (const p of 这批) {
        try {
          if (await 句柄们.current.get(p.id)?.撤销()) 成 += 1;
        } catch {
          /* 卡片自己报了错；接着撤下一张 */
        }
      }
    } finally {
      set忙(null);
    }
    // 撤成的那几项原地回到「待确认」，不再弹提示；有没撤成的，回执摊开，原因在各自那一行上
    set看回执(成 < 这批.length);
  }

  if (在.length === 0) return null;
  const 有写 = 写了.length > 0;
  const 有待 = 待.length > 0;
  const 已写摘要 = 写了.map((p) => 况(p)?.结果话 ?? describeProposal(p, b.customer, 字段表, b)).join("；");

  /* 待确认和写完两种样子用同一棵树：卡片挂在同一个位置上，换样子时不重挂（重挂会丢掉卡里刚建的那些记号） */
  return (
    <motion.div
      className={`pbat${有待 ? "" : " pbat-done"}`}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 时长.base, ease: 曲线.ease }}
      onKeyDown={(e) => {
        if (有待 && (e.metaKey || e.ctrlKey) && 真回车(e)) {
          e.preventDefault();
          void 确认();
        }
      }}
    >
      {有写 ? (
        <motion.div key="done" className="pbat-done-h" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 时长.morph, ease: 曲线.morph }}>
          <span className="prop-seal">
            <CheckOutlined /> 已写入 {写了.length} 项
          </span>
          <span className={`pbat-done-t${有待 ? " is-left" : ""}`} title={有待 ? undefined : 已写摘要}>
            {有待 ? `还有 ${待.length} 项待确认` : 已写摘要}
          </span>
          {可撤.length > 0 && (
            <button type="button" className="cli-link" onClick={() => void 撤销()} disabled={!!忙}>
              {忙 === "撤销" ? "撤销中…" : 可撤.length === 写了.length ? "撤销" : `撤销其中 ${可撤.length} 项`}
            </button>
          )}
          <button type="button" className="cli-link pbat-more" aria-expanded={看回执} onClick={() => set看回执((v) => !v)}>
            {看回执 ? "收起" : "逐项看"}
          </button>
        </motion.div>
      ) : (
        <div className="pbat-h">
          <span className="prop-tag">AI 草稿</span>
          <span className="pbat-h-t">待确认 {待.length} 项</span>
        </div>
      )}
      {有待 && <SwapBar 同换={库} />}
      {没写 > 0 && 有待 && (
        <div className="prop-err" role="alert">
          有 {没写} 项没确认写成，原因写在卡上
        </div>
      )}
      {再看.看 > 0 && 有待 && (
        <div className="prop-err" role="status" data-testid="pbat-again">
          记下 {再看.记} 张，{再看.看} 张要再看{再看.留 > 0 && `，同一客户另 ${再看.留} 张计划先没写`}
        </div>
      )}
      {跳过 > 0 && 有待 && (
        <div className="prop-err" role="status">
          {跳过} 项已跳过，没写，原因在卡上
        </div>
      )}
      {proposals.map((p, i) => {
        const c = 况(p);
        const 已写 = c?.状态 === "done";
        // 换人后摘要里的客户名跟标签、实际写入的是同一位（行标取状态里那位的名字）
        const 现名 = 行标(换状态, p.id).文?.split(" · ")[0];
        const 摘要 = describeProposal(现名 && "customerName" in p ? ({ ...p, customerName: 现名 } as Proposal) : p, b.customer, 字段表, b);
        const 开 = 展开.has(p.id);
        /* 写进去的那几张收在「已写入 N 项」那一行里，点「逐项看」才露回执；待确认的照常一行一项 */
        return (
          <div key={p.id} className={`pbat-row${已写 ? " is-done" : ""}${!已写 && !勾.has(p.id) ? " is-off" : ""}`} hidden={c?.状态 === "denied" || (已写 && !看回执)}>
            {!已写 && (
              <div className="pbat-li">
                <Checkbox
                  checked={勾.has(p.id)}
                  disabled={!!忙 || 卡上办不了(p)}
                  aria-label={`确认这一项：${摘要}`}
                  onChange={(e) =>
                    set勾((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(p.id);
                      else n.delete(p.id);
                      return n;
                    })
                  }
                />
                <span className="pbat-n" title={p.reason ? `${摘要}\n${p.reason}` : 摘要}>
                  {摘要}
                </span>
                {(() => { const 标 = 行标(换状态, p.id); return 标.文 !== undefined && <span className="pbat-tag" data-testid="pbat-who">{标.没核对重名 ? `${标.文 || (p as { customerName?: string }).customerName || "这位客户"} · 没核对重名` : 标.文}</span>; })()}
                {c?.后果 && <span className="pbat-tag pbat-tag-warn">确认后自动分出去</span>}
                {c?.不可撤销 && <span className="pbat-tag pbat-tag-warn">{p.kind !== "customer_delete" ? "不可撤销" : p.走申请 ? "要管理员同意" : "删后进回收站"}</span>}
                {c && !c.能确认 && c.缺 && (
                  <span className="pbat-tag" title={c.缺}>
                    {c.缺}
                  </span>
                )}
                <button
                  type="button"
                  className="cli-link pbat-edit"
                  aria-expanded={开}
                  aria-label={`${开 ? "收起" : "展开"}第 ${i + 1} 项`}
                  onClick={() =>
                    set展开((s) => {
                      const n = new Set(s);
                      if (n.has(p.id)) n.delete(p.id);
                      else n.add(p.id);
                      return n;
                    })
                  }
                >
                  {开 ? "收起" : 卡上办不了(p) ? "看" : "改"} <RightOutlined className={`pbat-chev${开 ? " is-open" : ""}`} />
                </button>
              </div>
            )}
            <div className="pbat-card" hidden={已写 ? !看回执 : !开}>
              <ProposalCard proposal={p} 记号={记号(p)} 报={收况} 批={批} 自动确认={!!自动确认卡id && 自动确认卡id === p.id && p.kind === "add_followup"} {...(p.kind === "add_lead" && 只一张新线索 ? { 对话截图 } : {})} />
            </div>
          </div>
        );
      })}
      {有待 && (
        <div className="prop-foot">
          <button type="button" className="prop-ok" onClick={() => void 确认()} disabled={!能确认}>
            <CheckOutlined /> {忙 === "写入" ? "写入中…" : `确认选中 ${选中.length} 项${选中后果.length ? `（${选中后果.length} 项自动分出去）` : ""}`}
          </button>
          <button type="button" className="prop-no" disabled={!!忙} onClick={() => 待.forEach((p) => 句柄们.current.get(p.id)?.忽略())}>
            <CloseOutlined /> 全部忽略
          </button>
          {/* 后果整句写在屏上（不只放悬停）：⌘↵ 之前人就看得见 */}
          {选中后果.length > 0 && <span className="prop-consequence">{自动分整句(选中后果.length, true)}</span>}
          <span className="prop-note">
            {选中.length === 0 ? (待.every(卡上办不了) ? "这几项卡上办不了，请到客户页点「客户转让」" : "一项都没选") : 选中缺.length ? `${选中缺.length} 项还没填完，点「改」补上` : <Shortcut>没勾的留着待确认 · 确认前不会写入任何数据 · ⌘↵</Shortcut>}
          </span>
        </div>
      )}
    </motion.div>
  );
}
