"use client";
/**
 * ?new=1 / ?import=paste 进来但办不了（T-1571）：列表顶上说一句为什么没弹，样子同 LandingNote。
 * 地址上真带着参数才出话，随即抹掉：点过「知道了」再点一次「新建」还会出；刷新、离开再后退（页面缓存里话还在、地址上没参数）不重复出。
 * 抹参数传 null 给 replaceState，Next 才会跟着改自己记的地址；原样传 history.state 它当没改，之后一刷新数据又把参数写回来。
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

export default function DeniedNote({ 话 }: { 话: string | null }) {
  const [记, set记] = useState<string | null>(null);
  // 再点一次「新建」时 Next 可能沿用旧数据、不重画本组件；订着地址，地址一变就重画，下面那段才会再跑
  useSearchParams();
  useEffect(() => {
    if (!话) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("new") && !url.searchParams.has("import")) return;
    url.searchParams.delete("new");
    url.searchParams.delete("import");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 要不要出话看的是浏览器地址，只能挂上以后才知道
    set记(话);
  });
  if (!记) return null;
  return (
    <div role="status" className="cu-said cu-said-row landing-note">
      {记}
      <button type="button" className="landing-note-x" onClick={() => set记(null)}>
        知道了
      </button>
    </div>
  );
}
