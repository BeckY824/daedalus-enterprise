"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocalPref } from "@/lib/local-pref";
import { 滤坏勾选, 账号键of, 验偏好, type 偏好值, type 存着的值 } from "@/lib/user-pref";
import type { 胶囊, 胶囊操作, 胶囊页 } from "@/lib/quick-chips";

/**
 * 列显示、哪些筛选摆外面跟账号走（T-0289）。布局把本人存过的随页面带下来（首屏就是对的，不闪），改了走 存 这个 action。
 * 没有 Provider / value 是 null（个人版、单测、读不出来时）/ 页不在白名单：useAccountPref 就是 useLocalPref（读的时候滤掉坏值）。
 */
type 存动作 = (键: string, 值: 偏好值, 仅首次?: boolean) => Promise<{ ok: true; 值: 偏好值 } | { ok: false; error: string }>;
type 改常用动作 = (页: 胶囊页, 操作: 胶囊操作) => Promise<{ ok: true; 值: 胶囊[] } | { ok: false; error: string; 值?: 胶囊[] }>;
export type 账号偏好 = { 人: string; /** 切换视图中：看的是被看的人那份，改只在本页生效 */ 视图中: boolean; 值: Record<string, 存着的值>; 存: 存动作; /** 不给 = 不摆常用筛选胶囊 */ 改常用?: 改常用动作 };
type 上下文 = {
  值: Record<string, 存着的值>;
  视图中: boolean;
  写: (键: string, v: 偏好值) => Promise<boolean>;
  带上: (键: string, v: 偏好值) => Promise<boolean>;
  改常用?: (页: 胶囊页, 操作: 胶囊操作) => Promise<string | null>;
};
const Ctx = createContext<上下文 | null>(null);

/** 这台电脑的旧勾选已经带上过某个账号：旧键不分人，之后谁登录都不再拿它（共用电脑不串给第二个人） */
const 带过键 = (本机键: string) => `crm:pref-claimed:${本机键}`;
function 记带过(本机键: string) {
  try {
    localStorage.setItem(带过键(本机键), "true");
  } catch {
    /* 存储被禁：旧键也读不到，不会再带 */
  }
}

export function UserPrefProvider({ value, children }: { value: 账号偏好 | null; children: ReactNode }) {
  /** 这一页里改过的，按「谁 + 是不是切换视图」分开放：换人、进出视图不串 */
  const [改, 设改] = useState<Record<string, Record<string, 存着的值>>>({});
  const 带过的 = useRef(new Set<string>());
  const 在 = value !== null;
  const 视图中 = value?.视图中 ?? false;
  const 谁 = value ? `${value.人}|${视图中 ? "视图" : "本人"}` : "";
  const 存 = value?.存;
  const 写 = useCallback(async (键: string, v: 偏好值) => {
    设改((旧) => ({ ...旧, [谁]: { ...旧[谁], [键]: v } }));
    if (视图中 || !存) return false;
    // 没存上：界面留着刚点的，不弹窗
    return 存(键, v).then((r) => r.ok, () => false);
  }, [谁, 视图中, 存]);
  const 带上 = useCallback(async (键: string, v: 偏好值) => {
    const 记 = `${谁}|${键}`;
    // 一次页面加载只试一回；没成的下次打开再试
    if (视图中 || !存 || 带过的.current.has(记)) return false;
    带过的.current.add(记);
    const r = await 存(键, v, true).catch(() => null);
    if (!r?.ok) return false;
    // 等结果时人又点了：以刚点的为准
    设改((旧) => (旧[谁] && 键 in 旧[谁] ? 旧 : { ...旧, [谁]: { ...旧[谁], [键]: r.值 } }));
    return true;
  }, [谁, 视图中, 存]);
  const 改常用动作 = value?.改常用;
  /** 回 null = 改成了；否则是没改成的那一句。两种都以服务端带回的最新那份为准（另一台设备刚存的也跟着出来） */
  const 改常用 = useMemo(() => 改常用动作 && (async (页: 胶囊页, 操作: 胶囊操作): Promise<string | null> => {
    if (视图中) return "切换视图时不能改别人的常用筛选";
    const r = await 改常用动作(页, 操作).catch(() => ({ ok: false as const, error: "没存上，请稍后再试", 值: undefined }));
    const 新 = r.值;
    if (新) 设改((旧) => ({ ...旧, [谁]: { ...旧[谁], [`chips:${页}`]: 新 } }));
    return r.ok ? null : r.error;
  }), [谁, 视图中, 改常用动作]);
  const 底 = value?.值;
  const 这人改 = 改[谁];
  const ctx = useMemo<上下文 | null>(() => (在 ? { 值: { ...底, ...这人改 }, 视图中, 写, 带上, 改常用 } : null), [在, 底, 这人改, 视图中, 写, 带上, 改常用]);
  return <Ctx.Provider value={ctx}>{children}</Ctx.Provider>;
}

/** 同 useLocalPref（默认 null），多回一格「跟账号」：这一项是不是换设备也一样 */
export function useAccountPref(本机键: string): [偏好值, (v: 偏好值) => void, boolean] {
  const [本机原, 存本机] = useLocalPref<unknown>(本机键, null);
  const 本机 = useMemo(() => 滤坏勾选(本机原) ?? null, [本机原]);
  const [带过] = useLocalPref<boolean>(带过键(本机键), false);
  const ctx = useContext(Ctx);
  const 键 = 账号键of(本机键);
  const 用 = 键 ? ctx : null;
  const 有行 = !!用 && !!键 && 键 in 用.值;
  /** 账号没存过、这台电脑有旧勾选、还没带给过谁：先照旧勾选显示，同时带上账号 */
  const 待带 = !!用 && !用.视图中 && !有行 && !带过 && Array.isArray(本机);
  const 带上 = 用?.带上;
  const 写账号 = 用?.写;
  useEffect(() => {
    if (!待带 || !带上 || !键 || !验偏好(键, 本机).ok) return;
    void 带上(键, 本机).then((成) => { if (成) 记带过(本机键); });
  }, [待带, 带上, 键, 本机, 本机键]);
  const 写 = useCallback((v: 偏好值) => {
    if (!写账号 || !键) return 存本机(v);
    void 写账号(键, v).then((成) => { if (成 && 待带) 记带过(本机键); });
  }, [写账号, 键, 存本机, 待带, 本机键]);
  const 值 = !用 || !键 ? 本机 : 有行 ? (用.值[键] as 偏好值) : 待带 ? 本机 : null;
  return [值, 写, !!用];
}

/** 这一页的常用筛选胶囊（T-0860）；个人版没有账号偏好 = null，整行不摆。能改 = 不在切换视图里 */
export function useQuickChips(页: 胶囊页): { 胶囊们: 胶囊[]; 能改: boolean; 改: (操作: 胶囊操作) => Promise<string | null> } | null {
  const ctx = useContext(Ctx);
  const 改 = ctx?.改常用;
  if (!ctx || !改) return null;
  return { 胶囊们: (ctx.值[`chips:${页}`] as 胶囊[] | undefined) ?? [], 能改: !ctx.视图中, 改: (操作) => 改(页, 操作) };
}
