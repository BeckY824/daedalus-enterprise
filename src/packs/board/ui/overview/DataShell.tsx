"use client";

import { useBusiness } from "@/lib/business-client";
import { 签约叫 } from "@/lib/business-config";
import { useEffect, useLayoutEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Drawer, Segmented, Tabs } from "antd";
import { DownOutlined } from "@/components/icons";
import { PageHead } from "@/components/ui";
import { 视图们, type 视图 } from "@/packs/board/ui/overview/views";
import { 读页签, 换页签查询, 复盘页签们, 复盘页签叫法, type 复盘页签 } from "@/packs/board/lib/board-todos";
import CustomRangePicker from "@/components/CustomRangePicker";
import { 读日期段, type 日期段 } from "@/lib/custom-date-range";
import FilterSelect from "@/components/FilterSelect";
import Skeleton from "@/components/Skeleton";
import WhoPick, { 没选, 看谁字, type 看谁们 } from "@/components/overview/WhoPick";
import type { 看谁选了 } from "@/lib/biz-core/board-pick";
import { usePendingParams, usePendingParamsReset } from "@/components/overview/pending-params";

/** 多选换成地址参数：逗号分开，空的去掉；换了人，待办从第一页看起 */
const 看谁地址 = (s: 看谁选了) => ({ ownerId: s.人.join(",") || undefined, team: s.队.join(",") || undefined, line: s.线.join(",") || undefined, p: undefined });
/** 连着勾几下，停这么久才换一次地址 */
const 合并毫秒 = 400;

/**
 * 「数据」页的壳：标题 + 三视图切换；企业版按项目时是「复盘」页：人员选择 + 「任务 | 卡点 | 沟通 | 数据」四个页签（P15 → P7）。
 *
 * **这儿原来还有一个「问一个数」的输入框**（reports/AskData），2026-09-19 撤掉。
 * 0.38 之后右边那条 AI 面板在每一页都常驻着，这一页于是同屏摆了两个长得一样的框：
 * 正文那个只问数字、出图表，面板那个是完整的 agent。
 * 两件事确实不同，但**人分不出来**——只会以为这一页坏了一个，或者不知道该用哪个。
 * 少一个框不丢任何能力：数字类问题面板照样答（走的是同一条 query_metric）。
 *
 * 连带 AskData.tsx / AskDataResult.tsx 一起删了。服务端那半（`mode: "home"` / `mode: "quick"`
 * 两条分支、dashboard/ask.ts 的 askHome 与 quickBrief、reports/ask.ts 的 askData）
 * 2026-09-19 一并扫掉——首页的 /prep 和 /recap 早就改成给 agent 的一句话了。
 */
