"use client";

import { 月日 } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import { 数据失效事件, 来了新通知, 该我问, type 铃铛位 } from "@/lib/page-fresh";
import { usePathname } from "next/navigation";
import { useNavGo } from "@/lib/nav-pending";
import { Badge, Button } from "antd";
import { BellOutlined } from "@/components/icons";
import { businessDayjs } from "@/lib/business-clock";
import { 读通知动静 } from "@/app/(app)/notice-actions";
import { 不算提交 } from "@/lib/stale-submit";
import { 记未读, 订未读, 读未读 } from "@/lib/notice-store";
import { 晚到, type 或晚到 } from "@/components/LateCount";
import { 记一次使用 } from "@/lib/use-count-client";
import { 点消息 } from "@/components/messages-place";

/**
 * 企业版站内通知的铃铛（11-01）：左栏里「消息」那一行 / 手机顶栏。数 = 我没读的通知；点了去消息页 /messages（12-26，原来是右侧抽屉）。
 * 未读数每分钟（页面在前台时）问一次服务端；下面几个时间、摘要的纯函数消息页也用
 */
/** 正文只摆开头：撞号通知的正文是整段沟通内容，上千字时一条占满抽屉（11-03 B6-7）；完整的点进去看 */
export function 通知摘要(body: string, 字数 = 120): string {
  const 收 = body.replace(/\s+/g, " ").trim();
  return 收.length > 字数 ? `${收.slice(0, 字数)}…` : 收;
}

/**
 * 铃铛里正文最多两行（CSS 截断），超过的给「展开全文」（11-03 B6-6）。抽屉 380 宽、一行约 25 个字：
 * 收空白后超过 50 字、或原文本身有换行，就当两行放不下。
 */
export function 通知要展开(body: string | null | undefined, 两行字数 = 50): boolean {
  if (!body) return false;
  const 收 = body.trim();
  return /\n/.test(收) || 收.replace(/\s+/g, " ").length > 两行字数;
}

export function 多久以前(iso: string, 现在 = Date.now()): string {
  const 秒 = Math.max(0, Math.round((现在 - new Date(iso).getTime()) / 1000));
  if (秒 < 60) return "刚刚";
  if (秒 < 3600) return `${Math.floor(秒 / 60)} 分钟前`;
  if (秒 < 86400) return `${Math.floor(秒 / 3600)} 小时前`;
  if (秒 < 86400 * 7) return `${Math.floor(秒 / 86400)} 天前`;
  return 月日(iso, 现在);
}

/** 分组小标题：今天 / 昨天 / 更早（按业务时区的日历日比，现在由调用方注入，测试可固定） */
export function 通知分组(iso: string, 现在 = Date.now()): "今天" | "昨天" | "更早" {
  const 日 = businessDayjs(iso).format("YYYY-MM-DD");
  const 今 = businessDayjs(现在).format("YYYY-MM-DD");
  const 昨 = businessDayjs(现在).subtract(1, "day").format("YYYY-MM-DD");
  return 日 >= 今 ? "今天" : 日 >= 昨 ? "昨天" : "更早";
}

/**
 * 初始未读：layout 不等这个数（11-26），可以是 Promise——铃铛先出，红数到了在流里填进角上（components/LateCount.tsx）。
 * 之后的数照旧是这里自己问的（每分钟、打开抽屉、点了已读），以那个为准
 */
/** 上次见到的最新通知时间（模块级：AppShell 里手机 + 电脑各挂一份铃铛，共用这一个，失效事件只发一次） */
const 上次最新通知: { 值: number | null } = { 值: null };
let 自己发的 = false;
/** 停在这一页时先不整页刷新（刚把线索转走，刷了就成「找不到」）；一离开就补发一次 */
let 欠刷的页: string | null = null;
const 发失效 = () => {
  欠刷的页 = null;
  自己发的 = true;
  window.dispatchEvent(new Event(数据失效事件));
  自己发的 = false;
};
/** 挂着的铃铛们（钮 + 是不是手机那份）：两份都看不见时，让手机那份兜底问，保证至少一份在问 */
const 挂着的铃铛们 = new Set<铃铛位>();

