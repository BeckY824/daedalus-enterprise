/**
 * 只读的「起算时刻」行（短板清单 #5）：开关总览的卡和组织规则原卡下方各放一份，格式在服务端已经排好（北京时间），这里只显示。
 * 空 =「未启用」；存的值读不出 =「存的值读不出，请联系我们」（和未启用分开）；一行省略号、悬停看全文；不给改
 */
import type { 起算时刻们, 起算键 } from "@/lib/enterprise/since-readonly";

export type 起算行 = { id: string; 标: string; 值: string | null; 坏?: boolean };

/**
 * 超时自动转卡下的只读行：开关总览的卡两行都放；
 * 组织规则原卡下方「历史数据起算」已有可改的 HistoryFromRow（系统管理员能改、别人只读），只放第一行（含历史 = false）
 */
export const 超时转起算行 = (s: 起算时刻们, 含历史 = true): 起算行[] => [
  { id: "reply-since", 标: "从这个时刻起算超时", 值: s.超时转, 坏: s.存坏.includes("超时转" satisfies 起算键) },
  ...(含历史 ? [{ id: "reply-history", 标: "历史数据从这个时刻起算", 值: s.历史起算, 坏: s.存坏.includes("历史起算") }] : []),
];
/** 重复咨询验证时限卡下的一行 */
export const 验证时限起算行 = (s: 起算时刻们): 起算行[] => [
  { id: "verify-since", 标: "从这个时刻起算验证时限", 值: s.验证时限, 坏: s.存坏.includes("验证时限") },
];

/** 线索验证两个自记起算时刻（E-1006）：线索初判计时、90 分钟找创建人 */
export const 线索验证起算行 = (s: 起算时刻们): 起算行[] => [
  { id: "initial-since", 标: "线索验证等负责人判定的计时起算", 值: s.初判计时, 坏: s.存坏.includes("初判计时") },
  { id: "nudge90-since", 标: "90 分钟找创建人起算", 值: s.九十拍, 坏: s.存坏.includes("九十拍") },
];

export default function SinceLines({ 行们, 关着 = false }: { 行们: 起算行[]; 关着?: boolean }) {
  return (
    <>
      {行们.map((r) => {
        const 话 = `${r.标}：${r.坏 ? "存的值读不出，请联系我们" : (r.值 ?? "未启用")}`;
        return (
          <p key={r.id} className="since-line muted" data-testid={`since-${r.id}`} title={话}>{话}</p>
        );
      })}
      {关着 && <p className="since-line muted" data-testid="since-off" title="关着不计时，再打开会重记超时起算时刻">关着不计时，再打开会重记超时起算时刻</p>}
    </>
  );
}
