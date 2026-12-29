"use client";
/**
 * 消息页「刚才看到哪」（UI-1229）：哪一类、翻了几页、展开了哪些、屏上是哪一条在什么高度。
 *   - 一直记（滚动、点击、状态一变），离开消息页用什么办法都行；记在 sessionStorage，按人分，键带 crm:list-return 前缀（退出、换人、切换视图时一并清）
 *   - 再进消息页照原样摆回去：位置认那一条（那条没了认相邻的）；办掉、读掉、被新消息挤出页外的，这一次仍留在原位，下次进来或换类才收走
 *   - 人在消息页上再点「消息」：回默认那一类的最上面
 */
import { 财务关着话 } from "@/lib/enterprise/notice-category";
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { 带人 } from "@/lib/list-return";
import { 闪一下 } from "@/lib/flash";
import type { 通知行 } from "@/lib/enterprise/notify";
import type { 消息页数据 } from "@/app/(app)/notice-actions";

type 锚 = { id: string; 顶: number };
/** 原有钮 = 这一行在屏上摆过行内钮、后来那件事办结了（服务端不再给按钮字段）：结果话写在原来钮的位置 */
export type 消息行 = 通知行 & { 原有钮?: boolean };
type 结果们 = Readonly<Record<string, { 话: string; testid: string }>>;
export type 消息快照 = {
  看: string; 页数: number; 展开: string[]; 合并开: string[]; 结果: 结果们;
  锚: 锚[]; y: number; 点: string; 要办: 通知行[]; 行们: 通知行[];
};

const 回顶事件 = "crm:messages-top";
const 快照键 = () => 带人("crm:list-return-msg:v1");
const 现时 = () => performance.now();

function 读快照(): 消息快照 | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(快照键()) ?? "null") as 消息快照 | null;
    return v && typeof v.看 === "string" && Array.isArray(v.锚) && Array.isArray(v.要办) && Array.isArray(v.行们) ? v : null;
  } catch {
    return null;
  }
}

/** 左栏、手机顶栏、手机菜单里的「消息」都走这里：不在消息页回上次那一类（位置进页后摆回），已经在就回默认那一类最上面 */
export function 点消息(去: (href: string) => void) {
  if (window.location.pathname === "/messages") return void window.dispatchEvent(new Event(回顶事件));
  const v = 读快照();
  去(v ? `/messages?c=${encodeURIComponent(v.看)}` : "/messages");
}

