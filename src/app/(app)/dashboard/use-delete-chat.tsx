"use client";

import { useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { 删掉对话的屏, 新起一屏, 当前对话, 首页屏 } from "@/lib/home-thread";
import { clearJob } from "@/lib/ai-jobs";
import { 删除对话 } from "./threads";

/**
 * 删一条对话。确认是就地一行「删掉这条对话？ 删掉 / 取消」（components/InlineConfirm，不弹框），
 * 由调用处画；这里只管删和删后清理：中栏每行的 ⋯ 和对话框头部的 ⋯（设计语言 HC-1）用同一份。
 */
export function useDeleteChat() {
  const router = useRouter();
  const sp = useSearchParams();
  const [, startTransition] = useTransition();
  const 选中 = sp.get("c") ?? 当前对话(首页屏) ?? "";

  return async function 删(id: string) {
    const r = await 删除对话(id).catch(() => ({ ok: false as const }));
    if (!r.ok) return { ok: false, error: "删不掉这条对话" };
    /*
      库里删了还不算删完：**每一页的面板各自存着一屏**（见 lib/home-thread），
      那几屏里还挂着这条对话问过的话。2026-09-19 报上来的：在这条列表里把对话
      全删了，回到数据页、线索页，面板里那几句问过的话还在——人以为删干净了。
      所以按对话 id 把所有挂在它名下的屏一并空掉，对应的任务（答案存在那儿）也清掉。
    */
    for (const 轮 of 删掉对话的屏(id)) clearJob(`home:${轮}`);
    // 删的正好是开着的那条：回到一屏新对话
    if (id === 选中) {
      新起一屏(首页屏);
      router.push("/dashboard");
    }
    startTransition(() => router.refresh());
    return { ok: true };
  };
}
