"use client";
/**
 * T-1752 转让框接「业务线确认」：按（接手人、客户、随转）取预看；对不上的结果当「预看中」，换一份就清掉已选。
 * 没递 预看 = 什么都不做，框和原来一样。缺话非空时不能提交。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { 转走项目预览 } from "@/lib/carry-over";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";
import type { 跨线预看 } from "@/lib/enterprise/cross-line-preview";
import CrossLineConfirm, { type 线确认结果 } from "./CrossLineConfirm";

export type 跨线预看函数 = typeof 跨线预看;
type 预看结果 = Awaited<ReturnType<跨线预看函数>>;

export type 跨线框Props = {
  /** 1212A-70c：服务端动作，转让框打开时取选中客户同线能接的人（page 传下来；没给 = 不筛） */
  取同线可选人?: (范围: { 客户?: string[]; 项目?: string[]; 公海?: boolean; 换人?: boolean; 两线?: boolean }) => Promise<{ 可选: string[] | null; 话: string | null; 放回过?: Record<string, string> }>;
  /** T-1752：批量转让框的跨线预看（企业版 page 传）；给了 = 接手人列两条线、别线的在框里确认业务线 */
  跨线预看?: 跨线预看函数;
};

/** 列表批量转让框的两样：同线可选（给了跨线预看 = 两条线都列）、跨线确认要的客户和预看 */
export function useCrossLineProps(取同线可选人: 跨线框Props["取同线可选人"], 跨线预看: 跨线框Props["跨线预看"], 转让框: { ids: string[] } | null) {
  const 取同线可选 = useCallback(() => (取同线可选人 ? 取同线可选人({ 客户: 转让框?.ids ?? [], 换人: true, ...(跨线预看 ? { 两线: true } : {}) }) : Promise.resolve(null)), [取同线可选人, 跨线预看, 转让框]);
  const 跨线 = useMemo(() => (跨线预看 && 转让框 ? { 客户: 转让框.ids, 预看: 跨线预看 } : undefined), [跨线预看, 转让框]);
  return { 取同线可选, 跨线 };
}

export function useCrossLine({ 开, 预看, 接手人, 客户, 随转, 忙, 取转走, 原 }: {
  开: boolean; 预看?: 跨线预看函数; 接手人?: string; 客户: string[]; 随转: string[]; 忙?: boolean;
  /** 给了 = 确认齐了按换线后的规则重取一起转走的项目；原 = 没换线时取到的那份 */
  取转走?: (人id: string, 换线?: { 确认?: boolean; 随转?: string[] }) => Promise<转走项目预览 | null | undefined>;
  原?: 转走项目预览 | null;
}) {
  const 键 = 开 && 预看 && 接手人 ? JSON.stringify([接手人, 客户, 随转]) : null;
  const [次, set次] = useState(0);
  const [记, set记] = useState<{ 键: string; 次: number; 果: 预看结果 | null } | null>(null);
  const [选, set选] = useState<(线确认结果 & { 位们: 预看结果["位们"] }) | null>(null);
  const 取 = useRef(预看);
  useEffect(() => { 取.current = 预看; });
  useEffect(() => {
    if (!键) return;
    let 作废 = false;
    const [人, 们, 转] = JSON.parse(键) as [string, string[], string[]];
    取.current!(人, { 客户: 们, 随转: 转 }).then(
      (果) => { if (!作废) set记({ 键, 次, 果 }); },
      () => { if (!作废) set记({ 键, 次, 果: null }); },
    );
    return () => { 作废 = true; };
  }, [键, 次]);

  if (记 && 记.键 !== 键) set记(null); // 换了接手人 / 随转：旧结果当场丢掉，换回来也重取
  const 到了 = !!键 && !!记 && 记.键 === 键 && 记.次 === 次;
  const 果 = 到了 ? 记.果 : null;
  const 没核对上 = 到了 && !果;
  const 位们 = 果 && 果.能发起 && 果.位们.length ? 果.位们 : null;
  const 本次选 = 位们 && 选?.位们 === 位们 ? 选 : null;
  const 缺话 = !键 ? null
    : !到了 ? "正在核对业务线"
    : !果 ? "业务线没核对上，请重试"
    : !果.能发起 ? 果.拒
    : !位们 ? null
    : !本次选 ? "正在核对业务线"
    : 本次选.还差 ? `业务线还差 ${本次选.还差} 处没选` : null;
  const 重查 = () => set次((n) => n + 1);
  /** 点过「去掉这 N 位」的：块里不再列、之后再转也不带；框关了清掉 */
  const [去掉了, set去掉了] = useState<string[]>([]);
  if (!开 && 去掉了.length) set去掉了([]);
  const 确认: 线确认[] = 本次选?.确认 ?? [];
  const 块 = 没核对上 ? (
    <div className="csq-err" role="alert">业务线没核对上 <button type="button" className="csq-chip" disabled={忙} onClick={重查}>重试</button></div>
  ) : 果 && !果.能发起 ? (
    <div className="csq-err" role="alert">{果.拒}</div>
  ) : 位们 ? (
    <CrossLineConfirm 位们={位们} 去掉={去掉了} 忙={忙} on变={(r) => set选({ ...r, 位们 })} />
  ) : null;
  // 齐 = 要确认的都选完了：取「一起转」时带上，按换线后的规则数
  const 齐 = 确认.length > 0;
  /** 去掉几位客户再转时用：清单里只留剩下各位的对象（多带一条服务端整批拒） */
  const 剔 = (去掉: readonly string[]): 线确认[] => {
    const 没了 = new Set((位们 ?? []).filter((x) => 去掉.includes(x.客户id)).flatMap((x) => x.对象.map((o) => `${o.种}:${o.id}`)));
    return 确认.filter((c) => !没了.has(`${c.种}:${c.id}`));
  };
  /** 提交前问一次：这回去掉谁（本次 = 刚点的清单，含之前已去掉的）、带哪些确认 */
  const 交 = (本次?: string[]) => {
    const 去掉 = 本次 ?? (去掉了.length ? 去掉了 : undefined);
    if (本次 && 预看) set去掉了(本次);
    return { 去掉, 确认: 去掉 ? 剔(去掉) : 确认 };
  };
  /** 确认齐了按换线后的规则重取一起转走的项目：只换显示，不重置随转勾选（否则重取 → 清空 → 重看来回打） */
  const [换后, set换后] = useState<{ 谁: string; 原: 转走项目预览 } | null>(null);
  const 转随 = JSON.stringify(随转);
  useEffect(() => {
    if (!开 || !接手人 || !取转走 || !齐) return;
    let 还在 = true;
    取转走(接手人, { 确认: true, 随转: JSON.parse(转随) as string[] }).then((x) => { if (还在 && x) set换后({ 谁: 接手人, 原: x }); }, () => {});
    return () => {
      还在 = false;
    };
  }, [开, 接手人, 取转走, 齐, 转随]);
  const 显原 = 齐 && 换后 && 换后.谁 === 接手人 ? 换后.原 : 原;
  return { 块, 缺话, 确认, 重查, 齐, 交, 显原 };
}
