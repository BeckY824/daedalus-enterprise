import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 首页卡链接 } from "@/lib/project/home-cards";

/**
 * 「其中 N 单还没填签约日期」（210）：业绩榜合计、数据页、项目页本月赢单筛选的说明里放。
 * 点开 = 项目列表只看「在订单、没填签约日期、也没有进订单记录」的（同一个条件同一圈人，N 和名单条数相同）。N = 0 不显示。
 */
export default function UnsignedDateNote({ n }: { n: number }) {
  if (!(n > 0)) return null;
  return (
    <span className="unsigned-date-note" data-testid="unsigned-date-note">
      其中 <Link href={首页卡链接("no-sign-date")}>{n} 单还没填签约日期<LinkPending /></Link>，这几单现在没有算进业绩；能改项目的人从名单进项目填上，就按签约日期算
    </span>
  );
}
