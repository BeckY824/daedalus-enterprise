"use client";

/**
 * 详情页页头上面那一行「← 返回客户列表（第 N 页）」（员工反馈 1A，规矩见 lib/list-return.ts）：
 * 回最近看的那张列表的原地址（筛选、排序、页码、页签），滚动由外壳上的 ListMemory 滚回去（components/ListReturn.tsx）
 */
import { useMemo, useSyncExternalStore, createContext, useContext, type ReactNode } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { ArrowLeftOutlined } from "@/components/icons";
import { useBusiness } from "@/lib/business-client";
import { 回列表文字, 地址快照, 解析地址们, 订阅地址, 列表路径, 列表种of, type 列表种 } from "@/lib/list-return";
import { 订阅来处, 读来处, 是左栏页返回 } from "@/lib/record-from";
import { 企业版页名 } from "@/lib/enterprise/nav";

const 服务端快照 = () => "";
const 现在的来处 = () => 读来处(window.location.pathname);

/** 左栏页名对不上的几张子页 */
const 子页名: Record<string, string> = { "/pool/approvals": "放回审批", "/customers/dupes": "疑似重复清单", "/customers/merge-requests": "合并申请", "/projects/cold": "冷项目", "/delete-requests": "删除申请", "/feishu-inbox": "飞书消息" };

/** 这一页记着的来处 → 返回到哪、叫什么（「消息」「首页」「客户列表（第 3 页）」）；没记过是 null */
export function useBackFrom(): { href: string; 名: string } | null {
  const b = useBusiness();
  const 财务 = useContext(开票叫财务);
  const 来处 = useSyncExternalStore(订阅来处, 现在的来处, 服务端快照);
  if (!来处) return null;
  const [来路, 来查 = ""] = 来处.split("?");
  const 来种 = 列表种of(来路);
  const 名 = 来种
    ? 回列表文字(来种, 来处, b.customer, b.projectMode ? "新线索" : "线索").slice(2)
    : (子页名[来路] ?? 企业版页名(来路, new URLSearchParams(来查).get("pool"), b.customer, 财务));
  return 名 ? { href: 来处, 名 } : null;
}

/** 公用页头自带的那一行：左栏里有的页，从消息、首页点进来才出（UI-1229） */
export function S左栏返回() {
  const 返回 = useBackFrom();
  // 设置页页顶自己有一颗（settings/SegExtras.tsx），这里不重复出
  if (!返回 || window.location.pathname === "/settings" || !是左栏页返回(window.location.pathname, 返回.href)) return null;
  return (
    <div className="page-head-back">
      <Link href={返回.href} className="back-to-list" data-testid="back-to-list">
        <ArrowLeftOutlined aria-hidden />
        <span className="back-to-list-t">返回{返回.名}</span>
        <LinkPending />
      </Link>
    </div>
  );
}

/** 记住的地址表（服务端和第一次渲染是空的，挂上之后才读 sessionStorage，不会对不上水合） */
export function useRememberedLists() {
  const raw = useSyncExternalStore(订阅地址, 地址快照, 服务端快照);
  return useMemo(() => 解析地址们(raw), [raw]);
}

const 开票叫财务 = createContext(false);
/** 财务板块开着时左栏「开票」叫「财务」，返回那一行跟着叫（layout 给） */
export function 开票叫财务Provider({ value, children }: { value: boolean; children: ReactNode }) {
  return <开票叫财务.Provider value={value}>{children}</开票叫财务.Provider>;
}

/**
 * 详情页页头「← 返回…」：从哪一页点进来，写的、回的就是哪一页（lib/record-from.ts）。
 * 来处是列表的回原来的筛选和页码（滚动由 ListMemory 滚回去）；开票、复盘、首页这些写页名。
 * 没有来处（收藏、别人发的链接进来）回最近看的那张列表，没记过就回 默认 那张列表的第 1 页
 */
export default function BackToList({ 默认 = "客户", 不看最近 = false }: {
  默认?: 列表种;
  /** 列表类整页（项目、联系人…）：没有来处固定回 默认 那张列表——「最近看的那张」可能就是自己 */
  不看最近?: boolean;
}) {
  const 地址们 = useRememberedLists();
  const b = useBusiness();
  const 财务 = useContext(开票叫财务);
  const 来处 = useSyncExternalStore(订阅来处, 现在的来处, 服务端快照);
  const [来路, 来查 = ""] = 来处.split("?");
  const 来种 = 列表种of(来路);
  const 页名 = 来处 && !来种 ? (子页名[来路] ?? 企业版页名(来路, new URLSearchParams(来查).get("pool"), b.customer, 财务)) : "";
  const 种 = 来种 ?? (不看最近 ? undefined : 地址们.最近) ?? 默认;
  const href = 页名 ? 来处 : (地址们[种] ?? (来种 ? 来处 : 列表路径[种]));
  // 线索页在项目模式下叫「新线索」（leads/page.tsx 企业版项目 = 企业版 + projectMode；本仓只有企业版），和页名对齐
  const 文字 = 页名 ? `返回${页名}` : 回列表文字(种, href, b.customer, b.projectMode ? "新线索" : "线索");
  return (
    <Link href={href} className="back-to-list" title={文字} aria-label={文字} data-testid="back-to-list">
      <ArrowLeftOutlined aria-hidden />
      <span className="back-to-list-t">{文字}</span>
    </Link>
  );
}
