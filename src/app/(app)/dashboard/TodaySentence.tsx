"use client";
/**
 * 问候下面那一句（12-25 用户选设计稿）：今天真正要处理的事。数都是首页本来就读好的（本人到期的待办和计划、3 天内回公海卡上的数），不另查。
 * 点待办那段开「待办」抽屉（和问过之后的「待办 N」同一个）；点回公海那段去指标卡点进去的同一页。
 */
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 首页卡链接带起算, type 首页卡数 } from "@/lib/project/home-cards";
import TodoChip from "./TodoChip";

export default function TodaySentence({ 待办数 = 0, 到期, 卡 }: { 待办数?: number; 到期?: { 逾期: number; 今天: number }; 卡: 首页卡数 }) {
  const 逾期 = 到期?.逾期 ?? 0;
  const 要办 = 逾期 + (到期?.今天 ?? 0);
  const 回 = 卡["due-soon"] ?? 0;
  // 空状态话照抽屉里那句；还有没到期的就只说条数。空状态也点得开：项目下一步不在这几个数里，到期的在抽屉底下列着
  const 句 = 要办 ? <>今天有 <b>{要办} 条待办</b>要处理{逾期 ? <>，其中 {逾期} 条已逾期</> : null}</> : 待办数 ? <>待办 <b>{待办数}</b></> : "没有没做完的待办和计划";
  return (
    <>
      <TodoChip 句={句} 待办数={待办数} 到期={到期} />
      {回 > 0 && (
        <Link className="home-today-go" href={首页卡链接带起算("due-soon", 卡.起算)}>
          <b>{回} 位客户</b> 3 天内回公海
          <LinkPending />
        </Link>
      )}
    </>
  );
}
