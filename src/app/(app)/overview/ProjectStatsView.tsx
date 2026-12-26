"use client";

import { 瀑布最小柱, 千分 } from "./data-fmt";
import UnsignedDateNote from "@/components/UnsignedDateNote";
import { 待核旁注 } from "@/lib/project/amount-pending-words";
import { useMemo, type ReactNode } from "react";
import { Button, Card, Row, Col, Table, Tooltip, Typography } from "antd";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import type { EChartsCoreOption } from "echarts/core";
import Chart from "@/components/Chart";
import EmptyState, { 表格空态 } from "@/components/EmptyState";
import FlipRows from "@/components/FlipRows";
import { palette, categorical } from "@/lib/palette";
import { 金额, 金额缩写 } from "@/lib/currency";
import { useListKeep } from "@/lib/list-keep";
import { 滚法 } from "@/lib/reduced-motion";
import type { 项目现在, 项目一段, 人行现在, 人行一段 } from "./project-stats";
import type { 按人异常 } from "@/lib/project/review-extras";
import { 异常数格, 异常去处 } from "./OwnerAnomalyCell";
import ProjectFunnel from "./ProjectFunnel";
import LeadWaterfall, { 后售悬停字 } from "./LeadWaterfall";
import { 复盘概况排, 复盘提醒排, 客户分布排, KPI排, type 复盘概况数 } from "./ReviewSummary";
import type { 客户分布 } from "@/lib/project/review-extras";
import { 字典of, 结局叫法, 后售培育名, type 出口叫法改动 } from "@/lib/project/stage-dict";
import { 带批次 } from "@/lib/project/import-batch";
import { 带统计起算, 带汇总标 } from "@/lib/enterprise/stats-start-pure";
import { 已排除历史导入字 } from "@/lib/project/system-created";

/** 按人金额下面那行「含待核 N 单」；没有不出 */
const 待核行 = (n?: number) => (n ? <div className="muted" data-testid="owner-amount-pending">{待核旁注(n)}</div> : null);

/**
 * 企业版只用项目时「数据」页的正文（10-26 用户：「「数据」页改成按项目统计」）。
 * 现在 = 此刻各阶段、各节点手上有多少；本月 / 本年 = 这一段新建、转商机、转订单、交付了多少。
 * 页头和三视图切换还是 DataShell 那一套。
 */

const 阶段色: Record<string, string> = { 线索: categorical.cyan, 商机: palette.brand, 订单: categorical.green };

const tooltip = {
  backgroundColor: palette.panel,
  borderColor: palette.lineSoft,
  textStyle: { color: palette.inkSoft, fontSize: 12 },
  extraCssText: "box-shadow:var(--shadow-pop);border-radius:10px;",
};
const 轴字 = { color: palette.textMuted, fontSize: 12 };

/**
 * 口径胶囊（UI-1208f D4）：「已排除历史导入 N 个项目」和「含 M 单外币未换汇」合成一颗浅灰胶囊，整句放 Tooltip（悬停 / 聚焦都出）。
 * 两样都没有就不出。外币金额只算本位币（不换汇）；已排除那一句同 system-created.ts（丢单 / 流失所在的视图共用）
 */
function 口径胶囊({ 外币, 本位币, 说, 已排除 }: { 外币: number; 本位币: string; 说: string; 已排除?: number }) {
  const 排 = 已排除历史导入字(已排除);
  const 币 = 外币 > 0 ? `含 ${外币} 单外币未换汇` : null;
  if (!排 && !币) return null;
  const 短 = [排?.replace(/ 个项目$/, " 个"), 币].filter(Boolean).join(" · ");
  const 长 = [排, 外币 > 0 ? `有 ${外币} 个${说}带 ${本位币} 以外的外币，外币部分没算进来（不换汇）` : null].filter(Boolean).join("；");
  return (
    <Tooltip title={长} placement="bottomLeft" mouseEnterDelay={0.2}>
      <p className="rb-note-pill" tabIndex={0} data-testid="excluded-history-note">
        <span aria-hidden="true">ⓘ</span> {短}
      </p>
    </Tooltip>
  );
}

