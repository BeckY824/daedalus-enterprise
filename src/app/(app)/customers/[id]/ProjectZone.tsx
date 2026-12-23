"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { 少动 } from "@/lib/reduced-motion";
import Link from "next/link";
import { 项目计数 } from "./project-count";
import { LinkPending } from "@/components/NavProgress";
import { useRouter, useSearchParams } from "next/navigation";
import { Card } from "antd";
import { SchemeChip } from "@/components/SchemeC";
import { FolderAddOutlined, LeftOutlined, RightOutlined } from "@ant-design/icons";
import { FoldSplit, ProjectFold, 模块钮色 } from "../../projects/[id]/ProjectFold";
import ProjectDetail, { type 项目详情Props } from "../../projects/[id]/ProjectDetail";
import { 客户页项目地址 } from "@/lib/project/customer-detail-href";
import { 放弃参数 } from "@/lib/enterprise/lead-giveup-core";
import { 异议页名, 异议页地址 } from "@/lib/project/profile-undo-hint";
import { 只看进度能售后话, 只看进度记不了话 } from "@/lib/project/follow-needs-project-text";
import type { 项目区槽 } from "./types";
import type { 能一键 } from "./project-actions";
import { 同事项目区, type 同事项目行 } from "./ColleagueProjectRows";
export type { 同事项目行 };
import type { 项目动作键 } from "../../projects/[id]/project-menu";

/** 项目区切换行上的一个项目：名字 + 当前节点（有结局写结局）+ 所在阶段 */
export type 项目页签 = {
  id: string; name: string; 节点: string;
  /** 三大阶段之一（线索 / 商机 / 订单）；胶囊名字后面写它（11-12 用户：「项目名后面就不要具体进程了，就跟三大阶段」） */
  阶段?: string;
  /** 有结局（异常状态、交付结清、丢单…）：胶囊后面照原页签的标法写结局（= 节点那句），不写阶段 */
  结局?: string | null;
  /** 冷项目（C11，三态开着才有）：没推进的天数，名字后一个小灰标「冷」 */
  冷天数?: number;
};

/** 客户页交给项目区的数据（page.tsx 读，project-zone.ts 读项目区） */
export type 项目区数据 = {
  customerId: string;
  /** 我能看的项目，各一个页签（最近有动静的在前） */
  页签们: 项目页签[];
  /** 看不到的同事项目个数：只显示带锁的个数，点不开（P-看-12 只给个数） */
  锁数: number;
  /** E-1016：只给客户负责人本人（别组、别线的也列）：他看不到的同事项目，一行一个；有了就不再摆「同事项目 N」的锁。没有 = 不给 */
  同事项目行?: 同事项目行[];
  /** 上面那份名单背后一共几个（名单只列前若干条，多的写「等共 N 个」） */
  同事项目共?: number;
  /** 我自己建、已分给销售的项目个数（只看进度，不当页签、不计入锁数）：空状态说「有 N 个项目已分给销售」；没有 = 不给 */
  只看进度数?: number;
  /** 上面那几个项目的去处：客户页「我分出去的」，搜到最近那个并高亮（同 projects/[id]/load.ts 市场转向地址） */
  只看进度去?: string;
  /** 按部门认的市场成员（没有市场角色）：客户页没有「我分出去的」切换，说明不点名它 */
  只看进度按部门?: boolean;
  /** 创建人只读（E-602 / F-058）：我创建、现由别人负责的客户名下的项目，只列项目名、负责人、阶段 / 节点，点不进详情；没有 = 不给 */
  创建人看的项目?: { id: string; 名: string; 负责人: string; 阶段: string; 节点: string }[];
  /**
   * T-0838：名下没有在推项目时，沟通记录卡头给不给「新建沟通」（打开现成记沟通框，里面能一键建培育项目）。服务端 能一键建培育 判：
   * 能 = 摆按钮；不能但说得清 = 不摆、写原因；没有这一项 = 有在推项目，照项目自己的按钮
   */
  新建沟通?: 能一键;
  /** T-0893：在推的只有我分出去、只能看进度的；沟通卡没有「新建沟通」时写「由项目负责人记」 */
  只看进度在推?: boolean;
  /** 当前页签的项目：项目详情的那一份数据；没有项目可选 = null（空状态） */
  当前: 项目详情Props | null;
  /** 当前项目顶上「已并入 → 留下的项目」那一行（第二批 2a，page.tsx 递 MergedIntoLine 进来）：递给 ProjectDetail 摆在告示格最上面 */
  已并入口?: ReactNode;
  /** 当前项目的「AI 复盘」/「战前速览」按钮（1213A，page.tsx 按 当前.AI卡入口 建好）：递给 ProjectDetail */
  AI卡钮?: ReactNode;
  /** 我写入的补画像、项目已转走 / 进公海：只读回执（项目名 + 现负责人 + 下一步），不出退回 / 撤销按钮 */
  转走回执?: { 项目名: string; 状态: string; 下一步: string; 异议id?: string; 待裁定?: boolean }[];
};

