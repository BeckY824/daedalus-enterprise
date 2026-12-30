"use client";
/**
 * 问候下面那一句（12-25 用户选设计稿）：今天真正要处理的事。数都是首页本来就读好的（本人到期的待办和计划、3 天内回公海卡上的数），不另查。
 * 点待办那段开「待办」抽屉（和问过之后的「待办 N」同一个）；点回公海那段去指标卡点进去的同一页。
 */
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 首页卡链接带起算, type 首页卡数 } from "@/lib/project/home-cards";
import HomeIdeas from "./HomeIdeas";
import TodoChip, { type 抽屉内容, type 本人数 } from "./TodoChip";

export default function TodaySentence({ 待办数 = 0, 到期, 卡, 抽屉 }: { 待办数?: number; 到期?: { 逾期: number; 今天: number }; 卡: 首页卡数; 抽屉?: 抽屉内容 }) {
  const 回 = 卡["due-soon"] ?? 0;
  // 有要定的：两组各几件；没有要定的：本人有到期的说到期，否则只说件数。空状态也点得开：项目下一步不在这几个数里，到期的在抽屉底下列着
  const 定 = 抽屉?.定数 ?? 0;
  const 句 = (本人: 本人数) => {
    const 到期数 = 本人.逾期 + 本人.今天;
    // 要定时「要办」＝待分配、名称待补这些，加本人逾期和今天到期的；还没到期的不算今天的事
    const 要办 = (抽屉?.办数 ?? 0) + 到期数;
    if (定) return <>今天有 <b>{定} 件要你定</b>{要办 ? <>，{要办} 件要办</> : null}</>;
    if (到期数) return <>今天有 <b>{到期数} 条待办</b>要处理{本人.逾期 ? <>，其中 {本人.逾期} 条已逾期</> : null}</>;
    const 办 = (抽屉?.办数 ?? 0) + 本人.总数;
    if (办) return <>待办 <b>{办}</b></>;
    return 抽屉?.没读出?.length ? "待办" : "没有没做完的待办和计划";
  };
  return (
    <>
      <TodoChip 句={句} 抽屉={抽屉} 待办数={待办数} 到期={到期} />
      {回 > 0 && (
        <Link className="home-today-go" href={首页卡链接带起算("due-soon", 卡.起算)}>
          <b>{回} 位客户</b> 3 天内回公海
          <LinkPending />
        </Link>
      )}
      <HomeIdeas />
    </>
  );
}
