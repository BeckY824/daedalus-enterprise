"use client";

import { 记一次使用 } from "@/lib/use-count-client";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { LeftOutlined, RightOutlined } from "@/components/icons";
import { Tag } from "antd";
import { 阶段们 } from "@/lib/project-core/nodes";
import { useNarrow } from "@/lib/roster";
import { 显示节点名, type 阶段字典 } from "@/lib/project-core/stage-dict";

/** 三大阶段的颜色，和数据页项目统计（overview/ProjectStatsView.tsx）同一套 */
export const 阶段色: Record<string, string> = { 线索: "var(--brand-soft)", 商机: "var(--brand)", 订单: "var(--brand-deep)" };

/** 服务端渲染时没有 layout 阶段，退回 useEffect（只是为了不报警告，浮片在浏览器里才量） */
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** 走过的小勾：一笔描出来（stroke-dashoffset），减弱动态时直接画好 */
const 勾 = <svg className="proj-stage-tick" viewBox="0 0 12 12" aria-hidden focusable="false"><path d="M2.2 6.4l2.5 2.5 5-5.6" /></svg>;

/**
 * 企业版项目详情节点卡里的阶段页签（10-31 改版 R5）：线索 / 商机 / 订单三个页签，默认选项目所在的阶段；
 * 面板只列选中那个阶段的进程（按字典，不写死），走过的打勾、当前的垫一块白浮片带橙点（11-12 分段滑块）、没走到的浅灰字。结局不当阶段摆，跟在当前进程后面。
 * 看别的阶段只能看，不能动。
 * 「完成节点 ▼」「新增沟通」摆在页签那一行右边（M-节点-04 / U-项目-06）：按钮由父组件给，
 * 这里只告诉它现在看的是不是所在阶段——不是就灰掉，写「只能在当前阶段操作」（设计稿 §7.3）。推不了的原因跟在下面。
 * F-项目-19：不再挂「当前阶段」小标，不在的阶段页签字灰着（还能点开看）。
 * A-12：线索列表末尾挂「已转商机」、商机列表末尾挂「商机赢单」、订单列表末尾挂「交付结清」（叫法按字典 出口们），走过了打勾
 * 父组件用 key={所在阶段} 挂：阶段变了，页签跟着回到新的所在阶段
 */
/** 系统开了「减弱动态」：滚动不平滑 */
import { 少动 } from "@/lib/reduced-motion";

/** 「已停留 N 天」：0 天写「今天刚进」 */
export const 停留字 = (天: number) => (天 > 0 ? `已停留 ${天} 天` : "今天刚进");

