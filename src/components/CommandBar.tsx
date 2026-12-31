"use client";

import { 页面没装 } from "@/lib/pack-keys";
import { 项目视图地址 } from "@/lib/enterprise/project-view";
import { useModifierKey } from "./Shortcut";
import { 交给首页问 } from "@/lib/home-ask";

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavGo } from "@/lib/nav-pending";
import { Modal } from "antd";
import { LayoutGroup, motion } from "motion/react";
import { 默认过渡, 跟随过渡, 重排上限 } from "@/lib/motion";
import { SearchOutlined } from "@/components/icons";
import { useBusiness } from "@/lib/business-client";
import { 换一位 } from "@/lib/roster";
import { 公海入口 } from "@/lib/enterprise/nav";
import { 没找到说法 } from "@/lib/cmdk";
// 只引类型：搜索动作由 layout（服务端）当 prop 传进来，客户端包里不带服务端代码
import type { 全局搜索结果, 搜到的一条 } from "@/app/(app)/global-search";
import { usePathname } from "next/navigation";
import { 读最近客户, 记最近客户, 详情页客户id } from "@/lib/recent-customers";
import { 记一次使用 } from "@/lib/use-count-client";
import { 看全部去处, 记过项目页看法, type 看全部组名 } from "@/lib/global-search-all";
import { AI页签名, AI页旧名 } from "@/lib/ai-tab-name";

/**
 * ⌘K。
 *
 * 一个键管两件事：**跳到哪一页**，和**问一句**。
 *   首页有问答框时，⌘K 就是把光标放回那个框——
 *   在那儿 ⌘K 的意思已经是「我要打字了」，再弹一个浮层等于多一步。
 *   其余页面 ⌘K 打开这张单子：打字筛页面，回车跳过去；
 *   一个页面都没匹配上时，第一条变成「问一句」，回车带着这句话去首页问。
 *
 * 快捷键要能被发现：左栏底部常驻一行「⌘K 跳转 / 提问」，这张单子底下也写着。
 * 藏起来的快捷键等于不存在。
 *
 * 企业版项目模式（U-项目-04 全局搜索）：打两个字以上，页面下面接着出客户、项目、联系人，
 * 范围按角色走（global-search.ts，服务端 加上限定），回车 / 点一下进详情；三组都没搜到、页面也没对上才当问题。
 *
 * 观感（PR2 外壳，原型 g.cmdk「高亮跟手，打字时结果滑动排好」，P-界面-38）：
 *   高亮是**同一块**底色（layoutId），↑↓ / 悬停时从这一行滑到那一行，snap 那档不回弹弹簧；
 *   打字筛掉一些行，留下的行从原位置滑到新位置（motion 的 layout），新冒出来的行淡入；
 *   行数超过 重排上限（lib/motion）就不做滑动，整批硬换——几百行一起量位置会掉帧。
 *   减弱动态下滑动、位移都不做（MotionTheme 的 reducedMotion），只剩淡入。
 *   弹窗本身是毛玻璃（rootClassName="cmdk-root"，globals.css）：不支持、减少透明度、低配机退回实色。
 */
/** 焦点在输入框 / 文本域 / 可编辑区里。⌘N 这类「页面级」快捷键那时不该接管 */
function 在输入框里(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
}

/** 下面企业版那组已经写了的根目录页，左栏里的同名项不再重复 */
const 固定页 = new Set(["/dashboard", "/overview", "/channels", 公海入口, "/customers"]);
const 没左栏: readonly { key: string; label: string }[] = [];

