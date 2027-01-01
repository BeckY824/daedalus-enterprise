/**
 * 约好的日子不再被悄悄清掉（T-1315）：记沟通框下面的「原来约的是…」＋「沿用」，和节点推进清掉约之后接的那句话。
 * 原 = 项目上现在的下一步（北京墙钟或 ISO）；只认还没到的。原是什么时间由调用方按自己的权限给，这里不查库
 */
import { useEffect, useRef } from "react";
import { Button } from "antd";
import { dayjs } from "@/lib/utils";
import { 下一步墙钟 } from "@/lib/project-core/next-step-time";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

/** 还没到的约叫什么（「1 月 6 日 10:00」，跨年带年）；没约、过期 = null */
export function 约好话(原: string | null | undefined): string | null {
  if (!原) return null;
  let 墙 = 原.includes("Z") ? 下一步墙钟(原) : 原;
  if (!墙) return null;
  if (原.includes("Z") && 时刻转北京墙钟(new Date(原))?.endsWith(" 00:00")) 墙 = 墙.slice(0, 10); // 库里北京零点 = 当时只选了日期
  const t = dayjs(墙);
  const 只日期 = /^\d{4}-\d{2}-\d{2}$/.test(墙); // 页面上只给了日期的：今天也算没到，只说日期
  if (只日期 ? t.isBefore(dayjs(), "day") : !t.isAfter(dayjs())) return null;
  return t.format(`${t.isSame(dayjs(), "year") ? "" : "YYYY 年 "}M 月 D 日${只日期 ? "" : " HH:mm"}`);
}

export function 原约提示({ 原, 值, 沿用 }: { 原: string | null | undefined; 值: string | null; 沿用: (原: string) => void }) {
  const 叫 = 约好话(原);
  if (!叫 || !原) return null;
  return (
    <div className="fm-help" data-testid="old-appointment">
      原来约的是 {叫}{值 ? null : "，留空就不再提醒"}
      {值 !== 原 && <Button type="link" size="small" onClick={() => 沿用(原)}>沿用</Button>}
    </div>
  );
}

type 沿用记 = { 项目: string; 时间: string };

/**
 * 一个框能换项目时（客户页记沟通）：记住沿用的是哪个项目的哪个时间；换到别的项目、日期框还等于它，就 回默认()。
 * 人另选过的日期不动。取 / 带回 给草稿用（草稿带回日期、不带项目）。每次渲染都核：草稿带回和选项目谁先谁后都接得住
 */
export function useAdopted约(项目: string | undefined, 现值: () => { format(f: string): string } | null | undefined, 回默认: () => void) {
  const 记 = useRef<沿用记 | null>(null);
  useEffect(() => {
    const x = 记.current;
    if (!x || !项目 || x.项目 === 项目) return;
    记.current = null;
    if (现值()?.format("YYYY-MM-DD HH:mm") === x.时间) 回默认();
  });
  return {
    记下: (原: string) => { 记.current = 项目 ? { 项目, 时间: dayjs(原).format("YYYY-MM-DD HH:mm") } : null; },
    取: () => 记.current,
    带回: (x: unknown) => { const v = x as Partial<沿用记> | null | undefined; if (typeof v?.项目 === "string" && typeof v.时间 === "string") 记.current = { 项目: v.项目, 时间: v.时间 }; },
  };
}

export function 清掉约话(时间: string | null | undefined): string | null {
  const 叫 = 约好话(时间);
  return 叫 ? `原来约的 ${叫} 已清掉，记得再约` : null;
}

/** 「完成节点」的回话：真推了、清掉了没到期的约，就在成了话后面接一句；别的原样。只有企业版推节点清下一步 */
export function 带清约<T extends { ok: boolean; 变了?: boolean; 成了话?: string; 原?: { 下一步时间: string | null } | null }>(r: T, 成了: string, 企业版: boolean): T {
  const 话 = 企业版 && r.ok && r.变了 ? 清掉约话(r.原?.下一步时间) : null;
  return 话 ? { ...r, 成了话: `${r.成了话 ?? 成了}；${话}` } : r;
}
