"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { 撤回补画像Action } from "@/app/(app)/projects/actions";
import type { 项去向 } from "@/lib/project/profile-receipts";

/**
 * 补画像「逐项退回 / 整次撤销」的一块（D2）：操作记录里那条 AI 补画像、项目画像那块「AI 补画像记录」共用，
 * 样式沿用回执（.prop-done-item*）。撤回走 撤回补画像Action → undoProposal → 撤回画像卡，和回执同一个服务端函数、同一套权限校验（只限确认写入的本人）；
 * 这里只负责摆出来、点了调、按结果标每一项的去向。
 */
export type 补画像撤销入参 = {
  号: string; projectId: string;
  画像项: { 键: string; 名: string; 旧文: string; 新文: string }[];
  项态: Record<string, 项去向>;
  /** 有撤销入口（确认的本人、没带自动推进）；false = 只看 */
  能撤: boolean;
  /** 撤回入口（调用方传 projects/actions 的 撤回补画像Action；不在这里直接引，免得拖着服务端模块进各页的 UI 测试打包） */
  撤回: typeof 撤回补画像Action;
};

export default function ProfileUndoList({ 号, projectId, 画像项, 项态: 初态, 能撤, 撤回 }: 补画像撤销入参) {
  const router = useRouter();
  const [态, set态] = useState(初态);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const 还能退 = 能撤 && 画像项.some((x) => !态[x.键]);

  async function 撤(项们?: string[]) {
    set忙(true);
    set错("");
    try {
      const r = await 撤回(projectId, 号, 项们);
      if (!r.ok) {
        if (项们?.length === 1 && r.原因) set态((c) => ({ ...c, [项们[0]]: r.原因 === "已退" ? "已退" : "改过" }));
        set错(r.原因 === "改过" && 项们?.length === 1 ? `${画像项.find((x) => x.键 === 项们[0])?.名 ?? ""}：这一项写入后又改过，不能退` : r.error);
        return;
      }
      set态((c) => ({ ...c, ...Object.fromEntries((r.退了 ?? []).map((k) => [k, "已退" as const])), ...Object.fromEntries((r.没退 ?? []).map((x) => [x.键, "改过" as const])) }));
      if (r.没退?.length) set错(`${r.没退.map((x) => x.名).join("、")}：这一项写入后又改过，不能退`);
      router.refresh();
    } catch {
      set错("没撤销成功：网络或服务出错，可以再点一次");
    } finally {
      set忙(false);
    }
  }

  return (
    <div className="prof-undo" data-testid="prof-undo">
      <ul className="prop-done-items" data-testid="prop-done-items">
        {画像项.map((it) => {
          const s = 态[it.键];
          const 话 = `${it.名}：${it.旧文} → ${it.新文}`;
          return (
            <li key={it.键} className="prop-done-item" data-testid={`prop-done-item-${it.键}`}>
              <span className="prop-done-item-t fulltext" title={话}>{话}</span>
              {s === "已退" ? <span className="prop-done-item-s">已退回</span>
                : s === "回原值" ? <span className="prop-done-item-s">已改回原值</span>
                : s === "改过" ? <span className="prop-done-item-s is-long">写入后又改过，不能退</span>
                : 能撤 ? <button type="button" className="cli-link prop-done-item-b" onClick={() => void 撤([it.键])} disabled={忙} aria-label={`退回${it.名}`}>退回</button>
                : null}
            </li>
          );
        })}
      </ul>
      {还能退 && <button type="button" className="cli-link prof-undo-all" onClick={() => void 撤()} disabled={忙}>{忙 ? "撤销中…" : "整次撤销"}</button>}
      {错 && <span className="prop-err prop-err-inline" role="alert">{错}</span>}
    </div>
  );
}
