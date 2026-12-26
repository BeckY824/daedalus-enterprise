"use client";

import { 报链接 } from "@/lib/link-focus";
import { useViewAs } from "@/components/ViewAsContext";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { 数据失效事件, 来了新通知, 该我问, type 铃铛位 } from "@/lib/page-fresh";
import { useRouter } from "next/navigation";
import { useNavGo } from "@/lib/nav-pending";
import { Badge, Button, ConfigProvider } from "antd";
import SideDrawer from "@/components/kit/SideDrawer";
import { BellOutlined } from "@ant-design/icons";
import { AnimatePresence, motion } from "motion/react";
import { businessDayjs } from "@/lib/business-clock";
import { useSystemReducedMotion } from "@/lib/reduced-motion";
import { 时长, 曲线, 间隔 } from "@/lib/motion";
import { 读我的通知, 读通知动静, 标已读, 全部标已读, 驳回恢复申请, 不再提醒点评进展 } from "@/app/(app)/notice-actions";
import { 不算提交 } from "@/lib/stale-submit";
import { 开通知事件, 记未读 } from "@/lib/notice-store";
import type { 通知行 } from "@/lib/enterprise/notify";
import { 去放弃参数, 放弃后要离开, 豁免成了话, type 豁免次 } from "@/lib/enterprise/lead-giveup-core";
import GiveUpDialog from "@/app/(app)/projects/[id]/GiveUpDialog";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 其他项, 默认驳回理由 } from "@/lib/enterprise/dict-kinds";
import { 晚到, type 或晚到 } from "@/components/LateCount";
import SegTabs from "@/components/SegTabs";
import { 记一次使用 } from "@/lib/use-count-client";
import { ANTD_CSS_VAR_KEY } from "@/lib/theme";

/**
 * 企业版站内通知的铃铛（11-01）：左栏里「消息」那一行（12-25 改版）/ 手机顶栏。数 = 我没读的通知；
 * 点开右侧抽屉列最近 30 条，点一条 = 标已读 + 跳到对应页面；顶上「全部已读」。
 * 分到我的线索、超时提醒（链接带 ?giveup=1，发那一刻能放弃）、且此刻还能放弃的（服务端现判，通知行.放弃项目，11-21）：
 * 条目下多一颗「放弃（豁免）」，点了在抽屉上原地弹放弃框（projects/[id]/GiveUpDialog，同项目页、首页那个框）；成了那颗换成「已放弃，转给 X」。
 * 点条目本身照旧去不带参数的地址（只看）。
 * 未读数每分钟（页面在前台时）问一次服务端；抽屉打开时现拉列表。
 * 减弱动态：抽屉不滑、列表不淡入（lib/reduced-motion.ts）。
 * 抽屉（连同包它的 ConfigProvider）第一次点开才挂：带主题的 ConfigProvider 一挂上，antd 就按新主题把整套样式再生成一遍，
 * 每页 HTML 多 38KB，速度闸门「按组织看」的客户详情 p95 超线（11-02）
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
  return businessDayjs(iso).format("M月D日");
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
/** 挂着的铃铛们（钮 + 是不是手机那份）：两份都看不见时，让手机那份兜底问，保证至少一份在问 */
const 挂着的铃铛们 = new Set<铃铛位>();

