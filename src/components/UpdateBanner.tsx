"use client";

/**
 * 发过版了、这一页还是老的（lib/stale-deploy.ts）：一张小卡「有新版本」+「刷新」+ 关掉（用户 12-25 一轮审看：不再压在页面顶上）。
 * 电脑落在左栏底「设置」上方（左栏收窄时是带点的图标，悬停出全卡），手机在顶栏下面占一行（components/update-slot.ts）。
 * 人点的提交撞上了：卡浮在左下角（手机顶上），盖在弹窗上面，框开着也点得到。可以先收起；收起后再撞上老版本动作还会亮。
 *
 * 什么时候问 /api/version：切回这个窗口（focus）、切回这个标签页（visibilitychange → visible）、开着不动每 5 分钟；
 * 两次之间至少隔 30 秒，标签页在后台不问。**打开页面那一下不问**：编号是这一次渲染时服务端给的，刚拿到不可能不一样，
 * 计时从打开那刻算起，打开后马上来的 focus 也不问。
 * 载入时的编号只认第一次（useRef）：之后 router.refresh() 带回来的是新服务端的编号，拿它比就永远「一样」了。
 * 载入时没有编号（读不到 BUILD_ID）就整个不问，只听「撞上老版本动作」那一声。
 * 认出换了版本之后不再问（多进程升级途中别来回闪）。
 *
 * 人点的提交撞上了（T-1024，lib/stale-submit.ts）：这条换成「系统刚更新过，刷新后再提交，填的内容会留着」；
 * 有字没进草稿的，改说「有 N 格刷新后带不回」并给「复制」；挂着附件的说要重新选；认不准是不是提交的只叫人先看一眼。撞上之后这一页不再静默换版，等人自己刷新。
 *
 * 顺带做服务器动作报错的全局兜底（25C，lib/action-error.ts）：哪处调动作没接住报错（unhandledrejection），
 * 认得出的（断网、超时、服务端出错）顶上亮一条中文「刚才的操作没成功…」，8 秒后自己收；老版本动作照旧亮刷新那条。
 * 认不出的（不是动作这一层的错）不管，照浏览器默认进控制台。原文进控制台，服务端那头 instrumentation.ts 另记一行
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SyncOutlined, CloseOutlined } from "@/components/icons";
import { useUpdate槽 } from "@/components/update-slot";
import { 有新版本话, 旧版本事件, 存好再刷新, 版本变了, 最短间隔毫秒, 定时毫秒 } from "@/lib/stale-deploy";
import { 取现场, 听记位, 恢复滚动, 悄悄换, 未提交数, 装请求计数, 装输入监听, 能静默换 } from "@/lib/swap-guard";
import { 带不回的, 撞上话, 装提交监听, type 带不回, type 旧版本详情 } from "@/lib/stale-submit";
import { 复制文字 } from "@/lib/clipboard";
import { 全局兜底话, 认动作错 } from "@/lib/action-error";

/** 兜底那条亮多久 */
const 兜底亮毫秒 = 8000;
/** 撞上之后人又改了字：等草稿存完再重算带不带得回 */
const 重算等毫秒 = 300;
/** 亮着横幅时多久看一次能不能静默换 */
const 静默检查毫秒 = 5000;

