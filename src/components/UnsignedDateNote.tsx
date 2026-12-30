import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 停链 } from "./StopLink";
import { 首页卡链接 } from "@/lib/project/home-cards";

/**
 * 没填签约日期的两句话（210 / 232）：业绩榜合计、数据页、项目页本月赢单筛选的说明里放。
 *   暂按 X 单：有进订单记录、没填签约日期，业绩暂按点进订单那天算；
 *   没算 N 单：导入时就在订单、没有进订单记录、没填，业绩没数它们；点开 = 项目列表只看这几单（同一个条件同一圈人，N 和名单条数相同）。
 * 两个数都是 0 不显示。
 */
/** 链接带的页面选择（257）：选了人、导入批次、设了起算日后，点开的名单要和 N 同一圈，不然数对不上 */
export type 名单链接参数 = { ownerId?: string; batch?: string; ss?: boolean };
function 名单链接(参: 名单链接参数 | undefined): string {
  const 基 = 首页卡链接("no-sign-date");
  if (!参) return 基;
  const q = new URLSearchParams();
  if (参.ownerId) q.set("ownerId", 参.ownerId);
  if (参.batch) q.set("batch", 参.batch);
  if (参.ss) q.set("ss", "1");
  const 串 = q.toString();
  return 串 ? `${基}&${串}` : 基;
}

export default function UnsignedDateNote({ n, 暂按 = 0, 链接, 停 }: { n: number; 暂按?: number; 链接?: 名单链接参数; 停?: boolean }) {
  if (!(n > 0) && !(暂按 > 0)) return null;
  return (
    <span className="unsigned-date-note" data-testid="unsigned-date-note">
      {暂按 > 0 && <span data-testid="unsigned-date-temp">{暂按} 单还没填签约日期，暂按点进订单那天算</span>}
      {暂按 > 0 && n > 0 && "；"}
      {n > 0 && <>{停 ? <停链>{n} 单还没填签约日期</停链> : <Link href={名单链接(链接)}>{n} 单还没填签约日期<LinkPending /></Link>}，没算进业绩；能改项目的人从名单进项目填上，就按签约日期算</>}
    </span>
  );
}