/** 隐藏潜客培育开着（M-节点-12 ⑤）：潜客培育（含后售培育）不单列，已并进线索验证；页脚注明，历史数不重算 */
function 已含培育提示({ 有 }: { 有?: boolean }) {
  return 有 ? <p className="muted" data-testid="nurture-merged-note">线索验证已含原潜客培育（含后售培育），不单列；历史数不重算。</p> : null;
}

/** 名字列：点了去项目列表按这个人筛（线索阶段的去新线索）。
 *  一行：同名的「王芳（邮箱）」邮箱小字跟在后面，放不下省略号、悬停看全（11-04 用户：「一行显示不下的用...」，推翻原先拆两行） */
const 名字列 = (去: (id: string) => string) => ({
  title: "负责人",
  dataIndex: "name",
  ellipsis: true,
  render: (v: string, r: { id: string }) => {
    const m = /^(.*)（(.+@.+)）$/.exec(v);
    return (
      <Link href={去(r.id)} className="link-strong stat-who" title={v}>
        {m ? m[1] : v}
        {m && <span className="stat-who-sub">{m[2]}</span>}
        <LinkPending />
      </Link>
    );
  },
});

/** 按负责人表的两列异常数（UI-03 2-一-3c）：逾期任务 / 超时未跟，数字点进该负责人的异常清单；没传（老调用）不加列 */
function 异常列们<T extends { id: string }>(异常?: 按人异常) {
  if (!异常) return [];
  return [
    { title: "逾期任务", key: "逾期任务", width: 104, align: "right" as const,
      sorter: (a: T, b: T) => (异常.逾期[a.id] ?? 0) - (异常.逾期[b.id] ?? 0),
      render: (_: unknown, r: T) => <异常数格 数={异常.逾期[r.id] ?? 0} 去={异常去处.逾期(r.id)} /> },
    // 超时回收没开：整列「—」
    { title: "超时未跟", key: "超时未跟", width: 104, align: "right" as const,
      sorter: (a: T, b: T) => (异常.超时?.[a.id] ?? 0) - (异常.超时?.[b.id] ?? 0),
      render: (_: unknown, r: T) => <异常数格 数={异常.超时 ? (异常.超时[r.id] ?? 0) : null} 去={异常去处.超时未跟(r.id)} /> },
  ];
}

/** 按负责人表（R-新12）：默认摆 10 行，多了「展开全部 N 人」；排序照旧在全部人上排（多的行按序号藏，不是先截再排） */
const 默认人数 = 10;
function useOwnerFold(总: number) {
  const [全开, set全开] = useListKeep("list-keep:overview:stats-all", false);
  const 收 = 总 > 默认人数 && !全开;
  return {
    行类: (_: unknown, i: number) => (收 && i >= 默认人数 ? "stat-row-more" : ""),
    钮: 总 > 默认人数 ? (
      <Button
        type="link"
        size="small"
        className="stat-more"
        aria-expanded={全开}
        onClick={(e) => {
          const 收起 = 全开;
          set全开(!全开);
          if (!收起) return;
          // 收起后多的行藏掉，按钮跟着往上跑（390 / 1366 实操跑出视口约 560）：这张卡的顶在视口上方就滚回来
          const 卡 = e.currentTarget.closest(".ant-card");
          requestAnimationFrame(() => {
            if (卡 && 卡.getBoundingClientRect().top < 0) 卡.scrollIntoView({ block: "start", behavior: 滚法() });
          });
        }}
      >
        {全开 ? "收起" : `展开全部 ${总} 人`}
      </Button>
    ) : null,
    题: (名: string) => <span className="section-title">{名}<span className="card-count">（{总}）</span></span>,
  };
}

