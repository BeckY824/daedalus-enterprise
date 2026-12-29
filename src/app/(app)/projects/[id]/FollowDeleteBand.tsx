"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "antd";

/**
 * 删沟通的确认条（原型 dt.talkdel，P-界面-40 就地确认）：长在这一条下面，写清进回收站、谁能恢复——
 * 删的人自己多半恢复不了（只有系统管理员和回收站副手能恢复），原来那句「30 天内可恢复」对他不成立。
 * 打开焦点落在「确认删除」上，Esc = 取消；删的时候键转圈、不收第二下
 */
/**
 * 设计语言 D4 · M7-c（P-界面-40）：原地确认 3 秒没动就自己收起；删的时候不收。
 * 停表：鼠标停在条上（移开重新数 3 秒）；键盘焦点在条里（Tab / 回车从 ⋮ 菜单进来，autoFocus 落在「确认删除」上——
 * 读屏、键盘用户要多久就给多久，WCAG 2.2.1；PR #402 审查）。触屏点一下不算悬停，不重新计时。
 * 鼠标点开时 autoFocus 那一下不算键盘焦点（:focus-visible 不中），照样 3 秒收起
 */
function useAutoCollapse(条: React.RefObject<HTMLDivElement | null>, 取消: () => void, 忙: boolean) {
  const [悬停, set悬停] = useState(false);
  const [键盘在里, set键盘在里] = useState(false);
  const 取消们 = useRef(取消);
  useEffect(() => { 取消们.current = 取消; }, [取消]);
  useEffect(() => {
    if (忙 || 悬停 || 键盘在里) return;
    const t = window.setTimeout(() => 取消们.current(), 3000);
    return () => window.clearTimeout(t);
  }, [忙, 悬停, 键盘在里]);
  return {
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === "mouse") set悬停(true); },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === "mouse") set悬停(false); },
    onFocus: (e: React.FocusEvent) => { if ((e.target as HTMLElement).matches(":focus-visible")) set键盘在里(true); },
    onBlur: (e: React.FocusEvent) => { if (!条.current?.contains(e.relatedTarget as Node | null)) set键盘在里(false); },
  };
}

// 名字要英文开头：hooks 规则只认大写开头的组件（ProjectDetail 里叫 删沟通条）
export default function FollowDeleteBand({ 忙, 取消, 删 }: { 忙: boolean; 取消: () => void; 删: () => void }) {
  /**
   * 弹出来焦点先落在「取消」（#402 复审）：多按一下回车只会收起，不会误删；要删得再 Tab 到「确认删除」。
   * 收起（取消、Esc、到点自己收）后焦点还给这一条的 ⋮，不掉到 body（焦点原来在条里或已经掉了才还，不抢别处的）
   */
  const 条 = useRef<HTMLDivElement>(null);
  const 收 = () => {
    const 行 = 条.current?.closest(".proj-follow-row");
    const a = document.activeElement;
    const 要还 = !a || a === document.body || !!条.current?.contains(a);
    取消();
    if (要还) window.setTimeout(() => 行?.querySelector<HTMLElement>('[aria-label="这条沟通的更多操作"]')?.focus(), 0);
  };
  // 3 秒自己收起（D4 · M7-c）
  const 停住 = useAutoCollapse(条, 收, 忙);
  return (
    <div
      ref={条}
      className="pd-del-band"
      role="group"
      aria-label="确认删除这条沟通"
      {...停住}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); 收(); } }}
    >
      <span className="pd-del-band-t">删了进回收站 30 天，系统管理员或回收站副手能恢复；由它带出的下一步会一起清掉</span>
      <span className="pd-del-band-a">
        <Button size="small" autoFocus onClick={收} disabled={忙}>取消</Button>
        <Button size="small" type="primary" danger loading={忙} onClick={删}>确认删除</Button>
      </span>
    </div>
  );
}
