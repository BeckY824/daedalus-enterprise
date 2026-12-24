"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { App, Button, Space } from "antd";
import { useNavGo } from "@/lib/nav-pending";
import type { 列 } from "@/components/DataList";
import type { 手机卡 } from "@/components/DataListCards";
import { 接力链接, 记接力, 读接力, 挑下一位, type 接力, type 到期, type 抬头 } from "@/lib/next-due";

/** 名单最多等这么久 */
const 等名单 = 8000;

/** 取不到（断网、登录过期）给 null，等太久给 "超时" */
async function 取ids(query = ""): Promise<string[] | "超时" | null> {
  const 断 = new AbortController();
  const 钟 = setTimeout(() => 断.abort(), 等名单);
  try {
    const r = await fetch(`/api/customers/due-next${query}`, { cache: "no-store", signal: 断.signal });
    return r.ok ? ((await r.json()) as { ids: string[] }).ids : null;
  } catch {
    return 断.signal.aborted ? "超时" : null;
  } finally {
    clearTimeout(钟);
  }
}

/** 每次点记沟通、每次接下一位领一个号；回包时号旧了就作废 */
let 最新号 = 0;

/**
 * 发一趟取数前调用，回来的函数问「这一趟还作不作数」：组件还在、人还在发起那页、之后没有更晚的一次点击，
 * 等的时候也没点过别的链接 / 按钮 / 输入框、没按过键（点了侧栏、新页还没出来时地址还没变，光认地址不够）。
 * 取名单慢的时候人可能已经去填别人了，这时再跳页会让 TA 把话记到别的客户头上
 */
function useDue一趟() {
  const 在 = useRef(false);
  useEffect(() => {
    在.current = true;
    return () => { 在.current = false; };
  }, []);
  return (址: () => string) => {
    const 号 = ++最新号;
    const 起 = 址();
    let 动了 = false;
    const 点 = (e: Event) => { if (e.target instanceof Element && e.target.closest("a,button,input,textarea,[role=menuitem],[role=button],[contenteditable=true]")) 动了 = true; };
    const 键 = (e: KeyboardEvent) => { if (!["Shift", "Control", "Alt", "Meta"].includes(e.key)) 动了 = true; };
    // 发起这一下的点击 / 回车自己不算：监听从下一拍开始
    const 钟 = setTimeout(() => { window.addEventListener("pointerdown", 点, true); window.addEventListener("keydown", 键, true); }, 0);
    return () => {
      clearTimeout(钟);
      window.removeEventListener("pointerdown", 点, true);
      window.removeEventListener("keydown", 键, true);
      return 在.current && !动了 && 号 === 最新号 && 址() === 起;
    };
  };
}

/**
 * 「我待跟的」后面的个数：页面先出，另发一个只读小请求补上（打开页面不多查）。换了 = 列表这一批行，换一批就重取
 * （填完一位回来、改了下一步时间）；取新数时旧数先留着。位置先按三位数留好，补上时页签不挪；取不到就空着不报错
 */
export function Due个数({ 换了 }: { 换了: unknown }) {
  const [数, set数] = useState<number>();
  useEffect(() => {
    let 旧了 = false;
    fetch("/api/customers/due-next?count=1", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ 数?: number }>) : null))
      .catch(() => null)
      .then((x) => { if (!旧了) set数(x?.数); });
    return () => { 旧了 = true; };
  }, [换了]);
  return <> <span className="due-count">{数}</span></>;
}

