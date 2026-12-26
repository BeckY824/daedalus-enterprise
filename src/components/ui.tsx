"use client";

import { Tag, Avatar, Space } from "antd";
import { 主题颜色 } from "@/lib/chart-theme";
import { useHoverPrefetch } from "@/lib/prefetch-full";
import { palette } from "@/lib/palette";
import LineScopeBadge from "@/components/LineScopeBadge";
import { InfoTip } from "@/components/SchemeC";
import {
  ArrowLeftOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  PhoneOutlined,
  TeamOutlined,
  ShopOutlined,
  MailOutlined,
  MessageOutlined,
  WhatsAppOutlined,
  WechatOutlined,
  CarryOutOutlined,
  BellOutlined,
  EllipsisOutlined,
} from "@ant-design/icons";
import Link from "next/link";
import { LinkPending } from "./NavProgress";
import type { ComponentProps } from "react";
import { avatarColor, companyInitial, initial, AVATAR_TEXT } from "@/lib/utils";
import { FOLLOW_STATUS_COLOR, DECISION_STATUS_COLOR, OPP_STAGE_COLOR, FOLLOW_TYPE_MAP } from "@/lib/constants";
import { 跟进方式名 } from "@/lib/follow-method";
import { useBusiness } from "@/lib/business-client";
import { statusLabel, stageLabel } from "@/lib/business-config";

/**
 * 页头：标题 + 一句副标题，**右侧放这一页的主动作**。
 *
 * 六张列表页、管道、计划、记录页的「新建 X / 记录跟进」全在这儿，位置一模一样——
 * 原来它们散在筛选栏里、表格上方，人每换一页都要重新找一遍。
 *
 * `extra` 外面那层 `.page-head-a` 不只是布局：⌘N「当前页新建」按它找主按钮
 * （见 CommandBar）。页头上有主按钮的页面，⌘N 就有意义；没有的页面它什么也不做。
 *
 * 早先的大图标色块和「权限清晰，数据安全可控」这类标语已去掉——那是给客户看的宣传语，
 * 不是给每天用的人看的界面。tag / tagNote / icon 参数保留只为不改所有调用处，不再渲染。
 */
export function PageHead({
  title,
  subtitle,
  extra,
  titleAside,
  条线范围 = false,
  副题明写 = false,
  返回,
}: {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  tag?: string;
  tagNote?: string;
  extra?: React.ReactNode;
  /** 紧跟在标题右边的一小块（客户页的「客户 / 公海」页签）。不给就和原来一样只有标题 */
  titleAside?: React.ReactNode;
  /** 摆条线总管理的只读徽章「当前范围：某业务线」（客户、项目、公海、复盘四页给；不是条线总管理的人什么也不出） */
  条线范围?: boolean;
  /** 副标题照旧单独一行：那行是实际信息（项目的人和创建时间、月份和人数、身份）而不是页面说明。默认收进标题旁的 ⓘ（12-25 页头一行） */
  副题明写?: boolean;
  /** 标题上面的「← 返回××」：详情页传 <BackToList />（回来处），别的页传 { href: 上一级, 名 } */
  返回?: React.ReactNode | { href: string; 名: string };
}) {
  const 问 = !副题明写 && subtitle ? <InfoTip text={subtitle} /> : null;
  return (
    <div className="page-head">
      <div className="page-head-main">
        {返回 ? (
          <div className="page-head-back">
            {typeof 返回 === "object" && "href" in 返回 ? (
              <Link href={返回.href} className="back-to-list" data-testid="back-to-list">
                <ArrowLeftOutlined aria-hidden />
                <span className="back-to-list-t">返回{返回.名}</span>
                <LinkPending />
              </Link>
            ) : 返回}
          </div>
        ) : null}
        {titleAside || 问 ? (
          <div className="page-head-t">
            <h1>{title}</h1>
            {问}
            {titleAside}
          </div>
        ) : (
          <h1>{title}</h1>
        )}
        {条线范围 && <LineScopeBadge />}
        {副题明写 && subtitle && <p>{subtitle}</p>}
      </div>
      {extra && <div className="page-head-a">{extra}</div>}
    </div>
  );
}

/**
 * 指标卡。
 *
 * `href` 给了就整张卡可点——设计稿 08/DATA·NOW 的页面规则「关键指标可跳到明细」：
 * 去处必须是一个**能把这个数重新数一遍**的页面，不是一个大概相关的列表。
 * 落不了地的数只能让人干着急，所以点不进去的卡就不要装成能点的。
 */