export default function UpdateBanner({ 载入时 }: { 载入时: string | null }) {
  const 起 = useRef(载入时);
  const [亮, set亮] = useState(false);
  const [收起, set收起] = useState(false);
  /** 人点的撞上了旧版本：是不是提交、刷新后带不回的有哪些；null = 没撞上（后台读的撞上也算没有） */
  const [撞上, set撞上] = useState<(带不回 & { 哪: "提交" | "不准" }) | null>(null);
  const [复制了, set复制了] = useState<"" | "已复制" | "没复制成">("");
  const [兜底, set兜底] = useState<string | null>(null);
  const 槽 = useUpdate槽();

  // 没人接住的动作报错：给一句中文，不露英文（老版本动作由 全局兜底话 点亮上面那条）
  useEffect(() => {
    let 钟 = 0;
    const 接 = (ev: PromiseRejectionEvent) => {
      const 话 = 全局兜底话(ev.reason);
      if (!话) return;
      ev.preventDefault();
      console.error("[动作出错] 没人接住，已给人看一句中文。原文：", ev.reason);
      if (认动作错(ev.reason) === "旧版本") return;
      set兜底(话);
      window.clearTimeout(钟);
      钟 = window.setTimeout(() => set兜底(null), 兜底亮毫秒);
    };
    window.addEventListener("unhandledrejection", 接);
    return () => {
      window.removeEventListener("unhandledrejection", 接);
      window.clearTimeout(钟);
    };
  }, []);

  // 发版换页后恢复滚动位置；非 GET 请求（保存、上传、AI 流）没回完算「忙」，静默换版不打断它们
  useEffect(() => {
    装请求计数();
    装输入监听();
    装提交监听();
    恢复滚动();
    return 听记位();
  }, []);

  // 静默换版（PR-C）：亮着横幅、而且后台满 45 秒 / 前台空闲 ≥10 分钟、没有进行中的事 / 弹层 / 未提交录入，就自己换
  const 撞过 = 撞上 !== null;
  useEffect(() => {
    if (!亮 || 撞过) return;
    let 动静 = Date.now();
    let 后台起: number | null = document.visibilityState === "hidden" ? Date.now() : null;
    const 动了 = () => {
      动静 = Date.now();
    };
    const 可见变 = () => {
      后台起 = document.visibilityState === "hidden" ? Date.now() : null;
      动静 = Date.now();
    };
    const 动静事件 = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    for (const n of 动静事件) window.addEventListener(n, 动了, { passive: true, capture: true });
    document.addEventListener("visibilitychange", 可见变);
    const 钟 = window.setInterval(() => {
      if (能静默换(取现场(后台起, 动静))) 悄悄换();
    }, 静默检查毫秒);
    return () => {
      for (const n of 动静事件) window.removeEventListener(n, 动了, { capture: true });
      document.removeEventListener("visibilitychange", 可见变);
      window.clearInterval(钟);
    };
  }, [亮, 撞过]);

  // 撞上之后还开着的表单接着改：重算哪几格带不回
  useEffect(() => {
    if (!撞过) return;
    let 钟 = 0;
    const 重算 = () => {
      window.clearTimeout(钟);
      钟 = window.setTimeout(() => {
        set撞上((原) => 原 && { 哪: 原.哪, ...带不回的(未提交数()) });
        set复制了("");
      }, 重算等毫秒);
    };
    document.addEventListener("input", 重算, true);
    return () => {
      document.removeEventListener("input", 重算, true);
      window.clearTimeout(钟);
    };
  }, [撞过]);

  useEffect(() => {
    const 点亮 = (ev?: Event) => {
      set亮(true);
      set收起(false);
      const 哪 = (ev as CustomEvent<旧版本详情 | null> | undefined)?.detail?.哪种;
      if (哪 === "提交" || 哪 === "不准") {
        // 提交优先：紧跟着的读请求不能把「再提交」盖成「先看一眼」
        set撞上((原) => ({ 哪: 原?.哪 === "提交" ? "提交" : 哪, ...带不回的(未提交数()) }));
        set复制了("");
      }
    };
    window.addEventListener(旧版本事件, 点亮);
    const 初 = 起.current;
    if (!初) return () => window.removeEventListener(旧版本事件, 点亮);

    let 上次 = Date.now();
    let 问着 = false;
    let 认出了 = false;
    const 问 = async (到点: boolean) => {
      if (认出了 || 问着 || document.visibilityState === "hidden") return;
      if (!到点 && Date.now() - 上次 < 最短间隔毫秒) return;
      上次 = Date.now();
      问着 = true;
      try {
        const r = await fetch("/api/version", { cache: "no-store", credentials: "same-origin" });
        if (!r.ok) return;
        if (版本变了(初, await r.json())) {
          认出了 = true;
          点亮();
        }
      } catch {
        /* 断网、重启途中：这次不算，下次再问 */
      } finally {
        问着 = false;
      }
    };
    const 切回窗口 = () => void 问(false);
    const 切回标签 = () => {
      if (document.visibilityState === "visible") void 问(false);
    };
    window.addEventListener("focus", 切回窗口);
    document.addEventListener("visibilitychange", 切回标签);
    const 钟 = window.setInterval(() => void 问(true), 定时毫秒);
    return () => {
      window.removeEventListener(旧版本事件, 点亮);
      window.removeEventListener("focus", 切回窗口);
      document.removeEventListener("visibilitychange", 切回标签);
      window.clearInterval(钟);
    };
  }, []);

  if (!亮 || 收起) {
    if (!兜底) return null;
    return (
      <div className="update-bar is-error" role="alert" data-testid="action-error-bar">
        <span className="update-bar-text" title={兜底}>{兜底}</span>
        <button type="button" className="update-bar-x" aria-label="收起" onClick={() => set兜底(null)}>
          <CloseOutlined aria-hidden />
        </button>
      </div>
    );
  }
  const 复制 = async () => {
    set复制了((await 复制文字((撞上?.字 ?? []).join("\n\n"))) ? "已复制" : "没复制成");
  };
  const 话 = 撞上 ? 撞上话(撞上.哪, 撞上) : 有新版本话;
  const 卡 = (
    <div className="update-bar" role={撞上 ? "alert" : "status"} data-testid="update-bar">
      {/* 只在左栏收窄时露出来的图标；字和按钮在卡里，悬停 / 聚焦出 */}
      <span className="update-bar-ico" aria-hidden="true">
        <SyncOutlined />
      </span>
      <div className="update-bar-card">
        <span className="update-bar-text">{话}</span>
        <div className="update-bar-act">
          {撞上 && 撞上.字.length > 0 && (
            <button type="button" className="update-bar-go" onClick={() => void 复制()}>
              {复制了 || "复制"}
            </button>
          )}
          <button type="button" className="update-bar-go" onClick={存好再刷新}>
            刷新
          </button>
          <button type="button" className="update-bar-x" aria-label="先收起" onClick={() => set收起(true)}>
            <CloseOutlined aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
  // 撞上了（多半有框开着、遮罩盖住左栏）就不进壳里，浮在最上层
  return 槽 && !撞上 ? createPortal(卡, 槽) : 卡;
}