/** 列表行上的「记沟通」：记下这一趟的次序再进记录页 */
function DueButton({ id, 名 }: { id: string; 名: string }) {
  const 去 = useNavGo();
  const [取着, set取着] = useState(false);
  const 这一趟 = useDue一趟();
  const { message } = App.useApp();
  return (
    <Button className="row-act" type="link" size="small" aria-label={`记沟通 ${名}`} loading={取着 || 去.pending}
      onClick={async (e) => {
        e.stopPropagation();
        set取着(true);
        const 址 = () => window.location.pathname + window.location.search;
        const 从 = 址(), 作数 = 这一趟(址);
        const 队 = await 取ids(`?href=${encodeURIComponent(从)}`);
        set取着(false);
        if (!作数()) return;
        if (队 === "超时") return void message.warning("名单取得太慢，再点一次记沟通");
        记接力({ 从, 队: 队 ?? [id], 记了: [] });
        去.push(接力链接(id));
      }}>记沟通</Button>
  );
}

/** 「我待跟的」时给操作列（key = action）前面添一颗「记沟通」；叫 = false 原样 */
export function 带记沟通<R extends { id: string }, C extends { key?: unknown; render?: (v: never, r: R, i: number) => unknown }>(列们: C[], 叫: false | ((r: R) => string)): C[] {
  if (!叫) return 列们;
  return 列们.map((列) => {
    const 原 = 列.render;
    if (列.key !== "action" || !原) return 列;
    return { ...列, render: (v: never, r: R, i: number) => <Space size={2}><DueButton id={r.id} 名={叫(r)} />{原(v, r, i) as ReactNode}</Space> };
  });
}

/** 名单行上那句：原定：<下一步> · 过期 3 天 / 今天到期 · 另有 2 条。放不下时只缩「下一步」，过期几天一直看得见 */
function 原定句({ x }: { x: 到期 }) {
  return (
    <>
      {x.下一步 && <span className="due-what clamp-1">原定：{x.下一步}</span>}
      <span className={x.过期 ? "due-late over" : "due-late"}>{x.下一步 ? "· " : ""}{x.过期 ? `过期 ${x.过期} 天` : "今天到期"}</span>
      {x.另有 > 0 && <span className="due-more">· 另有 {x.另有} 条</span>}
    </>
  );
}

type 到期行 = { id: string; 到期?: 到期 };

/**
 * 「我待跟的」：原定那句摆进「最近跟进」那一列（原来的时间和一句接在后面）。这一页负责人全是本人时「负责人」一列收掉、宽度并给它，整表不加宽。
 * 开 = false 原样
 */
export function 带到期列<R extends 到期行>(列们: 列<R>[], 开: false | readonly R[]): 列<R>[] {
  if (!开) return 列们;
  const 负责人列 = 开.length > 0 && 开.every((r) => r.到期?.本人) ? 列们.find((c) => c.key === "salesOwnerName") : undefined;
  return 列们.filter((c) => c !== 负责人列).map((c): 列<R> => {
    const 原 = c.render;
    if (c.key !== "lastFollowAt" || !原) return c;
    const 并 = (a: unknown, b: unknown) => (typeof a === "number" ? a + (typeof b === "number" ? b : 0) : undefined);
    const 带 = c as 列<R> & { 最小宽?: number };
    return {
      ...c, title: <span className="clamp-1">原定 · 最近跟进</span>, 列名: "原定 · 最近跟进",
      // 原定那句只在这一列：「列」里藏过它的人，这一页签照样显示（常驻 + 锁定 = 菜单里灰着勾上），TA 存的列设置不改
      常驻: true, 锁定: true,
      ...(负责人列 ? { width: 并(c.width, 负责人列.width), 最小宽: 并(带.最小宽, (负责人列 as typeof 带).最小宽) } : {}),
      render: (v, r, i) => (r.到期 ? <span className="due-line"><原定句 x={r.到期} /><span className="due-rest">{原(v, r, i) as ReactNode}</span></span> : (原(v, r, i) as ReactNode)),
    };
  });
}