export function StatCard({
  icon,
  color,
  label,
  value,
  delta,
  deltaLabel = "较上月",
  note,
  href,
  noteHref,
}: {
  icon: React.ReactNode;
  color: string;
  label: string;
  value: string | number;
  /** 与上月相比的百分比。**没有可比口径时不要传** —— 宁可不显示也不编一个 */
  delta?: number;
  deltaLabel?: string;
  /** 没有涨跌可显示时，用一句话说明这个数怎么算的，比留白强 */
  note?: string;
  /** 点这张卡去哪把这个数重新数一遍 */
  href?: string;
  /** 小字说的是另一个数、另有去处（审核 11-18 统计 P2-2：异常卡上「公海里还有 N 个」去公海页）：小字单独成一个链接，不套进整张卡的链接里 */
  noteHref?: string;
}) {
  const up = (delta ?? 0) >= 0;
  const 头 = (
    <>
      <div className="stat-label">
        <span>{label}</span>
        <span className="stat-icon" style={{ color }}>
          {icon}
        </span>
      </div>
      <div className="stat-value">{value}</div>
    </>
  );
  const 卡 = (
    <div className={`card-soft stat-card${href ? " stat-card-go" : ""}`}>
      {头}
      {delta !== undefined ? (
        <div className="stat-delta">
          {deltaLabel}{" "}
          {delta === 0 ? (
            "持平"
          ) : (
            <span style={{ color: up ? "var(--success)" : "var(--danger)", fontWeight: 600 }}>
              {up ? <ArrowUpOutlined /> : <ArrowDownOutlined />} {Math.abs(delta)}%
            </span>
          )}
        </div>
      ) : note ? (
        <div className="stat-delta">{note}</div>
      ) : null}
    </div>
  );
  if (note && noteHref && delta === undefined) {
    // 两个去处：卡身（标签 + 数）一个链接、小字一个链接，不嵌套 <a>
    return (
      <div className={`card-soft stat-card${href ? " stat-card-go" : ""}`}>
        {href ? (
          <Link href={href} aria-label={`${label}：${value}，查看明细`} className="stat-card-main">
            {头}
            <LinkPending />
          </Link>
        ) : (
          头
        )}
        <Link href={noteHref} className="stat-delta stat-note-link">{note}<LinkPending /></Link>
      </div>
    );
  }
  return href ? (
    <Link href={href} aria-label={`${label}：${value}，查看明细`}>
      {卡}
      <LinkPending />
    </Link>
  ) : (
    卡
  );
}

/** 客户名称前的方块徽标 */
export function CompanyLogo({ name, size = 28 }: { name: string; size?: number }) {
  return (
    // 首字只是装饰，名字就挨在旁边：读屏不该先念一遍首字再念全名
    <span
      className="company-logo"
      aria-hidden
      style={{ background: avatarColor(name), color: AVATAR_TEXT, width: size, height: size, fontSize: size * 0.43 }}
    >
      {companyInitial(name)}
    </span>
  );
}

/** 人员头像 + 姓名 */
export function UserCell({ name, size = 28 }: { name: string; size?: number }) {
  return (
    // 名字那一项要能缩：只给 span 省略号不够，外面那层 .ant-space-item 照样被长名字撑开（10-20 Windows 最窄窗口量出来伸出 18px），见 globals.css .user-cell
    <Space size={8} className="user-cell" style={{ maxWidth: "100%" }}>
      <Avatar aria-hidden size={size} style={{ background: avatarColor(name), color: AVATAR_TEXT, fontSize: size * 0.45, flex: "none" }}>
        {initial(name)}
      </Avatar>
      {/* 名字长了要省略号收尾，不能溢出到相邻元素上（业绩排行里就压在进度条上过） */}
      <span
        title={name}
        style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}
      >
        {name}
      </span>
    </Space>
  );
}

export function FollowStatusTag({ status }: { status: string }) {
  const b = useBusiness();
  return (
    <Tag color={FOLLOW_STATUS_COLOR[status] ?? "default"} style={{ margin: 0, fontSize: 13 }}>
      {statusLabel(b, status)}
    </Tag>
  );
}

export function DecisionStatusTag({ status }: { status: string }) {
  const b = useBusiness();
  return (
    <Tag color={DECISION_STATUS_COLOR[status] ?? "default"} style={{ margin: 0, fontSize: 13 }}>
      {statusLabel(b, status)}
    </Tag>
  );
}

export function StageTag({ stage }: { stage: string }) {
  const b = useBusiness();
  // DOM使用CSS变量和color-mix，切主题时不依赖组件重渲染。
  const c = 主题颜色(OPP_STAGE_COLOR[stage] ?? palette.textMuted);
  return (
    <Tag style={{ margin: 0, fontSize: 13, color: c, background: `color-mix(in srgb, ${c} 9.4%, transparent)`, borderColor: `color-mix(in srgb, ${c} 20.8%, transparent)` }}>
      {stageLabel(b, stage)}
    </Tag>
  );
}

