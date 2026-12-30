"use client";

/** 「验收通过」那一行后面的验收日期（T-1157）：勾了或有验收报告才下发，默认是系统现在用的那天 */
import dayjs from "dayjs";
import DatePicker from "@/components/BusinessDatePicker";
import { businessDayjs } from "@/lib/business-clock";
import { useViewAs } from "@/components/ViewAsContext";
import { 改验收日期Action } from "@/packs/finance/ui/projects/id/finance/accept-day-actions";
import type { 跑法 } from "@/app/(app)/projects/[id]/detail-note";

export function AcceptDayCell({ projectId, 日, 能改, 忙, 跑 }: { projectId: string; 日?: string; 能改: boolean; 忙: boolean; 跑: 跑法 }) {
  const 视图中 = useViewAs(); // 看别人时只显示日期
  if (!日) return null;
  return (
    <div className="fin-accept-day">
      验收日期{" "}
      {能改 && !视图中 ? (
        <DatePicker size="small" aria-label="验收日期" allowClear={false} disabled={忙} value={dayjs(日)}
          disabledDate={(x) => x.format("YYYY-MM-DD") > businessDayjs().format("YYYY-MM-DD")}
          renderExtraFooter={() => "验收日期不能晚于今天"}
          onChange={(d) => d && void 跑(() => 改验收日期Action(projectId, d.format("YYYY-MM-DD")))} />
      ) : 日}
    </div>
  );
}
