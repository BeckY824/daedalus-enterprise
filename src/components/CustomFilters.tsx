"use client";

import { cloneElement, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { Button, Checkbox, Popover, Select, Space, type SelectProps } from "antd";
import { FilterOutlined, LeftOutlined, SettingOutlined } from "@/components/icons";
import { useAccountPref } from "@/lib/user-pref-client";
import { 切换外露, 拆筛选项, 筛选偏好键, type 筛选项元 } from "@/lib/custom-filters";
import FilterSelect from "@/components/FilterSelect";
import FilterSheet from "@/components/kit/FilterSheet";
import { useNarrow } from "@/lib/roster";

export type 筛选项 = Omit<筛选项元, "挤"> & {
  /** 同 筛选项元.挤；"先" = 放不下时比别的「挤」项先收（客户页 1024 一档的负责人：收它一个就够时阶段 / 进程还摆在外面） */
  挤?: boolean | "先";
  /** 勾选清单里写的名字 */
  名: string;
  /** 摆在外面时的宽度；收进「更多筛选」时占满 */
  宽: number;
  渲染: (style: CSSProperties) => ReactElement;
};

/** 「更多筛选」弹层的宽：内容 220 + 弹层左右内边距各 12；离视口两边至少留 8 */
const 弹层宽 = 260, 视口边距 = 8;
/** 弹层内边距上下 24 + 箭头缺口 + 离屏幕底留的边：限高 = 视口高 - 按钮底 - 这个数 */
const 弹层外占 = 56;

function MoreFiltersButton({
  收着,
  全部,
  可见,
  筛了几个,
  能恢复,
  跟账号,
  切换,
  恢复默认,
}: {
  收着: 筛选项[];
  全部: 筛选项[];
  可见: string[];
  筛了几个: number;
  能恢复: boolean;
  跟账号: boolean;
  切换: (键: string, 外露: boolean) => void;
  恢复默认: () => void;
}) {
  const 名字 = 筛了几个 > 0 ? `更多筛选，已筛 ${筛了几个} 项` : "更多筛选";
  /* 设计语言 L-B，P-界面-12：按钮写「更多筛选（N）」；窄窗口文字藏了只剩数字（.cf-more-t 连括号一起藏） */
  const [开着, 设开着] = useState(false);
  const [看清单, 设看清单] = useState(false);
  // 全摆出去了就没有第一屏，直接给清单：不然这个按钮点开是空的
  const 显示清单 = 看清单 || 收着.length === 0;
  /* 11-26：按钮靠右时 bottomLeft 往右开会伸出视口（1024 宽量到右边出屏 9px）：antd 往回挪最多一个箭头的量，
     而且按 innerWidth 算、不扣竖滚动条。点开那一刻按视口（clientWidth，扣掉滚动条）量：左对齐右边留不出 8px 就改右对齐 */
  const 钮 = useId();
  const [朝, 设朝] = useState<"bottomLeft" | "bottomRight">("bottomLeft");
  /* 弹层限高、里面滚（1216A-82）：收着的项一多弹层比屏幕高，底下的项和「自定义筛选项」够不着。点开那一刻按按钮底量剩多少高 */
  const [限高, 设限高] = useState(480);
  const [内宽, 设内宽] = useState(220); // 不小于触发钮
  const 开关 = (o: boolean) => {
    const r = document.querySelector(`[data-cf-more="${CSS.escape(钮)}"]`)?.getBoundingClientRect();
    if (o && r) 设内宽(Math.max(220, Math.ceil(r.width) - 24));
    if (o && r) 设朝(r.left + 弹层宽 + 视口边距 > document.documentElement.clientWidth && r.right - 弹层宽 >= 视口边距 ? "bottomRight" : "bottomLeft");
    if (o && r) 设限高(Math.max(160, Math.floor(document.documentElement.clientHeight - r.bottom - 弹层外占)));
    设开着(o);
  };
  return (
    <Popover
      trigger="click"
      placement={朝}
      open={开着}
      onOpenChange={开关}
      afterOpenChange={(o) => {
        if (!o) 设看清单(false);
      }}
      content={
        <div className="cf-more-scroll" ref={(el) => { if (el) el.style.maxHeight = `${限高}px`; }}>
        {显示清单 ? (
          <Space orientation="vertical" size={8} style={{ width: 内宽 }}>
            <div className="muted" style={{ fontSize: 12 }}>
              {跟账号 ? "勾上的摆在外面，换设备登录也一样" : "勾上的摆在外面，只在这台电脑生效"}
            </div>
            {全部.map((x) => (
              <Checkbox key={x.键} checked={可见.includes(x.键)} onChange={(e) => 切换(x.键, e.target.checked)}>
                {x.名}
              </Checkbox>
            ))}
            <div style={{ display: "flex", justifyContent: "space-between", minHeight: 24 }}>
              {收着.length > 0 ? (
                <Button type="text" size="small" icon={<LeftOutlined />} onClick={() => 设看清单(false)}>
                  返回
                </Button>
              ) : (
                <span />
              )}
              {能恢复 && (
                <Button type="text" size="small" onClick={恢复默认}>
                  恢复默认
                </Button>
              )}
            </div>
          </Space>
        ) : (
          <Space orientation="vertical" size={10} style={{ width: 内宽 }}>
            {收着.map((x) => cloneElement(x.渲染({ width: "100%" }), { key: x.键 }))}
            <Button type="text" size="small" icon={<SettingOutlined />} onClick={() => 设看清单(true)}>
              自定义筛选项
            </Button>
          </Space>
        )}
        </div>
      }
    >
      {/* 窄窗口只留图标和数字（globals.css .cf-more-t），文字藏了靠 aria-label / title 说清 */}
      <Button icon={<FilterOutlined />} aria-label={名字} title={名字} data-cf-more={钮}>
        {筛了几个 > 0 ? (
          <span>
            <span className="cf-more-t">更多筛选（</span>
            {筛了几个}
            <span className="cf-more-t">）</span>
          </span>
        ) : (
          <span className="cf-more-t">更多筛选</span>
        )}
      </Button>
    </Popover>
  );
}

/**
 * 摆在外面、正筛着的下拉（原型 cu.filter）：变成一枚「名：值 ×」标签——前缀写这一项叫什么，× 一直看得见（不用悬停），
 * 点标签照旧弹出下拉换值。只认筛选下拉 FilterSelect（F-050 起各页筛选行都是它，能打字搜）和 antd 的 Select（单选）：
 * 别的控件（日期段、号码框）自己有样子，照旧。
 * 宽度跟着字走（globals.css .cf-chip），每页不用改：名字、有值都在筛选项里了
 */
/** 选中那一项的字（分组里的也找）；标签限宽时名字会省略，悬停给全 */
function 选中的字(p: SelectProps): string | undefined {
  const 们 = (p.options ?? []).flatMap((o) => (Array.isArray(o.options) ? o.options : [o])) as { value?: unknown; label?: ReactNode }[];
  const 字 = 们.find((o) => o.value === p.value)?.label;
  return typeof 字 === "string" ? 字 : undefined;
}
function 外露项(x: 筛选项): ReactElement {
  const el = x.有值 ? x.渲染({}) : x.渲染({ width: x.宽 });
  if (!x.有值 || (el.type !== Select && el.type !== FilterSelect)) return cloneElement(el, { key: x.键 });
  const 下拉 = el as ReactElement<SelectProps>;
  const p = 下拉.props;
  // 逐个摆标签的多选照旧原宽；收成一句「甲 等 3 项」的（components/multi-select.ts）和单选一样是一枚标签
  if (p.mode && p.maxTagCount !== 0) return cloneElement(x.渲染({ width: x.宽 }), { key: x.键 });
  const 字 = 选中的字(p);
  return cloneElement(下拉, { key: x.键, ...(字 ? { title: `${x.名} · ${字}` } : {}), prefix: `${x.名} · `, allowClear: true, className: [p.className, "cf-chip"].filter(Boolean).join(" ") });
}

/**
 * 把一页的下拉分成摆外面的和收在「更多筛选」里的。返回的 `外露` 是带 key 的数组，直接放进筛选栏的 Space：
 * 每个下拉仍是 `.ant-space-item` 的直接子元素，窄屏收缩规则（globals.css .list-bar）照常命中。
 * `停用`：这一页不给自定义（共用视图的线索页），只摆默认项、不要按钮。
 * `手机面板`：<768 时外面一项不摆，全部筛选项进底部面板，用返回的 `手机钮`（UI-1226 丑四）。
 */
export function useCustomFilters(页: string, 项: 筛选项[], { 停用 = false, 手机面板 = false }: { 停用?: boolean; 手机面板?: boolean } = {}): { 外露: ReactNode[]; 更多按钮: ReactNode; 紧: boolean; 手机钮?: (前?: ReactNode, 后?: ReactNode, 多?: number) => ReactNode } {
  const 窄 = useNarrow("(max-width: 767px)");
  const [存的, 存, 跟账号] = useAccountPref(筛选偏好键(页));
  const 能挤 = 项.some((x) => x.挤);
  /*
    手机宽也收（设计语言 L-A · L-新5 / D06）：带「挤」的项（客户页阶段 / 进程 / 回收状态）原来 1366 收进「更多筛选」、390 摆外面，
    同一组筛选两种摆法；手机上还多占一整行、表格首屏少几行。现在两边一样：外面只摆搜索、客户状态、负责人
  */
  const [挤级, 探针] = useSqueezeRow(能挤);
  const 这一级 = 项.map((x) => ({ ...x, 挤: !!x.挤 && 挤级 >= (x.挤 === "先" ? 1 : 2) }));
  const { 可见, 外露, 收着, 筛了几个 } = 拆筛选项(这一级, 停用 ? null : 存的, 挤级 > 0);
  if (手机面板 && 窄) return {
    紧: false,
    外露: [],
    更多按钮: null,
    手机钮: (前, 后, 多 = 0) => (
      <FilterSheet key="cf-sheet" 个数={项.filter((x) => x.有值).length + 多}>
        {前}
        {项.map((x) => <div key={x.键} className="filter-sheet-item">{外露项(x)}</div>)}
        {后}
      </FilterSheet>
    ),
  };
  return {
    /** 收完「挤」项还是放不下：页面自己摆的按钮这时只留图标（客户页「只看星标」） */
    紧: 挤级 >= 最紧,
    外露: [
      ...外露.map(外露项),
      // 量「筛选行折没折」用的探针：不占位（globals.css .cf-probe 那一格不显示），只为从它找到所在的筛选组
      ...(能挤 ? [<span key="cf-probe" ref={探针} className="cf-probe" aria-hidden />] : []),
    ],
    更多按钮:
      停用 || 项.length === 0 ? null : (
        // key 要固定：Space 没 key 时按位置认子节点，钉一项位置就变，按钮会重建、弹层跟着关掉
        <MoreFiltersButton
          key="cf-more"
          收着={收着}
          全部={项}
          可见={可见}
          筛了几个={筛了几个}
          能恢复={存的 !== null}
          跟账号={跟账号}
          切换={(键, 外露中) => 存(切换外露(可见, 存的, 键, 外露中))}
          恢复默认={() => 存(null)}
        />
      ),
  };
}

/** 一行的高度上限：筛选控件 32 高，超过就是在组里折成两行了 */
const 一行高 = 40;

/** 挤到第几级：1 收 "先" 的项，2 收全部「挤」项，3 页面自己的按钮只留图标 */
const 最紧 = 3;

/**
 * 筛选组（.list-bar 里的 Space）折成两行了没有：折了就挤紧一级，记下退回上一级一行要多宽；一级一级挤、一级一级放。
 * 「留给筛选组的可用宽」= 行宽减去行里别的格（最左的「列表 / 看板」、右端那一格、「列」……弹性空格不算宽）和格间距；
 * 可用宽够摆开了才放回来（F-043：原来记的是收起那一刻的可用宽、宽了就放回来，竖滚动条一来一去就来回收放到 React #185）。只看行宽不够：
 * 客户页看板往右端那一格放「分配」「我分出去的」、后来又拿走时行宽不变，原来收进去就放不回来（11-12 复审）。
 * 所以行、组、行里别的格都盯着。在画之前量（layout effect），人看不到跳一下。手机宽（< 768）筛选行本来就折，不量：一律收
 */
function useSqueezeRow(能挤: boolean): [number, (el: HTMLSpanElement | null) => void] {
  const [挤级, set挤级] = useState(0);
  const [探针, set探针] = useState<HTMLSpanElement | null>(null);
  /** 下标 = 级：那一级的上一级摆开时一行要多宽 */
  const 挤时要宽 = useRef<number[]>([]);
  /** 刚放回来那一刻的可用宽：紧接着又折了，下次至少要比它宽才再放（同一个宽度只试放一次，测量带小数也一定收敛） */
  const 刚放宽 = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!能挤 || !探针) return;
    const 组 = 探针.closest(".ant-space") as HTMLElement | null;
    const 行 = (探针.closest(".list-bar") as HTMLElement | null) ?? 组?.parentElement ?? null;
    if (!组 || !行) return;
    const 别的格 = () => (Array.from(行.children) as HTMLElement[]).filter((x) => x !== 组 && getComputedStyle(x).display !== "none");
    const 可用宽 = () => {
      const 格 = 别的格();
      const 间距 = parseFloat(getComputedStyle(行).columnGap) || 0;
      // 弹性空格（.list-bar-gap，flex: 1）只占间距、不算宽：它的宽是挤剩下的
      const 占 = 格.filter((x) => !x.classList.contains("list-bar-gap")).reduce((n, x) => n + x.getBoundingClientRect().width, 0);
      // 用带小数的宽：clientWidth 取整、最多高估 0.5px，显示缩放 125% / 150% 时会「量着够、放回去还折」（F-043 复审）
      return 行.getBoundingClientRect().width - 占 - 间距 * 格.length;
    };
    /*
      摆开时一行要多宽：组里各格（不显示的探针不算）加格间距。收起之前量，之后拿它比可用宽。
      不能只记「收起那一刻的可用宽」再看宽没宽（F-043）：页面高度卡在「收起一行不出竖滚动条、摆开折两行就出」之间时，
      收起 → 竖滚动条没了、可用宽多出一条滚动条宽 → 放回来 → 折两行、滚动条又出来 → 收起……在 layout effect 里同步来回，
      React 报 #185 整页崩（Windows 滚动条占位；行少的第 2 页最容易卡在这个高度）
    */
    const 摆开要宽 = () => {
      const 格 = (Array.from(组.children) as HTMLElement[]).filter((x) => getComputedStyle(x).display !== "none");
      const 间距 = parseFloat(getComputedStyle(组).columnGap) || 0;
      return 格.reduce((n, x) => n + x.getBoundingClientRect().width, 0) + 间距 * Math.max(0, 格.length - 1);
    };
    const 量 = () => {
      // 手机宽：「挤」项全收，页面自己的按钮不动
      if (!window.matchMedia("(min-width: 768px)").matches) return set挤级(最紧 - 1);
      const 宽 = 可用宽();
      // 记的是「上一级摆开要多宽」，至少比这一刻的可用宽多 1（这一刻确实折了）：可用宽到了它才放回来，滚动条来去不算
      // 刚放回来又折了：要宽再至少比放回那一刻多 1（防反弹）。取整到 1/64px，差不到 1px 就能放下的不至于收了放不回
      const 放时 = 刚放宽.current;
      刚放宽.current = null;
      if (组.getBoundingClientRect().height > 一行高) {
        if (挤级 >= 最紧) return;
        挤时要宽.current[挤级 + 1] = Math.max(Math.ceil(摆开要宽() * 64) / 64, 宽 + 1, 放时 === null ? 0 : 放时 + 1);
        set挤级(挤级 + 1);
      } else if (挤级 > 0 && 宽 >= (挤时要宽.current[挤级] ?? 0)) {
        刚放宽.current = 宽;
        set挤级(挤级 - 1);
      }
    };
    // 接管之前（服务端出的 HTML）组是不折、放不下藏在行尾的（globals.css .cf-probe:not([data-cf-ready])），
    // 不然量之前筛选行先折成两行（PR #273 CI 1024 宽）。量之前打上标记放开折行，同一帧里量完收好，人看不到跳一下
    探针.setAttribute("data-cf-ready", "");
    量();
    const ro = new ResizeObserver(量);
    ro.observe(行);
    ro.observe(组);
    for (const x of Array.from(行.children)) if (x !== 组) ro.observe(x);
    // 右端那一格里的按钮后来才放进去 / 拿走（portal，格子本身可能一直是 0 宽的 display:none）：子节点变了也量一次
    const mo = new MutationObserver(量);
    for (const x of Array.from(行.querySelectorAll(":scope > .list-bar-end"))) mo.observe(x, { childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [能挤, 探针, 挤级]);
  return [挤级, set探针];
}