export default function NoticeBell({ 初始未读 = 0, 手机 = false, 亮 = false }: { 初始未读?: 或晚到<number>; 手机?: boolean; 亮?: boolean }) {
  /** 去别的页：等新页时顶上的条亮（lib/nav-pending.ts） */
  const 去页 = useNavGo();
  /** null = 还没自己问过、初始数也还没到：显示的数从 初始未读 拿 */
  const [未读值, set未读] = useState<number | null>(typeof 初始未读 === "number" ? 初始未读 : null);
  useEffect(() => {
    if (typeof 初始未读 === "number") return;
    let 还在 = true;
    初始未读.then((n) => 还在 && set未读((原) => 原 ?? n), () => {});
    return () => {
      还在 = false;
    };
  }, [初始未读]);
  const 未读 = 未读值 ?? 0;
  /** 铃铛那颗钮（判这一份是不是屏上看得见的那份：两份壳里只让看得见的轮询） */
  const 钮Ref = useRef<HTMLElement>(null);
  // 消息页里读了、全部已读了：红数跟着改
  useEffect(() => 订未读(() => set未读(读未读())), []);

  // 挂载即问一次（定基线：之后新来的通知才算「新」，不用等第一分钟）；每分钟、切回这个标签页时再问
  useEffect(() => {
    let 还在 = true;
    const 我 = { 钮: 钮Ref, 手机 };
    挂着的铃铛们.add(我);
    const 问 = (只定基线 = false, 留住的页: string | null = null) => {
      if (document.visibilityState !== "visible") return;
      // 电脑壳 / 手机壳各挂一份、另一份被样式藏起来（没有布局框）：它不问，省一半请求
      // 两份都看不见（如电脑壳铃铛藏在收起的区域里）：手机那份兜底问，别没人问
      if (!该我问(我, 挂着的铃铛们)) return;
      不算提交(读通知动静).then((r) => {
        if (!还在) return;
        // 来了新通知（分到我 / 转走 / 权限变了都走通知；看最新一条的时间，不看未读数）：缓存里的页不可信了，PageFreshness 听到后台换新（PR-D）
        // 上次见到的记在模块级，电脑壳和手机壳两份铃铛共用，同一条只发一次
        // 留住本页：刚把这条线索转走的人自己也会收到一条，这时整页刷新会把他眼前的结果刷成「找不到」；等他离开这页再补
        if (来了新通知(上次最新通知.值, r.最新)) {
          if (留住的页 && window.location.pathname === 留住的页) 欠刷的页 = 留住的页;
          else 发失效();
        }
        if (上次最新通知.值 === null || r.最新 > 上次最新通知.值) 上次最新通知.值 = r.最新;
        // 挂载那次只定基线：红数还是 layout 给的初始数（晚到的数不被这次抢先填进去）
        if (!只定基线) set未读(r.未读);
      }).catch(() => {});
    };
    问(true);
    const t = window.setInterval(() => 问(), 60_000);
    const 回来 = () => 问();
    document.addEventListener("visibilitychange", 回来);
    // 本页办了事 / 点开即读标掉了消息：红数当场重问（铃铛自己发的那次刚问过，不重问）
    const 失效 = (e: Event) => {
      if (自己发的) return;
      const 留 = (e as CustomEvent<{ 留住本页?: boolean } | undefined>).detail?.留住本页;
      问(false, 留 ? window.location.pathname : null);
    };
    window.addEventListener(数据失效事件, 失效);
    return () => {
      window.removeEventListener(数据失效事件, 失效);
      还在 = false;
      window.clearInterval(t);
      挂着的铃铛们.delete(我);
      document.removeEventListener("visibilitychange", 回来);
    };
  }, [手机]);

  const 路径 = usePathname();
  useEffect(() => {
    if (欠刷的页 && 路径 !== 欠刷的页) 发失效();
  }, [路径]);

  const 初始到了 = typeof 初始未读 === "number" || 未读值 !== null;
  useEffect(() => {
    if (初始到了) 记未读(未读);
  }, [初始到了, 未读]);

  const 打开 = () => {
    记一次使用("bell-open");
    点消息(去页.push);
  };

  /** 铃铛这颗钮。电脑是左栏里「消息」一行，手机是顶栏图标钮。初始数没到时同一颗钮、不带数，到了只多出那个数，不挪位置 */
  const 钮 = (未读: number) => {
    if (!手机) {
      return (
        <button ref={钮Ref as never} type="button" className={`rail-item notice-bell${亮 ? " on" : ""}`} aria-current={亮 ? "page" : undefined} data-rail-tip="消息" aria-label={未读 > 0 ? `消息，${未读} 条未读` : "消息"} onClick={打开}>
          <BellOutlined />
          <b>消息</b>
          {未读 > 0 && <span className={未读 > 99 ? "notice-count is-wide" : "notice-count"} aria-hidden="true">{未读 > 99 ? "99+" : 未读}</span>}
        </button>
      );
    }
    const 说法 = 未读 > 0 ? `消息，${未读} 条未读` : "消息";
    return (
      <Badge dot={未读 > 0}>
        <Button ref={钮Ref as never} className="m-bell" type="text" icon={<BellOutlined />} aria-label={说法} title={说法} onClick={打开} />
      </Badge>
    );
  };
  return <晚到 值={初始未读} 占={0}>{(初) => 钮(未读值 ?? 初)}</晚到>;
}
