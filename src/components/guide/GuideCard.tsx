"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "antd";
import SideDrawer from "@/components/kit/SideDrawer";
import { useCloseFocus } from "@/lib/close-focus";
import { 引导文案, 跳过文案, 选节点, type 引导事实, type 引导身份 } from "@/lib/enterprise/guide-core";
import { 取引导视频 } from "@/lib/enterprise/guide-video";
import { 记一次使用 } from "@/lib/use-count-client";
import { 跳过引导 } from "@/app/(app)/guide-actions";

/**
 * 场景引导浮层（7.1）：非阻断——不是模态框、不盖遮罩、不抢焦点，下面的页面照常能点；
 * 只做「跳过」（没有键盘快捷键；补画像建议卡出现时由样式把本卡藏起来）。按路径出对应节点，条件和角色在 guide-core 里判。
 */
export default function GuideCard({ 身份, 事实, 已跳过 }: { 身份: 引导身份; 事实: 引导事实; 已跳过: string[] }) {
  const 路径 = usePathname() ?? "";
  const [跳过们, set跳过们] = useState<Set<string>>(() => new Set(已跳过));
  const 节点 = 选节点(路径, 身份, 事实, 跳过们);
  const [抽屉开, set抽屉开] = useState(false);
  const 入口Ref = useRef<HTMLButtonElement>(null);
  const 视频 = 取引导视频(节点);
  const 焦 = useCloseFocus(抽屉开);

  const 跳 = () => {
    if (!节点) return;
    const n = 节点;
    记一次使用("guide-card-skip");
    set跳过们((s) => new Set(s).add(n));
    跳过引导(n).catch(() => {});
  };
  const 出现节点 = 节点 ?? "";
  useEffect(() => { if (出现节点) 记一次使用("guide-card-show"); }, [出现节点]);
  if (!节点) return null;
  const 文 = 引导文案[节点];
  return (
    <aside className="guide-card" role="complementary" aria-label="场景引导" data-guide-node={节点}>
      <div className="guide-card-t">{文.标题}</div>
      <div className="guide-card-s">{文.说明}</div>
      <Button size="small" type="link" onClick={跳}>{跳过文案}</Button>
      {视频 && (
        <>
          <Button ref={入口Ref} size="small" type="link" onClick={() => { 记一次使用("guide-video-open"); set抽屉开(true); }}>看 30 秒视频</Button>
          <SideDrawer 模块 rootClassName={焦.类} title={视频.标题} open={抽屉开} onClose={() => set抽屉开(false)} destroyOnHidden afterOpenChange={(o) => { if (!o && 焦.可还) 入口Ref.current?.focus(); }}>
            <video src={视频.地址} controls preload="none" className="guide-card-video" />
          </SideDrawer>
        </>
      )}
    </aside>
  );
}
