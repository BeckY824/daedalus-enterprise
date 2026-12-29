"use client";

/**
 * 列表记住位置（员工反馈 1A，规矩见 lib/list-return.ts）：
 *   - ListMemory：挂在外壳上（AppShell），看着地址栏。在客户列表 / 公海 / 项目页上就记地址、记滚动；
 *     从详情页（或浏览器后退）回到记住的那个地址时滚回去。列表页本身一行不改
 *   - useRailHref：左栏 / 手机底栏一项的链接：从别的项点过来回这一项上次停的那页；在记录页里点回它的最外层（在列表上点照旧回第 1 页、清筛选）
 *   - useNavOwner：记录页归哪一项（从公海点进去的亮公海）
 * 详情页页头那颗「← 返回客户列表（第 N 页）」在 components/BackToList.tsx（不读地址栏，详情页不用多拉 useSearchParams）
 */
import { useEffect, useRef, useMemo, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useRememberedLists } from "@/components/BackToList";
import { 记来处, 读来处 } from "@/lib/record-from";
import LandingNote from "@/components/LandingNote";
import { 底栏亮根 } from "@/lib/enterprise/mobile-tabs";
import { 列表行已出现, 列表种of, 左栏列表种, 是详情页, 是记录页, 现在滚到, 滚回, 读滚动, 记地址, 记滚动, 记后退, 记进入, 归属, 去一次性, 记导航, 导航快照, 解析导航, 订阅地址, 左栏回来的根, 改最近, 记直达, 记进设置前, 进来的前一页, 记页位, 读页位, 内滚位, 改去, 没在加载, 来时是直达 } from "@/lib/list-return";
import { 抽屉走到 } from "@/lib/drawer-return";
import { 等到就闪 } from "@/lib/flash";

/** 当前地址（路径 + 查询串），和 记地址 存的同一个写法 */
function useHereHref() {
  const pathname = usePathname() ?? "";
  const q = useSearchParams()?.toString() ?? "";
  return { pathname, href: q ? `${pathname}?${q}` : pathname };
}


/** 地址栏现在的地址，按 useHereHref 的写法规整（空格 %20 / + 这类写法差别不算换了地址） */
function 地址栏() {
  const q = new URLSearchParams(location.search).toString();
  return q ? `${location.pathname}?${q}` : location.pathname;
}

/** 列表的行（表格行、手机卡片、看板卡片）已经画出来了：滚回等数据的时钟从这时起算（T-0645；看板视图没有表格行，认 .pipe-card） */
const 列表行出来了 = () => 列表行已出现(document);

/** 点在这些地方打开的记录，不算从眼前这一页点进去的：左栏收藏、顶栏、中栏名单、⌘K、AI 面板、手机底栏 */
const 直达处 = ".rail, .m-top, .pane, .cmdk, .dock, .m-bottom-nav";
/** 自己管滚动的两页：设置按 ?tab= 滚到那一段，首页对话落到最新一句 */
const 自管滚动 = new Set(["/settings", "/dashboard"]);