export default function NoticeBell({ 初始未读 = 0, 手机 = false }: { 初始未读?: 或晚到<number>; 手机?: boolean }) {
  const router = useRouter();
  /** 去别的页 / 详情：等新页时顶上的条亮（lib/nav-pending.ts） */
  const 去页 = useNavGo();
  const 少 = useSystemReducedMotion();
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
  const [开着, set开着] = useState(false);
  const [挂过, set挂过] = useState(false);
  /** 第几次打开：列表按它换 key，每次打开条目都依次落位一遍（原型 g.notice「改后」） */
  const 视图中 = useViewAs();
  const [开次, set开次] = useState(0);
  const [行们, set行们] = useState<通知行[] | null>(null);
  const [忙, set忙] = useState(false);
  /** 顶上「全部 / 未读」；未读下点过的条目（已读了）仍留到关抽屉，免得点放弃 / 展开时那条突然消失 */
  const [只看未读, set只看未读] = useState(false);
  const [点过, set点过] = useState<ReadonlySet<string>>(() => new Set());
  const [展开的, set展开的] = useState<ReadonlySet<string>>(() => new Set());
  /** 真被截断的条（量 scrollHeight / scrollWidth，不按字数）：只有这些给「展开全文」；展开着的条一直留着「收起」 */
  const [列表根, set列表根] = useState<HTMLUListElement | null>(null);
  const [截断的, set截断的] = useState<ReadonlySet<string>>(() => new Set());
  const 切展开 = (id: string) =>
    set展开的((原) => {
      const 新 = new Set(原);
      if (新.has(id)) 新.delete(id);
      else 新.add(id);
      return 新;
    });

  // 通知抽屉开着时 Esc 收起（K1-3）：焦点还停在铃铛、抽屉外面时 antd 自己的 Esc 听不到，这里在 document 上补一道；
  // 别的更上层（弹框、下拉、气泡）开着、或已有人处理过这一下，就让给它
  useEffect(() => {
    if (!开着) return;
    const 键 = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (document.querySelector(".ant-modal-wrap:not([style*='display: none']), .ant-select-dropdown:not(.ant-select-dropdown-hidden), .ant-dropdown:not(.ant-dropdown-hidden), .ant-popover:not(.ant-popover-hidden), .cmdk")) return;
      set开着(false);
    };
    document.addEventListener("keydown", 键);
    return () => document.removeEventListener("keydown", 键);
  }, [开着]);

  // 挂载即问一次（定基线：之后新来的通知才算「新」，不用等第一分钟）；每分钟、切回这个标签页时再问
  useEffect(() => {
    let 还在 = true;
    const 我 = { 钮: 钮Ref, 手机 };
    挂着的铃铛们.add(我);
    const 问 = (只定基线 = false) => {
      if (document.visibilityState !== "visible") return;
      // 电脑壳 / 手机壳各挂一份、另一份被样式藏起来（没有布局框）：它不问，省一半请求
      // 两份都看不见（如电脑壳铃铛藏在收起的区域里）：手机那份兜底问，别没人问
      if (!该我问(我, 挂着的铃铛们)) return;
      不算提交(读通知动静).then((r) => {
        if (!还在) return;
        // 来了新通知（分到我 / 转走 / 权限变了都走通知；看最新一条的时间，不看未读数）：缓存里的页不可信了，PageFreshness 听到后台换新（PR-D）
        // 上次见到的记在模块级，电脑壳和手机壳两份铃铛共用，同一条只发一次
        if (来了新通知(上次最新通知.值, r.最新)) window.dispatchEvent(new Event(数据失效事件));
        if (上次最新通知.值 === null || r.最新 > 上次最新通知.值) 上次最新通知.值 = r.最新;
        // 挂载那次只定基线：红数还是 layout 给的初始数（晚到的数不被这次抢先填进去）
        if (!只定基线) set未读(r.未读);
      }).catch(() => {});
    };
    问(true);
    const t = window.setInterval(() => 问(), 60_000);
    const 回来 = () => 问();
    document.addEventListener("visibilitychange", 回来);
    return () => {
      还在 = false;
      window.clearInterval(t);
      挂着的铃铛们.delete(我);
      document.removeEventListener("visibilitychange", 回来);
    };
  }, [手机]);

  const 拉 = useCallback(async () => {
    try {
      const r = await 不算提交(读我的通知);
      // 库里存的 kind「挂靠」和旧文案不改，显示时过一遍（notice-display.ts，按需取：不进每页首屏）
      const { 通知显示 } = await import("@/lib/enterprise/notice-display");
      set行们(r.行们.map((x) => 通知显示(x)));
      set未读(r.未读);
    } catch {
      set行们((原) => 原 ?? []);
    }
  }, []);

  const 打开 = () => {
    set挂过(true);
    记一次使用("bell-open");
    set开着(true);
    set开次((n) => n + 1);
    set点过(new Set());
    void 拉();
  };

  // 手机菜单抽屉里的「消息」：只有顶栏那一份应声
  const 打开此刻 = useRef(打开);
  useEffect(() => {
    打开此刻.current = 打开;
  });
  useEffect(() => {
    if (!手机) return;
    const 开 = () => 打开此刻.current();
    window.addEventListener(开通知事件, 开);
    return () => window.removeEventListener(开通知事件, 开);
  }, [手机]);
  const 初始到了 = typeof 初始未读 === "number" || 未读值 !== null;
  useEffect(() => {
    if (初始到了) 记未读(未读);
  }, [初始到了, 未读]);

  const 点 = (r: 通知行) => {
    if (!r.read && !视图中) {
      set点过((原) => new Set(原).add(r.id));
      set行们((原) => 原?.map((x) => (x.id === r.id ? { ...x, read: true } : x)) ?? 原);
      set未读((n) => Math.max(0, (n ?? 0) - 1));
      不算提交(标已读, r.id).then(set未读).catch(() => {});
    }
    if (r.link) {
      set开着(false);
      // 带 ?giveup=1 的（11-21）：点这一条只去看，不弹放弃框；要放弃点下面那颗「放弃（豁免）」
      const 到 = 去放弃参数(r.link);
      去页.push(到);
      报链接(到); // 正停在那一页：卡不重挂，叫它再滚一次
    }
  };
  /** 正在放弃的那条（原地弹框）；放弃成了的：项目 id → 接手人 */
  /** 去 = 这条通知的链接去掉 ?giveup=1（服务端已换成项目页会跳去的最终地址，notice-actions.ts 读我的通知） */
  const [放的, set放的] = useState<{ 通知: string; 项目: string; 去: string | null; 次?: 豁免次 } | null>(null);
  const [放成, set放成] = useState<Readonly<Record<string, string>>>({});
  /** 「放弃（豁免）」：标已读 + 原地弹放弃框 */
  const 点放弃 = (r: 通知行) => {
    if (!r.放弃项目) return;
    点({ ...r, link: null });
    set放的({ 通知: r.id, 项目: r.放弃项目, 去: r.link ? 去放弃参数(r.link) : null, 次: r.豁免次 });
  };

  /** 「驳回」（申请恢复无效客户，E-599 二）：弹后果框写理由（预填「该客户已核实为无效，不予恢复」可改，必填）；成了这条换成「已驳回」 */
  const [问后果, 后果框] = useConsequence();
  /** 驳回按客户办结：点的那一刻列表里这位客户的申请条都算驳回了；按通知 id 记，之后来的新申请不受影响（T-0856） */
  const [驳回成, set驳回成] = useState<ReadonlySet<string>>(new Set());
  const 点驳回 = async (r: 通知行) => {
    const 客 = r.驳回客户;
    if (!客) return;
    const 成了 = await 问后果({
      题: "驳回这条恢复申请",
      后果: [
        { 标: "通知", 话: "申请人会收到一条「未恢复」通知，带上理由和你的名字；已停用的收不到", 级: "警" },
        { 标: "之后", 话: "客户仍是无效；有恢复权限的人照旧可在原入口恢复" },
      ],
      是: "驳回申请",
      危: false,
      原因: { 叫: "驳回理由", 选项: [默认驳回理由, 其他项], 默认选: 默认驳回理由 },
      做: async (理由) => {
        const x = await 驳回恢复申请(客, 理由 ?? "", r.id);
        return x.ok ? { ok: true } : { ok: false, error: x.error };
      },
    });
    if (成了) set驳回成((原) => new Set([...原, r.id, ...(行们 ?? []).filter((x) => x.驳回客户 === 客).map((x) => x.id)]));
  };

  /** 「不再提醒这个项目」（F-072，点评后项目有进展的提醒）：记静音，这条换成「已设置」 */
  const [静音成, set静音成] = useState<ReadonlySet<string>>(new Set());
  const [静音败, set静音败] = useState<ReadonlySet<string>>(new Set());
  const 点静音 = async (r: 通知行) => {
    const 项 = r.静音项目;
    if (!项) return;
    const x = await 不再提醒点评进展(项).catch(() => null);
    if (x?.ok) {
      set静音成((原) => new Set(原).add(项));
      set静音败((原) => { const n = new Set(原); n.delete(项); return n; });
    } else {
      // 开关关了 / 调用失败：给一句话，别点了没反应
      set静音败((原) => new Set(原).add(项));
    }
  };

  const 全读 = async () => {
    set忙(true);
    try {
      await 全部标已读();
      set行们((原) => 原?.map((x) => ({ ...x, read: true })) ?? 原);
      set未读(0);
    } finally {
      set忙(false);
    }
  };

  const 显示行 = (行们 ?? []).filter((r) => !只看未读 || !r.read || 点过.has(r.id))
    .map((r) => (视图中 ? { ...r, 放弃项目: undefined, 驳回客户: undefined, 静音项目: undefined } : r)); // 看别人时只看不动手
  // 量一遍列表里没展开的正文：被截断（高或宽放不下）、或摘要已经砍过字（超 120 字）才算要展开；
  // 列表出现、条目变、宽度变（ResizeObserver）、字体加载完都重量，绘制前量完，不闪
  useLayoutEffect(() => {
    if (!列表根) return;
    const 量 = () => {
      const 新 = new Set<string>();
      for (const e of 列表根.querySelectorAll<HTMLElement>(".notice-body[data-nid]:not(.full)")) {
        if (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1 || e.dataset.cut === "1") 新.add(e.dataset.nid!);
      }
      set截断的((原) => {
        // 展开着的条正文换成了 full、量不到：沿用原来的结论
        for (const id of 展开的) if (原.has(id)) 新.add(id);
        return 原.size === 新.size && [...新].every((x) => 原.has(x)) ? 原 : 新;
      });
    };
    量();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(量);
    ro?.observe(列表根);
    let 还在 = true;
    document.fonts?.ready.then(() => 还在 && 量()).catch(() => {});
    return () => {
      还在 = false;
      ro?.disconnect();
    };
  }, [列表根, 显示行, 展开的]);

  /** 铃铛这颗钮。电脑是左栏里「消息」一行，手机是顶栏图标钮。初始数没到时同一颗钮、不带数，到了只多出那个数，不挪位置 */
  const 钮 = (未读: number) => {
    if (!手机) {
      return (
        <button ref={钮Ref as never} type="button" className="rail-item notice-bell" data-rail-tip="消息" aria-label={未读 > 0 ? `消息，${未读} 条未读` : "消息"} onClick={打开}>
          <BellOutlined />
          <b>消息</b>
          {未读 > 0 && <span className={未读 > 99 ? "notice-count is-wide" : "notice-count"} aria-hidden="true">{未读 > 99 ? "99+" : 未读}</span>}
        </button>
      );
    }
    const 说法 = 未读 > 0 ? `消息，${未读} 条未读` : "消息";
    return (
      <Badge dot={未读 > 0}>
        <Button ref={钮Ref as never} type="text" icon={<BellOutlined />} aria-label={说法} title={说法} onClick={打开} />
      </Badge>
    );
  };
  return (
    <>
      <晚到 值={初始未读} 占={0}>{(初) => 钮(未读值 ?? 初)}</晚到>
      {/* cssVar 的钥匙要跟全站一样：嵌套的 ConfigProvider 不给就另起一把，antd-dark.css 认不到，深色下抽屉标题和「全部已读」是深字压深底 */}
      {挂过 && (
        <ConfigProvider theme={{ token: { motion: !少 }, cssVar: { key: ANTD_CSS_VAR_KEY } }}>
          <SideDrawer
            贴边
            open={开着}
            onClose={() => set开着(false)}
            rootClassName="notice-drawer"
            title={未读 > 0 ? `消息 · 未读 ${未读}` : "消息"}
            extra={视图中 ? null :
              <Button size="small" type="text" disabled={未读 === 0 || 忙} loading={忙} onClick={() => void 全读()}>
                全部已读
              </Button>
            }
          >
            <div className="notice-tabs">
              <SegTabs ariaLabel="通知筛选" value={只看未读 ? "未读" : "全部"} onChange={(v) => set只看未读(v === "未读")} options={[{ value: "全部", label: "全部" }, { value: "未读", label: `未读${未读 > 0 ? ` ${未读}` : ""}` }]} />
            </div>
            {行们 === null ? (
              <p className="notice-empty muted">正在读取…</p>
            ) : 显示行.length === 0 ? (
              <p className="notice-empty muted">{只看未读 ? "没有未读通知" : "还没有通知"}</p>
            ) : (
              <ul key={开次} ref={set列表根} className="notice-list" aria-label="通知列表">
                {/* 打开时条目从右边一点点依次落位（前 6 条错开，再往后同时到，不让人等）；减弱动态只淡入不位移 */}
                <AnimatePresence initial={!少}>
                  {显示行.map((r, i) => (
                    <motion.li
                      key={r.id}
                      initial={少 ? false : { opacity: 0, x: 10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 少 ? 0 : 时长.base, ease: 曲线.ease, delay: 少 ? 0 : Math.min(i, 6) * 间隔 }}
                    >
                      {(i === 0 || 通知分组(显示行[i - 1].createdAt) !== 通知分组(r.createdAt)) && (
                        <div className="notice-g-h">{通知分组(r.createdAt)}</div>
                      )}
                      <button type="button" className={`notice-item${r.read ? "" : " unread"}`} onClick={() => 点(r)} aria-label={`${r.read ? "" : "未读，"}${r.title}`}>
                        <span className="notice-ic" aria-hidden="true">{r.kind.slice(0, 1)}</span>
                        <span className="notice-main">
                          {/* 标题一行截断（加粗）、正文两行截断，右上是相对时间；类型名在小圆图标里（首字），读屏听标题；
                              长的下面「展开全文」原地展开（B6-6），展开后不截、太长在框里滚 */}
                          <span className="notice-top">
                            <span className="notice-title">{r.title}</span>
                            <span className="notice-meta">{多久以前(r.createdAt)}</span>
                            <span className="notice-dot" aria-hidden="true" />
                          </span>
                          {r.body && (展开的.has(r.id) ? <span className="notice-body full">{r.body.trim()}</span> : <span className="notice-body" data-nid={r.id} data-cut={r.body.replace(/\s+/g, " ").trim().length > 120 ? "1" : "0"}>{通知摘要(r.body)}</span>)}
                        </span>
                      </button>
                      {r.放弃项目 && 放成[r.放弃项目] ? (
                        <div className="notice-giveup-done" role="status" data-testid="notice-giveup-done">{放成[r.放弃项目]}</div>
                      ) : r.放弃项目 ? (
                        <div className="notice-giveup">
                          <Button size="large" danger className="notice-giveup-btn" onClick={() => 点放弃(r)} data-testid="notice-giveup">豁免</Button>
                        </div>
                      ) : null}
                      {r.驳回客户 && 驳回成.has(r.id) ? (
                        <div className="notice-giveup-done" role="status" data-testid="notice-reject-done">已驳回，申请人已收到通知</div>
                      ) : r.驳回客户 ? (
                        <div className="notice-giveup">
                          <Button size="large" className="notice-giveup-btn" onClick={() => void 点驳回(r)} data-testid="notice-reject-restore">驳回</Button>
                        </div>
                      ) : null}
                      {r.静音项目 && (r.已静音 || 静音成.has(r.静音项目)) ? (
                        <div className="notice-giveup-done" role="status" data-testid="notice-mute-done">已设置，这个项目的点评进展不再提醒你（再点评它会恢复）</div>
                      ) : r.静音项目 ? (
                        <div className="notice-giveup">
                          <Button size="large" className="notice-giveup-btn" onClick={() => void 点静音(r)} data-testid="notice-mute-project">不再提醒这个项目</Button>
                          {静音败.has(r.静音项目) ? <div className="notice-giveup-done" role="alert" data-testid="notice-mute-failed">没设置成功，请稍后再试</div> : null}
                        </div>
                      ) : null}
                      {(展开的.has(r.id) || 截断的.has(r.id)) && (
                        <button type="button" className="notice-more" aria-expanded={展开的.has(r.id)} onClick={() => 切展开(r.id)}>
                          {展开的.has(r.id) ? "收起" : "展开全文"}
                        </button>
                      )}
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </SideDrawer>
        </ConfigProvider>
      )}
      {后果框}
      {放的 && (
        <GiveUpDialog
          key={放的.通知}
          projectId={放的.项目} 开 次={放的.次} 关={() => set放的(null)}
          // 铃铛里没有「线索验证」框：关抽屉去项目页判
          打开判无效={() => { set开着(false); 去页.push(放的.去 ?? `/projects/${encodeURIComponent(放的.项目)}`); }}
          成={(接手人, 客户) => {
            set放成((原) => ({ ...原, [放的.项目]: 豁免成了话(接手人, 客户.退待分配) }));
            set放的(null);
            // 正停在这条线索（项目页、客户详情这条项目）或这位客户上（跟着转走了，或没选项目、客户也没留给他）：刷新会 404（他已不是负责人，同 #388），
            // 去项目列表（抽屉里那句「已放弃，转给 X」留着）；别的页重拉一遍
            if (放弃后要离开(window.location.pathname, window.location.search, 放的.项目, 客户)) router.push("/projects");
            else router.refresh();
          }}
        />
      )}
    </>
  );
}
