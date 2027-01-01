"use client";

import { useEffect, useSyncExternalStore, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { 带人 } from "@/lib/list-return";
import { showUndo } from "@/components/UndoBar";
import { 删掉对话的屏, 新起一屏, 当前对话, 首页屏 } from "@/lib/agent/home-thread";
import { clearJob } from "@/lib/ai-jobs";
import { 删除对话 } from "@/actions/chat-threads";

/**
 * 删一条对话：不问，点了就从列表拿走，出撤销条（components/UndoBar），过了时限才真删。
 * 中栏每行的 ⋯ 和对话框头部的 ⋯（设计语言 HC-1）用同一份。
 *
 * 中途关页面、刷新按已删算：离页那一下撤销条会把删除请求发出去，但浏览器可能掐掉它——
 * 所以发请求前把 id 记进 localStorage，服务端回过话才抹掉，下次打开列表见到没抹的记号接着删完。
 * 还能撤销的时候不记：别的标签页见到记号就会真删，这边再点撤销就晚了。
 */
const 记号键 = () => 带人("crm:pending-chat-delete");
const 无: ReadonlySet<string> = new Set();
let 藏着 = 无;
const 听着 = new Set<() => void>();
let 在离页 = false;

const 读记号 = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(记号键()) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};
function 写记号(id: string, 在: boolean) {
  const 余 = 读记号().filter((x) => x !== id);
  try { localStorage.setItem(记号键(), JSON.stringify(在 ? [...余, id] : 余)); } catch { /* 存不了就只靠离页那一下 */ }
}
function 藏(id: string, 要藏: boolean) {
  const 新 = new Set(藏着);
  if (要藏) 新.add(id);
  else 新.delete(id);
  藏着 = 新;
  for (const f of 听着) f();
}
const 订 = (f: () => void) => { 听着.add(f); return () => void 听着.delete(f); };

async function 真删(id: string, 刷新: () => void) {
  写记号(id, true);
  const r = await 删除对话(id).catch(() => null);
  // 离页时被掐掉的请求：记号和藏着都留着，下次接着删
  if (!r && 在离页) return;
  写记号(id, false);
  if (!r?.ok) {
    藏(id, false);
    return { ok: false, error: "删不掉这条对话" };
  }
  /*
    库里删了还不算删完：**每一页的面板各自存着一屏**（见 lib/home-thread），
    那几屏里还挂着这条对话问过的话。2026-09-19 报上来的：在这条列表里把对话
    全删了，回到数据页、线索页，面板里那几句问过的话还在——人以为删干净了。
    所以按对话 id 把所有挂在它名下的屏一并空掉，对应的任务（答案存在那儿）也清掉。
  */
  for (const 轮 of 删掉对话的屏(id)) clearJob(`home:${轮}`);
  刷新();
}

/** 列表里先别摆出来的那几条；上次没删完的在这儿接着删 */
export function useHiddenChats(): ReadonlySet<string> {
  const router = useRouter();
  useEffect(() => {
    for (const id of 读记号()) {
      if (藏着.has(id)) continue;
      藏(id, true);
      void 真删(id, () => router.refresh());
    }
  }, [router]);
  return useSyncExternalStore(订, () => 藏着, () => 无);
}

export function useDeleteChat() {
  const router = useRouter();
  const sp = useSearchParams();
  const [, startTransition] = useTransition();
  const 选中 = sp.get("c") ?? 当前对话(首页屏) ?? "";

  /** 对话框头部的 ⋯ 删的一定是开着的那条，直接传 true */
  return function 删(id: string, 开着它 = id === 选中) {
    window.addEventListener("pagehide", () => { 在离页 = true; }, { once: true });
    window.addEventListener("pageshow", () => { 在离页 = false; }, { once: true });
    藏(id, true);
    // 删的正好是开着的那条：回到一屏新对话
    if (开着它) {
      新起一屏(首页屏);
      router.push("/dashboard");
    }
    showUndo({
      话: "已删除",
      撤销: () => {
        藏(id, false);
        // 删之前开着它、人还停在那屏新对话上：接回去
        if (开着它 && location.pathname === "/dashboard" && !location.search) router.push(`/dashboard?c=${id}`);
      },
      到点: () => 真删(id, () => startTransition(() => router.refresh())),
    });
  };
}