export function 转走回执条({ 们 }: { 们?: 项目区数据["转走回执"] }) {
  if (!们?.length) return null;
  return (
    <div className="cd-alert" data-testid="project-zone-moved-receipt">
      {们.map((r, i) => {
        // 可提直达那一行（?o=）；待裁定只到页（?o= 打不开已提的行）
        const 去 = 异议页地址({ 异议id: r.异议id, 待裁定: r.待裁定 });
        const 段 = 去 ? r.下一步.split(异议页名) : [r.下一步];
        return (
          <div key={i}><b title={r.项目名}>{r.项目名}</b>：{r.状态}。{段.length === 2
            ? <>{段[0]}<Link href={去!} className="cli-link" prefetch={false} data-testid="project-zone-moved-objection-link">{异议页名}<LinkPending /></Link>{段[1]}</>
            : r.下一步}</div>
        );
      })}
    </div>
  );
}

const 锁 = (
  <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden focusable="false">
    <rect x="2.2" y="5.3" width="7.6" height="5.2" rx="1.3" />
    <path d="M4 5.3V3.8a2 2 0 0 1 4 0v1.5" />
  </svg>
);

/** 胶囊名字后面那一小格：有结局写结局（原页签同一句），没有写所在阶段 */
const 标of = (t: 项目页签) => (t.结局 ? t.节点 : t.阶段 ?? t.节点);

function 锁格({ 数 }: { 数: number }) {
  if (数 <= 0) return null;
  return (
    <span className="cd-lock" title={`还有 ${数} 个同事负责的项目，你看不到内容`} aria-label={`同事项目 ${数} 个`}>
      {锁}
      <span className="cd-lock-t">同事项目 </span>{数}
    </span>
  );
}

function 胶囊身({ t }: { t: 项目页签 }) {
  const 标 = 标of(t);
  return (
    <>
      <b className="cd-pj-nm">{t.name}</b>
      <em className="cd-pj-st">{标}</em>
      {t.冷天数 != null && <span className="cd-cold" title={`${t.冷天数} 天没有推进`}>冷</span>}
    </>
  );
}

/** 落地高亮多久（PR8：新建弹窗建好落到客户页 ?project=<新项目>，新项目卡亮 2 秒） */
export const 落地亮毫秒 = 2000;
/**
 * 打开客户页时地址带 ?project=：那个项目的卡亮 2 秒（只认进页面时那一个；页内切页签不算落地、不亮）。
 * 只动叠上去那层光圈的透明度（globals.css .cd-pj-flash），减弱动态下也只是淡入淡出
 */
function useLandingFlash(): string | null {
  const 参数 = useSearchParams();
  const [亮, set亮] = useState<string | null>(() => 参数.get("project"));
  // 页内落地（客户页「新增项目」建好后换到 ?project=<新项目>&landed=1，原型 cr.submit「新项目卡亮 2 秒」）：
  // 组件不重挂，按 landed 那一下再亮一次；切页签的链接不带 landed，不亮
  const 新落 = 参数.get("landed") === "1" ? 参数.get("project") : null;
  const [上次落, set上次落] = useState(新落);
  if (新落 !== 上次落) {
    set上次落(新落);
    if (新落) set亮(新落);
  }
  useEffect(() => {
    if (!亮) return;
    const t = window.setTimeout(() => set亮(null), 落地亮毫秒);
    return () => window.clearTimeout(t);
  }, [亮]);
  return 亮;
}

/**
 * 进程卡卡头左边的项目切换（12-07 用户：「项目」二字和「客户资料」同样的模块标题；项目名放进可横滑的切换条，胶囊里写 项目名 + 阶段）。
 * 每个项目一颗圆角胶囊（样式同全站圆角分段：灰槽 + 白色滑块表示当前项目），名字一行、超长省略号，名字后面是小一档、次文字色的阶段（有结局写结局）；
 * 项目多时横向滚动，滚得动的那一头渐隐、出左右箭头；换页签时把当前那颗滚到中间。点哪颗切哪个项目（到 ?project= 的链接，同原页签）。
 * 同事项目照旧只给带锁的个数
 */
