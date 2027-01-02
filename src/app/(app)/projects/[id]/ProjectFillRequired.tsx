"use client";

import { 去价卡 } from "@/packs/price-cards";
import AskFinance from "@/packs/ask-finance-card";
import { 空显, 空值符 } from "@/lib/empty-value";
import { useEffect, useImperativeHandle, useMemo, useRef, useState, useTransition, type CSSProperties, type Ref } from "react";
import { flushSync } from "react-dom";
import { 定位到模块 } from "@/components/project/locate-block";
export { 定位到模块 };
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { useRouter } from "next/navigation";
import { Button, Checkbox, Input, Select, Space, Tag } from "antd";
import DatePicker from "@/components/BusinessDatePicker";
import ChannelPicker from "@/components/ChannelPicker";
import AddressInput from "@/components/AddressInput";
import { 币种选项 } from "@/lib/currency";
import AmountInput from "@/components/AmountInput";
import { dayjs } from "@/lib/utils";
import { 企业客户级别, 企业级别说明 } from "@/lib/biz-core/customer-v2";
import { 未选占位, 不填项, 去不填, 去多选不填 } from "@/lib/biz-core/dict-kinds";
import { 必填叫法, 去掉宽的, 缺联系方式前半, 缺联系方式后半, type 必填项 } from "@/lib/biz-core/required";
import { 清掉约话 } from "@/components/OldAppointment";
import { 财务等待话 } from "@/lib/project-core/wait-words";
import { 项目名上限 } from "@/lib/project-core/wizard";
import { 成交需求上限 } from "@/lib/project/profile-rules";
import { 痛点标注上限, 备货状态们, 物流单号上限, 种子下拉, 状态名, 已备货的备货状态 } from "@/lib/biz-core/proj-fields";
import { 合同状态们, 生效的合同状态 } from "@/lib/project-core/proj-fields";
import type { 钱格值 } from "@/lib/project-core/inline-edit";
import {
  归类, 客户格, 初始草稿, 草稿问题, 草稿是空的, 现值不算的话, 这项的改动, 算窗口状态, 依次保存, 底价现在的币, 底价跟着哪格, 底价填时的币, 存完怎么走, 按目录排, 要带出单号, 要带出需求类型,
  type 地址草稿, 草稿值, 草稿们, 窗外去处, 窗里环境, 想怎么走, 填法,
} from "@/lib/project/required-fill";
import { 勾项目交付, 补填项目底价 } from "@/actions/project-actions";
import { 编辑项目 } from "@/actions/project-edit-actions";
import { 改项目画像Action } from "@/actions/project-profile-actions";
import { 没推话, 到别处话 } from "./fill-advance";
import type { 项目详情 } from "./ProjectDetail";
import type { 联系人 } from "./ProjectTeam";
import { useFormDraft } from "@/components/FormDraft";
import StockWhere, { 备货下拉 } from "./StockWhere";
import { 页面现值, type 看到值 } from "@/lib/project-core/edit-seen";
import { 少动, 滚法 } from "@/lib/reduced-motion";
import { 滚到并闪 } from "@/lib/flash";
import 失效复制钮 from "@/components/LoginExpiredCopy";
import { 失效带字话, 失效话 } from "@/lib/login-expired";

const 去处按钮: Record<窗外去处, string> = { 沟通: "新增沟通", 附件: "去项目附件", 回款: "去回款", 线索验证: "打开线索验证", 客户: "去客户页", 建议价: "去参考底价" };
const 灰字: CSSProperties = { color: "var(--text-muted)", fontSize: "var(--dt-aux, 12px)", overflowWrap: "anywhere" };
const 满宽: CSSProperties = { width: "100%" };

/**
 * 右栏那一格就地进编辑（缺项小块点过去，T-0467）：格子在收着的卡里、或空行收在「展开没填的」里（OnlyFilled）时先展开——
 * 藏着的格子笔点得动、输入框也会开，但看不见、拿不到焦点，等于没反应。卡有展开动画，放完再滚一次才落得准
 */
