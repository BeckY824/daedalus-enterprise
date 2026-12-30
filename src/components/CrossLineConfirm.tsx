"use client";
/**
 * T-1752 转让框里的「业务线确认」：纯展示，位们 = 跨线预看 的结果（引用要稳定，换一份就清掉已选）。
 * 要不要确认只听 需确认；原线和接手人线相同的不列、按原线带进清单，其余由人选，不预选。
 */
import { useEffect, useRef, useState } from "react";
import type { 线确认, 跨线位 } from "@/lib/enterprise/cross-line-confirm";

/** 同两个预看动作回的位（组件层不引业务块，这里照写） */
type 预看位 = Omit<跨线位, "对象"> & { 客户名: string; /** 本人看不到、会一起转的项目数 */ 看不到?: number; 对象: (跨线位["对象"][number] & { 名: string })[] };

type 线 = 线确认["新线"];
const 两线: readonly 线[] = ["内贸", "外贸"];
const 键 = (o: { 种: string; id: string }) => `${o.种}:${o.id}`;
const 要选的 = (位: 预看位) => 位.对象.filter((o) => o.原线 === null || o.原线 !== 位.四样.接手人线);

/** 确认 = assignSalesOwner 的 确认；还有没选的时为 null */
export type 线确认结果 = { 确认: 线确认[] | null; 还差: number };

function 算结果(位们: readonly 预看位[], 选: Record<string, 线>): 线确认结果 {
  let 还差 = 0;
  const 确认: 线确认[] = [];
  for (const 位 of 位们.filter((x) => x.需确认)) {
    for (const o of 位.对象) {
      const 新线 = 要选的(位).includes(o) ? 选[键(o)] : (o.原线 as 线);
      if (新线) 确认.push({ 种: o.种, id: o.id, 原负责人: o.原负责人, 原线: o.原线, 新线 });
      else 还差++;
    }
  }
  return { 确认: 还差 ? null : 确认, 还差 };
}

type 归谁 = (客户id: string) => string;
type 记着 = { 位们: readonly 预看位[]; 选: Record<string, 线>; /** 选的时候这位客户归哪位接手人 */ 归: Map<string, string> };
const 归表 = (位们: readonly 预看位[], 归?: 归谁) => new Map(归 ? 位们.map((x) => [x.客户id, 归(x.客户id)] as const) : []);

/** 换一份位们时还适用的已选：这处还要选、现在的线没变、接手人没换（线是给原来那位选的） */
function 留下(旧: 记着, 位们: readonly 预看位[], 归: Map<string, string>) {
  const 原 = new Map(旧.位们.filter((x) => 旧.归.get(x.客户id) === 归.get(x.客户id)).flatMap((x) => x.对象.map((o) => [键(o), o.原线] as const)));
  return Object.fromEntries(位们.filter((x) => x.需确认).flatMap(要选的).filter((o) => 旧.选[键(o)] && 原.get(键(o)) === o.原线).map((o) => [键(o), 旧.选[键(o)]]));
}

/** 交接 = 离职交接的框：两条线都能整批选；换一份位们时还适用的已选留着。不给 = 客户转让框原样 */
/** 去掉 = 这回不转的客户：只是不列、不算，位们 引用不变，剩下各位已选的不丢 */
export default function CrossLineConfirm({ 位们, 去掉, 忙, 交接, 归, 组名, on变 }: { /** 离职交接：这位客户归哪位接手人（id），换了人的清掉已选 */ 归?: 归谁; /** 平均交给：这位客户归哪位接手人；位们要先按接手人排好，换人的地方插一行 */ 组名?: (客户id: string) => string; 位们: readonly 预看位[]; 去掉?: readonly string[]; 忙?: boolean; 交接?: boolean; on变: (r: 线确认结果) => void }) {
  const [记, 存] = useState<记着>(() => ({ 位们, 选: {}, 归: 归表(位们, 归) }));
  if (记.位们 !== 位们) { const 新归 = 归表(位们, 归); 存({ 位们, 选: 交接 ? 留下(记, 位们, 新归) : {}, 归: 新归 }); }
  const 选 = 记.位们 === 位们 ? 记.选 : {};
  const 回 = useRef(on变);
  useEffect(() => { 回.current = on变; });
  useEffect(() => { 回.current(算结果(记.位们.filter((x) => !去掉?.includes(x.客户id)), 记.选)); }, [记, 去掉]);

  const 组 = 位们.filter((x) => x.需确认 && !去掉?.includes(x.客户id)).map((位) => ({ 位, 行: 要选的(位) })).filter((x) => x.行.length || x.位.看不到);
  if (!组.length) return null;
  const 全部 = 组.flatMap((x) => x.行);
  const 接 = 组[0].位.四样.接手人线;
  return (
    <div data-testid="cross-line" role="group" aria-label="业务线确认" className="cl-box">
      <div className="ti-head">
        <b>业务线确认</b>
        <span className="ti-grow" />
        {全部.length > 1 && (接 && !交接 ? [接] : 两线).map((线) => (
          <button key={线} type="button" className="csq-chip" disabled={忙}
            onClick={() => 存({ ...记, 选: Object.fromEntries(全部.map((o) => [键(o), 线])) })}>
            {交接 ? `整批选${线}` : `全部转后为${线}`}
          </button>
        ))}
      </div>
      <div className="cl-list">
        {组.map(({ 位, 行 }, i) => (
          <div key={位.客户id} data-testid="cross-line-group" className="cl-group">
            {组名 && (i === 0 || 组名(组[i - 1].位.客户id) !== 组名(位.客户id)) && <div className="cl-taker">交给「{组名(位.客户id)}」</div>}
            <div className="cl-who ti-ell">{位.客户名}</div>
            {交接 && !位.对象.some((o) => o.种 === "客户") && <div className="cd-transfer-mut">客户负责人不变</div>}
            {!!位.看不到 && <div className="cd-transfer-mut" data-testid="cross-line-hidden">还有 {位.看不到} 个你看不到的项目会一起转</div>}
            {行.map((o) => (
              <div key={键(o)} data-testid="cross-line-row" className="ti-row cl-row">
                <div className="ti-grow ti-ell">{o.种 === "项目" ? o.名 : "客户"}</div>
                <span className="cd-transfer-mut">现在 {o.原线 ?? "没标"}{交接 && ` · 接手人 ${位.四样.接手人线 ?? "两边都做"}`} → 转后</span>
                <div className="csq-chips ti-chips" role="radiogroup" aria-label={`${位.客户名} ${o.种 === "项目" ? o.名 : "客户"} 转后业务线`}>
                  {两线.map((线) => (
                    <button key={线} type="button" role="radio" aria-checked={选[键(o)] === 线} className="csq-chip" disabled={忙}
                      onClick={() => 存({ ...记, 选: { ...选, [键(o)]: 线 } })}>{线}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