export function ProjectSwitch({ 数据, 当前id, 计数 }: { 数据: 项目区数据; 当前id: string | null; 计数?: number }) {
  const 亮id = useLandingFlash();
  const 亮 = (id: string | undefined) => (!!id && id === 亮id ? " cd-pj-flash" : "");
  const 排 = useRef<HTMLDivElement>(null);
  const 页签们 = 数据.页签们;
  const [能滚, set能滚] = useState({ 左: false, 右: false });
  const 量滚 = useCallback(() => {
    const el = 排.current;
    if (!el) return;
    const 左 = el.scrollLeft > 1, 右 = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    set能滚((o) => (o.左 === 左 && o.右 === 右 ? o : { 左, 右 }));
  }, []);
  useLayoutEffect(() => {
    const el = 排.current;
    if (!el) return;
    // 把当前那颗滚到中间；首屏排版（字体、样式表）落定之前量到的宽度会变，所以下一帧再对一次
    const 滚到当前 = () => {
      const 当 = el.querySelector<HTMLElement>("[aria-selected=true]");
      if (当) el.scrollLeft = 当.offsetLeft - (el.clientWidth - 当.offsetWidth) / 2;
      量滚();
    };
    滚到当前();
    const 帧 = requestAnimationFrame(滚到当前);
    const 看 = new ResizeObserver(量滚);
    看.observe(el);
    return () => { cancelAnimationFrame(帧); 看.disconnect(); };
  }, [当前id, 页签们.length, 量滚]);
  const 滚一下 = (向: 1 | -1) => 排.current?.scrollBy({ left: 向 * 排.current.clientWidth * 0.7, behavior: 少动() ? "auto" : "smooth" });
  const 地址 = (id: string) => 客户页项目地址(数据.customerId, id);
  return (
    <div className="cd-pj">
      <span className="cd-cap">项目{计数 != null && <span className="cd-cap-n" data-testid="cd-pj-count"> {计数}</span>}</span>
      {页签们.length > 0 && (
        <>
          {能滚.左 && <button type="button" className="cd-pj-scroll" aria-label="往左看项目" onClick={() => 滚一下(-1)}><LeftOutlined /></button>}
          <div data-few={页签们.length <= 2 ? "" : undefined} className={`cd-pj-pills${能滚.左 ? " fade-l" : ""}${能滚.右 ? " fade-r" : ""}`} ref={排} role="tablist" aria-label="这位客户的项目" onScroll={量滚}>
            {页签们.map((t) => {
              const on = t.id === 当前id;
              return (
                <Link
                  key={t.id}
                  role="tab"
                  aria-selected={on}
                  className={`cd-pj-pill${on ? " on" : ""}${亮(t.id)}`}
                  data-flash={亮(t.id) ? "" : undefined}
                  data-long={t.name.length >= 18 ? "" : undefined}
                  href={地址(t.id)}
                  scroll={false}
                  replace
                  title={`${t.name} · ${标of(t)}${t.冷天数 != null ? ` · ${t.冷天数} 天没有推进` : ""}`}
                >
                  <胶囊身 t={t} />
                  <LinkPending />
                </Link>
              );
            })}
          </div>
          {能滚.右 && <button type="button" className="cd-pj-scroll" aria-label="往右看项目" onClick={() => 滚一下(1)}><RightOutlined /></button>}
        </>
      )}
      <锁格 数={数据.同事项目行?.length ? 0 : 数据.锁数} />
    </div>
  );
}

/** 没项目可选时的标题：只看进度的（已分给销售）和锁着的（同事在推、看不到）各说各的，两样都有时一句话说完 */
function 空标题(数据: 项目区数据): string {
  const 只看 = 数据.只看进度数 ?? 0;
  if (只看 > 0) return 数据.锁数 > 0 ? `有 ${只看} 个项目已分给销售，另有 ${数据.锁数} 个你看不到` : `有 ${只看} 个项目已分给销售`;
  // 创建人看得到项目的负责人和阶段，不说「没有你能看的项目」「还没有项目」（E-602）
  if (数据.创建人看的项目?.length) return `这位客户有 ${数据.创建人看的项目.length} 个项目`;
  return 数据.锁数 > 0 ? "没有你能看的项目" : "这位客户还没有项目";
}