/** 漏斗（矮）和线索瀑布并排一行（P15）；1280 以下（xl 以下）上下摆，各占一整行 */
function 漏斗与瀑布({ 数, 漏斗说明, 瀑布说明, 空, 脚 }: { 数: { 漏斗: 项目现在["漏斗"]; 线索节点: 项目现在["线索节点"]; 线索转商机: number }; 漏斗说明: string; 瀑布说明: string; 空: { title: string; hint: string }; 脚?: ReactNode }) {
  return (
    <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
      <Col xs={24} xl={12}>
        <ProjectFunnel 矮 漏斗={数.漏斗} 说明={漏斗说明} 空={空} 脚={脚} />
      </Col>
      <Col xs={24} xl={12}>
        <LeadWaterfall 节点={数.线索节点} 转商机={数.线索转商机} 说明={瀑布说明} />
      </Col>
    </Row>
  );
}

/**
 * 概况：复盘页（企业版按项目）才传——最上面一排 KPI + 下面卡点分布、超时预警（11-01 参考复盘稿融合）；不传就是原样。
 * 批次：数据页在按导入批次筛（地址栏 batch= 的值，lib/project/import-batch.ts），卡片、名字点进列表都带上，列表按同一批筛
 */
export function ProjectNowView({ 异常数, 已排除历史导入, 数, 本位币, 单人, 概况, 客户, 出口叫法, 批次, 起算 }: { 异常数?: 按人异常; 已排除历史导入?: number; 数: 项目现在; 本位币: string; 单人: boolean; 概况?: 复盘概况数; 客户?: 客户分布; 出口叫法?: 出口叫法改动; 批次?: string; 起算?: boolean }) {
  const 链 = (href: string) => 带批次(带汇总标(带统计起算(href, 起算)), 批次);
  // 「在跟」类的数（各阶段、按人线索）只数没结局的：名单也带 open=1 只列没结局的，条数才对得上（商机 / 订单卡再带 phase 落到对应阶段）；异常状态是有结局的，不带
  const 在跟链 = (href: string) => 链(`${href}${href.includes("?") ? "&" : "?"}open=1`);
  // 设计语言 R-B（R4）：阶段卡收成和概况同款的一排 KPI（4 格、同号 26、不带彩色图标，R-新11）、
  // 「已经结束的」并进漏斗卡底、按负责人默认 10 行
  const 人表 = useOwnerFold(数.按人.length);
  // 结局按企业版叫法（商机丢单 / 交付结清，后台改过就用改的），别露库里的「丢单」（11-03 客户：看板底部用了丢单）
  const 字典 = 字典of(true, 出口叫法);
  const money = (n: number) => 金额(n, 本位币);
  const 段 = Object.fromEntries(数.阶段.map((s) => [s.phase, s]));
  const 异常 = 数.结局.find((r) => r.result === "异常状态")?.count ?? 0;
  const 有项目 = 数.阶段.some((s) => s.count > 0);
  // 线索流失拆出项目合并、重复线索（P-界面-66，同看板列）：线索流失写减掉这两样剩下的，两样紧跟在后面、是 0 也写（老返回没带 流失拆出 当 0）
  const 拆 = 数.流失拆出 ?? { 项目合并: 0, 重复线索: 0 };
  const 已结束字 = `已经结束的：${数.结局.filter((r) => r.result !== "异常状态").flatMap((r) => (r.result === "线索流失"
    ? [`${结局叫法(r.result, 字典)} ${千分(r.count - 拆.项目合并 - 拆.重复线索)}`, `项目合并 ${千分(拆.项目合并)}`, `重复线索 ${千分(拆.重复线索)}`]
    : [`${结局叫法(r.result, 字典)} ${千分(r.count)}`])).join(" · ")}`;

  // 横着画：14 个节点名竖着排，窄屏也放得下，不用斜着字
  const 节点option: EChartsCoreOption = useMemo(() => {
    const 倒 = [...数.节点].reverse();
    return {
      tooltip: {
        ...tooltip,
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (ps: { dataIndex: number }[]) => {
          const n = 倒[ps[0]?.dataIndex ?? 0];
          if (!n) return "";
          // 后售培育那行（从潜客培育拆出来的）：多写一句为什么单独一行
          const 注 = n.node === 后售培育名 ? `<br/>${后售悬停字}` : "";
          return `${n.phase} · ${n.node}${注}<br/>${千分(n.count)} 个${n.phase === "线索" ? "" : ` · ${金额(n.amount, 本位币)}`}`;
        },
      },
      grid: { left: 8, right: 52, top: 8, bottom: 4, containLabel: true },
      xAxis: { type: "value", minInterval: 1, splitLine: { lineStyle: { color: palette.lineSoft } }, axisLabel: 轴字 },
      yAxis: {
        type: "category",
        data: 倒.map((n) => n.node),
        axisLine: { lineStyle: { color: palette.lineSoft } },
        axisTick: { show: false },
        axisLabel: 轴字,
      },
      series: [
        {
          name: "项目数",
          type: "bar",
          barMaxWidth: 18,
          // 值少也看得见（和瀑布同一个最小柱长）；0 个那一段透明 = 不画柱，只留浅灰的「0」
          barMinHeight: 瀑布最小柱,
          data: 倒.map((n) => ({ value: n.count, itemStyle: { color: n.count ? 阶段色[n.phase] : "transparent", borderRadius: 4 }, ...(n.count ? {} : { label: { color: palette.textFaint } }) })),
          // 0 个也写「0」（浅灰），别让没有的阶段看着像漏画了一行
          label: { show: true, position: "right", color: palette.textMuted, fontSize: 12, formatter: (p: { value: number }) => 千分(p.value) },
        },
      ],
    };
  }, [数.节点, 本位币]);

  const cols = [
    名字列((id) => 在跟链(`/projects?ownerId=${encodeURIComponent(id)}`)),
    { title: "线索", dataIndex: "线索", width: 72, sorter: (a: 人行现在, b: 人行现在) => a.线索 - b.线索,
      render: (v: number, r: 人行现在) => (v ? <Link href={在跟链(`/leads?ownerId=${encodeURIComponent(r.id)}`)}>{千分(v)}</Link> : 0) },
    { title: "商机", dataIndex: "商机", width: 72, render: 千分, sorter: (a: 人行现在, b: 人行现在) => a.商机 - b.商机 },
    { title: "订单", dataIndex: "订单", width: 72, render: 千分, sorter: (a: 人行现在, b: 人行现在) => a.订单 - b.订单 },
    { title: "待认领", dataIndex: "待认领", width: 84, sorter: (a: 人行现在, b: 人行现在) => (a.待认领 ?? 0) - (b.待认领 ?? 0), render: (v: number | undefined) => 千分(v || 0) },
    { title: "商机金额", dataIndex: "商机金额", width: 140, align: "right" as const, sorter: (a: 人行现在, b: 人行现在) => a.商机金额 - b.商机金额, render: (v: number, r: 人行现在) => <><span className="nowrap">{money(v)}</span>{待核行(r.商机待核)}</> },
    // 服务端原来是「商机金额 + 订单金额」隐式倒序、没有一列对得上：定成「订单金额 ↓」并标箭头（前端排序，不改接口）
    { title: "订单金额", dataIndex: "订单金额", width: 140, align: "right" as const, defaultSortOrder: "descend" as const, sorter: (a: 人行现在, b: 人行现在) => a.订单金额 - b.订单金额, render: (v: number, r: 人行现在) => <><span className="nowrap">{money(v)}</span>{待核行(r.订单待核)}</> },
    ...异常列们<人行现在>(异常数),
  ];

  return (
    <>
      <口径胶囊 外币={数.外币} 本位币={本位币} 说="进行中的项目" 已排除={已排除历史导入} />
      <已含培育提示 有={数.已含原潜客培育} />
      {概况 && <复盘概况排 数={概况.概况} 起算={起算} 本位币={本位币} 不算={`${字典.出口们.商机[1].叫法} / ${字典.出口们.线索[1].叫法}`} />}
      <KPI排
        名="各阶段"
        列={4}
        格们={[
          { k: "新线索", 值: 千分(段.线索?.count ?? 0), 数: 段.线索?.count ?? 0, 注: "线索阶段、进行中的；不含公海里的、仅记录用的和历史导入隐藏的，含待认领", 小: "进行中的，不含公海和仅记录用的", 去: 在跟链("/leads") },
          { k: "商机阶段", 值: 千分(段.商机?.count ?? 0), 数: 段.商机?.count ?? 0, 注: `进行中的商机 · ${money(段.商机?.amount ?? 0)}${待核旁注(数.待核.商机) && `，${待核旁注(数.待核.商机)}`}`, 小: <>进行中的 · <span className="nowrap">{金额缩写(段.商机?.amount ?? 0, 本位币)}</span>{数.待核.商机 > 0 && ` · ${待核旁注(数.待核.商机)}`}</>, 去: 在跟链("/projects?phase=商机") },
          { k: "订单阶段", 值: 千分(段.订单?.count ?? 0), 数: 段.订单?.count ?? 0, 注: `进行中的订单 · ${money(段.订单?.amount ?? 0)}${待核旁注(数.待核.订单) && `，${待核旁注(数.待核.订单)}`}`, 小: <>进行中的 · <span className="nowrap">{金额缩写(段.订单?.amount ?? 0, 本位币)}</span>{数.待核.订单 > 0 && ` · ${待核旁注(数.待核.订单)}`}</>, 去: 在跟链("/projects?phase=订单") },
          数.公海
            ? { k: "异常状态", 值: 千分(异常), 数: 异常, 注: `订单阶段停住的；公海里还有 ${千分(数.公海)} 个进行中的项目`, 小: <Link href={带批次(带统计起算("/pool?open=1", 起算), 批次)} className="link-strong">公海里还有 {千分(数.公海)} 个 ›</Link> }
            : { k: "异常状态", 值: 千分(异常), 数: 异常, 注: "订单阶段停住的", 小: "订单阶段停住的", 去: 链("/projects") },
        ]}
      />

      <漏斗与瀑布
        数={数}
        漏斗说明="看得到的全部项目走到了哪一步，含已结束的"
        瀑布说明="线索阶段各进程停着几个、流出去几个（线索流失 / 判无效 / 项目合并 / 重复线索 / 退回公海），加上已转商机阶段的，垒到合计"
        空={{ title: "还没有项目", hint: "新建一条线索，或者从飞书 / Excel 导入，这里会按线索 → 商机 → 订单 → 交付数出来。" }}
        脚={已结束字}
      />

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} xxl={单人 ? 24 : 12}>
          <Card className="rb-mod-card" title={<span className="section-title">各进程的项目</span>} extra={<Typography.Text type="secondary" style={{ fontSize: 13 }}>只数进行中的</Typography.Text>}>
            {有项目 ? (
              <Chart option={节点option} height={数.节点.length * 24 + 24} />
            ) : (
              <EmptyState title="还没有进行中的项目" hint="新建一条线索，或者从飞书 / Excel 导入，这里会按进程数出来。" demo={false} />
            )}
          </Card>
        </Col>
        {!单人 && (
          <Col xs={24} xxl={12}>
            <Card className="rb-mod-card" title={人表.题("按负责人")} extra={<Typography.Text type="secondary" style={{ fontSize: 13 }}>进行中的，公海里的不算</Typography.Text>} styles={{ body: { paddingTop: 8 } }}>
              <FlipRows>
              <Table<人行现在>
                size="small"
                rowKey="id"
                dataSource={数.按人}
                columns={cols}
                rowClassName={人表.行类}
                pagination={false}
                // 窄了在卡片里横滚：1024 宽 + AI 栏常驻时卡片只剩三百多，五列数字 496 就放不下，不给就伸出卡片（排版闸门 10-28）。
                // 给数字不给 max-content：名字照旧能折行，宽的时候不会无端横滚。616 = 名字留 120 + 72×3 + 140×2
                scroll={{ x: 616 + (异常数 ? 208 : 0) }}
                locale={表格空态({ title: "还没有人手上有项目", hint: "分了线索、建了项目之后这里按人拆。", demo: false })}
              />
              </FlipRows>
              {人表.钮}
            </Card>
          </Col>
        )}
      </Row>

      {概况 && <复盘提醒排 分布={概况.分布} 预警={概况.预警} 将回公海={概况.概况.将回公海} 回收接管={概况.概况.回收接管} 不跟批次={!!批次} />}

      {客户 && <客户分布排 分布={客户} 不跟批次={!!批次} />}
    </>
  );
}

