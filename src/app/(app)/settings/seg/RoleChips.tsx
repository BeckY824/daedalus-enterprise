"use client";

import { useLayoutEffect, useRef } from "react";
import { Tooltip } from "antd";
import { 角色名, type 业务角色 } from "@/lib/sync/dept-policy";

/** 成员表的业务角色小标签：一行放得下几个摆几个，放不下收成 +N（悬停看全部），不把字截成半个（T-1091） */
export default function RoleChips({ 角色 }: { 角色: readonly 业务角色[] }) {
  const 格 = useRef<HTMLSpanElement>(null);
  const 全 = 角色.map((x) => 角色名[x]).join("、");
  useLayoutEffect(() => {
    const el = 格.current;
    if (!el) return;
    const 量 = () => {
      const 标 = [...el.children] as HTMLElement[];
      const 多 = 标.pop()!;
      for (const x of 标) x.hidden = false;
      多.hidden = true;
      el.classList.remove("is-tight");
      let n = 标.length;
      while (n > 1 && el.scrollWidth > el.clientWidth) {
        标[--n].hidden = true;
        多.hidden = false;
        多.textContent = `+${标.length - n}`;
      }
      // 只剩一个还放不下：让它带「…」
      if (el.scrollWidth > el.clientWidth) el.classList.add("is-tight");
    };
    量();
    const ro = new ResizeObserver(量);
    ro.observe(el);
    return () => ro.disconnect();
  }, [全]);
  if (!角色.length) return <>—</>;
  return (
    <Tooltip key={全} title={全}>
      <span ref={格} className="member-role-cell">
        {角色.map((x) => <span key={x} className="member-role-chip">{角色名[x]}</span>)}
        <span className="member-role-chip member-role-plus" hidden />
      </span>
    </Tooltip>
  );
}
