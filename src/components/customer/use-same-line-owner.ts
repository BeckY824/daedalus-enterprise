"use client";
/**
 * 新建时选负责人：只列所选业务线的人；选了人再改业务线、人对不上就清空并提示（T-0605）。
 * 客户表单、建档向导（项目负责人、客户负责人）、首页新线索卡共用。名单每次摆出这一格时现取（成员调线后不用刷新整页）；没取到 = 不筛，服务端照拦
 */
import { useEffect, useMemo, useState } from "react";
import { 本方向能选, 清空负责人话 } from "@/lib/enterprise/designate-options";
import type { 指定候选表 } from "@/lib/enterprise/assign-direction-pick-core";
import { 取业务线成员 } from "@/app/(app)/customers/form-data-action";
import { useRawLineLock } from "@/components/use-line-lock";

export function useSameLineOwner({ 要, 线: 传线, 负责人, 我id, 候选表, 自己放行 = false, 线没定 = false, 清空 }: {
  /** 这一格正摆着、可以改；false = 不取、不筛、不清 */
  要: boolean;
  线: string | null | undefined;
  负责人: string | null | undefined;
  我id?: string | null;
  /** 市场成员按方向能指定的人（P-转-26，比同线更窄）：给了，选着的人不在里面也清 */
  候选表?: 指定候选表 | null;
  /** 存量跨线客户名下，负责人本人照常建同线项目：不因线锁清掉自己（市场成员不适用，同服务端 新建别线问题） */
  自己放行?: boolean;
  /** 线是按号码预填的、号码还没输完整：先按上一条定下来的线筛，不清已选的人；号码认得出了再按新线判 */
  线没定?: boolean;
  清空: () => void;
}): { 能选: (id: string) => boolean; 话: string | null; /** 这会儿按哪条线筛 */ 线: string | null | undefined } {
  const [定线, set定线] = useState(传线);
  // 还没有定下来的线（刚打开、业务线是预填的）：先按预填的筛，不能整张名单都列出来
  if ((!线没定 || !定线) && 定线 !== 传线) set定线(传线);
  const 线 = 线没定 ? 定线 : 传线;
  const [线成员, set线成员] = useState<指定候选表 | null>(null);
  const [清过, set清过] = useState<string | null>(null);
  const 锁 = useRawLineLock(要);
  useEffect(() => {
    if (!要) return;
    let 作废 = false;
    取业务线成员().then((x) => { if (!作废) set线成员(Array.isArray(x?.内贸) && Array.isArray(x?.外贸) ? x : null); }, () => {});
    return () => { 作废 = true; };
  }, [要]);
  const 自己可 = !锁 || 锁.线 === 线 || (自己放行 && !锁.市场);
  const 能选 = useMemo(() => 本方向能选(要 ? 线成员 : null, 线, { id: 我id, 自己可 }), [要, 线成员, 线, 我id, 自己可]);
  const 不合 = 要 && !!线 && !!负责人 && (!能选(负责人) || !本方向能选(候选表, 线, { id: 我id, 自己可: true })(负责人));
  if (不合 && 线 && 清过 !== 线) set清过(线);
  // 业务线、名单都可能在别处变（地址预填、名单晚到），只能在这里收口
  useEffect(() => {
    if (不合) 清空();
    // 清空 每次画都是新函数；只在「不合」出现时清一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [不合, 线]);
  // 线又改到别处（含改回来、暂不分配）：那句「不是这条线的」对不上了，不显示
  return { 能选, 线, 话: 要 && !负责人 && 清过 && 清过 === 线 ? 清空负责人话(清过) : null };
}
