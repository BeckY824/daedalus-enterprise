"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { SchemeAct, SchemeBar } from "@/components/SchemeC";
import type { 没固定名单 } from "@/packs/finance/lib/import-unfixed";
import { 公式没固定名单 } from "@/packs/finance/ui/projects/commission-formula-actions";

/** 公式存好以后：他名下还有已确认结算、提成没固定的单就说一句，点开是名单和原因（T-1517）。一单都没有不画；取不到要说出来、能重试 */
export default function FormulaUnfixed({ 人 }: { 人: string }) {
  const [果, set果] = useState<{ 单: 没固定名单 | null } | "没读出来" | null>(null);
  const [次, set次] = useState(0);
  useEffect(() => {
    let 在 = true;
    公式没固定名单(人).then((r) => { if (在) set果(r.ok ? { 单: r.单 } : "没读出来"); }).catch(() => { if (在) set果("没读出来"); });
    return () => { 在 = false; };
  }, [人, 次]);
  if (果 === "没读出来") {
    return (
      <div className="pu-unfixed">
        <SchemeBar kind="warn" label="提醒" testid="formula-unfixed-err" actions={<SchemeAct onClick={() => { set果(null); set次((n) => n + 1); }}>重试</SchemeAct>}>
          公式已存，但没固定的单的名单没读出来
        </SchemeBar>
      </div>
    );
  }
  const 单 = 果?.单;
  if (!单) return null;
  return (
    <details className="pu-unfixed" data-testid="formula-unfixed">
      <summary>TA 还有 {单.共} 张已确认的单没固定</summary>
      {单.共 > 单.们.length && <div>只列最近改过的 {单.们.length} 单。</div>}
      <ul>{单.们.map((x) => <li key={x.编号}><Link href={`/projects/${x.编号}`}>{x.项目}（{x.编号}）<LinkPending /></Link>：{x.原因}</li>)}</ul>
    </details>
  );
}
