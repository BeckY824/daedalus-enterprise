import Heat from "@/components/Heat";
import { smartTime, fmtDate } from "@/lib/utils";

/** 上一年的日子写成小一号的「2025-12-28」：列不用放宽、窄屏不多出横滚，后面接一句时日期也不被省略号吃掉（T-1857） */
const 是跨年 = (at: string | null) => smartTime(at).includes("年");
const 短时间 = (at: string | null) => (是跨年(at) ? fmtDate(at) : smartTime(at));

/** 客户列表「最近跟进」一格：企业版时间后面接最近那一条的一句，个人版前面摆冷热 */
export function 最近跟进格({ 企业, at, status, 一句 }: { 企业: boolean; at: string | null; status: string; 一句?: string }) {
  return 企业 ? (
    <span className={`clamp-1 follow-cell${是跨年(at) ? " is-year" : ""}`}>
      <span className="muted">{短时间(at)}</span>
      {一句 ? <span className="follow-note"> · {一句}</span> : null}
    </span>
  ) : (
    <span className="heat-cell">
      <Heat at={at} status={status} />
      <span className="muted nowrap">{短时间(at)}</span>
    </span>
  );
}
