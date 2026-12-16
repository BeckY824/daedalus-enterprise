import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 首页卡链接 } from "@/lib/project/home-cards";

/**
 * 没填签约日期的两句话（210 / 232）：业绩榜合计、数据页、项目页本月赢单筛选的说明里放。
 *   暂按 X 单：有进订单记录、没填签约日期，业绩暂按点进订单那天算；
 *   没算 N 单：导入时就在订单、没有进订单记录、没填，业绩没数它们；点开 = 项目列表只看这几单（同一个条件同一圈人，N 和名单条数相同）。
 * 两个数都是 0 不显示。
 */
export default function UnsignedDateNote({ n, 暂按 = 0 }: { n: number; 暂按?: number }) {
  if (!(n > 0) && !(暂按 > 0)) return null;
  return (
    <span className="unsigned-date-note" data-testid="unsigned-date-note">
      {暂按 > 0 && <span data-testid="unsigned-date-temp">{暂按} 单还没填签约日期，暂按点进订单那天算</span>}
      {暂按 > 0 && n > 0 && "；"}
      {n > 0 && <><Link href={首页卡链接("no-sign-date")}>{n} 单还没填签约日期<LinkPending /></Link>，没算进业绩；能改项目的人从名单进项目填上，就按签约日期算</>}
    </span>
  );
}
