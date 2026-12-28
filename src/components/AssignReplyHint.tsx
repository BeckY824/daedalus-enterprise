"use client";

/** 指定分配 / 自动分配、还没填回复时间时的灰字（T-1145）；时刻由服务端算好 */
import { useEffect, useState } from "react";
import { 读分配回复提示 } from "@/lib/enterprise/assign-reply-hint-actions";

export default function AssignReplyHint({ 方式, ownerId, 定时, 已填 }: { 方式?: number | null; ownerId?: string; 定时?: string | null; 已填: boolean }) {
  const 要 = !已填 && (方式 === 0 || 方式 === 1);
  const 人 = 方式 === 0 ? ownerId || "" : "";
  const 键 = 要 ? `${方式}|${人}|${定时 ?? ""}` : "";
  const [得, set得] = useState<{ 键: string; 话: string | null } | null>(null);
  useEffect(() => {
    if (!键) return;
    let 过期 = false;
    Promise.resolve(读分配回复提示({ ownerId: 人 || undefined, 定时 }))
      .then((话) => { if (!过期) set得({ 键, 话 }); })
      .catch(() => {});
    return () => { 过期 = true; };
  }, [键, 人, 定时]);
  if (!键 || 得?.键 !== 键 || typeof 得.话 !== "string") return null;
  return <span className="muted arh-hint" data-testid="assign-reply-hint">{得.话}</span>;
}
