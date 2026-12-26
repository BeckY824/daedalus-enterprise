"use client";
/** 提醒点进来要落的财务卡这里没有（没权看、板块关着、单子没了，分不清是哪种）：说一句，同一张卡只说一次。落到卡上的那一下在各张卡自己身上 */
import { useEffect, useRef } from "react";
import { App } from "antd";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { 发货卡落点 } from "@/lib/project/finance-board/states";
import { 建议价落点 } from "@/lib/project/finance-board/price-words";

export default function CardMissing({ projectId, 在 }: { projectId: string; 在: { 发货: boolean; 建议成交价: boolean } }) {
  const { message } = App.useApp();
  const 现 = useRef(在);
  const 说过 = useRef(new Set<string>());
  const 等 = useRef<number[]>([]);
  useEffect(() => { 现.current = 在; });
  useEffect(() => {
    const 们 = 等.current;
    return () => 们.forEach(window.clearTimeout);
  }, [projectId]);
  // 停一会儿再看：正停在这页时点通知，新数据可能还没换上
  const 查 = (落点: string, 名: keyof typeof 在, 话: string) => {
    等.current.push(window.setTimeout(() => {
      const 键 = `${projectId}:${落点}`;
      if (现.current[名] || 说过.current.has(键)) return;
      说过.current.add(键);
      message.info({ content: 话, key: 键 });
    }, 1500));
  };
  useLinkFocus(发货卡落点, projectId, (u) => 指着(u, 发货卡落点), () => 查(发货卡落点, "发货", "发货信息这里看不到"));
  useLinkFocus(建议价落点, projectId, (u) => 指着(u, 建议价落点) || u.searchParams.has("bj"), () => 查(建议价落点, "建议成交价", "参考底价这里看不到"));
  return null;
}