export function ListMemory({ 自然 = "" }: { 自然?: string }) {
  const { pathname, href } = useHereHref();
  const 上一页 = useRef<string | null>(null);
  const 后退来的 = useRef(false);
  const 滚回中 = useRef(false);
  const 上一地址 = useRef("");
  /** 列表上最后点的那一行（点进记录页之后回来认它：联系人、线索这类行键不是客户 / 项目 id） */
  const 点的行 = useRef("");

  useEffect(() => {
    const 后退了 = () => {
      后退来的.current = true;
      // 列表组件挂上时问「进来可还原」用（lib/list-return.ts）
      记后退();
    };
    window.addEventListener("popstate", 后退了);
    return () => window.removeEventListener("popstate", 后退了);
  }, []);

  useEffect(() => {
    const 从哪来 = 上一页.current;
    上一页.current = pathname;
    const 从哪址 = 上一地址.current;
    上一地址.current = href;
    const 本来 = { 左: 自然, 底: 底栏亮根(pathname) };
    记进入(pathname, 本来);
    抽屉走到(pathname);
    const 净 = 去一次性(href);
    记导航(归属(pathname, 本来), pathname, 净);
    记进设置前(净);
    const 回根 = 从哪来 !== pathname ? 左栏回来的根(pathname) : null;
    if (回根 && 是记录页(pathname)) 改最近(回根);
    const 后退 = 后退来的.current;
    后退来的.current = false;
    const 退或刷 = 后退 || (从哪来 === null && 进来的前一页(pathname).刷新或后退);
    if (从哪来 !== pathname) 记来处(pathname, 从哪来 === null ? null : { path: 从哪来, href: 去一次性(从哪址) }, 退或刷 || !!回根, { 直达: 来时是直达(), 后退: 退或刷 });
    const 种 = 列表种of(href);
    if (种) 记地址(种, href);
    // 从客户 / 项目详情回到列表：刚看过的那一行闪一下（T-1094）。详情里换过人的认最后看的那位
    if (种 && 从哪来 && 从哪来 !== pathname && 是记录页(从哪来)) 等到就闪([new URLSearchParams(从哪址.split("?")[1]).get("project"), 从哪来.split("/")[2], 点的行.current]);
    if (!种 && !是记录页(pathname)) 点的行.current = "";
    const 老 = 种 ? 读滚动(种) : null;
    // 财务页点进项目，再点页内「返回」（T-1560）：回到点进去时的那一处。浏览器后退照旧由浏览器自己还原
    const 返回财务 = pathname === "/invoicing" && !退或刷 && !!从哪来 && 是记录页(从哪来) && 读来处(从哪来) === 净;
    const 目标 =
      (回根 && !自管滚动.has(pathname)) || 返回财务 ? 读页位(净)
      : 老 && 老.href === href && (是详情页(从哪来) || 后退) ? { y: 老.y, 内: [] }
      : null;
    let 取消: (() => void) | undefined;
    if (目标 && (目标.y > 0 || 目标.内.length)) {
      滚回中.current = true;
      取消 = 滚回(目标.y, () => (滚回中.current = false), undefined, 种 ? 列表行出来了 : 没在加载, 目标.内, true);
    } else if (种) {
      记滚动(种, href, 现在滚到());
    }
    // 地址已经换走（点进详情那一下页面会被顶回顶上）、正在滚回时不记
    const 记位 = () => {
      if (滚回中.current || location.pathname !== pathname) return;
      记页位(去一次性(地址栏()), 现在滚到(), 内滚位());
      if (种 && 地址栏() === href) 记滚动(种, href, 现在滚到());
    };
    // 滚动时记位置（隔 150ms 写一次）；捕获阶段听，记录页里各栏自己滚的也听得到
    let 定时: number | undefined;
    const 记 = () => {
      if (滚回中.current || 定时 !== undefined) return;
      定时 = window.setTimeout(() => {
        定时 = undefined;
        记位();
      }, 150);
    };
    /*
      每点一下先把眼前的地址和位置记准：有的页改地址栏不经过路由（渠道看板换档），useSearchParams 看不见；
      顺便认这一下点在哪，打开的记录才知道归不归这一页。设置页随滚随记（SettingsView），地址栏上的反而是旧的
    */
    const 动 = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Enter") return;
      const 点的 = e.target instanceof Element ? e.target : null;
      记直达(!!点的?.closest(直达处));
      const 行 = 点的?.closest<HTMLElement>("[data-row-key], [data-card-id]");
      if (种) 点的行.current = 行?.dataset.rowKey ?? 行?.dataset.cardId ?? "";
      const 链 = 点的?.closest<HTMLAnchorElement>("a[href]");
      // 点左栏还没到、又点了别的站内链接：以后点的为准（左栏自己那几颗随后会再报一次）。新开窗口的不算
      if (链 && 链.origin === location.origin && 链.target !== "_blank" && !(e as MouseEvent).metaKey && !(e as MouseEvent).ctrlKey && !(e as MouseEvent).shiftKey) 改去(链.pathname);
      if (location.pathname !== pathname) return;
      if (pathname !== "/settings") 记导航(归属(pathname, 本来), pathname, 去一次性(地址栏()));
      记位();
    };
    window.addEventListener("scroll", 记, { passive: true, capture: true });
    window.addEventListener("click", 动, { capture: true });
    window.addEventListener("keydown", 动, { capture: true });
    return () => {
      window.removeEventListener("scroll", 记, { capture: true });
      window.removeEventListener("click", 动, { capture: true });
      window.removeEventListener("keydown", 动, { capture: true });
      if (定时 !== undefined) window.clearTimeout(定时);
      取消?.();
      滚回中.current = false;
    };
  }, [pathname, href, 自然]);

  // 记录打不开、送回这一项时带的那句话；客户列表自己摆了一份（CustomersView）。记录页上不挂：它一卸就会把带走的话清掉
  return 是详情页(pathname) || pathname === "/customers" ? null : <LandingNote key={pathname} 路径={pathname} />;
}

/** 现在亮哪一项：记录页归从哪点进去的那一项，别的页照路径 */
export function useNavOwner(自然: string, 栏: "左" | "底" = "左"): string {
  const pathname = usePathname() ?? "";
  return useSyncExternalStore(订阅地址, () => 归属(pathname, { 左: 自然, 底: 自然 })[栏], () => 自然);
}

/**
 * 左栏一项的链接（底 = 手机底栏）。亮着 = 现在亮的那一项。
 * 预热 = 空闲、开菜单时成批取的：记着的是一条记录就改取这一项的列表（详情整页比列表重，不替人还没点的一下去算）；悬停、按下照旧取真要去的那页
 */
export function useRailHref(亮着: string, 栏: "左" | "底" = "左"): (key: string, 预热?: boolean) => string {
  const 地址们 = useRememberedLists();
  const raw = useSyncExternalStore(订阅地址, 导航快照, () => "");
  const 记的 = useMemo(() => 解析导航(raw), [raw]);
  const pathname = usePathname();
  const 在详情 = 是详情页(pathname);
  return (key: string, 预热 = false) => {
    const 键 = 栏 === "底" ? `m:${key}` : key;
    const 种 = 左栏列表种(key);
    const 列表 = (在详情 && 种 && 地址们[种]) || key;
    const 上次 = 记的[键];
    if (key !== 亮着) return (预热 && 上次 && 是记录页(上次.split("?")[0]) ? undefined : 上次) ?? 记的[`外:${键}`] ?? 列表;
    return (是记录页(pathname) && 记的[`外:${键}`]) || 列表;
  };
}
