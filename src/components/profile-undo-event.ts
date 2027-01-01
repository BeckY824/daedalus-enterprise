/**
 * 补画像在别处（项目页 / 操作记录的「AI 补画像记录」）退回成功后喊一声（T-1884）：
 * 同一页上那条记录的回执跟着变。只传结果，收的一方不再调服务端。
 */
import { useEffect, useRef } from "react";

export const 画像退回事件名 = "ent-profile-undone";

export type 画像退回事件 = {
  号: string; projectId: string;
  /** 整条都退回到旧值了 */
  全退: boolean;
  退了: string[];
  /** 写入后又改过、没退成的项 */
  没退: { 键: string; 说明?: string }[];
};

export function 报画像退回(详: 画像退回事件): void {
  window.dispatchEvent(new CustomEvent<画像退回事件>(画像退回事件名, { detail: 详 }));
}

/** 回执那头收：凭据 = 这张回执现在能撤的那条（没写入 / 撤过了传 undefined），号和项目都对上才动 */
export function useUndoEcho(
  凭据: { kind: string; 号?: string; projectId?: string } | undefined,
  整条退了: () => void,
  退了几项: (项态: Record<string, "已退" | "改过">, 说明: Record<string, string>) => void,
): void {
  const 最新 = useRef({ 凭据, 整条退了, 退了几项 });
  useEffect(() => {
    最新.current = { 凭据, 整条退了, 退了几项 };
  });
  useEffect(() => {
    const 收 = (e: Event) => {
      const 详 = (e as CustomEvent<画像退回事件>).detail;
      const { 凭据: 凭, 整条退了: 全, 退了几项: 部分 } = 最新.current;
      if (凭?.kind !== "project_profile" || 凭.号 !== 详.号 || 凭.projectId !== 详.projectId) return;
      if (详.全退) return 全();
      部分(
        { ...Object.fromEntries(详.退了.map((k) => [k, "已退" as const])), ...Object.fromEntries(详.没退.map((x) => [x.键, "改过" as const])) },
        Object.fromEntries(详.没退.flatMap((x) => (x.说明 ? [[x.键, x.说明]] : []))),
      );
    };
    window.addEventListener(画像退回事件名, 收);
    return () => window.removeEventListener(画像退回事件名, 收);
  }, []);
}
