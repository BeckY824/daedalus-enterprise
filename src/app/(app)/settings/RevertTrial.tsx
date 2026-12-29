"use client";
/**
 * 设置 → 项目模式里两处只读 / 回退的小件（C-05、C-02）：
 *   RequiredTrialBar：改了必填清单、还没保存时，显示「改后有 N 个在推项目卡在这一步会被拦」，能点开看前 20 条项目名（不改保存逻辑）
 *   RevertLastCard：组织规则 / 必填清单 / 里面的开关，只回最近一次；回之前先弹差异和必填试算，回退本身服务端留一行日志
 * 回退的两个动作走 props 传进来（同 导出拦截），这个文件不直接引服务端文件；试算走只读接口，不占 Server Action 的队（T-1551）
 */
import { useEffect, useRef, useState } from "react";
import { Button, Card } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { dayjs } from "@/lib/utils";
import type { 试算答, 试算结果 } from "@/lib/project/required-trial";
import type { 预览回退Action, 回退上一版Action } from "./revert-trial-actions";

export type 回退动作 = { 预览: typeof 预览回退Action; 执行: typeof 回退上一版Action; /** 读不出可回的上一版时的白话原因：有就把按钮置灰 */ 不能回?: string };

/** 试算结果几行字：总数 + 各节点；名单另放 */
function 试算话(r: 试算结果): string {
  if (!r.总数) return r.只算了 != null ? `按前 ${r.只算了} 个在推项目算，改后没有被拦的（还有 ${(r.共 ?? r.只算了) - r.只算了} 个没算）。` : "按现在的数据，改后没有在推项目会被拦。";
  return `改后${r.只算了 != null ? "至少" : ""}有 ${r.总数} 个在推项目卡在这一步会被拦（${r.各节点.map((x) => `${x.节点} ${x.数} 个`).join("、")}）。`;
}

function 名单({ r }: { r: 试算结果 }) {
  return (
    <div data-testid="试算名单">
      <ol className="set-trial-list">
        {r.前几条.map((x) => (
          <li key={x.id} title={`${x.节点} · 还差 ${x.还差.join("、")} · ${x.名}`}>
            <span className="set-trial-row">
              <span className="set-trial-node">{x.节点} · 还差 {x.还差.join("、")} · </span>
              <span className="set-trial-name">{x.名}</span>
            </span>
          </li>
        ))}
      </ol>
      {r.总数 > r.前几条.length && <div className="set-trial-hint">只列前 {r.前几条.length} 条，共 {r.总数} 个</div>}
      {r.只算了 != null && <div className="set-trial-hint">在推项目共 {r.共 ?? "更多"} 个，只算了前 {r.只算了} 个</div>}
    </div>
  );
}

async function 问试算(必填: Record<string, string[]>): Promise<试算答> {
  const r = await fetch("/api/settings/required-trial", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ 必填 }), signal: AbortSignal.timeout(120_000) });
  return (await r.json()) as 试算答;
}

export function RequiredTrialBar({ 必填, 改了 }: { 必填: Record<string, string[]>; 改了: boolean }) {
  const 键 = JSON.stringify(必填);
  const [状态, set状态] = useState<{ 键: string; 结果?: 试算结果; 错?: string } | null>(null);
  const [展开, set展开] = useState(false);
  // 上一次没回来不再发新请求（服务端不取消，一次要扫很多项目）：回来后清单又变了再按最新的算一次；结果带键，对不上当前清单的不显示
  const 在算 = useRef(false), 最新键 = useRef(键), 要算 = useRef(改了), 在 = useRef(true);
  const 算Ref = useRef<() => Promise<void>>(async () => {});
  const 算 = async () => {
    if (在算.current) return;
    const k = 最新键.current;
    在算.current = true;
    try {
      const r = await 问试算(JSON.parse(k));
      if (在.current) set状态(r.ok ? { 键: k, 结果: r.结果 } : { 键: k, 错: r.error });
    } catch {
      if (在.current) set状态({ 键: k, 错: "试算没算出来，请稍后再试" });
    } finally {
      在算.current = false;
      if (在.current && 要算.current && 最新键.current !== k) void 算Ref.current();
    }
  };
  useEffect(() => { 最新键.current = 键; 要算.current = 改了; 算Ref.current = 算; });
  useEffect(() => { 在.current = true; return () => { 在.current = false; }; }, []);
  useEffect(() => {
    if (!改了) return;
    // 停手半秒再算：连着改几个节点只算最后一次
    const t = setTimeout(() => { void 算Ref.current(); }, 500);
    return () => clearTimeout(t);
  }, [键, 改了]);
  if (!改了) return null;
  const 当前 = 状态?.键 === 键 ? 状态 : null;
  return (
    <div data-testid="必填试算" className="set-trial">
      {!当前 && "正在试算改后会拦几个项目…"}
      {当前?.错 && <span>{当前.错}</span>}
      {当前?.结果 && (
        <>
          <span className={当前.结果.总数 ? "set-trial-warn" : undefined}>{试算话(当前.结果)}</span>
          {当前.结果.总数 > 0 && (
            <Button data-set-id="project.act.reverttrial1" type="link" size="small" aria-expanded={展开} onClick={() => set展开((v) => !v)}>{展开 ? "收起名单" : "看项目名单"}</Button>
          )}
          {展开 && 当前.结果.总数 > 0 && <名单 r={当前.结果} />}
        </>
      )}
    </div>
  );
}

