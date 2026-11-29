"use client";
/**
 * 设置 → 项目模式里两处只读 / 回退的小件（C-05、C-02）：
 *   RequiredTrialBar：改了必填清单、还没保存时，显示「改后有 N 个在推项目卡在这一步会被拦」，能点开看前 20 条项目名（不改保存逻辑）
 *   RevertLastCard：组织规则 / 必填清单 / 里面的开关，只回最近一次；回之前先弹差异和必填试算，回退本身服务端留一行日志
 * 两个动作走 props 传进来（同 导出拦截），这个文件不直接引服务端文件
 */
import { useEffect, useState } from "react";
import { Button, Card } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { dayjs } from "@/lib/utils";
import type { 试算结果 } from "@/lib/project/required-trial";
import type { 试算必填Action, 预览回退Action, 回退上一版Action } from "./revert-trial-actions";

export type 回退动作 = { 预览: typeof 预览回退Action; 执行: typeof 回退上一版Action };

/** 试算结果几行字：总数 + 各节点；名单另放 */
function 试算话(r: 试算结果): string {
  if (!r.总数) return "按现在的数据，改后没有在推项目会被拦。";
  return `改后有 ${r.总数} 个在推项目卡在这一步会被拦（${r.各节点.map((x) => `${x.节点} ${x.数} 个`).join("、")}）。`;
}

function 名单({ r }: { r: 试算结果 }) {
  return (
    <div data-testid="试算名单">
      <ol className="set-trial-list">
        {r.前几条.map((x) => (
          <li key={x.id} title={`${x.名}（${x.节点}，还差：${x.还差.join("、")}）`}>
            {x.名}（{x.节点}，还差：{x.还差.join("、")}）
          </li>
        ))}
      </ol>
      {r.总数 > r.前几条.length && <div className="set-trial-hint">只列前 {r.前几条.length} 条，共 {r.总数} 个</div>}
      {r.只算了 != null && <div className="set-trial-hint">在推项目太多，只算了前 {r.只算了} 个</div>}
    </div>
  );
}

export function RequiredTrialBar({ 必填, 改了, 试算 }: { 必填: Record<string, string[]>; 改了: boolean; 试算: typeof 试算必填Action }) {
  const 键 = JSON.stringify(必填);
  const [状态, set状态] = useState<{ 键: string; 结果?: 试算结果; 错?: string } | null>(null);
  const [展开, set展开] = useState(false);
  useEffect(() => {
    if (!改了) return;
    let 废 = false;
    // 停手半秒再算：连着改几个节点只算最后一次；晚回来的旧结果丢掉（清单变了 / 卸载时 废 = true）
    const t = setTimeout(() => {
      试算(JSON.parse(键)).then((r) => {
        if (!废) set状态(r.ok ? { 键, 结果: r.结果 } : { 键, 错: r.error });
      }).catch(() => { if (!废) set状态({ 键, 错: "试算没算出来，请稍后再试" }); });
    }, 500);
    return () => { 废 = true; clearTimeout(t); };
  }, [键, 改了, 试算]);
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
            <Button type="link" size="small" aria-expanded={展开} onClick={() => set展开((v) => !v)}>{展开 ? "收起名单" : "看项目名单"}</Button>
          )}
          {展开 && 当前.结果.总数 > 0 && <名单 r={当前.结果} />}
        </>
      )}
    </div>
  );
}

export function RevertLastCard({ 回退, 忙, 跑 }: { 回退: 回退动作; 忙: boolean; 跑: (f: () => Promise<{ ok: boolean; error?: string }>, 成了?: string) => Promise<boolean> }) {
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
          { 标: "改回", 级: "警", 话: `撤掉 ${r.谁} 在 ${dayjs(r.at).format("MM-DD HH:mm")} 的那次保存：${r.话们.length ? r.话们.join("；") : "没有可见的改动"}。` },
          ...(r.试算 ? [{ 标: "必填", 级: r.试算.总数 ? "警" as const : "常" as const, 话: 试算话(r.试算) }] : []),
          { 标: "之后", 级: "常", 话: "只回最近一次，回退也会记进操作日志；要再改回去请直接改设置。" },
        ],
        补充: r.试算 && r.试算.总数 > 0 ? <名单 r={r.试算} /> : undefined,
        是: "改回上一版", 危: false,
        做: async () => ({ ok: await 跑(() => 回退.执行(), "已改回上一版") }),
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
      <Button disabled={忙 || 看} loading={看} onClick={点}>改回上一版</Button>
      {错 && <div role="alert" className="set-trial-err">{错}</div>}
    </Card>
  );
}