export function ProjectPeriodView({ 只看人, 异常数, 已排除历史导入, 数, 本位币, 口径, 单人, 出口叫法, 批次, 起算, 未填签约, 暂按签约 }: { 只看人?: string; 未填签约?: number; 暂按签约?: number; 异常数?: 按人异常; 已排除历史导入?: number; 数: 项目一段; 本位币: string; 口径: string; 单人: boolean; 出口叫法?: 出口叫法改动; 批次?: string; 起算?: boolean }) {
  // 自定义时间段的口径以日期结尾（「… 2026-11-22」），后面直接接「新建的」会粘在一起：补一个空格（3703 实操）
  const 段前 = /\d$/.test(口径) ? `${口径} ` : 口径;
  const 字典 = 字典of(true, 出口叫法);
  const 人表 = useOwnerFold(数.按人.length);
  const [流失名, 丢单名] = [字典.出口们.线索[1].叫法, 字典.出口们.商机[1].叫法];
  const money = (n: number) => 金额(n, 本位币);
  const t = 数.合计;
  const 有事 = t.新建 + t.转商机 + t.转订单 + t.成功交付 > 0;

  const 趋势option: EChartsCoreOption = useMemo(() => {
    const 系列 = [
      { k: "新建", c: 阶段色.线索 },
      { k: "转商机", c: 阶段色.商机 },
      { k: "转订单", c: categorical.violet },
      { k: "成功交付", c: 阶段色.订单 },
    ] as const;
    return {
      tooltip: { ...tooltip, trigger: "axis" },
      legend: { top: 0, right: 0, textStyle: 轴字, itemWidth: 12, itemHeight: 8 },
      grid: { left: 8, right: 12, top: 34, bottom: 4, containLabel: true },
      xAxis: { type: "category", data: 数.trend.map((b) => b.label), axisLine: { lineStyle: { color: palette.lineSoft } }, axisTick: { show: false }, axisLabel: 轴字 },
      yAxis: { type: "value", minInterval: 1, splitLine: { lineStyle: { color: palette.lineSoft } }, axisLabel: 轴字 },
      series: 系列.map((s) => ({ name: s.k === "转商机" ? "转商机阶段" : s.k === "成功交付" ? "交付结清" : s.k, type: "bar", barMaxWidth: 14, itemStyle: { color: s.c, borderRadius: [4, 4, 0, 0] }, data: 数.trend.map((b) => b[s.k]) })),
    };
  }, [数.trend]);

  const 数列 = (k: "新建" | "转商机" | "转订单" | "成功交付" | "没成", title: string = k) => ({
    title, dataIndex: k, width: 76, render: 千分, sorter: (a: 人行一段, b: 人行一段) => a[k] - b[k],
  });
  const cols = [
    名字列((id) => 带批次(带汇总标(带统计起算(`/projects?ownerId=${encodeURIComponent(id)}`, 起算)), 批次)),
    数列("新建"), 数列("转商机", "转商机阶段"), 数列("转订单"), 数列("成功交付", "交付"),
    { title: "交付金额", dataIndex: "交付金额", width: 140, align: "right" as const, defaultSortOrder: "descend" as const,
      sorter: (a: 人行一段, b: 人行一段) => a.交付金额 - b.交付金额, render: (v: number, r: 人行一段) => <><span className="nowrap" style={{ fontWeight: 600 }}>{money(v)}</span>{待核行(r.交付金额待核)}</> },
    数列("没成", `${流失名} / ${丢单名}`),
    ...异常列们<人行一段>(异常数),
  ];

  return (
    <>
      <口径胶囊 外币={数.外币} 本位币={本位币} 说="这一段交付的项目" 已排除={已排除历史导入} />
      <已含培育提示 有={数.已含原潜客培育} />
      <KPI排
        名="这一段"
        列={4}
        格们={[
          { k: "新建项目", 值: 千分(t.新建), 数: t.新建, 注: `${段前}新建的，含已结束`, 小: `${段前}新建的，含已结束` },
          // 注不写进小字：小字已含「来回改只数一次」，注要是它的子串，悬停就会把注拿掉（ReviewSummary KPI排）
          { k: "转商机阶段", 值: 千分(t.转商机), 数: t.转商机, 注: "转订单含之后标异常的；成交不含", 小: `来回改只数一次 · 转订单 ${千分(t.转订单)}` },
          { k: "交付结清", 值: 千分(t.成功交付), 数: t.成功交付, 注: `${段前}结束的`, 小: <>{段前}结束的 · <span className="nowrap">{金额缩写(t.交付金额, 本位币)}</span>{!!t.交付金额待核 && ` · ${待核旁注(t.交付金额待核)}`}</>, 全: `交付金额 ${money(t.交付金额)}${t.交付金额待核 ? `，${待核旁注(t.交付金额待核)}` : ""}` },
          { k: "没成", 值: 千分(t.线索流失 + t.丢单), 数: t.线索流失 + t.丢单, 注: "异常还在处理，不算没成", 小: `${流失名} ${千分(t.线索流失)} · ${丢单名} ${千分(t.丢单)}${t.异常状态 ? `；另有异常 ${千分(t.异常状态)}，不算在没成里` : ""}` },
        ]}
      />
      <UnsignedDateNote n={未填签约 ?? 0} 暂按={暂按签约 ?? 0} 链接={{ ...(只看人 ? { ownerId: 只看人 } : {}), ...(批次 ? { batch: 批次 } : {}), ...(起算 ? { ss: true } : {}) }} />

      <漏斗与瀑布
        数={数}
        漏斗说明={`${段前}新建的项目，现在走到了哪一步`}
        瀑布说明={`${段前}新建的线索，各进程停着几个、流出去几个，加上已转商机阶段的，垒到合计`}
        空={{ title: "这一段没有新建项目", hint: "漏斗从这段时间新建的项目往下数。换一个时间段看看。" }}
      />

      <Card className="rb-mod-card" style={{ marginTop: 16 }} title={<span className="section-title">项目走势</span>} extra={<Typography.Text type="secondary" style={{ fontSize: 13 }}>一个项目来回改进程只数一次</Typography.Text>}>
        {有事 ? (
          <Chart option={趋势option} height={320} />
        ) : (
          <EmptyState title="这一段项目没有动静" hint="新建、转商机阶段、转订单、交付了，这里会按时间画出来。换一个时间段看看。" demo={false} />
        )}
      </Card>

      {!单人 && (
        <Card className="rb-mod-card" style={{ marginTop: 16 }} title={人表.题("按负责人")} extra={<Typography.Text type="secondary" style={{ fontSize: 13 }}>按项目现在的负责人算</Typography.Text>} styles={{ body: { paddingTop: 8 } }}>
          <FlipRows>
          <Table<人行一段>
            size="small"
            rowKey="id"
            dataSource={数.按人}
            columns={cols}
            rowClassName={人表.行类}
            pagination={false}
            // 同上：窄了在卡片里横滚，不伸出。640 = 名字留 120 + 76×5 + 140
            scroll={{ x: 640 + (异常数 ? 208 : 0) }}
            locale={表格空态({ title: "这一段还没有人动过项目", hint: "换一个时间段看看。", demo: false })}
          />
          </FlipRows>
          {人表.钮}
        </Card>
      )}

    </>
  );
}
