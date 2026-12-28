import { useEffect, useState } from "react";
import { 取面板新线索数据 } from "@/app/(app)/dashboard/new-lead-data";

type 数据 = NonNullable<Awaited<ReturnType<typeof 取面板新线索数据>>>;

export const 取数中话 = "正在取新建线索要填的几格，稍等";
export const 取数失败话 = "没取到新建线索要填的几格，请到首页或用「新建」弹窗建";

/**
 * 面板打开才取，换页重取（旧的先留着）；取到之前新线索卡不让确认。
 * 收起时不取，但照旧给取到过的那份；没取到过就还是「正在取」——回答可能在收起时到，那张卡不能当成已取到（T-1380）。
 * 返回值直接摊给 HomeChat
 */
export function useDockNewLead(适用: boolean, 开着: boolean, 页: string) {
  const [果, set果] = useState<{ 数据: 数据 | null } | "失败" | null>(null);
  const 要取 = 适用 && 开着;
  useEffect(() => {
    if (!要取) return;
    let 过期 = false;
    取面板新线索数据().then(
      (数据) => { if (!过期) set果({ 数据 }); },
      () => { if (!过期) set果((旧) => (旧 && 旧 !== "失败" ? 旧 : "失败")); },
    );
    return () => { 过期 = true; };
  }, [要取, 页]);
  if (!适用) return {};
  if (果 === null) return { 新线索取数话: 取数中话 };
  if (果 === "失败") return { 新线索取数话: 取数失败话 };
  return { ...果.数据 };
}