export default function ProjectStages({ 字典, 所在阶段, 所在进程, 后售 = false, 结局, 结局色, 成功交付, 动作, 提示, 卡头, 不摆阶段页签 = false, 停留天数 }: {
  字典: 阶段字典;
  所在阶段: string;
  /** 存的节点名（本套名）：按它在节点表里找当前格。别传显示名（后售培育不在节点表里，找不到就不亮） */
  所在进程: string;
  /** 后售培育（P-界面-63）：潜客培育那一格写后售培育，别的格照旧 */
  后售?: boolean;
  结局: string | null;
  结局色?: string;
  成功交付: boolean;
  /** 参数是「看的不是所在阶段」时的灰掉原因，看的是所在阶段时为 undefined */
  动作?: (不在当前: string | undefined) => ReactNode;
  提示?: string;
  /** 卡头左边摆的东西（客户详情：项目切换，11-12 方案一）；给了就和右边「完成节点」同一行、不换行 */
  卡头?: ReactNode;
  /**
   * 不摆「线索 / 商机 / 订单」三个阶段页签（11-12 用户：客户详情卡头写了阶段，下面的页签不用显示），只看所在阶段的节点。
   * 页签的状态和逻辑都还在，传 false 就回来；独立项目详情页照旧摆
   */
  不摆阶段页签?: boolean;
  /** 当前节点已停留几天（服务端按自然日算好，0 = 今天刚进）；当前那一步写「已停留 N 天」，没给 = 不写 */
  停留天数?: number;
}) {
  const [看, set看] = useState(所在阶段);
  const 签们 = useRef<(HTMLButtonElement | null)[]>([]);
  const 所在序 = 阶段们.indexOf(所在阶段 as never);
  const 看序 = 阶段们.indexOf(看 as never);
  const 节点们 = 字典.节点们[看 as (typeof 阶段们)[number]] ?? [];
  // 传进来的可能是存的名，也可能是显示名（改名过的叫法、后售培育）：两种都认，认不出才是 -1
  const 当前序 = 看 === 所在阶段 ? (() => { const i = 节点们.indexOf(所在进程); return i >= 0 ? i : 节点们.findIndex((n) => 显示节点名(n, 后售, 字典) === 所在进程); })() : -1;
  const 态 = (i: number): "done" | "cur" | "todo" =>
    看序 < 所在序 || (看 === 所在阶段 && (成功交付 || i < 当前序)) ? "done" : 看 === 所在阶段 && i === 当前序 ? "cur" : "todo";
  // A-12：线索、商机走成的那个出口（已转商机 / 商机赢单）挂在节点列表末尾；项目已经到了后面的阶段 = 走过了
  // 11-01 答复 #7：订单也挂走成的出口（企业版 交付结清），交付了才打勾
  const 出口 = 看 === "线索" || 看 === "商机" || 看 === "订单" ? 字典.出口们[看][0].叫法 : null;
  const 出口走过 = 看 === "订单" ? 成功交付 : 看序 < 所在序;
  /* 窄宽（≤ 767，手机）：步骤只摆当前一步和前后各一步，其余各折成一个「…」（点不开，悬停 / 读屏说被折起的节点名）；
     看别的阶段（没有当前）不折，照旧横滑 */
  const 窄 = useNarrow("(max-width: 767px)");
  const 折 = 窄 && 节点们.length > 3;
  // 没有当前（当前序 < 0：看的是别的阶段、字典里找不到当前节点）：只摆第一步和最后一步，中间折成「…」
  const 摆 = (i: number) => !折 || (当前序 >= 0 ? Math.abs(i - 当前序) <= 1 : i === 0 || i === 节点们.length - 1);
  const 折起 = (头: number, 尾: number) => 节点们.slice(头, 尾).map((n) => 显示节点名(n, 后售, 字典)).join("、");

  /* 11-12 分段滑块（参考稿 A）：灰槽里每个进程等宽一格，一块白浮片垫在「当前」下面，当前换了就滑过去。
     一排放不下就横向滚（触控板、滚轮、两头的小箭头）；打开 / 换页签时把「当前」滚到中间。
     浮片位置用 left / width（不用 transform），减弱动态时也在对的位置；没有「当前」（看别的阶段、已交付）就藏起来 */
  const 排 = useRef<HTMLOListElement>(null);
  const 浮片 = useRef<HTMLLIElement>(null);
  const 上次看 = useRef<string | null>(null);
  const [能滚, set能滚] = useState({ 左: false, 右: false });
  const 量滚 = useCallback(() => {
    const ol = 排.current;
    if (!ol) return;
    const 左 = ol.scrollLeft > 1, 右 = ol.scrollLeft + ol.clientWidth < ol.scrollWidth - 1;
    set能滚((o) => (o.左 === 左 && o.右 === 右 ? o : { 左, 右 }));
    // 被左缘或右端出口切到一半、压在出口底下的那一步先藏字（X6：不露半个字），滑进来再显；当前一步不藏，刚从被切的那步换成当前时把记号去掉
    const 出 = ol.querySelector<HTMLElement>(".proj-stage-exit");
    const 框 = ol.getBoundingClientRect(), 右缘 = 出 ? 出.getBoundingClientRect().left : 框.right;
    // 渐隐不盖当前一步：它的字（记号到停留天数）进了哪头的渐隐带，那头就不渐隐
    const 当前 = ol.querySelector<HTMLElement>("[aria-current=step]");
    const 字框 = [...(当前?.querySelectorAll(":scope > :not(.sr-only)") ?? [])].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
    const 淡 = parseFloat(getComputedStyle(ol).getPropertyValue("--edge-fade")) || 0;
    const 盖左 = 字框.some((r) => r.left < 框.left + 淡 && r.right > 框.left), 盖右 = 字框.some((r) => r.right > 右缘 - 淡 && r.left < 右缘);
    ol.style.setProperty("--stage-fade-l", 盖左 ? "0px" : "");
    ol.style.setProperty("--stage-fade-r", 盖右 ? "0px" : "");
    for (const 格 of ol.querySelectorAll<HTMLElement>(".proj-stage-node")) {
      const 字 = 格.querySelector(".proj-stage-name")!.getBoundingClientRect();
      格.toggleAttribute("data-cut", !格.hasAttribute("aria-current") && ((字.right > 右缘 + 1 && 字.left < 框.right) || (字.left < 框.left - 1 && 字.right > 框.left)));
    }
  }, []);
  /** 动 = 这次换位置要不要滑：首次、换页签、尺寸变了都直接到位（不从 0 滑进来） */
  const 放浮片 = useCallback((动: boolean) => {
    const ol = 排.current, 片 = 浮片.current;
    if (!ol || !片) return;
    const 当前 = ol.querySelector<HTMLElement>("[aria-current=step]");
    if (!当前) { 片.dataset.on = "0"; return; }
    const 直接 = !动 || 片.dataset.on !== "1";
    if (直接) 片.dataset.still = "";
    片.style.left = `${当前.offsetLeft}px`;
    片.style.width = `${当前.offsetWidth}px`;
    片.dataset.on = "1";
    if (直接) { void 片.offsetWidth; delete 片.dataset.still; }
  }, []);
  /** 「当前」滚到可见区中间；可见区 = 这排宽扣掉右端 sticky 的出口。整颗落在可见区里（带「已停留 N 天」也不被出口盖住，1214A-ui25）；比可见区还宽就左对齐（右边靠 CSS 的 max-width 省略名字） */
  const 待居中 = useRef(false);
  const 居中 = useCallback((平滑: boolean) => {
    const ol = 排.current;
    if (!ol) return;
    const 当前 = ol.querySelector<HTMLElement>("[aria-current=step]");
    const 出口宽 = ol.querySelector<HTMLElement>(":scope > .proj-stage-exit")?.offsetWidth ?? 0;
    const 可见 = ol.clientWidth - 出口宽;
    let 到 = 0;
    if (当前) {
      const 中 = 当前.offsetLeft - (可见 - 当前.offsetWidth) / 2;
      到 = Math.min(Math.max(中, 当前.offsetLeft + 当前.offsetWidth - 可见), 当前.offsetLeft);
    }
    if (平滑 && 当前 && !少动()) ol.scrollTo({ left: 到, behavior: "smooth" });
    else ol.scrollLeft = 到;
    量滚();
  }, [量滚]);
  /** 页签条（项目阶段三个页签）：窄屏装不下时，切换后把当前页签滚进条内；只动这一条的横向，不带整页 */
  const 页签条 = useRef<HTMLDivElement>(null);
  useIsoLayoutEffect(() => {
    const 条 = 页签条.current;
    const 签 = 条?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!条 || !签) return;
    const 条框 = 条.getBoundingClientRect(), 签框 = 签.getBoundingClientRect();
    const 页签到 = 条.scrollLeft + (签框.left < 条框.left ? 签框.left - 条框.left : 签框.right > 条框.right ? 签框.right - 条框.right : 0);
    if (Math.abs(页签到 - 条.scrollLeft) > 1) 条.scrollLeft = 页签到;
  }, [看]);
  const 滚一下 = (向: 1 | -1) => { 待居中.current = false; 排.current?.scrollBy({ left: 向 * 排.current.clientWidth * 0.7, behavior: 少动() ? "auto" : "smooth" }); };
  useIsoLayoutEffect(() => {
    const ol = 排.current;
    if (!ol) return;
    const 同页签 = 上次看.current === 看;
    上次看.current = 看;
    放浮片(同页签);
    待居中.current = true;
    居中(同页签);
    量滚();
  }, [看, 当前序, 折, 量滚, 放浮片, 居中]);
  useEffect(() => {
    const ol = 排.current;
    if (!ol) return;
    // 容器宽窄变了、字体换了（节点宽跟着变）：浮片重新对齐，不滑
    // 左右小箭头冒出来会把这排收窄：刚打开、人还没动手时按新宽再居中一次（否则「当前」被出口盖住）；人一动手（滚轮 / 触摸 / 点）就不再替他挪
    let 上宽 = ol.clientWidth;
    const 看尺寸 = new ResizeObserver(() => {
      if (待居中.current && Math.abs(ol.clientWidth - 上宽) > 1) 居中(false);
      上宽 = ol.clientWidth;
      量滚(); 放浮片(false);
    });
    看尺寸.observe(ol);
    ol.querySelectorAll(".proj-stage-node").forEach((li) => 看尺寸.observe(li));
    let 还在 = true;
    document.fonts?.ready.then(() => { if (还在) 放浮片(false); });
    return () => { 还在 = false; 看尺寸.disconnect(); };
  }, [看, 节点们.length, 折, 量滚, 放浮片, 居中]);
  useEffect(() => {
    const ol = 排.current;
    if (!ol) return;
    // 竖着的滚轮在这排上换成横滚；滚到头了就放给整页
    const 轮 = (e: WheelEvent) => {
      if (e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const 到头 = e.deltaY < 0 ? ol.scrollLeft <= 0 : ol.scrollLeft + ol.clientWidth >= ol.scrollWidth - 1;
      if (到头) return;
      e.preventDefault();
      ol.scrollLeft += e.deltaY;
    };
    const 动手 = () => { 待居中.current = false; };
    ol.addEventListener("wheel", 轮, { passive: false });
    ol.addEventListener("pointerdown", 动手);
    ol.addEventListener("touchstart", 动手, { passive: true });
    return () => { ol.removeEventListener("wheel", 轮); ol.removeEventListener("pointerdown", 动手); ol.removeEventListener("touchstart", 动手); };
  }, []);
  // 页签键盘：左右键换、Home / End 到头（WAI-ARIA tabs）
  const 按键 = (e: KeyboardEvent, i: number) => {
    const 到 = e.key === "ArrowRight" ? (i + 1) % 阶段们.length : e.key === "ArrowLeft" ? (i + 阶段们.length - 1) % 阶段们.length : e.key === "Home" ? 0 : e.key === "End" ? 阶段们.length - 1 : -1;
    if (到 < 0) return;
    e.preventDefault();
    记一次使用("proj-stage-tab");
    set看(阶段们[到]);
    签们.current[到]?.focus();
  };
  return (
    <div className="proj-stages">
      <div className={`proj-stage-bar${卡头 ? " has-head" : ""}`}>
        {卡头 && <div className="proj-stage-head">{卡头}</div>}
        {!不摆阶段页签 && <div ref={页签条} className="proj-stage-tabs" role="tablist" aria-label="项目阶段">
          {阶段们.map((s, i) => (
            <button
              key={s}
              ref={(el) => { 签们.current[i] = el; }}
              type="button"
              role="tab"
              id={`proj-stage-tab-${i}`}
              aria-selected={看 === s}
              aria-controls="proj-stage-panel"
              tabIndex={看 === s ? 0 : -1}
              className={`proj-stage-tab${看 === s ? " is-on" : ""}${s === 所在阶段 ? " is-here" : " is-away"}`}
              style={{ ["--stage-c" as string]: 阶段色[s] }}
              onClick={() => { 记一次使用("proj-stage-tab"); set看(s); }}
              onKeyDown={(e) => 按键(e, i)}
            >
              <span className="proj-stage-dot" aria-hidden />
              {s}
            </button>
          ))}
        </div>}
        {动作 && <div className="proj-stage-acts">{动作(看 === 所在阶段 ? undefined : "只能在当前阶段操作")}</div>}
      </div>
      {提示 && <div className="proj-stage-note proj-stage-why">{提示}</div>}
      <div id="proj-stage-panel" role={不摆阶段页签 ? undefined : "tabpanel"} aria-labelledby={不摆阶段页签 ? undefined : `proj-stage-tab-${看序}`} aria-label={不摆阶段页签 ? `${看}阶段的节点` : undefined} className="proj-stage-panel" style={{ ["--stage-c" as string]: 阶段色[看] }}>
        {看 !== 所在阶段 && (
          <div className="proj-stage-note">{看序 < 所在序 ? `「${看}」阶段已经走完` : `还没到「${看}」阶段`}，只能看，不能改</div>
        )}
        <div className="proj-stage-strip">
        {能滚.左 && <button type="button" className="proj-stage-scroll is-l" aria-label="往左看节点" onClick={() => 滚一下(-1)}><LeftOutlined /></button>}
        {/* 设计语言 D4 · M6-b（D13）：还能往哪边滑，那一头渐隐（--edge-fade），不露半个字 */}
        <ol className={`proj-stage-nodes${能滚.左 ? " fade-l" : ""}${能滚.右 ? " fade-r" : ""}`} ref={排} onScroll={量滚}>
          <li className="proj-stage-thumb" ref={浮片} role="presentation" aria-hidden data-on="0" />
          {节点们.map((n, i) => {
            const t = 态(i);
            if (!摆(i)) return null;
            const 左折 = 折 && i > 0 && !摆(i - 1);
            const 右折 = 折 && i < 节点们.length - 1 && !节点们.slice(i + 1).some((_, k) => 摆(i + 1 + k));
            let 左头 = i;
            if (左折) while (左头 > 0 && !摆(左头 - 1)) 左头--;
            return (
              <Fragment key={n}>
              {左折 && <li className="proj-stage-more" title={折起(左头, i)}>…<span className="sr-only">（前面还有 {i - 左头} 步：{折起(左头, i)}）</span></li>}
              <li className={`proj-stage-node is-${t}`} aria-current={t === "cur" ? "step" : undefined}>
                <span className="proj-stage-mark" aria-hidden>{t === "done" && 勾}</span>
                <span className="proj-stage-name" title={显示节点名(n, 后售, 字典)}>{显示节点名(n, 后售, 字典)}</span>
                {t === "cur" && <span className="sr-only">（当前）</span>}
                {t === "cur" && !结局 && 停留天数 !== undefined && <span className="proj-stage-stay">{停留字(停留天数)}</span>}
                {t === "cur" && 结局 && <Tag color={结局色} style={{ marginInlineEnd: 0 }}>{结局}</Tag>}
              </li>
              {右折 && <li className="proj-stage-more" title={折起(i + 1, 节点们.length)}>…<span className="sr-only">（后面还有 {节点们.length - i - 1} 步：{折起(i + 1, 节点们.length)}）</span></li>}
              </Fragment>
            );
          })}
          {/* 出口（已转商机 / 商机赢单 / 交付结清）是这排的最右一格：不是流程里的一步，浮片不会落上去，只在走过时打勾 */}
          {出口 && (
            <li className={`proj-stage-exit is-${出口走过 ? "done" : "todo"}`} title={出口}>
              <span className="proj-stage-mark" aria-hidden>{出口走过 && 勾}</span>
              <span className="proj-stage-name">{出口}</span>
            </li>
          )}
        </ol>
        {能滚.右 && <button type="button" className="proj-stage-scroll is-r" aria-label="往右看节点" onClick={() => 滚一下(1)}><RightOutlined /></button>}
        </div>
        {成功交付 && 看 === 所在阶段 && 结局 && <div className="proj-stage-note"><Tag color={结局色}>{结局}</Tag></div>}
      </div>
    </div>
  );
}
