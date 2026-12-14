"use client";

import { 记一次使用 } from "@/lib/use-count-client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Modal, Tooltip } from "antd";
import AiWait from "@/components/AiWait";
import { AI卡说明, 友好错误话, 是资料不够, 是生成中, type AI卡种 } from "@/lib/ai-card-entry";
import { AI卡键, 取上次结果, 当前代, 写上次结果 } from "@/lib/ai-card-memory";
import { fmtDateTime } from "@/lib/utils";
import { 项目复盘卡Action } from "../review-card-actions";
import { generatePrebrief } from "../../agent/prebrief-actions";

/**
 * 项目详情上的「AI 复盘」（已结束的项目）/「战前速览」（进行中的项目）入口（1213A）。
 * 点了才生成，不自动跑（每次都要花模型钱）；一层弹窗，五种状态：还没生成、生成中、失败、资料不够、结果（可重新生成）。
 * 摆不摆由服务端算好（load.ts 的 AI卡入口 = 与动作同一判断）；动作本身仍会再判一遍，被拒的话原样说给人听。
 * 动作没有存结果：「上次结果」只在这次打开页面期间留着（同一个项目再点开还能看到，刷新页面就没了）。
 */
type 复盘卡数据 = { 结论: string; 关键节点: string[]; 卡点: string[]; 下次可以怎么做: string[] };
type 速览数据 = { 一句话现状: string; 上次聊到: string; 对方关注点: string[]; 这次建议问: string[]; 风险提醒: string[] };
type 状态 =
  | { 种: "空" }
  | { 种: "生成中"; 起: number }
  | { 种: "失败"; 话: string }
  | { 种: "资料不够"; 话: string }
  | { 种: "在忙"; 话: string }
  | { 种: "结果"; 复盘?: 复盘卡数据; 速览?: 速览数据; 于: Date; 提示?: { 话: string; 忙: boolean } };

/**
 * 本次打开页面期间的上次结果：键 = 用户 id + 种 + 项目（lib/ai-card-memory.ts），刷新页面即清，退出登录 / 换人也清；
 * 清之前发出去、清之后才回来的结果不写入。
 */

const 叫法: Record<AI卡种, { 钮: string; 题: string; 说明: string; 生成: string; 在做: string }> = {
  复盘: { 钮: "AI 复盘", 题: "AI 复盘", 说明: "按这个项目的节点变更、沟通和卡点，写一张复盘卡：这一单怎么走到这里、卡在哪、下次怎么做。", 生成: "生成复盘", 在做: "正在读这个项目的记录并写复盘" },
  速览: { 钮: "战前速览", 题: "战前速览", 说明: "见客户或打电话前，用一分钟看清现状、上次聊到什么、这次建议问什么。", 生成: "生成速览", 在做: "正在读这个项目和客户的记录并写速览" },
};