export default function CommandBar({ 有AI, 企业版项目 = false, 左栏 = 没左栏, 全局搜索, 最近客户, 用户id }: { 有AI: boolean; 企业版项目?: boolean; /** 左栏给这个人看的那几项：按人才有的页（财务、发货待办…）跟着它搜得到（T-1727） */ 左栏?: readonly { key: string; label: string }[]; 全局搜索?: (q: string) => Promise<全局搜索结果>; 最近客户?: (ids: string[]) => Promise<搜到的一条[]>; 用户id?: string }) {
  /** 去别的页 / 详情：等新页时顶上的条亮（lib/nav-pending.ts） */
  const 去页 = useNavGo();
  const b = useBusiness();
  /** 悬停说明是纯文字，不能套 <Shortcut>：按平台换成 ⌘ / Ctrl+（Windows 上原来悬停里写的是 ⌘K，CI platform-shortcuts 挡下） */
  const 修饰键 = useModifierKey();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  /** 第几次打开：高亮块的 layoutId 按这一回分组，关了再开不会从上一回停的那行滑过来 */
  const [第几回, set第几回] = useState(0);
  const [上回开着, set上回开着] = useState(open);
  if (open !== 上回开着) {
    set上回开着(open);
    if (open) set第几回((n) => n + 1);
  }
  useEffect(() => { if (open) 记一次使用("global-search"); }, [open]);

  const 页面 = useMemo(
    () => (企业版项目
      ? [
          // 企业版项目模式（10-29）：先是左栏那几个根目录，同一个顺序（lib/enterprise/nav.ts）；
          // 不进左栏的新线索、联系人、跟进照样搜得到，路由都在。
          // 「项目」11-12 跟左栏一起去掉（客户和项目页合并，第 3 批）：/projects 路由还在，复盘页卡片指过去；搜得到的项目照旧在下面「项目」那组
          { 名: "首页", 去: "/dashboard", 说明: "问一句，或看今天要跟谁" },
          { 名: "复盘", 去: "/overview", 说明: "复盘：现在 / 本月 / 本年" },
          { 名: "渠道", 去: "/channels", 说明: "外部推荐来源" },
          { 名: "公海", 去: 公海入口, 说明: `没人跟的${b.customer}，谁都能领` },
          { 名: b.customer, 去: "/customers", 说明: "全部档案与跟进" },
          { 名: "项目", 去: 项目视图地址, 说明: "线索、商机、订单三个阶段" },
          ...左栏.filter((n) => !固定页.has(n.key)).map((n) => ({ 名: n.label, 去: n.key, 说明: "" })),
          { 名: "新建", 去: "/customers?new=1", 说明: `${b.customer}、项目、线索一张表` },
          { 名: "联系人", 去: "/contacts", 说明: "客户那边对接的人" },
          { 名: "跟进计划", 去: "/follow-ups/plans", 说明: "排好还没做的" },
          { 名: "设置", 去: "/settings", 说明: `账号、密码、${AI页签名}、业务基础` },
        ]
      : [
      { 名: "首页", 去: "/dashboard", 说明: "问一句，或看今天要跟谁" },
      { 名: "数据", 去: "/overview", 说明: "现在 / 本月 / 本年" },
      { 名: "线索", 去: "/leads", 说明: "还没建档的人" },
      { 名: b.customer, 去: "/customers", 说明: "全部档案与跟进" },
      { 名: "渠道", 去: "/channels", 说明: "外部推荐来源" },
      { 名: "联系人", 去: "/contacts", 说明: b.fields.school === "院校" ? "家长、老师、经办人" : "客户那边对接的人" },
      // 企业版只用项目（10-26）；商机两项（/opportunities 一律转到 /projects）和外贸订单 10-28 删了，和左栏一致
      ...(b.projectMode ? [{ 名: "项目", 去: "/projects", 说明: "线索、商机、订单三个阶段" }] : []),
      { 名: "跟进计划", 去: "/follow-ups/plans", 说明: "排好还没做的" },
      { 名: "设置", 去: "/settings", 说明: `账号、密码、${AI页签名}、业务基础` },
        ]).filter((x) => !页面没装(x.去.split("?")[0])), // 没装的包（T-1704）搜不到它的页
    [b, 企业版项目, 左栏],
  );

  /** K2-6：打开客户详情就记一笔（按当前用户分键，最多 20 条，最近在前）；只企业版项目模式记；切换视图（以别人身份查看）时 AppShell 不给用户id，就不记也不读 */
  const 路径 = usePathname();
  useEffect(() => {
    const cid = 详情页客户id(路径);
    if (企业版项目 && 用户id && cid) 记最近客户(window.localStorage, 用户id, cid);
  }, [路径, 企业版项目, 用户id]);
  /** 空态「最近访问的客户」：每次打开 ⌘K 取一回，名字由服务端按权限查（看不到的、已删的自然不在里面）；取不到就当没有 */
  const [最近, set最近] = useState<搜到的一条[]>([]);
  useEffect(() => {
    if (!open || !企业版项目 || !全局搜索 || !最近客户 || !用户id) return;
    const ids = 读最近客户(window.localStorage, 用户id);
    let 作废 = false;
    (ids.length ? 最近客户(ids) : Promise.resolve([] as 搜到的一条[])).then((r) => { if (!作废) set最近(r); }).catch(() => { if (!作废) set最近([]); });
    return () => { 作废 = true; };
  }, [open, 企业版项目, 全局搜索, 最近客户, 用户id]);

  const 命中 = useMemo(() => {
    const k = q.trim();
    if (!k) return 页面;
    // 设置页里的页签改过名（管 AI 那页、业务基础），按旧名搜照样出「设置」
    return 页面.filter((p) => p.名.includes(k) || p.说明.includes(k) || (p.去 === "/settings" && [AI页旧名, "业务配置"].some((旧) => 旧.includes(k))));
  }, [q, 页面]);

  /** 一个页面都没匹配上：那这句话多半是个问题，不是页面名 */
  // 搜到的结果带着当时的词：词对得上才算数，对不上就是「还在搜」（不在 effect 里同步清状态）
  const [搜到, set搜到] = useState<{ 词: string; r: 全局搜索结果 | null } | null>(null);
  // 输入法组字中（12-16）：拼音还在框里，不去搜；选好字（compositionend）后才用选好的词搜。组字状态以 change 事件自带的 isComposing 校正（外部清框时浏览器不发 compositionend）
  const [组字, set组字] = useState(false);
  const 词 = q.trim();
  const 要搜 = 企业版项目 && !!全局搜索 && open && !组字 && 词.length >= 2;
  const 数据 = 要搜 && 搜到?.词 === 词 ? 搜到.r : null;
  const 搜着 = 要搜 && 搜到?.词 !== 词;
  const 第几次 = useRef(0);
  /** 「正在搜」时按了回车：不抢着跳（那时列表只有页面，会把人送错地方或空问一句），排队等首批结果回来再走 */
  const 排队 = useRef(false);
  useEffect(() => { 排队.current = false; }, [词, open]);
  useEffect(() => {
    if (排队.current && !搜着) { 排队.current = false; 走(); }
    // 走() 读的是当下这一帧的行们 / idx，结果就绪那一帧已是最新；只在「搜着」变回 false 时触发一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [搜着]);
  useEffect(() => {
    if (!要搜) return;
    const 这次 = ++第几次.current;
    // 停手 250ms 再搜，打字时不连发；回来晚了的（已经又改了字）不认
    const t = setTimeout(() => {
      全局搜索?.(词)
        .then((r) => { if (这次 === 第几次.current) set搜到({ 词, r }); })
        .catch(() => { if (这次 === 第几次.current) set搜到({ 词, r: null }); });
    }, 250);
    return () => clearTimeout(t);
  }, [要搜, 词, 全局搜索]);

  /** 页面在前，搜到的客户 / 项目 / 联系人接在后面；上下键在这一整串里走 */
  const 行们 = useMemo(() => {
    const 页 = 命中.map((p) => ({ key: `页:${p.去}`, 名: p.名, 说明: p.说明, 去: p.去, 组: "", 键: undefined as 看全部组名 | undefined }));
    if (!词 && 最近.length) return [...页, ...最近.map((x) => ({ key: `最近:${x.id}`, 名: x.name, 说明: x.附注 ?? "", 去: x.去, 组: `最近访问的${b.customer}`, 键: undefined }))];
    if (!要搜 || !数据) return 页;
    const 组 = (名: string, xs: 全局搜索结果["客户"], 键?: 看全部组名) => xs.map((x) => ({ key: `${名}:${x.id}`, 名: x.name, 说明: x.附注 ?? "", 去: x.去, 组: 名, 键 }));
    // 「设置」一组（E-1026）：服务端按身份只给进得去的栏；点了去设置页那一项（#<设置项 id>）
    return [...页, ...组(b.customer, 数据.客户, "客户"), ...组("项目", 数据.项目, "项目"), ...组("联系人", 数据.联系人, "联系人"), ...组("设置", 数据.设置 ?? [])];
  }, [命中, 数据, 要搜, b.customer, 词, 最近]);

  const 当问题 = 词.length >= 2 && 行们.length === 0 && !搜着;
  /** 打了字、页面没对上、也不在搜着：先说清楚没找到什么（11-03 C10-2），能问的照样给「问一句」 */
  const 没找到 = !!词 && 行们.length === 0 && !搜着;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      /*
        ⌘N：在当前页新建。它不知道每一页的新建长什么样，也不需要知道——
        页头右上角那个主按钮就是这一页的主动作（见 ui.tsx 的 PageHead），点它就是；页头不摆主按钮的页（企业版项目详情）给主动作挂 data-cmd-new。
        页头上没有主按钮的页面（首页、数据）什么也不发生，这比弹一个「本页不支持」强。
        在输入框里打字时不接管：那时 ⌘N 该由浏览器或输入法处理。
      */
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n" && !在输入框里(e)) {
        const 主按钮 = document.querySelector<HTMLButtonElement>(".page-head-a button.ant-btn-primary:not([disabled])")
          ?? document.querySelector<HTMLButtonElement>("button[data-cmd-new]:not([disabled])");
        if (主按钮) {
          e.preventDefault();
          主按钮.click();
        }
        return;
      }
      if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) return;
      e.preventDefault();
      /*
        这一页**自己**有问答框就把光标给它——那才是这一页的主动作。
        「自己的」要当真：0.38 起右边那块全局 AI 面板在每一页都摆了一个同款输入框，
        不排除它的话 ⌘K 在任何页面都只会去聚焦面板，跳转单再也弹不出来。
        光标已经在框里时再按一次，打开跳转单（T-1092：首页左栏搜索框写着 ⌘K）。
        ⌘K 和 ⌘J 是两件事：一个是「去哪儿 / 问一句」，一个是那块面板。
      */
      const 框 = [...document.querySelectorAll<HTMLTextAreaElement>(".cli-input textarea")].find((el) => !el.closest(".dock"));
      if (框 && !open && document.activeElement !== 框) {
        框.focus();
        框.select();
        return;
      }
      // 记录页上 ⌘K 是「换一位」：名单登记过就交给它，不再和跳转单一起响（审查 M8）
      if (!open && 换一位()) return;
      setOpen((v) => !v);
      setQ("");
      set组字(false);
      setIdx(0);
    };
    window.addEventListener("keydown", onKey);
    // 左栏顶上那个搜索框点了：直接开跳转单（不走 ⌘K 那套「先给页内输入框」的分流——点的就是它）
    const onOpen = () => {
      setOpen(true);
      setQ("");
      set组字(false);
      setIdx(0);
    };
    window.addEventListener("cmdbar:open", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("cmdbar:open", onOpen);
    };
  }, [open]);

  function 走(i = idx) {
    if (当问题) {
      if (!有AI) return;
      // 带着问题去首页问：答案、过程、建议卡都在那儿，不在一个浮层里
      // 先说一声「这句是我交过去的」：首页只自动发本应用交过去的，外面来的链接只填进框里（J-158）
      交给首页问(q);
      去页.push(`/dashboard?q=${encodeURIComponent(q.trim())}`);
    } else {
      // 回车 = 过滤后的第一项（11-03 C1-2；打字时 idx 归零）；列表刚变短、高亮那条没了也落回第一项
      const p = 行们[i] ?? 行们[0];
      if (!p) return;
      去页.push(p.去);
    }
    setOpen(false);
  }

  /** 组标题行右侧「看全部」：带着搜索词去该组的列表，浮层关掉 */
  function 看全部(组: 看全部组名) {
    去页.push(看全部去处(组, 词, 记过项目页看法(window.localStorage)));
    setOpen(false);
  }

  return (
    <Modal open={open} onCancel={() => setOpen(false)} footer={null} closable={false} width={520} rootClassName="cmdk-root" styles={{ body: { padding: 0 } }}>
      <div className="cmdk">
        <div className="cmdk-in">
          <SearchOutlined />
          <input
            autoFocus
            value={q}
            placeholder={企业版项目 ? `搜页面、${b.customer}、项目，或问一句` : "搜页面，或问一句"}
            onCompositionStart={() => set组字(true)}
            onCompositionEnd={(e) => { set组字(false); setQ((e.target as HTMLInputElement).value); }}
            onBlur={() => set组字(false)}
            onChange={(e) => {
              // 以事件自带的 isComposing 为准：外部把框清空（⌘K）时浏览器不发 compositionend，组字状态不能一直挂着
              set组字(!!(e.nativeEvent as InputEvent).isComposing);
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((i) => (i + 1) % Math.max(1, 行们.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((i) => (i <= 0 ? 行们.length - 1 : i - 1));
              } else if (e.key === "Enter") {
                // 输入法还在选字时的回车是上屏，不是「去」
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                if (搜着) { 排队.current = true; return; }
                走();
              } else if (e.key === "Escape") {
                // 标记成「处理过了」：底下首页那句「Esc 打断回答」看到它就不再接（lib/esc.ts）
                e.preventDefault();
                setOpen(false);
              }
            }}
          />
        </div>
        <div className="cmdk-list">
          {没找到 && <div className="cmdk-sec cmdk-none" role="status">{没找到说法(词)}</div>}
          {当问题 ? (
            <button type="button" className="cmdk-row cmdk-row-on" disabled={!有AI} onClick={() => 走()}>
              <b>{有AI ? "问一句" : "尚未接入 AI"}</b>
              <span>{有AI ? `「${q.trim()}」——去首页问，它会读完记录再答` : "问题保留在输入框中。启用 AI 后，可以在这里继续提问。"}</span>
            </button>
          ) : (
            <LayoutGroup id={`cmdk-${第几回}`}>
              {行们.map((p, i) => (
                <motion.div
                  key={p.key}
                  className="cmdk-item"
                  layout={行们.length <= 重排上限 ? "position" : false}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={默认过渡}
                >
                  {p.组 && p.组 !== 行们[i - 1]?.组 && (
                    <div className="cmdk-sec cmdk-sec-h">
                      <span>{p.组}</span>
                      {/* 「看全部」（T-0491）：该组结果超过展示上限才出；带着搜索词进对应列表，进列表后范围、遮罩照列表自己的规则 */}
                      {p.键 && 数据?.超?.[p.键] && <button type="button" className="cmdk-sec-all" onClick={() => 看全部(p.键!)}>看全部</button>}
                    </div>
                  )}
                  <button type="button" className={`cmdk-row${i === idx ? " cmdk-row-on" : ""}${p.组 ? " cmdk-hit" : ""}`} title={p.组 ? p.名 : undefined} onClick={() => 走(i)} onMouseEnter={() => setIdx(i)}>
                    {i === idx && <motion.span layoutId="cmdk-on" className="cmdk-on-bg" aria-hidden transition={跟随过渡} />}
                    <b>{p.名}</b>
                    <span>{p.说明}</span>
                  </button>
                </motion.div>
              ))}
              {要搜 && 搜着 && <div className="cmdk-sec">正在搜{b.customer}、项目、联系人、设置…</div>}
            </LayoutGroup>
          )}
        </div>
        {/* 设计语言 H-B · H-新10：底部只留三颗键一行；⌘K 在各页分别做什么那句长话收进悬停说明，不再占两三行 */}
        <div className="cmdk-foot cmdk-foot-one" title={`首页有问答框时 ${修饰键}K 回到输入框，在${b.customer}记录页换一位，其余页面打开跳转单`}>
          <kbd>↑↓</kbd> 选 · <kbd>↵</kbd> 去 · <kbd>Esc</kbd> 关
        </div>
      </div>
    </Modal>
  );
}