export function RevertLastCard({
  回退,
  忙,
  存,
}: {
  回退: 回退动作;
  忙: boolean;
  存: <T extends { ok: boolean; error?: string }>(f: () => Promise<T>, 成了?: string | ((r: T) => string | undefined)) => Promise<T | { ok: false; error: string }>;
}) {
  const [问后果, 后果框] = useConsequence();
  const [看, set看] = useState(false);
  const [错, set错] = useState("");
  const 点 = async () => {
    set错(""); set看(true);
    try {
      const r = await 回退.预览();
      if (!r.ok) { set错(r.error); return; }
      await 问后果({
        题: "把组织规则改回上一版",
        后果: [
          { 标: "要撤的", 级: "常", 话: `这次要撤的是：${r.后台 ? "后台改的" : r.谁} ${dayjs(r.at).format("MM-DD HH:mm")}（北京时间）的那次保存。` },
          { 标: "改回", 级: "警", 话: `撤掉 ${r.后台 ? "后台改的" : r.谁} 的那次保存：${r.话们.length ? r.话们.join("；") : "没有可见的改动"}。` },
          ...(r.回收.超时 != null ? [{ 标: "超时回收", 级: r.回收.超时 ? "警" as const : "常" as const, 话: r.回收.超时 ? `上一版的超时回收天数和现在不同，改回后约有 ${r.回收.超时} 个项目会被收回线索公海。` : "上一版的超时回收天数和现在不同，按现在的数据，改回后没有项目会被收回。" }] : []),
          ...(r.回收.三态开关 ? [r.回收.三态开关.到 === "开"
            ? { 标: "客户回收", 级: r.回收.三态开关.进公海 ? "警" as const : "常" as const, 话: r.回收.三态开关.进公海 ? `改回后客户回收会打开，按现在的数据约 ${r.回收.三态开关.进公海} 位客户会到期进客户公海。` : "改回后客户回收会打开，按现在的数据没有客户会因此到期进客户公海。" }
            : { 标: "客户回收", 级: "常" as const, 话: "改回后客户回收会关掉，不再自动收客户。" }] : []),
          ...(r.回收.三态 ? [{ 标: "客户回收", 级: r.回收.三态.进公海 ? "警" as const : "常" as const, 话: r.回收.三态.进公海 ? `上一版的客户回收天数和现在不同，改回后约 ${r.回收.三态.变} 位客户状态会变、其中约 ${r.回收.三态.进公海} 位会到期进客户公海。` : `上一版的客户回收天数和现在不同，改回后约 ${r.回收.三态.变} 位客户状态会变，没有客户会因此到期进客户公海。` }] : []),
          ...(r.节点推进关 ? [{ 标: "必填", 级: "常" as const, 话: "改回后节点推进是关的，不拦任何项目。" }] : []),
          ...(r.试算 ? [{ 标: "必填", 级: r.试算.总数 ? "警" as const : "常" as const, 话: 试算话(r.试算) }] : []),
          { 标: "之后", 级: "常", 话: "只回最近一次，回退也会记进操作日志；要再改回去请直接改设置。" },
        ],
        补充: r.试算 && r.试算.总数 > 0 ? <名单 r={r.试算} /> : undefined,
        是: "改回上一版", 危: false,
        做: () =>
          存(
            () => 回退.执行(r.行id),
            (res) => (res.ok && res.收回 ? `已改回上一版，${res.收回} 个项目回到了线索公海` : r.回收.超时 != null ? "已改回上一版，下次扫库时收回" : "已改回上一版"),
          ),
      });
    } catch {
      set错("没读出上一版，请稍后再试");
    } finally {
      set看(false);
    }
  };
  return (
    <Card title="改回上一版" size="small" data-testid="改回上一版">
      {后果框}
      <div className="set-trial-hint set-trial-gap">
        组织规则、必填清单和里面的开关（持有上限、超时回收、节点推进、阶段规则）保存错了，可以只改回最近一次保存之前的样子；回之前会先列出改动和必填会拦几个项目。别的开关没留旧值，不在这里回。
      </div>
      {回退.不能回 && <div className="set-trial-hint" data-testid="不能回原因">{回退.不能回}</div>}
      <Button data-set-id="project.act.reverttrial2" disabled={忙 || 看 || !!回退.不能回} loading={看} onClick={点}>改回上一版</Button>
      {错 && <div role="alert" className="set-trial-err">{错}</div>}
    </Card>
  );
}