function 一组(标题: string, 条: readonly string[]): ReactNode {
  return (
    <section className="aicard-sec">
      <h4 className="aicard-h">{标题}</h4>
      {条.length ? <ul className="aicard-list">{条.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="aicard-p">—</p>}
    </section>
  );
}
function 一句(标题: string, 话: string): ReactNode {
  return (
    <section className="aicard-sec">
      <h4 className="aicard-h">{标题}</h4>
      <p className="aicard-p">{话.trim() || "—"}</p>
    </section>
  );
}

export default function AiCardEntry({ 种, projectId, 项目名, 用户id }: { 种: AI卡种; projectId: string; 项目名: string; 用户id: string }) {
  const 键 = AI卡键(用户id, 种, projectId);
  const [开, set开] = useState(false);
  const [状态, set状态] = useState<状态>(() => (取上次结果(键) as Extract<状态, { 种: "结果" }> | undefined) ?? { 种: "空" });
  const 在世 = useRef(true);
  const 跑号 = useRef(0);
  const 区 = useRef<HTMLDivElement>(null);
  useEffect(() => { 在世.current = true; return () => { 在世.current = false; }; }, []);
  const 话 = 叫法[种];
  const 忙 = 状态.种 === "生成中";

  async function 生成() {
    if (忙) return;
    const 号 = ++跑号.current;
    const 发出时的代 = 当前代();
    const 前 = 状态.种 === "结果" ? { ...状态, 提示: undefined } : null;
    set状态({ 种: "生成中", 起: Date.now() });
    // 点「生成」的那个按钮随状态换掉：焦点先落到结果区容器上，不丢到页面顶（读屏和键盘用户都不会迷路）
    区.current?.focus();
    let 出: 状态;
    try {
      if (种 === "复盘") {
        const r = await 项目复盘卡Action(projectId);
        出 = r.ok ? { 种: "结果", 复盘: r.卡, 于: new Date() } : 是资料不够("复盘", r.error) ? { 种: "资料不够", 话: r.error } : 是生成中(r.error) ? { 种: "在忙", 话: r.error } : { 种: "失败", 话: 友好错误话(r.error) };
      } else {
        const r = await generatePrebrief({ projectId });
        出 = r.ok ? { 种: "结果", 速览: r.速览, 于: new Date() } : 是资料不够("速览", r.error) ? { 种: "资料不够", 话: r.error } : 是生成中(r.error) ? { 种: "在忙", 话: r.error } : { 种: "失败", 话: 友好错误话(r.error) };
      }
    } catch {
      出 = { 种: "失败", 话: 友好错误话(null) };
    }
    // 重新生成没成：保留上一份，上面加一句话（失败话不带模型名；「正在生成中」不是失败，不带重试）
    if (前 && (出.种 === "失败" || 出.种 === "在忙")) 出 = { ...前, 提示: { 话: 出.话, 忙: 出.种 === "在忙" } };
    const 写进去 = 出.种 !== "结果" || 写上次结果(键, 出, 发出时的代);
    // 退出 / 换人后才回来的在途结果：不写记忆，这个组件也回到「还没生成」，不挂在「生成中」上
    if (在世.current && 号 === 跑号.current) set状态(写进去 ? 出 : { 种: "空" });
  }

  /** 关弹窗：「在忙」「资料不够」是当时那一刻的话，清回「还没生成」，再开能重试；生成中、失败、结果原样留着 */
  function 关弹窗() {
    set开(false);
    set状态((s) => (s.种 === "在忙" || s.种 === "资料不够" ? { 种: "空" } : s));
  }

  const 结果体 = (s: Extract<状态, { 种: "结果" }>) => (
    <div className="aicard-body" data-testid="ai-card-result" role="region" aria-label={`${话.题}结果`} tabIndex={0}>
      {s.提示 && (s.提示.忙 ? <div className="aicard-msg" role="status" data-testid="ai-card-busy">{s.提示.话}</div> : <div className="aicard-msg is-warn" role="alert" data-testid="ai-card-regen-failed">{s.提示.话}</div>)}
      {s.复盘 && (<>{一句("结论", s.复盘.结论)}{一组("关键节点", s.复盘.关键节点)}{一组("卡点", s.复盘.卡点)}{一组("下次可以怎么做", s.复盘.下次可以怎么做)}</>)}
      {s.速览 && (<>{一句("一句话现状", s.速览.一句话现状)}{一句("上次聊到", s.速览.上次聊到)}{一组("对方关注点", s.速览.对方关注点)}{一组("这次建议问", s.速览.这次建议问)}{一组("风险提醒", s.速览.风险提醒)}</>)}
      <div className="aicard-foot-row">
        <span className="aicard-muted">生成于 {fmtDateTime(s.于)}（本次打开页面内有效）</span>
        {!s.提示?.忙 && <Button size="small" onClick={() => void 生成()} data-testid="ai-card-regen">重新生成</Button>}
      </div>
    </div>
  );

  return (
    <>
      <Button type="text" size="small" onClick={() => { 记一次使用(种 === "复盘" ? "review-open" : "prebrief-open"); set开(true); }} data-testid={`ai-card-open-${种 === "复盘" ? "review" : "prebrief"}`} aria-haspopup="dialog">{话.钮}</Button>
      <Modal open={开} title={话.题} footer={null} width="min(560px, calc(100vw - 32px))" onCancel={关弹窗} className="aicard-modal">
        <div className="aicard-name">
          <Tooltip title={项目名}><span className="aicard-name-t">{项目名 || "—"}</span></Tooltip>
        </div>
        <div ref={区} tabIndex={-1} aria-live="polite" className="aicard-live" data-testid="ai-card-live">
        {状态.种 === "空" && (
          <div className="aicard-body">
            <p className="aicard-p">{话.说明}</p>
            <Button type="primary" onClick={() => void 生成()} data-testid="ai-card-gen">{话.生成}</Button>
          </div>
        )}
        {状态.种 === "生成中" && (
          <div className="aicard-body" data-testid="ai-card-running"><AiWait 在做={话.在做} 起={状态.起} /></div>
        )}
        {状态.种 === "失败" && (
          <div className="aicard-body" data-testid="ai-card-failed">
            <div className="aicard-msg is-warn" role="alert">{状态.话}</div>
            <Button onClick={() => void 生成()} data-testid="ai-card-retry">重试</Button>
          </div>
        )}
        {状态.种 === "在忙" && (
          <div className="aicard-body" data-testid="ai-card-busy-only">
            <div className="aicard-msg" role="status">{状态.话}</div>
          </div>
        )}
        {状态.种 === "资料不够" && (
          <div className="aicard-body" data-testid="ai-card-nodata">
            <div className="aicard-msg" role="status">{状态.话}</div>
          </div>
        )}
        {状态.种 === "结果" && 结果体(状态)}
        </div>
        <p className="aicard-note">{AI卡说明}</p>
      </Modal>
    </>
  );
}