export function 开右栏格(格: HTMLElement) {
  const 壳 = 格.closest<HTMLElement>(".proj-fold.is-closed");
  const 行 = 格.closest("[data-blank]");
  flushSync(() => {
    壳?.querySelector<HTMLButtonElement>(":scope > .proj-fold-btn")?.click();
    if (行) 格.closest(".proj-info-fill:not([data-open])")?.querySelector<HTMLButtonElement>(":scope > .rec-sec-more")?.click();
  });
  const 名 = 格.dataset.inlineField;
  const 滚 = () => document.querySelector<HTMLElement>(`[data-inline-field="${名}"]`)?.scrollIntoView({ block: "center", behavior: 滚法() });
  滚();
  // 选渠道、填地址的编辑器自己不抢焦点：没得过焦点，「点别处保存」也不触发，这里补上（已经在格里的不动）
  flushSync(() => 格.querySelector<HTMLElement>(".proj-inline-pen")?.click());
  const 编辑 = document.querySelector<HTMLElement>(`.proj-inline-edit[data-inline-field="${名}"]`);
  if (编辑 && !编辑.contains(document.activeElement))
    编辑.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled]), [role=combobox]:not([aria-disabled=true])")?.focus({ preventScroll: true });
  const 动画 = 壳?.querySelector(":scope > .ant-card > .ant-card-body")?.getAnimations() ?? [];
  if (动画.length) void Promise.allSettled(动画.map((x) => x.finished)).then(滚);
}

/** 去提成卡的底价格：展开、滚过去、聚焦（头部「没填底价」标记和缺项小块「底价」共用）。这页没有提成卡 → false */
export function 去提成卡填底价(落点: string, 叫: string): boolean {
  if (!document.getElementById(落点)) return false;
  定位到模块(落点);
  window.setTimeout(() => document.querySelector<HTMLInputElement>(`#${落点} input[aria-label="${叫}"]`)?.focus({ preventScroll: true }), 400);
  return true;
}

/** 附件类必填落在「项目附件」的哪一格（F-042）：值 = 格上的 data-att-cell（ProjectExtras.tsx 附件格们） */
export const 附件必填格: Partial<Record<string, string>> = { 项目方案: "方案", 合同附件: "合同", 验收报告: "验收报告" };

/**
 * 滚到「项目附件」里那一格并闪一下淡底（F-042，借提醒点进来那一下 rec-tint，不动尺寸）：卡收着先展开、等卡身长出来再滚；
 * 开了「减弱动态」直接跳过去不滑。这页上没有那一格（看不到附件、不在项目页）= false，外面照原来的走
 */
/** 连点保护：卡正在展开 */
let 正在展开 = false;
export function 定位到附件格(项: string): boolean {
  const 格名 = 附件必填格[项];
  const 壳 = document.getElementById("project-attachments-fold");
  const 找 = () => (格名 && 壳 ? 壳.querySelector<HTMLElement>(`[data-att-cell="${格名}"]`) : null);
  if (!壳 || !找()) return false;
  // 等框关掉（解除滚动锁）再滚，同 定位到模块
  window.setTimeout(() => {
    // 卡收着时 60ms 内连点两下：第二下别再点一次展开钮（会把卡又收回去）
    const 收着 = 壳.classList.contains("is-closed") && !正在展开;
    if (收着) { 正在展开 = true; window.setTimeout(() => (正在展开 = false), 400); }
    if (收着) 壳.querySelector<HTMLButtonElement>(":scope > .proj-fold-btn")?.click();
    window.setTimeout(() => {
      const 格 = 找();
      if (!格) return;
      滚到并闪(格);
    }, (收着 || 正在展开) && !少动() ? 320 : 0);
  }, 60);
  return true;
}

const 是备货格 = (k: string) => k === "备货状态" || k === "已备货";

/**
 * 「完成节点」框（M-节点-05/09，11-03 一窗填完）：还差的必填直接摆输入，控件和页面上编辑这一项时一样；
 * 点一个按钮存齐并推进。存的逻辑在 lib/project/required-fill.ts，校验、权限都在原来的 action 里
 */
