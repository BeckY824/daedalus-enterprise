"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "antd";
import { 引导文案, 跳过文案, 选节点, type 引导事实, type 引导身份 } from "@/lib/enterprise/guide-core";
import { 跳过引导 } from "@/app/(app)/guide-actions";

/**
 * 场景引导浮层（7.1）：非阻断——不是模态框、不盖遮罩、不抢焦点，下面的页面照常能点；
 * 只做「跳过」（键盘 Esc 也算跳过）。按路径出对应节点，条件和角色在 guide-core 里判。
 */
export default function GuideCard({ 身份, 事实, 已跳过 }: { 身份: 引导身份; 事实: 引导事实; 已跳过: string[] }) {
  const 路径 = usePathname() ?? "";
  const [跳过们, set跳过们] = useState<Set<string>>(() => new Set(已跳过));
  const 节点 = 选节点(路径, 身份, 事实, 跳过们);

  const 跳 = () => {
    if (!节点) return;
    const n = 节点;
    set跳过们((s) => new Set(s).add(n));
    跳过引导(n).catch(() => {});
  };
  useEffect(() => {
    if (!节点) return;
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const n = 节点;
        set跳过们((s) => new Set(s).add(n));
        跳过引导(n).catch(() => {});
      }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [节点]);

  if (!节点) return null;
  const 文 = 引导文案[节点];
  return (
    <aside className="guide-card" role="complementary" aria-label="场景引导" data-guide-node={节点}>
      <div className="guide-card-t">{文.标题}</div>
      <div className="guide-card-s">{文.说明}</div>
      <Button size="small" type="link" onClick={跳}>{跳过文案}</Button>
    </aside>
  );
}
