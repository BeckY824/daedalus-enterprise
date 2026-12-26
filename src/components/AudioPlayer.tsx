"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dropdown, type MenuProps } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { DeleteOutlined, DownloadOutlined, EllipsisOutlined, StarOutlined } from "@/components/icons";

const 倍速们 = [1, 1.5, 2];
const 钟 = (秒: number) => `${Math.floor(秒 / 60)}:${String(Math.floor(秒 % 60)).padStart(2, "0")}`;

/**
 * 全站录音播放条（UI-1229）：播放钮、文件名、进度条、已播 / 总长、倍速、「⋯」菜单（下载、提名加精、删除）。
 * 不预拉文件（preload="none"）；总长用库里记的时长，没有就等放起来读，读不到写「—」、进度条不能拖。
 * 一处放，别处停。下载、提名、删除给不给由外面按权限定，不给就没有那一项
 */
export default function AudioPlayer({ src, label, name, durationMs, 下载, 提名, 删, extra }: {
  src: string;
  label: string;
  name?: string;
  durationMs?: number | null;
  下载?: { href: string; name: string };
  提名?: (() => void) | null;
  删?: { 问: string; 做: () => Promise<{ ok: true } | { ok: false; error: string }> } | false;
  /** 跟在文件名后面的东西：类型、提名状态、看文字 */
  extra?: ReactNode;
}) {
  const 声 = useRef<HTMLAudioElement>(null);
  const 条 = useRef<HTMLInputElement>(null);
  const [在放, set在放] = useState(false);
  const [已播, set已播] = useState(0);
  const [读到长, set读到长] = useState(0);
  const [倍, set倍] = useState(1);
  const [放不出, set放不出] = useState(false);
  const [问删, set问删] = useState(false);
  const 总 = durationMs ? durationMs / 1000 : 读到长;
  const 叫 = name ?? "录音";

  useEffect(() => { 条.current?.style.setProperty("--p", `${总 ? Math.min(100, (已播 / 总) * 100) : 0}%`); }, [已播, 总]);
  // 页面上别的声音（含录音面板里浏览器自带的）开始放，这条停
  useEffect(() => {
    const 停 = (e: Event) => { if (e.target !== 声.current) 声.current?.pause(); };
    document.addEventListener("play", 停, true);
    return () => document.removeEventListener("play", 停, true);
  }, []);

  const 放 = () => { void 声.current?.play()?.catch(() => {}); };
  function 跳到(秒: number) {
    const a = 声.current;
    if (!a || !总) return;
    const 到 = Math.min(总, Math.max(0, 秒));
    a.currentTime = 到;
    set已播(到);
  }

  const 菜单: NonNullable<MenuProps["items"]> = [];
  if (下载) 菜单.push({ key: "down", icon: <DownloadOutlined />, label: <a href={下载.href} download={下载.name}>下载</a> });
  if (提名) 菜单.push({ key: "star", icon: <StarOutlined />, label: <span data-testid="star-nominate">提名加精</span>, onClick: () => 提名() });
  if (删) 菜单.push({ key: "del", icon: <DeleteOutlined />, label: "删除", danger: true, onClick: () => set问删(true) });
  const 更多 = 菜单.length > 0 && (
    <Dropdown trigger={["click"]} placement="bottomRight" menu={{ items: 菜单, onClick: (e) => e.domEvent.stopPropagation() }}>
      <button type="button" className="aplay-btn" aria-label={`${叫} 的更多操作`}><EllipsisOutlined aria-hidden /></button>
    </Dropdown>
  );

  return (
    <div className="aplay" data-testid="audio-player">
      <div className="aplay-row">
        <audio ref={声} preload="none" src={src} aria-label={label}
          onPlay={(e) => { e.currentTarget.playbackRate = 倍; set在放(true); set放不出(false); }}
          onPause={() => set在放(false)}
          onTimeUpdate={(e) => set已播(e.currentTarget.currentTime)}
          onDurationChange={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) set读到长(d); }}
          onError={() => { set放不出(true); set在放(false); }} />
        <button type="button" className="aplay-go" data-on={在放 || undefined} aria-label={`${在放 ? "暂停" : "播放"} ${叫}`} onClick={() => (在放 ? 声.current?.pause() : 放())} />
        {name && <span className="aplay-name" data-tip={name}>{name}</span>}
        {extra && <span className="aplay-extra">{extra}</span>}
        <input ref={条} type="range" className="aplay-bar" min={0} max={总 || 1} step="any" value={总 ? Math.min(已播, 总) : 0} disabled={!总}
          aria-label={`${叫} 播放进度`} aria-valuetext={`${钟(已播)} / ${总 ? 钟(总) : "—"}`}
          onChange={(e) => 跳到(Number(e.target.value))}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            跳到(已播 + (e.key === "ArrowLeft" ? -5 : 5));
          }} />
        <span className="aplay-time">{钟(已播)} / {总 ? 钟(总) : "—"}</span>
        <button type="button" className="aplay-btn aplay-rate" aria-label={`倍速 ${倍}`} onClick={() => { const 下 = 倍速们[(倍速们.indexOf(倍) + 1) % 倍速们.length]!; set倍(下); if (声.current) 声.current.playbackRate = 下; }}>{倍} 倍</button>
        {删 ? <InlineConfirm 问={删.问} 是="删掉" 开={问删} set开={set问删} 接焦点 做={删.做}>{更多}</InlineConfirm> : 更多}
      </div>
      {放不出 && (
        <div className="att-note att-note-err" role="alert">
          录音没放出来，可能刚到期或被删了 <button type="button" className="aplay-retry" onClick={() => { set放不出(false); 声.current?.load(); 放(); }}>重试</button>
        </div>
      )}
    </div>
  );
}