export function ProjectFillRequired({ p, 联系人们, 能就地改, 改不了话, 现在在, 能推进, 完成不了, 完成到字, 交付还差, 忙, on完成, on关, on去, 读草稿, 留草稿, 主钮字 = "保存并完成节点", on没推, 拦关, on清约 }: {
  p: 项目详情;
  联系人们: 联系人[];
  能就地改: boolean;
  改不了话: string;
  现在在: string;
  /** 有下一步、没被别的关挡着（缺必填不算） */
  能推进: boolean;
  完成不了?: string;
  完成到字: string;
  /** 最后一个节点完成 = 交付结清：尾款结清、验收通过没勾的也列进来当场勾（11-03 A5-2），谁都不能缺着推 */
  交付还差?: string[];
  忙: boolean;
  /** 存过 = 这个框里已经存过字段（推没成时要写明「已保存，没推进」） */
  on完成: (存过: boolean) => void;
  on关: () => void;
  /** 项 = 点的是哪一项（附件类的落到那一格，F-042） */
  on去: (去: 窗外去处, 项?: 必填项) => void;
  /** 关了框再回来（去记沟通、传附件）草稿还在：放在 ProjectDetail 上，按项目分开 */
  读草稿: () => 草稿们 | undefined;
  留草稿: (草稿: 草稿们) => void;
  /** 客户 / 项目详情写「保存并推进」（T-0917） */
  主钮字?: string;
  /** 存完还没推、框先没了（别人推走、自己关了框）：在 = 点的时候停在哪；整句 = 直接说这句 */
  on没推?: (在: string, 整句?: string) => void;
  /** 外层点框外要收时先问一声（T-1076）：回 true = 有没存的字，别收（框里写一句怎么存）。Esc、「取消」不问 */
  拦关?: Ref<(() => boolean) | null>;
  /** 框里存着存着自动推进、把没到期的约清了（T-1315）：框关掉时把这句交给页面，在框外说 */
  on清约?: (话: string) => void;
}) {
  const router = useRouter();
  // 连过几格只记最后到的那格；原约用服务端回的那份（这次推进真正清掉的），页面上的可能早被别人改过
  const 清约 = useRef<{ 到: string; 约: string } | null>(null);
  const 报清约 = useRef(on清约);
  useEffect(() => { 报清约.current = on清约; });
  const 说清约 = () => {
    const x = 清约.current;
    清约.current = null;
    if (x) 报清约.current?.(`已推进到 ${x.到}；${清掉约话(x.约)}`);
  };
  useEffect(() => () => 说清约(), []); // eslint-disable-line react-hooks/exhaustive-deps -- 只在框没了时说一次，读的都是 ref
  const [原稿, set草稿] = useState<草稿们>(() => 读草稿() ?? {});
  // 备货状态现在只看的：以前留下的草稿里有它也不认（内存里的、本机带回的都算），免得主按钮亮着、点了被拒又清不掉（T-1756）
  const 草稿: 草稿们 = p.备货物流?.备货只看 ? Object.fromEntries(Object.entries(原稿).filter(([k]) => !是备货格(k))) : 原稿;
  const [已存, set已存] = useState<string[]>([]);
  const [失败, set失败] = useState<Partial<Record<string, string>>>({});
  const [话, set话] = useState<string | null>(null);
  // 打开框时各格的值：交给 编辑项目 比对，别人中间填过的不盖；自己存上的跟着换
  const 看到底 = useRef<看到值 | null>(null);
  看到底.current ??= 页面现值({ ...p, contactId: p.contact?.id ?? null });
  const [存着, set存着] = useState(false);
  const [刷新中, 开始刷新] = useTransition();
  /** 防连点；存完等页面刷新好（拿到新的还差）才推 */
  const 锁 = useRef(false);
  const 刷完要 = useRef(false);
  /** 点「保存并推进」时停在哪：刷新回来不在那里了 = 别人先推了，不能接着再推一格 */
  const 点时在 = useRef(现在在);
  const 框没了 = useRef(false);
  const 报没推 = useRef(on没推);
  useEffect(() => { 报没推.current = on没推; });
  useEffect(() => {
    框没了.current = false;
    return () => {
      框没了.current = true;
      if (刷完要.current) { 刷完要.current = false; 报没推.current?.(点时在.current); }
    };
  }, []);
  const 缺 = useMemo(() => {
    const 配的 = p.必填?.还差 ?? [];
    // 同一列宽严两项都缺（老配置两项一起配了）：只留判得严的那一行，不然一列摆两个下拉、后存的那行把值改回去
    return 去掉宽的([...配的, ...((交付还差 ?? []) as 必填项[]).filter((k) => !配的.includes(k))]);
  }, [p.必填?.还差, 交付还差]);
  const 值 = (k: 必填项): 草稿值 | undefined => (k in 草稿 ? 草稿[k] : 初始草稿(k, p));
  /** 底价按项目（订单阶段有合同的按合同）的币种记：同一框里也在填那格金额的，跟着那一格选的币种 */
  const 底价跟 = 底价跟着哪格(缺.filter((k) => !已存.includes(k)), p);
  const 底价币 = (底价跟 ? (值(底价跟) as 钱格值 | undefined)?.币 : null) || 底价现在的币(p);
  const 环: 窗里环境 = {
    // 存完等页面刷新那一下 p 还是旧的，先不比，免得闪一句「请核对」
    底价币: 刷新中 ? undefined : 底价币,
    能就地改,
    改不了话,
    只能看字段: p.只能看字段,
    底价: p.必填?.底价,
    渠道数: p.渠道们?.length,
    有所在地: !!p.所在地,
    有画像: !!p.画像,
    有标签: !!p.项目标签?.选项.length,
    有物流: !!p.备货物流?.物流状态.选项.length,
    已签收: p.备货物流?.已签收,
    生效名: 状态名(p.项目新字段?.合同选项, 生效的合同状态) ?? undefined,
    已备货名: 状态名(p.备货物流?.备货选项, 已备货的备货状态) ?? undefined,
    联系人数: 联系人们.length,
    没选需求: !!p.画像 && !p.画像.值.productNeeds?.length,
  };
  // 参考底价先看产品需求：没选的把那一格带出来当场选（T-1683）
  const 带需求: 必填项[] = 要带出需求类型(缺, 环, p, 已存) ? ["需求类型"] : [];
  const 可填 = [...缺, ...带需求];
  /*
    关了框再回来靠 ProjectDetail 内存里那份（读草稿 / 留草稿）；刷新、发版后内存没了，打过的字靠本机草稿带回（复盘第 1 类）。
    存文字格、多选（需求类型，T-1597；带回时剔掉现在已经没有的选项）和省市区县（T-1647）；金额连着币种，隔几天再带回不稳，重填一下
  */
  const 是地址 = (x: unknown): x is 地址草稿 => !!x && typeof x === "object" && !Array.isArray(x) && "addrProvince" in x && Object.values(x).every((y) => y == null || typeof y === "string");
  const 能存 = (x: unknown): x is string | string[] | 地址草稿 => typeof x === "string" || (Array.isArray(x) && x.every((y) => typeof y === "string")) || 是地址(x);
  const 字们: Record<string, string | string[] | 地址草稿 | null> = {}, 起始: typeof 字们 = {};
  for (const k of 可填) {
    const [x, 原] = [值(k as 必填项), 初始草稿(k as 必填项, p)];
    if (能存(x)) 字们[k] = x;
    if (原 === null || 能存(原)) 起始[k] = 原; // 空着的也要记，不然「清空」清不掉
  }
  const 剔 = (k: string, x: string | string[] | 地址草稿) => {
    if (!Array.isArray(x)) return x;
    const 原 = 起始[k];
    const 有 = [...(p.画像?.项们.find((y) => y.键 === "productNeeds")?.选项 ?? []), ...(Array.isArray(原) ? 原 : [])];
    const 留 = x.filter((y) => 有.includes(y));
    return x.length && !留.length ? undefined : 留;
  };
  const 稿 = useFormDraft({
    键: `完成节点:${p.id}`,
    值: 字们,
    起始,
    带回: (v) => set草稿((o) => {
      const 新: 草稿们 = { ...o, ...(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === null ? null : 能存(x) ? 剔(k, x) : undefined]).filter(([, x]) => x !== undefined)) as 草稿们) };
      留草稿(新);
      return 新;
    }),
  });
  // 存上的那几行留着打「已存上」，不然部分失败时人看不出哪些成了
  // 没存上的行也留着（别人刚填了，刷新后不算缺了）：原因和打的字还看得到
  const 配的行 = 按目录排([...可填, ...已存, ...(Object.keys(失败) as 必填项[])]);
  // 节点只配了物流状态、没配物流单号：选了「运输中」而项目上单号空着，服务端会拒存——把单号格带出来一起填（审查 11-25）
  const 带出单号 = 要带出单号(配的行, 环, 值, p, 已存);
  const 行们 = 带出单号 ? 按目录排([...配的行, "物流单号"]) : 配的行;
  const 态 = 算窗口状态(行们, 环, 值, 已存, 能推进);
  const 占着 = 忙 || 存着 || 刷新中;
  const 有格子 = 态.待存.length + 态.没填好.length > 0;

  const [拦过, set拦过] = useState(false);
  useImperativeHandle(拦关, () => () => {
    const 没存 = 可填.some((k) => !已存.includes(k) && k in 草稿 && !草稿是空的(k as 必填项, 草稿[k as 必填项]));
    set拦过(没存);
    return 没存;
  });
  const 改 = (k: 必填项, v: 草稿值) => {
    set拦过(false);
    const 新 = { ...草稿, [k]: v };
    留草稿(新);
    set草稿(新);
    if (失败[k]) set失败({ ...失败, [k]: undefined });
  };

  // 存完的下一步要等页面刷新好再走：on完成 用的是最新的节点，尾款、验收刚勾上的也算数
  useEffect(() => {
    if (刷新中 || !刷完要.current) return;
    刷完要.current = false;
    if (现在在 !== 点时在.current) {
      set已存([]);
      set话(没推话(到别处话(现在在)));
      return;
    }
    if (缺.length) {
      // 服务端读回来还差（比如别人同时改了）：说清楚留在框里，刚存的要是还差也能重填
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 这一步只能等 router.refresh 的过渡结束，且 刷完要 只触发一次
      set已存((x) => x.filter((k) => !缺.includes(k as 必填项)));
      set话(`已保存，但系统里还差：${缺.map(必填叫法).join("、")}`);
      return;
    }
    if (!能推进) return set话(没推话(完成不了 ?? "现在不能完成这个节点"));
    on完成(true);
  }, [刷新中, 缺, 能推进, 完成不了, on完成, 现在在]);

  const 走 = async (想: 想怎么走) => {
    if (锁.current) return;
    if (!态.待存.length) return;
    锁.current = true;
    set拦过(false);
    点时在.current = 现在在;
    set存着(true);
    set话(null);
    const 这批 = 态.待存;
    const 存上 = new Set<string>();
    const 果 = await 依次保存(这批, async (k) => {
      const 改动 = 这项的改动(k, 值(k));
      if (!改动) return { ok: false, error: "这一项这里填不了" };
      if (改动.存 === "项目") {
        const 看到 = Object.fromEntries(Object.keys(改动.改动).filter((x) => !(x === "contactId" && p.主联系人看不到)).map((x) => [x, 看到底.current![x] ?? null]));
        const r = await 编辑项目(p.id, { ...改动.改动, 看到的: 看到 });
        if (r.ok) { 存上.add(k); Object.assign(看到底.current!, 改动.改动); }
        return r;
      }
      // 换了币种的那格金额这次没真的存上（存失败、认不出、留空都算）：底价先不存，免得记成旧币种（依次保存 把底价排在最后）
      if (改动.存 === "底价") {
        if (底价跟 && !存上.has(底价跟) && 底价币 !== 底价现在的币(p)) return { ok: false, error: `${必填叫法(底价跟)}没存上，底价先没存；改好金额再一起保存` };
        // 订单阶段（「财务管理」开着）带上看到的结算币种和底价（差底价才有这一格，底价就是空的），服务端核对
        return p.结算?.订单 ? 补填项目底价(p.id, 改动.数, 底价币, { 结算币种: p.结算.币种, 底价: null, 底价币种: null }) : 补填项目底价(p.id, 改动.数, 底价币);
      }
      if (改动.存 === "画像") return 改项目画像Action(p.id, 改动.改动);
      return 勾项目交付(p.id, 改动.项, true);
    });
    const 留 = { ...草稿 };
    for (const k of 果.已存) delete 留[k];
    留草稿(留);
    set草稿(留);
    set已存((x) => [...x, ...果.已存]);
    set失败(果.失败);
    // 自动推进写在框里那行（role=status），不弹顶部提示；关窗的话推进后的进程就在页面上
    const 推到话 = 果.自动推到.length ? `必填齐了，自动推进到 ${果.自动推到.join(" → ")}` : "";
    const 接着 = 存完怎么走(果, 想);
    const 到了 = 果.自动推到.at(-1);
    const 约 = p.企业版 && 清掉约话(果.原约) ? 果.原约 : 清约.current?.约;
    if (到了 && 约) 清约.current = { 到: 到了, 约 };
    if (框没了.current) 说清约(); // 存的途中框先关了
    const 失败几项 = Object.keys(果.失败).length;
    if (失败几项) set话([`${失败几项} 项没存上，看对应那一格的原因；其它的已存好，填的内容都在`, 推到话].filter(Boolean).join("；"));
    else if (接着 === "留窗") set话([推到话 || "已保存", "剩下的填好再完成节点"].join("，"));
    else if (推到话) set话(推到话);
    锁.current = false;
    set存着(false);
    if (接着 === "关窗" && !失败几项) {
      稿.存好了();
      on关();
      router.refresh();
      return;
    }
    if (框没了.current && 想 === "推") 报没推.current?.(点时在.current, 失败几项 ? `${失败几项} 项没存上，没推进；填的还在，点「完成节点」接着填` : undefined);
    else if (接着 === "推") 刷完要.current = true;
    // 登录失效时不刷新：一刷就跳去登录页，格里的字就丢了（T-1113）
    if (!Object.values(果.失败).some((x) => x === 失效带字话 || x === 失效话)) 开始刷新(() => router.refresh());
  };

  /** 下拉、文本、数字、日期…和项目卡 / 编辑项目框里同一套控件 */
  const 控件 = (k: 必填项, 法: Exclude<填法, { 控件: "窗外" }>) => {
    const 名 = 必填叫法(k);
    const v = 值(k);
    const 字 = typeof v === "string" ? v : "";
    switch (法.控件) {
      case "钱": {
        const 钱 = v as 钱格值;
        return (
          <Space.Compact style={满宽}>
            <Select aria-label={`${名}币种`} style={{ width: 140, flexShrink: 0 }} options={币种选项()} showSearch optionFilterProp="label" value={钱.币} onChange={(币: string) => 改(k, { ...钱, 币 })} />
            <AmountInput aria-label={名} style={满宽} min={0} currency={钱.币} value={钱.数} onChange={(数) => 改(k, { ...钱, 数 })} />
          </Space.Compact>
        );
      }
      case "底价":
        return <AmountInput aria-label={名} style={满宽} min={0} max={1e12} precision={2} currency={底价币} placeholder={`按 ${底价币} 填`} value={(v as 钱格值).数} onChange={(数) => 改(k, { 数, 币: 底价币 })} />;
      case "名称":
        return <Input aria-label={名} maxLength={项目名上限} value={字} onChange={(e) => 改(k, e.target.value)} />;
      case "需求描述":
        return <Input.TextArea aria-label={名} rows={2} maxLength={成交需求上限} placeholder="客户想买什么、要多少" value={字} onChange={(e) => 改(k, e.target.value)} />;
      case "痛点":
        return <Input.TextArea aria-label={名} rows={3} maxLength={痛点标注上限} placeholder="客户现在卡在哪、最着急解决什么" value={字} onChange={(e) => 改(k, e.target.value)} />;
      case "日期":
        return <DatePicker aria-label={名} style={满宽} placeholder="选一天" value={字 ? dayjs(字) : null} onChange={(d) => 改(k, d ? d.format("YYYY-MM-DD") : null)} />;
      case "级别":
        return <Select aria-label={名} style={满宽} allowClear placeholder="选级别" value={字 || undefined} options={企业客户级别.map((x) => ({ value: x, label: 企业级别说明[x] }))} onChange={(x?: string) => 改(k, x ?? null)} />;
      case "标签":
        return <Select aria-label={名} style={满宽} allowClear placeholder={未选占位} value={字 || undefined} options={[不填项, ...(p.项目标签?.选项 ?? []).map((x) => ({ value: x, label: x }))]} onChange={(x?: string) => 改(k, 去不填(x))} />;
      case "备货":
        if (p.备货物流?.备货只看) return <><span>{状态名(p.备货物流.备货选项, p.备货物流.备货状态) ?? 空值符}</span><StockWhere 话={p.备货物流.备货只看.话} /></>;
        return <><Select aria-label={名} style={满宽} value={字 || undefined} placeholder={未选占位} {...备货下拉(p.备货物流?.备货选项 ?? 种子下拉(备货状态们), p.备货物流?.备货只能补)} onChange={(x?: string) => 改(k, 去不填(x))} /><StockWhere 话={p.备货物流?.备货去哪} /></>;
      case "物流":
        return <Select aria-label={名} style={满宽} allowClear value={字 || undefined} placeholder={未选占位} options={[不填项, ...(p.备货物流?.物流状态.选项 ?? []).map((x) => ({ value: x, label: x }))]} onChange={(x?: string) => 改(k, 去不填(x))} />;
      case "单号":
        return <Input aria-label={名} maxLength={物流单号上限} placeholder="几个单号用逗号隔开" value={字} onChange={(e) => 改(k, e.target.value)} />;
      case "合同状态":
        return <Select aria-label={名} style={满宽} allowClear value={字 || undefined} placeholder={未选占位} options={[不填项, ...(p.项目新字段?.合同选项 ?? 种子下拉(合同状态们))]} onChange={(x?: string) => 改(k, 去不填(x))} />;
      case "联系人":
        return <Select aria-label={名} style={满宽} allowClear placeholder="选联系人" value={字 || undefined} options={联系人们.map((c) => ({ value: c.id, label: c.position ? `${空显(c.name)} · ${c.position}` : 空显(c.name) }))} onChange={(x?: string) => 改(k, x ?? null)} />;
      case "渠道":
        return <ChannelPicker aria-label={名} style={满宽} channels={p.渠道们 ?? []} value={字 || null} onChange={(x) => 改(k, x)} allowClear placeholder="选渠道" />;
      case "地址":
        return <AddressInput value={v as 地址草稿} onChange={(a) => 改(k, a)} />;
      case "画像单选": {
        const 项 = p.画像?.项们.find((x) => x.键 === 法.键);
        return <Select aria-label={名} style={满宽} allowClear showSearch optionFilterProp="label" placeholder={未选占位} value={字 || undefined} options={[不填项, ...(项?.选项 ?? []).map((x) => ({ value: x, label: x }))]} onChange={(x?: string) => 改(k, 去不填(x))} />;
      }
      case "画像多选": {
        const 项 = p.画像?.项们.find((x) => x.键 === "productNeeds");
        return <Select aria-label={名} style={满宽} mode="multiple" allowClear optionFilterProp="label" placeholder={未选占位} value={Array.isArray(v) ? v : []} options={[不填项, ...(项?.选项 ?? []).map((x) => ({ value: x, label: x }))]} onChange={(x: string[]) => 改(k, 去多选不填(x))} />;
      }
      case "勾":
        return <Checkbox checked={v === true} onChange={(e) => 改(k, e.target.checked)}>{名}</Checkbox>;
    }
  };

  // 几项都要去同一处（比如三项都靠记一条沟通）：按钮只摆在第一项上，后面的写「点上面的」（11-03 A6-5）
  const 首个去处 = new Map<窗外去处, string>();
  for (const k of 行们) {
    const 类 = 归类(k, 环);
    if (类.类 === "去" && 类.去 && !已存.includes(k) && !首个去处.has(类.去)) 首个去处.set(类.去, k);
  }
  const 窗外行 = (项: 必填项, 去: 窗外去处 | null, 原因: string) => {
    const 能去 = 去 === "沟通" ? p.能记沟通 : 去 === "附件" ? !!p.项目附件 : 去 === "回款" ? !!p.回款们 : 去 === "线索验证" ? !!p.线索验证 : 去 === "建议价" ? !!p.财务板块?.卡.建议成交价 : 去 === "客户" ? !!p.customer && (p.客户入口 ?? "详情") === "详情" : false;
    return (
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 8px", minWidth: 0 }}>
        <span style={{ ...灰字, flex: "1 1 200px", minWidth: 0 }}>{原因}</span>
        {去 === "客户" && 能去 && p.customer && <Link href={`/customers/${p.customer.id}${客户格[项] ? `#field-${客户格[项]}` : ""}`}>{去处按钮.客户}<LinkPending /></Link>}
        {去 && 去 !== "客户" && 能去 && (首个去处.get(去) === 项
          ? <Button size="small" disabled={占着} onClick={() => on去(去, 项)}>{去处按钮[去]}</Button>
          : <span style={灰字}>点上面的「{去处按钮[去]}」一起补</span>)}
        {去 === "建议价" && !环.没选需求 && <AskFinance projectId={p.id} />}
      </div>
    );
  };

  // 灰按钮要写为什么
  const 灰着话 = !缺.length || !能推进 || 态.能一键完成 ? null
    : 态.窗外们.length ? `${态.窗外们.map(必填叫法).join("、")} 这里填不了，处理完才能完成节点`
    : 态.没填好.length ? `还没填好：${态.没填好.map((k) => (k === "项目所在地" && 草稿是空的(k, 值(k)) ? `${必填叫法(k)}（选到省就行，国外的换国家）` : 必填叫法(k))).join("、")}`
    : null;

  return (
    <div className="proj-modal-sec">
      {稿.提示}
      <div><span className="proj-where-label">现在在</span> {现在在}</div>
      {缺.length || p.财务等待 ? (
        <div className="proj-miss"><div className="proj-miss-t">{!p.财务等待 ? "还差这些必填，补齐了才能完成这个节点" : 缺.length ? `还差这些必填，补齐了才能完成这个节点；另外${财务等待话(p.财务等待)}` : 财务等待话(p.财务等待)}</div></div>
      ) : (
        <div className="proj-miss is-ok"><div className="proj-miss-t">{p.必填 ? "这个节点的必填都齐了，可以推进" : "这个节点没有配必填，可以推进"}</div></div>
      )}
      {行们.length > 0 && (
        <ul
          className="proj-miss-list"
          tabIndex={0}
          aria-label="还差的必填"
          style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: "min(40vh, 420px)", overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}
        >
          {行们.map((k) => {
            const 类 = 归类(k, 环);
            const 存上了 = 已存.includes(k);
            const 项 = k as 必填项;
            const 问题 = 类.类 === "填" && !存上了 && !(是备货格(项) && p.备货物流?.备货只看) && !草稿是空的(项, 值(项)) ? 草稿问题(项, 值(项), 环) : null;
            const 现值话 = 类.类 === "填" && !存上了 ? 现值不算的话(项, p) : null;
            return (
              <li key={k} data-required={k} tabIndex={-1} style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                  {必填叫法(k)}
                  {存上了 && <Tag color="success" style={{ marginInlineStart: 8 }}>已存上</Tag>}
                </div>
                {!存上了 && (类.类 === "填" ? 控件(项, 类.法) : 窗外行(项, 类.去, 类.原因))}
                {带出单号 && k === "物流单号" && !存上了 && <div style={灰字} data-brought-out="">物流状态选了「运输中」，物流单号要一起填上才存得了</div>}
                {k === "主联系人" && !存上了 && p.必填?.缺联系方式 && 值(项) === p.必填.缺联系方式.id && (
                  <div style={灰字} data-contact-hint="">
                    {缺联系方式前半}，
                    {p.必填.缺联系方式.name?.trim() ? (
                      <>请给{" "}<span className="proj-fill-contact-name">{p.必填.缺联系方式.name}</span>{" "}补一条</>
                    ) : 缺联系方式后半}
                    {p.customer && (p.客户入口 ?? "详情") === "详情" && <>{"，"}<Link href={`/customers/${p.customer.id}`} data-contact-fix="">去客户页补联系方式<LinkPending /></Link></>}
                  </div>
                )}
                {现值话 && <div style={灰字}>{现值话}</div>}
                {问题 && <div style={灰字}>{问题}</div>}
                {项 === "底价" && 类.类 === "填" && !存上了 && (底价填时的币(值(项), 环.底价币)
                  ? <div><Button size="small" disabled={占着} onClick={() => 改(项, { 数: (值(项) as 钱格值).数, 币: 底价币 })}>{`按 ${底价币} 确认`}</Button></div>
                  : <div style={灰字}>{`按 ${底价币} 记`}</div>)}
                {失败[k] && <div className="proj-inline-err" role="alert">{失败[k]}<去价卡 话={失败[k]} projectId={p.id} /><失效复制钮 话={失败[k]!} /></div>}
              </li>
            );
          })}
        </ul>
      )}
      {态.窗外们.some((k) => { const 类 = 归类(k, 环); return 类.类 === "去" && !!类.去; }) && (
        <div style={灰字}>填过的内容会留着，{on没推 ? "10 分钟内补上，这个框会自己再打开；过后再点「完成节点」" : "处理完回来再点「完成节点」"}；要离开这一页先保存</div>
      )}
      {完成不了 && <div style={{ color: "var(--text-muted)" }}>{完成不了}</div>}
      {完成到字 && <div><span className="proj-where-label">完成后</span> {完成到字}</div>}
      {话 && <div role="status" style={{ overflowWrap: "anywhere" }}>{话}</div>}
      {/* 按钮这一排贴在框底（11-03 A6-5）：缺得多、窗口矮时不用先滚到底才看得到 */}
      <div className="proj-fill-foot">
      {拦过 && <div role="status" data-unsaved="" className="pd-fill-unsaved">还没存，点{!能推进 ? "先保存已填的" : 态.能一键完成 ? 主钮字 : 态.待存.length ? "先保存已填的" : `${主钮字}（先把这一项填对）`}</div>}
      <Space wrap>
        <Button onClick={on关}>取消</Button>
        {!!缺.length && !态.能一键完成 && 态.待存.length > 0 && (
          <Button disabled={占着} onClick={() => 走("只存")}>先保存已填的</Button>
        )}
        {/* 财务项没齐：上面黄条已说还差什么、在等谁，不给点了必被拒的钮（T-0770）；和黄条、交付卡、绿条同认 p.财务等待 */}
        {!!缺.length && 有格子 && 能推进 && (
          <Button type="primary" disabled={占着 || !态.能一键完成} loading={存着} onClick={() => 走("推")}>{主钮字}</Button>
        )}
        {!缺.length && !p.财务等待 && 能推进 && <Button type="primary" disabled={占着} onClick={() => on完成(已存.length > 0)}>确认推进</Button>}
      </Space>
      {灰着话 && <div style={{ ...灰字, marginTop: 4 }}>{灰着话}</div>}
      </div>
    </div>
  );
}
