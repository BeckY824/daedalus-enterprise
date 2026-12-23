"use client";

import { useEffect, useState } from "react";
import type { 线名 } from "@/lib/enterprise/owner-same-line-core";
import { 交接前留别线 } from "./actions";
import type { 同线料 } from "./HandoverView";

const 两条线: readonly 线名[] = ["内贸", "外贸"];

/**
 * 平均移交只勾 1 位、走整包「全部交给」时，和接手人不同业务线的项目会留在原负责人名下（服务端 留下别线项目，T-0877）。
 *   - 别线：这个项目是不是会留下的（弹框「一起走」的个数里不算它）；不走整包、接手人判不出线 = 都不算
 *   - 话：弹框开着时问服务端会留下几个（连跟着 TA 名下客户的也数），同「全部交给」按钮那句；问不到不拦
 *   - 在问：还没问回来，确认按钮先转圈
 */
export function useAvgStay({ 离职id, 整包给, 开着, 同线 }: { 离职id: string; /** 走整包时的接手人，不走 = null */ 整包给: string | null; 开着: boolean; 同线?: 同线料 }) {
  const 接手线 = 整包给 && 同线 ? 两条线.find((l) => 同线.线成员[l].includes(整包给)) : undefined;
  const 别线 = (项目id: string) => { const 线 = 同线?.行线[`p:${项目id}`]; return !!接手线 && !!线 && 线 !== 接手线; };
  const [留, set留] = useState<{ 给: string; 话: string } | null>(null);
  const 要问 = 开着 ? 整包给 : null;
  useEffect(() => {
    if (!要问) return;
    let 还要 = true;
    交接前留别线(离职id, 要问, { 全部: true }).catch(() => null).then((r) => { if (还要) set留({ 给: 要问, 话: r ? ` ${r.话}。` : "" }); });
    return () => { 还要 = false; set留(null); };
  }, [离职id, 要问]);
  const 回来了 = !!要问 && 留?.给 === 要问;
  return { 别线, 话: 回来了 ? 留.话 : "", 在问: !!要问 && !回来了 };
}