export default function DataShell({
  view,
  项目 = false,
  选人,
  页签,
  段,
  批次,
  children,
}: {
  view: 视图;
  /** 「自定义」看的那一段（服务端读好、缺 / 错已落到默认）；别的视图不给 */
  段?: 日期段;
  /** 企业版只用项目：数的是项目的三大阶段，不是签约 */
  项目?: boolean;
  /**
   * 企业版管理层看谁（P15，lib/project/board-member.ts）：当前 "" = 全部成员；不给 = 不摆下拉（业务员只看自己）。
   * 我 = 当前登录的人：给了就在下拉左边摆「我的 | 团队」（11-01 版式融合）——只是下拉的快捷键：
   * 我的 = ownerId=我，团队 = 去掉 ownerId（= 下拉里的「全部成员」）；看谁的照旧由 看板的人 定
   */
  选人?: 看谁们 & { 当前: string; 我?: string; 选?: 看谁选了 };
  /**
   * 企业版复盘页的四个页签（P7 U-复盘-01，10-31）：「任务」（默认）｜「卡点」｜「沟通」｜「数据」，记在地址栏 tab=。
   * 不给 = 没有页签（不按项目的老「数据」页），三视图切换照旧摆在最上面
   */
  页签?: 复盘页签;
  /**
   * 「数据」页签的导入批次（11-19，lib/project-core/import-batch.ts）：选项 = 全部 + 每一批的只看 / 排掉，当前 = 地址栏 batch= 的值（"" = 全部）。
   * 不给 = 不摆（不是总管理 / 管理员，或库里没有带批次的项目）。换视图、换人、换页签都留着它
   */
  批次?: { 选项: { value: string; label: string }[]; 当前: string };
  children: React.ReactNode;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const b = useBusiness();
  // 页签、人点了先亮起来（乐观），服务端那一屏回来之前旧内容淡一点，不挪位置
  const [切着, start] = useTransition();
  const [显签, set显签] = useOptimistic(页签);
  const 换着页签 = 显签 !== 页签;
  const [显选, set显选] = useOptimistic<看谁选了>(选人?.选 ?? (选人?.当前 ? { ...没选, 人: [选人.当前] } : 没选));
  // 勾了还没换地址的那一份：框里先照它显示；期间点页签、换时间也带着它走
  const [待选, set待选] = useState<看谁选了 | null>(null);
  const 待 = useRef<看谁选了 | null>(null);
  const 钟 = useRef<ReturnType<typeof setTimeout>>(undefined);
  const 现选 = 待选 ?? 显选;
  // 点了「自定义」先亮起来、日期段先摆出来（默认本月 1 号到今天，同服务端），不等那一屏回来
  const [显视图, set显视图] = useOptimistic(view);
  const [显批, set显批] = useOptimistic(批次?.当前 ?? "");
  /** 设计语言 R-A：人员选择并进页签那一行右端；390 收成「看谁 ▾」底部面板 */
  const [看谁开, set看谁开] = useState(false);

  /** 后面的改动从最后一次发出去的那条拼（各页签里的筛选也走它） */
  const { 底, 记 } = usePendingParams();
  usePendingParamsReset(sp.toString());
  /** 在当前地址上改几个参数：页签、人、视图都保留另外几样（看着某个人切到「数据」还是那个人，回到「待办」筛选还在） */
  const 地址 = (k: Record<string, string | undefined>) => {
    const q = new URLSearchParams(底());
    for (const [key, v] of Object.entries(k)) {
      if (v) q.set(key, v);
      else q.delete(key);
    }
    const t = q.toString();
    return `/overview${t ? `?${t}` : ""}`;
  };
  /** 换页签：别的页签的参数清掉（UI-03 2-一-3a），人员留着 */
  const 页签地址 = (tab: string) => `/overview?${换页签查询(底(), 读页签(tab)).toString()}`;
  /** g.tabswitch「改后」：鼠标停在页签上就预取那一页，点下去少等一截。同一个页签只预取一次 */
  const 预取过 = useRef(new Set<string>());
  const 预取 = (tab: string) => {
    const url = 页签地址(tab);
    if (预取过.current.has(url)) return;
    预取过.current.add(url);
    router.prefetch(url);
  };
  /** 取走还没发出去的那份选择 */
  const 取待 = () => {
    clearTimeout(钟.current);
    const s = 待.current;
    待.current = null;
    set待选(null);
    return s;
  };
  const 改 = (k: Record<string, string | undefined>, 换 = false) => {
    const s = 取待();
    const url = 地址({ ...(s && 看谁地址(s)), ...k });
    记(url.split("?")[1] ?? "");
    start(() => {
      if (k.tab) set显签(读页签(k.tab));
      if (s) set显选(s);
      if (k.view) set显视图(k.view as 视图);
      if ("batch" in k) set显批(k.batch ?? "");
      if (换) router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    });
  };
  const 换页签 = (k: string) => {
    const 新 = 读页签(k);
    const s = 取待();
    const url = s ? `/overview?${换页签查询(地址(看谁地址(s)).split("?")[1] ?? "", 新).toString()}` : 页签地址(k);
    记(url.split("?")[1] ?? "");
    start(() => {
      if (s) set显选(s);
      set显签(新);
      router.push(url, { scroll: false });
    });
  };
  const 发 = useRef(() => {});
  useLayoutEffect(() => { 发.current = () => 改({}); });
  // 走开了就不再换地址（否则会把人拽回复盘页）
  useEffect(() => () => clearTimeout(钟.current), []);
  const 选了 = (s: 看谁选了, 立即 = false) => {
    clearTimeout(钟.current);
    待.current = s;
    set待选(s);
    if (立即) 发.current();
    else 钟.current = setTimeout(() => 发.current(), 合并毫秒);
  };
  /** 卡点页签不跟人员选择（page.tsx 卡点分支）：人员那一行照摆、只是点不了。按乐观的页签算，点下去就变淡，不等服务端 */
  const 人不适用 = 显签 === "block";
  const 视图条 = (
    // 有页签时摆在页头右边（不套卡底）；没页签时还是页头下面那一条
    <div className={页签 ? "data-shell-bar" : "data-shell-bar wmod wmod-bar"}>
      {/* 换到别的视图把 from / to 一起去掉；选「自定义」只写 view，那一段服务端落到本月 */}
      <Segmented value={显视图} onChange={(v) => 改({ view: String(v), from: undefined, to: undefined })} options={[...视图们]} />
      {显视图 === "自定义" && (
        <CustomRangePicker 段={段 ?? 读日期段()} 改={(d) => 改({ view: "自定义", from: d.from, to: d.to })} />
      )}
      {批次 && (
        <FilterSelect
          className="data-shell-batch fp-sel"
          aria-label="导入批次"
          value={显批}
          onChange={(v: string) => 改({ batch: v || undefined })}
          popupMatchSelectWidth={false}
          // 一行放不下的省略，悬停看全（企业版一行 + 省略号 + 悬停）
          labelRender={(o) => <span title={String(o.label ?? "")}>{o.label}</span>}
          options={批次.选项}
        />
      )}
      {/* 没页签时（不按项目），选人还跟在视图后面 */}
      {!页签 && 选人 && 人下拉()}
    </div>
  );
  /** 关 = 在 390「看谁」底部面板里：点我的 / 团队就收起面板 */
  function 我的团队(关?: () => void) {
    const 我 = 选人?.我;
    if (!我) return null;
    // 别的选法（含多选）两个都不亮（Segmented 的 value 给一个不在选项里的值）
    const 数 = 现选.人.length + 现选.队.length + 现选.线.length;
    const 值 = 数 === 0 ? "team" : 数 === 1 && 现选.人[0] === 我 ? "mine" : "other";
    return (
      <Segmented
        className="data-shell-scope"
        aria-label="看我的还是团队的"
        disabled={人不适用}
        value={值}
        onChange={(v) => { 选了(v === "mine" ? { ...没选, 人: [我] } : 没选, true); 关?.(); }}
        options={[{ value: "mine", label: "我的" }, { value: "team", label: "团队" }]}
      />
    );
  }
  function 人下拉() {
    return <WhoPick 们={选人!} 选={现选} 改={(x) => 选了(x)} disabled={人不适用} />;
  }

  /** 页头胶囊：Tabs 只当导航（地址参数、键盘照旧），内容在下面由服务端给，样子在 06-visual-system.css */
  const 页签条 = (
    <Tabs
      className="data-shell-tabs data-shell-tabs-who"
      activeKey={显签}
      // 「任务」也明写 tab=todo：地址栏里留着 view= 时，不写会被当成要看数（读页签）。
      // 换页签从第一页看起（p 几个页签共用）；各页签自己的筛选（f / kind / bs / t）留着，切回来还在
      onChange={(k) => 换页签(k)}
      // 面板不滑（crm-motion-rules：减弱动态不许位移），下划线不显示
      animated={{ inkBar: true, tabPane: false }}
      items={复盘页签们.map((k) => ({ key: k, label: <span onMouseEnter={() => 预取(读页签(k))}>{复盘页签叫法[k]}</span> }))}
    />
  );
  // R-A：人员选择在页头右边（四个页签共用）；卡点页签不跟人员选择，不摆。390：收成「看谁 ▾」，点开底部面板
  const 页头右 = 页签 && (
    <div className="data-shell-head-r">
      {选人 && !人不适用 && (
        <>
          <div className="data-shell-bar-who data-shell-who-inline wmod-gapbar">{我的团队()}{人下拉()}</div>
          <Button className="data-shell-who-btn" onClick={() => set看谁开(true)}>
            {现选.人.length === 1 && !现选.队.length && !现选.线.length && 现选.人[0] === 选人.我 ? "我的" : 看谁字(选人, 现选).短} <DownOutlined />
          </Button>
        </>
      )}
      {页签 === "data" && !换着页签 && 视图条}
    </div>
  );

  return (
    <>
      <PageHead 条线范围={项目} title={项目 ? "复盘" : "数据"} subtitle={项目 ? "项目现状与复盘" : `业务现状与${签约叫(b)}复盘`} titleAside={页签 ? 页签条 : undefined} extra={页头右 || undefined} />
      {页签 ? (
        <>
          {选人 && (
            <Drawer open={看谁开} placement="bottom" height="auto" title="看谁" className="data-shell-who-sheet" destroyOnHidden focusable={{ trap: false }} onClose={() => set看谁开(false)}>
              <div className="data-shell-who-sheet-body">{我的团队(() => set看谁开(false))}<WhoPick 内联 们={选人} 选={现选} 改={(x) => 选了(x)} /></div>
            </Drawer>
          )}
          {/* K2-5：换筛选 / 换人——旧内容留在原地变淡（opacity 过渡用 --t），数据到了再替换，不出骨架、不闪白。
              换页签（T-1108，数据 / 沟通要等 2～3.5 秒）：旧页签的内容不再留着，内容区出局部占位，页头、页签照旧 */}
          <div className={`data-shell-body wmod-page${切着 && !换着页签 ? " data-shell-pending" : ""}`} aria-busy={切着 || undefined}>
            {换着页签 ? (
              <div className="wmod"><Skeleton 行={6} /></div>
            ) : (
              children
            )}
          </div>
        </>
      ) : (
        <>
          {/* 三视图切换在页头下面、内容上面，靠左（设计稿 08/DATA·NOW）。
              它不是页头上的一个动作，它是「下面这一屏说的是哪一段时间」——
              放在右上角时，人看完标题往下走，会先撞上数字再回头找它 */}
          {视图条}
          {children}
        </>
      )}
    </>
  );
}