/** 项目区：有项目画项目详情（嵌入版），没有就是空状态 + 「＋ 新建项目」 */
export default function ProjectZone({ 数据, 槽, 挂动作, 报忙 }: { 数据: 项目区数据; 槽: 项目区槽; 挂动作?: (做: ((key: 项目动作键) => void) | null) => void; 报忙?: (忙: boolean) => void }) {
  const 客户页 = `/customers/${encodeURIComponent(数据.customerId)}`;
  const router = useRouter();
  const 参数 = useSearchParams();
  const 参数字 = 参数.toString();
  const 显示的 = 数据.当前?.p.id ?? null;
  // 地址上带的项目读不出来（看不了、不是这位客户的、删了）时服务端换成了默认那个：把地址改成实际显示的，
  // 不留「地址写 A、页签和内容是 B」（审查 #5）。只改 project 这一项，别的查询参数（?focus= 等）和锚点照留
  useEffect(() => {
    const 现在 = new URLSearchParams(参数字);
    const 要 = 现在.get("project");
    if (!要 || 要 === 显示的) return;
    if (显示的) 现在.set("project", 显示的);
    else 现在.delete("project");
    // 放弃参数只给打开那一下用（GiveUpBanner 落地时已读、已从地址去掉）；这里拿的是旧参数串，不去掉会写回地址栏
    现在.delete(放弃参数);
    const 查 = 现在.toString();
    router.replace(`${客户页}${查 ? `?${查}` : ""}${window.location.hash}`, { scroll: false });
  }, [参数字, 显示的, 客户页, router]);
  const 新建沟通 = 数据.新建沟通?.能 ? 槽.新建沟通 ?? null : null;
  // 不能的写原因；多是叫人用「新建项目」，没有那颗的（整页只读等）不写。客户在公海的换成先领取那句（T-0846）
  // 只看进度的人（分出去的还在推）没有那颗也写一句：由项目负责人记（T-0893）
  const 为什么 = 新建沟通 ? null : (数据.新建沟通?.能 === false && 槽.开建项目 ? 数据.新建沟通.原因 : null) ?? (!数据.只看进度在推 ? null : 槽.记售后回访 || 数据.当前?.p.能记售后回访 ? 只看进度能售后话 : 只看进度记不了话);
  const 沟通原因 = 为什么 ? <div className="rec-empty" role="note" data-testid="cust-comm-why">{槽.公海沟通话 ?? 为什么}</div> : null;
  if (!数据.当前) {
    const 售后钮 = 槽.记售后回访 ? { 字: "记售后回访", onClick: 槽.记售后回访, testid: "cust-after-sale-visit" } : null;
    // 纯空：没锁着的、没只看进度的、没创建人可看的、没售后回访可记的——只有这种才用「还没有项目」那套新文案（E-602 / r84 两条分支文案不动）
    const 纯空 = 数据.锁数 <= 0 && !(数据.只看进度数 ?? 0) && !数据.创建人看的项目?.length && !槽.记售后回访;
    return (
      <section className="rec-zone" aria-label="项目">
        {/* 没有项目也有提醒：仍在项目区（中栏）顶上 */}
        {槽.提醒 && <div className="cd-alert">{槽.提醒}</div>}
        {/* 空态卡（12-08 J）：「项目 N」收进纯白卡顶栏，下面是居中的图标 + 标题 + 副文案 + 主按钮；N 照现有可见项目数 */}
        <div className="cd-empty-card" data-testid="project-zone-empty-card">
        <div className="cd-zh cd-empty-hd"><ProjectSwitch 数据={数据} 当前id={null} 计数={项目计数(数据)} /></div>
        <同事项目区 们={数据.同事项目行} 共={数据.同事项目共} />
        <div className={`cd-empty${数据.创建人看的项目?.length ? " cd-empty-compact" : ""}`} data-testid="project-zone-empty">
          {/* 名下有我能记售后回访的交付结清项目（我看不到它，所以没有页签）：不说「还没有项目」，指到下面的「记售后回访」（3703 实操 r84）；
              同事还有锁着的项目时不说「没有在推的项目」（同事可能正在推），说我这边看不到 */}
          {!数据.创建人看的项目?.length && <span className="cd-empty-ic" aria-hidden="true"><FolderAddOutlined /></span>}
          <div className="cd-empty-t" hidden={!!数据.创建人看的项目?.length}>{槽.记售后回访 ? (数据.锁数 > 0 ? "没有你能看的在推项目" : "没有在推的项目") : 空标题(数据)}</div>
          {/* 市场成员自己建、已分给销售的项目：只看进度、不当页签（3703 12-01）。说清在哪看，点过去搜到它、高亮那一行 */}
          {数据.只看进度数 ? (
            <div className="cd-empty-d" data-testid="project-zone-readonly-hint">
              {槽.记售后回访 ? `有 ${数据.只看进度数} 个项目已分给销售，` : ""}
              {数据.只看进度去 ? <Link href={数据.只看进度去}>进度在这里看<LinkPending /></Link> : "进度在这里看"}
            </div>
          ) : null}
          {数据.创建人看的项目?.length ? (
            <div className="sc-compact-list cd-creator-pj" data-testid="project-zone-creator-list">
              {数据.创建人看的项目.map((p) => (
                <div key={p.id} className="sc-compact-row">
                  <span className="cd-creator-pj-n">{p.名}</span>
                  <span className="cd-creator-pj-o">{p.负责人}</span>
                  <SchemeChip kind="info">{p.阶段}</SchemeChip>
                  <span className="cd-creator-pj-s">{p.节点}</span>
                  <span className="sc-ro">仅查看</span>
                </div>
              ))}
            </div>
          ) : null}
          <div className="cd-empty-d">
            {槽.记售后回访 ? `有交付结清的项目，可以在下面「沟通记录」点「记售后回访」。${槽.开建项目 ? "有新需求点「＋ 新建项目」。" : ""}`
              : 纯空 ? (槽.开建项目 ? "阶段推进、沟通记录和跟进待办都会沉淀在项目里，现在就为这位客户开启第一个项目。" : "这位客户还没有项目。")
              : 槽.开建项目 ? "阶段、沟通、待办都记在项目里。点「＋ 新建项目」给这位客户开一个。" : 槽.全只读 ? "这位客户你只能看。" : "项目由负责人新建。"}
          </div>
          <转走回执条 们={数据.转走回执} />
          {槽.开建项目 && (
            <button type="button" className="cd-add cd-add-big" onClick={槽.开建项目}>
              ＋ 新建项目
            </button>
          )}
        </div>
        </div>
        {/* 没有项目也有这位客户的事：老的沟通记录（不挂项目的）、待办照样摆，只看 */}
        <div className="cd-mid cd-empty-more">
          <ProjectFold id="project-follow" 名="沟通记录" 连体>
            <Card className="cd-comm" title={`沟通记录（${槽.全部沟通数}）`} extra={<FoldSplit 色={模块钮色.沟通} 主={新建沟通 ? { 字: "新建沟通", onClick: 新建沟通, testid: "cust-comm-new", 主快捷: true } : 售后钮} 更多={新建沟通 && 售后钮 ? [售后钮] : undefined} />}>{沟通原因}{槽.全部沟通}</Card>
          </ProjectFold>
          {槽.待办}
        </div>
      </section>
    );
  }
  const 当前 = 数据.当前;
  // 我能记售后回访、却没有页签的交付结清项目（看不到它，只是客户负责人）：页签上自带「记售后回访」时另给一颗只记它们的（E-283 审查）
  const 页签外售后 = (槽.售后项目ids ?? []).filter((id) => !数据.页签们.some((t) => t.id === id));
  return (
    <ProjectDetail
      key={当前.p.id}
      {...当前}
      已并入口={数据.已并入口}
      AI卡钮={数据.AI卡钮}
      嵌入={{
        页签行: <ProjectSwitch 数据={数据} 当前id={当前.p.id} />,
        转走回执: <转走回执条 们={数据.转走回执} />,
        同事项目: <同事项目区 们={数据.同事项目行} 共={数据.同事项目共} />,
        提醒: 槽.提醒,
        挂动作,
        报忙,
        全部沟通: 槽.全部沟通,
        全部沟通数: 槽.全部沟通数,
        待办: 槽.待办,
        客户页,
        进程变更卡: 槽.进程变更卡,
        无全部沟通: 槽.无全部沟通,
        走后去: 槽.走后去,
        新建沟通,
        沟通原因,
        记售后回访: 槽.记售后回访,
        页签外售后回访: 槽.记这几个售后回访 && 页签外售后.length ? () => 槽.记这几个售后回访!(页签外售后) : null,
      }}
    />
  );
}