/** 手机卡片：「负责人」那一格换成原定那句（这个页签负责人就是本人），最近跟进照旧 */
export function 到期手机卡<R extends 到期行>(开: boolean, 列们: 列<R>[], 卡: 手机卡<R>): 手机卡<R> {
  if (!开) return 卡;
  const 跟进 = 列们.find((c) => c.key === "lastFollowAt");
  return {
    ...卡, 负责人无标: true,
    负责人: (r: R) => (r.到期 ? <span className="due-line"><原定句 x={r.到期} /></span> : null),
    跟进: (r: R) => 跟进?.render?.(r[跟进.dataIndex as keyof R] as never, r, 0) as ReactNode,
  };
}

/** 接力记沟通框顶上一行灰字：第几位、上次说到哪、原定做什么。一行放不下省略，点开看全文 */
function DueHeadLine({ id, 位 }: { id: string; 位: string }) {
  const [话, set话] = useState<抬头 | null>(null);
  const [开, set开] = useState(false);
  useEffect(() => {
    let 作废 = false;
    void (async () => {
      try {
        const r = await fetch(`/api/customers/due-next?one=${encodeURIComponent(id)}`, { cache: "no-store" });
        if (r.ok && !作废) set话(((await r.json()) as { 抬头: 抬头 | null }).抬头);
      } catch {
        /* 取不到就只摆第几位，不挡记沟通 */
      }
    })();
    return () => { 作废 = true; };
  }, [id]);
  return (
    <button type="button" className={开 ? "due-head open" : "due-head"} aria-expanded={开} onClick={() => set开(!开)}>
      {位 && <span className="due-head-at">{位}</span>}
      {话 && <span className="due-head-last">· {话.上次}</span>}
      {话?.原定 && <span className="due-head-plan">· 原定：{话.原定}</span>}
    </button>
  );
}

/**
 * 记录页这一头：地址上带 next=1 进来的才算在接力里。
 * 抬头 = 框顶上那一行；记完() = 存上了；跳过 = 先不填；关了() = 没存就关框，回列表。存失败不会走到这里，页面和草稿都不动
 */
export function useNextDue(customerId: string, 去: (href: string) => void) {
  const 趟 = useRef<接力 | null>(null);
  const [队, set队] = useState<string[] | null>(null);
  const 在接 = !!队;
  const { message } = App.useApp();
  const 这一趟 = useDue一趟();
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("next") !== "1") return;
    趟.current = 读接力();
    set队(趟.current?.队 ?? null);
  }, []);
  /** 取走这一趟：之后的存 / 关 / 跳过都不再动 */
  const 取走 = () => {
    const r = 趟.current;
    趟.current = null;
    set队(null);
    return r;
  };
  const 下一位 = async (记了: boolean) => {
    const r = 取走();
    if (!r) return;
    // 只认路径：存完这一页自己会改地址栏参数
    const 作数 = 这一趟(() => window.location.pathname);
    const 收提示 = message.loading("正在打开下一位…", 0);
    const 还要 = await 取ids();
    收提示();
    if (!作数()) return;
    if (!Array.isArray(还要)) {
      void message.warning(还要 === "超时" ? "下一位取得太慢，先回到名单" : "下一位没取到，先回到名单");
      return 去(r.从);
    }
    const 记过 = 记了 ? [...r.记了, customerId] : r.记了;
    const { 下, 漏 } = 挑下一位(r.队, customerId, new Set(还要), 记过);
    if (下) {
      记接力({ ...r, 记了: 记过 });
      return 去(接力链接(下));
    }
    if (漏) void message.info(`到最后一位了，还有 ${漏} 位跳过没记`);
    else void message.success("都跟完了");
    去(r.从);
  };
  return {
    记完: () => void 下一位(true),
    跳过: 在接 ? () => void 下一位(false) : undefined,
    抬头: 队 ? <DueHeadLine key={customerId} id={customerId} 位={队.includes(customerId) ? `第 ${队.indexOf(customerId) + 1} / ${队.length} 位` : ""} /> : null,
    关了: () => {
      const r = 取走();
      if (r) 去(r.从);
    },
  };
}
