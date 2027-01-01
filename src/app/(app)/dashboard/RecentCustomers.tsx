"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 读最近客户 } from "@/lib/recent-customers";
import type { 搜到的一条 } from "@/actions/global-search";

const 不听 = () => () => {};

/**
 * 首页欢迎态一行「最近看过」（T-0907）：和 ⌘K 空态同一份——浏览器只记 id（lib/recent-customers），
 * 名字、看不看得到由服务端按权限现查（global-search.ts 最近客户，公海打码、最多 5 位都在那边），这里不另存。
 * 有记录就先占住这一行的高，名字回来不顶动别的；没有记录、或一位都看不到了，整行不摆。
 */
export default function RecentCustomers({ 取, 用户id }: { 取: (ids: string[]) => Promise<搜到的一条[]>; 用户id: string }) {
  // 服务端没有 localStorage：先当没有，水合后再读。拼成一串，快照才稳定
  const 记着 = useSyncExternalStore(不听, () => JSON.stringify(读最近客户(window.localStorage, 用户id)), () => "[]");
  const [们, set们] = useState<搜到的一条[] | null>(null);
  useEffect(() => {
    const ids = JSON.parse(记着) as string[];
    if (!ids.length) return;
    let 作废 = false;
    取(ids).then((r) => { if (!作废) set们(r); }).catch(() => { if (!作废) set们([]); });
    return () => { 作废 = true; };
  }, [记着, 取]);

  if (记着 === "[]" || 们?.length === 0) return null;
  return (
    <div className="home-recent">
      {们 && (
        <nav className="home-recent-l" aria-label="最近看过">
          <span className="home-recent-k">最近看过</span>
          {们.map((x) => <Link key={x.id} href={x.去} prefetch={false} className="home-recent-i"><span>{x.name}</span><LinkPending /></Link>)}
        </nav>
      )}
    </div>
  );
}
