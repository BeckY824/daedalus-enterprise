"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import type { 没固定名单 } from "@/packs/finance/lib/import-unfixed";
import { 导入没固定名单 } from "@/packs/finance/ui/settings/import-unfixed-actions";

/** 「有 N 单提成还没固定」，点开是名单（T-0826）。自己取数，刷新键 变了重取；没有要列的、没权限、取不到都不画 */
export default function ImportUnfixed({ 刷新键 }: { 刷新键?: unknown }) {
  const [单, set单] = useState<没固定名单 | null>(null);
  useEffect(() => {
    let 在 = true;
    导入没固定名单().then((r) => { if (在) set单(r.ok ? r.单 : null); }).catch(() => {});
    return () => { 在 = false; };
  }, [刷新键]);
  if (!单) return null;
  return (
    <details data-testid="import-unfixed">
      <summary>有 {单.共} 单提成还没固定</summary>
      {单.共 > 单.们.length && <div>先列 {单.们.length} 单，固定一单这里就补上后面的。</div>}
      <ul>{单.们.map((x) => <li key={x.编号}><Link href={`/projects/${x.编号}`}>{x.项目}（{x.编号}）<LinkPending /></Link>：{x.原因}</li>)}</ul>
    </details>
  );
}