function 滚动框(e: HTMLElement | null): Element {
  for (let p = e?.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

const 行元素 = (根: HTMLElement | null) => [...(根?.querySelectorAll<HTMLElement>(".msg-row[data-nid]") ?? [])];

/** 屏上认位置的几条：点的那条（还看得见时）或第一条看得见的排第一，后面按离它远近（下一条、上一条……） */
function 取锚(根: HTMLElement | null, 点: string, 不算: ReadonlySet<string>): 锚[] {
  const 们 = 行元素(根).filter((e) => !不算.has(e.dataset.nid!)).map((e) => ({ id: e.dataset.nid!, 顶: e.getBoundingClientRect().top }));
  const 看得见 = (x: 锚) => x.顶 >= 0 && x.顶 < window.innerHeight;
  let 主 = 们.findIndex((x) => x.id === 点 && 看得见(x));
  if (主 < 0) 主 = 们.findIndex(看得见);
  if (主 < 0) return [];
  const 出: 锚[] = [们[主]];
  for (let d = 1; d <= 10; d++) for (const x of [们[主 + d], 们[主 - d]]) if (x) 出.push(x);
  return 出;
}

/** 把第一条还在的锚摆回原来的高度。回 true = 到位了（或再也挪不动了） */
function 放锚(根: HTMLElement | null, 锚们: 锚[], y: number): boolean {
  const 框 = 滚动框(根);
  const 有 = new Map(行元素(根).map((e) => [e.dataset.nid!, e]));
  const 中 = 锚们.find((x) => 有.has(x.id));
  const 前 = 框.scrollTop;
  if (!中) {
    框.scrollTop = y;
    return Math.abs(框.scrollTop - y) <= 2;
  }
  const 差 = 有.get(中.id)!.getBoundingClientRect().top - 中.顶;
  if (Math.abs(差) <= 1) return true;
  框.scrollTop = 前 + 差;
  return Math.abs(框.scrollTop - 前) < 1;
}

/** 记着的要办行还留不留：现判说财务板块关了、办不了的，不按记着的样子摆回「要处理」（T-1259） */
export const 还留要办 = (现况: 消息页数据["现况"], r: 通知行) => 现况[r.id]?.话 !== 财务关着话;

/** 旧清单里有、新数据里没了、又该留着的，按原来的先后插回去 */
function 插回(新: 通知行[], 旧: 通知行[], 留: (r: 通知行) => boolean): [通知行[], string[]] {
  const 出 = [...新];
  const 插了: string[] = [];
  旧.forEach((r, i) => {
    if (出.some((x) => x.id === r.id) || !留(r)) return;
    const 前一条 = 旧.slice(0, i).reverse().find((p) => 出.some((x) => x.id === p.id));
    出.splice(前一条 ? 出.findIndex((x) => x.id === 前一条.id) + 1 : 0, 0, r);
    插了.push(r.id);
  });
  return [出, 插了];
}

/** 现判整体没判成：界面原样留着——手上和记着的要办行、现况都不丢（记着的要办行上次就是要办） */
function 照旧(新: 消息页数据, 上: 消息页数据, v: 消息快照 | null): 消息页数据 {
  const 要办 = [...新.要办];
  const 没了 = new Set(新.没了);
  for (const r of [...上.要办, ...(v?.要办 ?? [])]) if (!没了.has(r.id) && !新.现况[r.id] && !要办.some((x) => x.id === r.id)) 要办.push(r);
  const 现况 = { ...新.现况 };
  for (const r of 要办) 现况[r.id] ??= 上.现况[r.id] ?? { 态: "要办" };
  for (const r of 新.行们) if (!现况[r.id] && 上.现况[r.id]) 现况[r.id] = 上.现况[r.id];
  return { ...新, 要办, 现况 };
}

export function useMessagesPlace({ 根, 看, 数据, 展开的, 合并开, 结果, 页数, 回默认 }: {
  根: RefObject<HTMLDivElement | null>;
  看: string;
  数据: 消息页数据;
  展开的: ReadonlySet<string>;
  合并开: ReadonlySet<string>;
  结果: 结果们;
  页数: RefObject<number>;
  回默认: () => void;
}) {
  const 现 = useRef({ 看, 数据, 展开的, 合并开, 结果, 回默认 });
  const 点的 = useRef("");
  /** 进来() 读过上次的快照之后才开始记，不然挂上那一下的初始样子先把它盖了 */
  const 进过 = useRef(false);
  /** 这一次进来要保住的旧清单；换类、回默认就丢 */
  const 旧 = useRef<消息快照 | null>(null);
  /** 本次插回来的：下次进来收走，记的时候不算它们 */
  const 留着 = useRef({ 要办: new Set<string>(), 行们: new Set<string>() });
  /** 这次进来后台重拉回来过没有：没回来就又走了，插回来的行还得照记，不然下次没有可认的位置 */
  const 拉过 = useRef(false);
  /** 正在摆回原位（这期间不记，免得把半路的位置盖上去） */
  const 还原 = useRef<{ v: 消息快照; 拉到: boolean; 停: () => void } | null>(null);
  /** 页内静默重拉前认下的位置 */
  const 待锚 = useRef<锚[] | null>(null);

  const 记 = useCallback(() => {
    if (!进过.current || 还原.current || window.location.pathname !== "/messages") return;
    const s = 现.current;
    const 空 = new Set<string>();
    const { 要办, 行们 } = 拉过.current ? 留着.current : { 要办: 空, 行们: 空 };
    const v: 消息快照 = {
      看: s.看, 页数: 页数.current, 展开: [...s.展开的], 合并开: [...s.合并开], 结果: s.结果,
      锚: 取锚(根.current, 点的.current, new Set([...要办, ...行们])), y: 滚动框(根.current).scrollTop, 点: 点的.current,
      要办: s.数据.要办.filter((r) => !要办.has(r.id)),
      // 换类还没读回来（或没读出来）时手上是上一类的行，不记
      行们: s.数据.看 === s.看 ? s.数据.行们.filter((r) => !行们.has(r.id)) : [],
    };
    try {
      window.sessionStorage.setItem(快照键(), JSON.stringify(v));
    } catch {
      /* 存储被禁或满了：回来时在顶上 */
    }
  }, [根, 页数]);

  const 停还原 = useCallback(() => {
    还原.current?.停();
    还原.current = null;
  }, []);

  useLayoutEffect(() => {
    现.current = { 看, 数据, 展开的, 合并开, 结果, 回默认 };
  });
  useLayoutEffect(() => {
    if (还原.current) 放锚(根.current, 还原.current.v.锚, 还原.current.v.y);
    else if (待锚.current) 放锚(根.current, 待锚.current, 滚动框(根.current).scrollTop);
    待锚.current = null;
  }, [数据, 展开的, 合并开, 根]);
  useEffect(记, [看, 数据, 展开的, 合并开, 结果, 记]);

  useEffect(() => {
    let 定时: number | undefined;
    const 滚了 = () => {
      if (定时 !== undefined) return;
      定时 = window.setTimeout(() => {
        定时 = undefined;
        记();
      }, 150);
    };
    const 点了 = (e: Event) => {
      const 行 = e.target instanceof Element ? e.target.closest<HTMLElement>(".msg-row[data-nid]") : null;
      if (行 && 根.current?.contains(行)) 点的.current = 行.dataset.nid!;
      记();
    };
    const 回顶 = () => {
      停还原();
      旧.current = null;
      点的.current = "";
      留着.current = { 要办: new Set(), 行们: new Set() };
      滚动框(根.current).scrollTop = 0;
      现.current.回默认();
    };
    window.addEventListener("scroll", 滚了, { passive: true, capture: true });
    window.addEventListener("click", 点了, { capture: true });
    window.addEventListener(回顶事件, 回顶);
    return () => {
      window.removeEventListener("scroll", 滚了, { capture: true });
      window.removeEventListener("click", 点了, { capture: true });
      window.removeEventListener(回顶事件, 回顶);
      if (定时 !== undefined) window.clearTimeout(定时);
      停还原();
    };
  }, [根, 记, 停还原]);

  /** 进页时调一次。回来的快照由页面自己摆回类、展开、页数；滚动这里管。网址里写了类、和记着的不是一类 = 以网址为准，不摆 */
  const 进来 = useCallback((网址类: string | null): 消息快照 | null => {
    进过.current = true;
    拉过.current = false;
    const v = 读快照();
    if (!v || (网址类 && v.看 !== 网址类)) return null;
    停还原();
    旧.current = v;
    点的.current = v.点;
    let 帧 = 0;
    let 稳 = 0;
    const 开始 = 现时();
    const 事件 = ["wheel", "touchstart", "keydown", "mousedown"] as const;
    const 停 = () => {
      cancelAnimationFrame(帧);
      for (const e of 事件) window.removeEventListener(e, 人动了, { capture: true });
    };
    // 人自己动了就不跟他抢
    const 人动了 = () => 停还原();
    for (const e of 事件) window.addEventListener(e, 人动了, { passive: true, capture: true });
    const 这次 = { v, 拉到: false, 停 };
    还原.current = 这次;
    const 一步 = () => {
      稳 = 放锚(根.current, v.锚, v.y) && 这次.拉到 ? 稳 + 1 : 0;
      // 换页那一下路由可能还要把页面顶回顶上，到位后多看几帧
      if (稳 >= 10 || 现时() - 开始 > 15000) {
        停还原();
        const 那条 = 行元素(根.current).find((e) => e.dataset.nid === v.点);
        闪一下(那条);
        return;
      }
      帧 = requestAnimationFrame(一步);
    };
    帧 = requestAnimationFrame(一步);
    return v;
  }, [根, 停还原]);

  /** 新数据摆上去之前过一下：该留的插回原位；页内重拉时顺手认住眼前的位置（不让新消息把它顶走） */
  const 合 = useCallback((来: 消息页数据): 消息页数据 => {
    // 已经收回的通知（撤销转让等）不再当「刚才那条」插回去（T-1621）
    if (来.没了?.length && 旧.current) {
      const 没了 = new Set(来.没了), 在 = (x: 通知行) => !没了.has(x.id);
      旧.current = { ...旧.current, 要办: 旧.current.要办.filter(在), 行们: 旧.current.行们.filter(在) };
    }
    const 新 = 来.没判成 ? 照旧(来, 现.current.数据, 旧.current) : 来;
    const 有钮过 = new Set([现.current.数据, 旧.current].flatMap((d) => (d ? [...d.要办, ...d.行们] : []))
      .filter((x: 消息行) => x.放弃项目 || x.驳回客户 || x.原有钮).map((x) => x.id));
    const 记钮 = (x: 通知行): 消息行 => (有钮过.has(x.id) && 新.现况[x.id]?.态 === "已办" ? { ...x, 原有钮: true } : x);
    const r = { ...新, 要办: 新.要办.map(记钮), 行们: 新.行们.map(记钮) };
    const 有过 = new Set([...现.current.数据.要办, ...现.current.数据.行们].map((x) => x.id));
    const 来新的 = [...r.要办, ...r.行们].some((x) => !有过.has(x.id));
    // 别处办完：要办行挪出置顶区、落进按天清单，上面变矮、下面多一行，浏览器自己的锚会挑偏——同样按看得见的行摆回
    const 挪走 = new Set(现.current.数据.要办.filter((x) => !r.要办.some((y) => y.id === x.id)).map((x) => x.id));
    if ((来新的 || 挪走.size > 0) && !还原.current && 滚动框(根.current).scrollTop > 0) 待锚.current = 取锚(根.current, "", 挪走);
    const v = 旧.current?.看 === r.看 ? 旧.current : null;
    let 要办 = r.要办, 行们 = r.行们;
    let 插要办: string[] = [], 插行们: string[] = [];
    if (v) {
      const 末 = r.行们.at(-1);
      [要办, 插要办] = 插回(要办, v.要办, (x) => 还留要办(r.现况, x));
      // 行们：「未读」里读掉的、被新消息挤出这几页的留；别的没了就是真没了
      [行们, 插行们] = 插回(行们, v.行们, (x) => r.看 === "未读" || (r.还有 && !!末 && x.createdAt <= 末.createdAt));
    }
    // 两种情况共用这一步：手上办结了的行按原位留着让人看清结果（含回来以后才新到的、「未读」里读掉的），换类或下次进来才收走
    const 办了 = { ...v?.结果, ...现.current.结果 };
    const 手上 = new Map([...现.current.数据.要办, ...现.current.数据.行们].map((x) => [x.id, x]));
    if (现.current.数据.看 === r.看) {
      const [们, 插] = 插回(要办, 现.current.数据.要办, (x) => !!现.current.结果[x.id]);
      const [下, 插下] = 插回(行们, 现.current.数据.行们, (x) => !!现.current.结果[x.id]);
      [要办, 行们, 插要办, 插行们] = [们, 下, [...插要办, ...插], [...插行们, ...插下]];
    }
    if (v || 插要办.length || 插行们.length) 留着.current = { 要办: new Set(插要办), 行们: new Set(插行们) };
    if (!插要办.length && !插行们.length) return r;
    const 现况 = { ...r.现况 };
    for (const id of 插行们) 现况[id] ??= { 态: "只看" };
    // 现判说办了、或本页办的才写已办；别的（改成只看的）不写，免得漏办
    for (const id of 插要办) 现况[id] = 现况[id]?.态 === "已办" || 办了[id] ? { 态: "已办", 话: 办了[id] ? undefined : (现况[id]?.话 ?? "已处理") } : { 态: "只看" };
    for (const id of 插行们) if (办了[id]) 现况[id] = { 态: "已办" };
    // 插回来的用手上那份（回来以后可能已经读过、办过）
    const 插的要办 = new Set(插要办), 插的 = new Set(插行们);
    return {
      ...r, 现况,
      要办: 要办.map((x) => (插的要办.has(x.id) ? { ...(手上.get(x.id) ?? x), ...(现况[x.id].态 === "已办" ? { read: true } : {}) } : x)),
      // 「未读」里现在查不到的就是读掉了，插回来按已读画
      行们: 行们.map((x) => (插的.has(x.id) ? { ...(手上.get(x.id) ?? x), ...(r.看 === "未读" || 办了[x.id] ? { read: true } : {}) } : x)),
    };
  }, [根]);

  /** 重拉时带给服务端：记着的行里哪些已经收回 */
  const 记着的 = useCallback(() => [...new Set([...(旧.current?.要办 ?? []), ...(旧.current?.行们 ?? [])].map((x) => x.id))], []);

  const 拉到了 = useCallback(() => {
    拉过.current = true;
    if (还原.current) 还原.current.拉到 = true;
  }, []);

  const 换类 = useCallback(() => {
    停还原();
    旧.current = null;
    点的.current = "";
    留着.current = { 要办: new Set(), 行们: new Set() };
  }, [停还原]);

  return { 进来, 合, 记着的, 拉到了, 换类 };
}