/**
 * 列表里每一行上的链接：不按视口预取（2026-10-20）。
 *
 * next/link 默认一进视口就预取目标页。客户名单、表格、时间线一屏几十上百行，
 * 每行都预取一遍详情页，渲染进程和本机服务端都白干活、白占内存，可人一次只点开一位。
 * 左栏导航、页里单个的「查看全部」之类仍用 Link，照旧预取。
 *
 * 悬停停住那一行（手机上手指按下去）才整页预取（10-27，lib/prefetch-full；触摸 PR-B 11-25）：人要点的就是这一行，点下去时页已经在本地，
 * 放到云上也不用再等一来回。
 */
export function RowLink({ onMouseEnter, onMouseLeave, onFocus, onBlur, onTouchStart, children, ...props }: ComponentProps<typeof Link>) {
  const 预取 = useHoverPrefetch();
  const 去 = typeof props.href === "string" ? props.href : null;
  return (
    <Link
      prefetch={false}
      {...props}
      onMouseEnter={(e) => {
        预取.进(去);
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        预取.出();
        onMouseLeave?.(e);
      }}
      onFocus={(e) => {
        预取.进(去);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        预取.出();
        onBlur?.(e);
      }}
      // 手机、平板没有悬停：手指按下去就取（PR-B 11-25，经 lib/prefetch-full 的闸，按下 90ms 没挪才取，滑动列表时按到的那一行不取）
      onTouchStart={(e) => {
        预取.触(去, e);
        onTouchStart?.(e);
      }}
    >
      {children}
      {/* 点了、新页还没到：顶上的条亮，这一行 :has(> .nav-pend) 立刻高亮（跳转优化 PR-A，NavProgress.tsx） */}
      <LinkPending />
    </Link>
  );
}

/**
 * 列表里「所属客户」那一格。给了 company（Customer.school，外贸叫公司、教培叫学校）就摆两行：
 * 上面人名可点，下面公司灰色小字、一行省略、悬停看全名（2026-10-19 用户定：不加新列，同一格两行）。
 * 没填公司不占第二行。logo={false} 给本来就不摆头像的列表（订单一览）用。
 * id 给 null：这位进不了客户详情（企业版只负责项目的人），名字不链过去，免得点了报「没有找到这条记录」；再给 点 = 名字是个按钮（项目详情开只读卡）。
 */
export function CustomerLink({ id, name, company, logo = true, 点 }: { id: string | null; name: string; company?: string | null; logo?: boolean; 点?: () => void }) {
  const 公司 = company?.trim();
  return (
    <span className="cust-link">
      {logo && <CompanyLogo name={name} />}
      <span className="cust-link-t">
        {id != null ? (
          <RowLink href={`/customers/${id}`} className="link-strong">
            {name}
          </RowLink>
        ) : 点 ? (
          <button type="button" className="link-plain link-strong" title={name} style={{ color: "var(--brand)" }} onClick={点}>
            {name}
          </button>
        ) : (
          <span title={name}>{name}</span>
        )}
        {公司 && (
          <span className="cust-link-co" title={公司}>
            {公司}
          </span>
        )}
      </span>
    </span>
  );
}

/**
 * 跟进类型的图标。记录页的时间线和跟进记录表共用这一份——
 * 两处各画一份的时候，同一个「上门拜访」在一边是商店图标、另一边是彩色标签。
 */
export const FOLLOW_TYPE_ICON: Record<string, React.ReactNode> = {
  PHONE: <PhoneOutlined />,
  MEETING: <TeamOutlined />,
  VISIT: <ShopOutlined />,
  EMAIL: <MailOutlined />,
  SMS: <MessageOutlined />,
  WHATSAPP: <WhatsAppOutlined />,
  WECHAT: <WechatOutlined />,
  TASK: <CarryOutOutlined />,
  REMIND: <BellOutlined />,
  OTHER: <EllipsisOutlined />,
};

/**
 * 跟进记录表里的「类型」列：**图标 + 文字**，不是一颗彩色药丸（设计稿 17/PAGE）。
 *
 * 这一页每行都有一个类型，八种类型八种颜色的话，整张表会变成一列跑马灯，
 * 而真正要读的「内容」那一列反而退到后面。颜色只留给图标，文字照常。
 */
/** method：企业版沟通方式（10-31），有就叫它（图标仍按类型）；没填的「其他」类显示「—」（跟进方式名，11-17） */
export function FollowTypeCell({ type, method }: { type: string; method?: string | null }) {
  const m = FOLLOW_TYPE_MAP[type] ?? FOLLOW_TYPE_MAP.OTHER;
  return (
    <span className="ftype">
      <span className="ftype-i" style={{ color: m.color }}>
        {FOLLOW_TYPE_ICON[type] ?? FOLLOW_TYPE_ICON.OTHER}
      </span>
      {跟进方式名({ type, method })}
    </span>
  );
}
