"use client";
/**
 * 对话里的确认卡（单张、多张清单），出卡时才载入（首屏 JS 闸门），做法同 ResearchLazy。
 * 这一轮在答的时候先取一次（预热确认卡），答完出卡不用再等；预热没取到不出声，出卡时照样会取。
 * 没载入成多半是断网或刚换版。一失败就把共用的块换成新的 dynamic（旧的会一直记着那次失败）：下一张卡自己重新取，失败那张点「重试」换过去。
 * 取失败过的直写卡不再自动写（记在下面 取失败过，这个页面里一直算数），留给人点：隔了一会儿，人可能已经重说过一遍。
 */
import { useEffect, useRef, useState, type ComponentProps, type ComponentType, type RefObject } from "react";
import dynamic from "next/dynamic";

export const 预热确认卡 = () => void import("@/components/ProposalBatch").catch(() => {}); // 清单引着单张卡，一次都取到

const 载入中 = () => <p className="muted" role="status">正在打开确认卡…</p>;
type 带重试<P> = ComponentType<P & { 重试?: () => void }>;
const 没载入 = { default: ({ 重试 }: { 重试?: () => void }) => (
  <p className="muted" role="alert">
    {typeof navigator !== "undefined" && !navigator.onLine ? "网络断了，连上网后点重试" : "确认卡没打开，重试还不行就刷新页面"}{" "}
    <button type="button" className="cli-link" onClick={重试}>重试</button>
  </p>
) };

const 取失败过 = new Set<string>();

/** 记号于：这次出卡里会自动写的那张卡的记号（没有就不记）；不自动：同一份参数，去掉自动写 */
function 可重试<P extends object>(造: (没取到: () => typeof 没载入) => 带重试<P>, 记号于: (p: P) => string | undefined, 不自动: (p: P) => P) {
  function 新块() {
    const 这块 = { 败: false, 等着: new Set<string>(), 组件: null as unknown as 带重试<P> };
    这块.组件 = 造(() => {
      这块.败 = true;
      这块.等着.forEach((x) => 取失败过.add(x)); // 切走了的那张也算取失败过
      块 = 新块();
      return 没载入;
    });
    return 这块;
  }
  let 块 = 新块(); // 载入成了各轮共用这一个
  return function ProposalBlock(p: P) {
    const [当前, set当前] = useState(() => 块);
    const 记号 = 记号于(p);
    useEffect(() => {
      if (!记号) return;
      if (当前.败) 取失败过.add(记号);
      else 当前.等着.add(记号);
    }, [当前, 记号]);
    return <当前.组件 {...(记号 && 取失败过.has(记号) ? 不自动(p) : p)} 重试={() => set当前(块)} />;
  };
}

/**
 * 当场答完那一轮：卡晚到、到了以后还会长高（读项目选项），头 2 秒里长一次跟一次；人翻上去了不动（跟一下 里判）。
 * 翻开旧对话的不跟：几轮的卡一起到，会互相抢着滚
 */
export function useFollowCard(框: RefObject<HTMLElement | null>, 跟一下: () => void, done: boolean, 卡数: number) {
  const 当场 = useRef(false);
  useEffect(() => { if (!done) 当场.current = true; }, [done]);
  useEffect(() => {
    if (!卡数 || !当场.current || !框.current) return;
    跟一下();
    const 看 = new ResizeObserver(跟一下);
    看.observe(框.current);
    const 到点 = setTimeout(() => 看.disconnect(), 2000);
    return () => { 看.disconnect(); clearTimeout(到点); };
  }, [框, 跟一下, 卡数]);
}

type 卡参 = ComponentProps<typeof import("@/components/ProposalCard").default>;
type 清单参 = ComponentProps<typeof import("@/components/ProposalBatch").default>;
export const ProposalCard = 可重试<卡参>(
  (没取到) => dynamic<卡参 & { 重试?: () => void }>(() => import("@/components/ProposalCard").catch(没取到), { ssr: false, loading: 载入中 }),
  (p) => (p.自动确认 ? p.记号 : undefined),
  (p) => ({ ...p, 自动确认: false }),
);
export const ProposalBatch = 可重试<清单参>(
  (没取到) => dynamic<清单参 & { 重试?: () => void }>(() => import("@/components/ProposalBatch").catch(没取到), { ssr: false, loading: 载入中 }),
  (p) => (p.自动确认卡id ? `${p.记号前缀}:${p.自动确认卡id}` : undefined),
  (p) => ({ ...p, 自动确认卡id: undefined }),
);
