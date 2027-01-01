"use client";
/**
 * 首页置顶「新分到你的线索，可以放弃（豁免）」（11-21，客户「放到首页之类的，用最短的路径让销售触达」）：
 * 每条此刻能放弃的新分到我的线索一行：线索名 + 离超时还剩多久 +「去跟进」「放弃（豁免）」。数据 lib/enterprise/lead-giveup.ts 我能放弃的
 * （只查本人、一批判，开关关 / 本月用过 / 没资格 = 空，不画）。
 * 「放弃（豁免）」在首页原地弹同一个放弃框（projects/[id]/GiveUpDialog）；成了这一行消失，顶上说一句「已放弃，转给 某某」。
 * 方案 C（12-07）：纯白单行条 = 琥珀胶囊「新分到你」+ 名字 · 时限 + ⓘ（放弃规则）+ 右侧浅雾灰「去跟进」「放弃（豁免）」；
 *   同时多条汇总成一行「N 条新分到你 · 查看并处理 (N) ▾」，点开才逐条列（同类提示最多占一行）。手机 390 同样单行，名字省略、全文在 ⓘ
 */
import { DownOutlined, UpOutlined } from "@/components/icons";
import { useContext, useState } from "react";
import { 摘要中 } from "@/components/home-summary-context";
import { useRouter } from "next/navigation";
import { useNavGo } from "@/lib/nav-pending";
import { Alert } from "antd";
import { SchemeAct, SchemeChip, InfoTip } from "@/components/SchemeC";
import { 次数话, 豁免成了话, type 我能放弃的线索 } from "@/lib/enterprise/lead-giveup-core";
import { 点开即读 } from "@/lib/enterprise/notice-seen";
import { 数据失效事件 } from "@/lib/page-fresh";
import GiveUpDialog from "@/components/project/GiveUpDialog";

export default function GiveUpHomeTodo({ 们 }: { 们: readonly 我能放弃的线索[] | null | undefined }) {
  const router = useRouter();
  /** 去别的页 / 详情：等新页时顶上的条亮（lib/nav-pending.ts） */
  const 去页 = useNavGo();
  const [走了, set走了] = useState<ReadonlySet<string>>(() => new Set());
  const [开, set开] = useState<string | null>(null);
  const [成, set成] = useState<string | null>(null);
  const [展, set展] = useState(false);
  // 在首页摘要条里（点了「查看全部」）：逐条平铺，不再套一层汇总
  const 平铺 = useContext(摘要中);
  const 剩 = (们 ?? []).filter((x) => !走了.has(x.projectId));
  // 只剩 1 条（或没了）时展开状态复位：之后又来多条，汇总回到收起
  if (展 && 剩.length <= 1) set展(false);
  if (!剩.length && !成) return null;
  const 正放 = 剩.find((x) => x.projectId === 开);
  const 行 = (x: 我能放弃的线索, 面板?: boolean) => (
    <div className={面板 ? "sc-panel-row home-giveup-row" : "sc-bar home-giveup-row"} key={x.projectId} data-testid="home-giveup-row">
      {面板 ? null : <SchemeChip kind="warn">新分到你</SchemeChip>}
      <span className="sc-bar-text home-giveup-t"><b className="home-giveup-name">{x.name}</b><span className="sc-bar-sub" data-testid="home-giveup-left">{x.时限话}</span></span>
      <InfoTip text={`${x.name} · ${x.时限话} · 跟不了可以豁免，${次数话(x.次)}`} />
      <span className="sc-bar-act home-giveup-a">
        <SchemeAct onClick={() => { 点开即读("分给我的线索", x.projectId); 去页.push(x.项目去 ?? `/projects/${encodeURIComponent(x.projectId)}`); }} testid="home-giveup-go">去跟进</SchemeAct>
        <SchemeAct 次 onClick={() => { 点开即读("分给我的线索", x.projectId); set成(null); set开(x.projectId); }} testid="home-giveup-open">豁免</SchemeAct>
      </span>
    </div>
  );
  return (
    <section className="home-giveup" aria-label="新分到你的线索，可以豁免" data-testid="home-giveup">
      {成 && (
        <Alert type="success" showIcon closable className="home-giveup-done" title={成} onClose={() => set成(null)} data-testid="home-giveup-done" />
      )}
      {/* 单条用 map 出（同 sc-panel 里那支）：直接摆一个带 key 的元素时，放弃成功后旧行 DOM 没被摘掉（React 19.2.8 实测），首页会留一行幽灵 */}
      {(平铺 || 剩.length === 1) && 剩.map((x) => 行(x))}
      {!平铺 && 剩.length > 1 && (
        <>
          <div className="sc-bar home-giveup-sum" data-testid="home-giveup-sum">
            <SchemeChip kind="warn">新分到你</SchemeChip>
            <span className="sc-bar-text">{剩.length} 条新分到你的线索，可以豁免</span>
            <span className="sc-bar-act"><SchemeAct onClick={() => set展((v) => !v)} testid="home-giveup-toggle">查看并处理 ({剩.length}) {展 ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}</SchemeAct></span>
          </div>
          {展 && <div className="sc-panel home-giveup-panel">{剩.map((x) => 行(x, true))}</div>}
        </>
      )}
      {正放 && (
        <GiveUpDialog
          key={正放.projectId}
          projectId={正放.projectId} 开 次={正放.次} 关={() => set开(null)} 判无效去={正放.项目去 ?? `/projects/${encodeURIComponent(正放.projectId)}`}
          成={(接手人, r) => {
            set走了((原) => new Set([...原, 正放.projectId]));
            set开(null);
            set成(`「${正放.name}」${豁免成了话(接手人, r.退待分配)}${r.退待分配 ? "" : "；已给你记 1 条待补"}`);
            // 首页别的待办（待回复客户、超时）里也有这条：重拉一遍
            router.refresh();
            // 豁免那个动作有意不 revalidate：另发一次，铃铛和消息页跟着换（页已新：不整页重刷）
            window.dispatchEvent(new CustomEvent(数据失效事件, { detail: { 页已新: true } }));
          }}
        />
      )}
    </section>
  );
}
