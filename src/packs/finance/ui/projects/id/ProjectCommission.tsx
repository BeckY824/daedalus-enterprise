"use client";

/**
 * 企业版提成卡（2026-10-26）：成交金额、项目底价、项目溢价、预估提成、实际提成，和组长分给组员的比例。
 * 只有服务端给了 提成（企业版 + 看得了）才挂上；项目底价只有项目负责人填，改分配给组长和管理员（服务端再查一遍）；
 * 已固定的实际提成只有总管理员能更正（10-27，要写原因）
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCardName } from "@/app/(app)/projects/[id]/card-names";
import { 计数题 } from "@/app/(app)/projects/[id]/ProjectFold";
import { Button, Card, Input, Modal, Space, Tag } from "antd";
import { WhyOff } from "@/components/SchemeC";
import { 金额重填话 } from "@/lib/disabled-why";
import { 金额 } from "@/lib/currency";
import { 公式口径行, 公式明细行 } from "@/packs/finance/ui/projects/id/ProjectCommissionFormula";
import RateInput from "@/app/(app)/settings/seg/RateInput";
import { 比例格问题, type 比例格 } from "@/lib/project-core/rate-input";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { 原底价名 } from "@/lib/project-core/settle-names";
import { 待配比例话 } from "@/lib/project-core/commission-rate-words";
import { 两位, 低于底价, 有效底价, 固定行说明, 溢价比例话, 分配问题, 更正问题, 更正原因上限, type 提成卡, type 提成算式, type 分配 } from "@/packs/finance/lib/commission";
import { 存项目底价, 存提成分配, 更正实际提成 } from "@/packs/finance/ui/projects/commission-actions";
import { 标项目提成已线下结清, 判项目提成待判定 } from "@/app/(app)/projects/actions";
import { 线下结清文案, 待判定文案, 异常不计文案 } from "@/lib/project-core/commission-offline-words";
import SaveButton from "@/components/SaveButton";
import CountUp from "@/components/CountUp";
import { 跑给按钮, 框里原因, type 跑法 } from "@/app/(app)/projects/[id]/detail-note";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useFormDraft } from "@/components/FormDraft";
import { useConsequence } from "@/components/ConsequenceDialog";


/** 提成卡的行、字段名是 globals.css 的 .pd-cm-row / .pd-cm-k（卡片改进第三阶段收成 68 列 + 隔 8）；分到每人那几行照旧用这份 */
const 行样: React.CSSProperties = { display: "flex", gap: 12, alignItems: "baseline", marginBottom: 8, minWidth: 0, flexWrap: "wrap" };
const 淡: React.CSSProperties = { color: "var(--text-muted)" };

/** 溢价分档的各段明细（T-0698）：只有分了档、有溢价才摆；一个比例时和从前一样 */
function 分档明细行({ 算, 钱, 币种 }: { 算: 提成算式 | null; 钱: (n: number) => string; 币种: string }) {
  if (!算?.分档?.length) return null;
  return (
    <div className="pd-cm-tiers" data-testid="commission-tiers">
      {算.分档.map((x) => <div key={x.档}><span className="pd-cm-tier-k">第 {x.档} 档</span><span>{x.档 === 1 ? "前" : "超出"} {钱(x.金额)} × {x.比例}%</span><span>{钱(x.提成)}</span></div>)}
      {算.档汇率 != null && <div className="pd-cm-tier-k">档位按赢单日汇率 1 {币种} = {算.档汇率} 元折算</div>}
    </div>
  );
}

/** 不摆改：不在卡上摆「改分配」（10-31 页头放过；11-01 页头只留转让项目 / 退回公海，卡上照摆，目前没人传） */
/** 底价叫：默认 = 原来的「项目底价」；「财务管理」开着由详情页传 底价名(true)（lib/project-core/settle-names.ts 一处定，Even E-1255 已定叫结算底价，改叫法只改那里） */
export function ProjectCommissionCard({ projectId, t, 忙, 跑, 不摆改 = false, 底价叫 = 原底价名, 结算开 = false, 订单阶段 = false }: { projectId: string; t: 提成卡; 忙: boolean; 跑: 跑法; 不摆改?: boolean; 底价叫?: string; /** 「财务管理」开关值（不拿叫法判） */ 结算开?: boolean; 订单阶段?: boolean }) {
  const 卡名 = useCardName();
  const router = useRouter();
  const [底价, set底价] = useState<number | null>(t.项目底价);
  // 开着页面时成交币种被改了（刷新后才知道）：没存的数是按旧币种填的，清掉并说一句，不留着被当成新币种存进去
  const [上次币, set上次币] = useState(t.本人填?.币 ?? t.币种);
  const [没存成, set没存成] = useState(false);
  if (上次币 !== (t.本人填?.币 ?? t.币种)) {
    set上次币(t.本人填?.币 ?? t.币种);
    if (底价 !== t.项目底价) { set底价(t.项目底价); set没存成(true); }
  }
  const [分开着, set分开着] = useState(false);
  const [更正开着, set更正开着] = useState(false);
  const 钱 = (n: number | null | undefined) => (n == null ? "—" : 金额(n, t.币种));
  // 「现在项目金额」用服务端给的成交币种（已固定的提成币种可能不是现在的成交币种）
  const n成交 = (n: number) => 金额(n, t.成交币种 ?? t.币种);
  const 用的 = t.实际 ?? t.预估;
  // 每人选结算口径（T-0497）：结算金额口径整单一个比例、不用底价；隐藏结算底价开着时卡上不摆底价、溢价
  const 金额口径 = t.口径 === "结算金额";
  const 隐底价 = !!t.隐底价;
  // 按公式（T-0699）：只有公式用到底价才摆底价那一格；溢价是两段算法的，不摆
  const 公式口径 = t.口径 === "公式", 公式实际 = t.公式?.实际;
  const 不摆溢价 = 金额口径 || 公式口径 || 隐底价;
  const 不摆底价 = 不摆溢价 && !(公式口径 && !隐底价 && t.公式?.用底价);
  const 缺底价 = !隐底价 && (!公式口径 || !!t.公式?.用底价) && 有效底价(t.项目底价) == null;
  const 实际金额 = t.结算金额实际;
  const 固定了 = !!t.实际 || !!实际金额 || !!公式实际;
  const 固定成交 = t.实际?.成交金额 ?? 实际金额?.成交金额 ?? 公式实际?.成交金额;
  // 开着且订单阶段：底价只在结算卡写（带「看到的」核对），提成卡不摆可编辑框，系统管理员也一样；负责人本人在这里填（E-1540 第 5 条）
  const 底价归结算 = 结算开 && 订单阶段 && !t.本人填;
  const 填币 = t.本人填?.币 ?? t.币种;
  const 底价能改 = t.能填底价 && !固定了 && !底价归结算;
  // 带上卡上显示的币种：和库里现在要记的不一样（别人刚改了币种）服务端拒；被拒就刷新，让人看到现在的币种
  const 存底价 = async () => {
    const r = await 存项目底价(projectId, 底价, t.本人填?.看到的 ?? null, null, 填币);
    if (r.ok) set没存成(false);
    else router.refresh();
    return r;
  };
  // 设计语言 D5 · M11-a：折叠的卡都写条数。口径和「项目组（N）」一样 = 人数、含组长（每人 里组长也有一行）

  const [问后果, 后果框] = useConsequence();
  return (
    <Card title={t.待判定 ? 卡名("提成") : 计数题(卡名("提成"), t.每人.length)} extra={t.异常不计 ? <Tag color="red">异常状态不计</Tag> : t.线下结清 ? <Tag color="gold">已线下结清</Tag> : t.待判定 ? <Tag color="orange">提成待判定</Tag> : t.导入不计 ? <Tag color="gold">导入单不计</Tag> : 固定了 ? <Tag color="green">实际提成已固定</Tag> : <Tag>预估</Tag>}>
      {后果框}
      <div className="pd-cm-row"><span className="pd-cm-k">成交金额</span>{钱(固定成交 ?? t.成交金额)}{固定了 && 固定成交 !== t.成交金额 && <span style={淡}>（现在项目金额 {n成交(t.成交金额)}）</span>}</div>
      {t.未到账 && <div className="pd-cm-row" data-testid="commission-unpaid"><span className="pd-cm-k">回款</span>{t.未到账.段 ? `还有 ${t.未到账.段.map((x) => 金额(x.金额, x.币种)).join("、")} 没到账` : "还有款没到账"}</div>}
      {金额口径 && <div className="pd-cm-row" data-testid="commission-basis"><span className="pd-cm-k">结算口径</span>按结算金额{t.结算金额比例 != null ? <span style={淡}>（比例 {t.结算金额比例}%）</span> : t.比例隐 ? null : <span style={淡}>（{待配比例话}）</span>}</div>}
      {公式口径 && <公式口径行 t={t} />}
      {!不摆底价 && <div className="pd-cm-row">
        <span className="pd-cm-k">{底价叫}</span>
        {底价能改 ? (
          <Space.Compact>
            <AmountInput key={填币 /* 币种变了重挂：光标还在格里时，框会留着旧字、和退回的数对不上 */} aria-label={底价叫} min={0} precision={2} style={{ width: 160 }} placeholder="还没填" currency={填币} value={底价} onChange={(v) => { set底价(v ?? null); set没存成(false); }} />
            {/* 按钮内反馈（g.save）：转圈 → 已保存 ✓；没存上原因浮在按钮上方 */}
            <WhyOff why={忙 ? null : 金额认不出(底价) ? 金额重填话 : 底价 === t.项目底价 && !t.提示 && "底价没改过，改了才能保存"}><SaveButton type="default" 未存={底价 !== t.项目底价} disabled={忙 || (底价 === t.项目底价 && !t.提示) || 金额认不出(底价)} 做={() => 跑给按钮(跑, 存底价)}>{t.提示 ? `按 ${填币} 确认` : "保存"}</SaveButton></WhyOff>
          </Space.Compact>
        ) : (
          <span title={t.能填底价 && 固定了 ? "已经赢单，实际提成已固定，不能再改" : 底价叫 === 原底价名 ? `${底价叫}由项目负责人填` : `${底价叫}由项目负责人本人填，没填时财务可以在结算里补`}>{t.实际?.项目底价 == null && t.底价币 && t.项目底价 != null ? 金额(t.项目底价, t.底价币) : 钱(t.实际?.项目底价 ?? t.项目底价)}</span>
        )}
        {底价能改 && 没存成 && <span role="status" style={淡}>{`${t.本人填 ? "底价记账币种" : "成交币种"}改成 ${填币} 了，刚填的底价没存，请按 ${填币} 重填`}</span>}
      </div>}
      {t.异常不计 && (
        <div className="pd-cm-row" data-testid="commission-exception">
          <span className="pd-cm-k">提成</span>
          <span className="pd-cm-desc" title={异常不计文案}>{异常不计文案}</span>
        </div>
      )}
      {t.导入不计 && !t.异常不计 && !t.线下结清 && !t.待判定 && (
        <div className="pd-cm-row" data-testid="commission-imported">导入的单，不计提成</div>
      )}
      {t.线下结清 && (
        <div className="pd-cm-row" data-testid="commission-offline">
          <span className="pd-cm-k">提成</span>
          <span className="pd-cm-desc" title={线下结清文案}>{线下结清文案}</span>
          {t.能标线下结清 && (
            <Button type="link" size="small" disabled={忙} onClick={() => void 问后果({ 题: "撤销提成已线下结清的标记？", 后果: [{ 标: "之后", 级: "警", 话: "撤销后按系统规则计提；已在订单且填了底价的，会当场固定实际提成" }], 是: "撤销", 危: false, 做: () => 跑给按钮(跑, () => 标项目提成已线下结清(projectId, false), "已撤销") })}>撤销标记</Button>
          )}
        </div>
      )}
      {t.待判定 && (
        <div className="pd-cm-row pd-cm-pending" data-testid="commission-pending">
          <span className="pd-cm-k">提成</span>
          <span className="pd-cm-desc" title={待判定文案}>{待判定文案}</span>
          {t.能判待判定 && (
            <Space size={4} className="pd-cm-pending-act">
              <Button type="link" size="small" disabled={忙} onClick={() => void 问后果({ 题: "记为提成已线下结清？", 后果: [{ 标: "之后", 级: "警", 话: "确认后不在系统计提" }], 是: "线下已结清", 危: false, 做: () => 跑给按钮(跑, () => 判项目提成待判定(projectId, "线下"), "已记为线下已结清") })}>线下已结清</Button>
              <Button type="link" size="small" disabled={忙} onClick={() => void 问后果({ 题: "按系统规则算提成？", 后果: [{ 标: "之后", 级: "警", 话: t.导入不计 ? "导入单不计提成" : 结算开 ? "结算已确认、底价已填的，当场固定；没齐的，补齐后再固定" : "底价已填的，当场固定实际提成；没填的，补齐后再固定" }], 是: "系统算", 危: false, 做: () => 跑给按钮(跑, () => 判项目提成待判定(projectId, "系统算"), "已按系统算") })}>系统算</Button>
            </Space>
          )}
        </div>
      )}
      {!t.线下结清 && !t.待判定 && !t.异常不计 && !t.导入不计 && (
        <>
      {/* 没填底价的提示挪到项目头部常驻（E-560，ProjectDetail 底价标）：卡里不再重复一条 */}
      {!不摆溢价 && <div className="pd-cm-row"><span className="pd-cm-k">项目溢价</span>{用的 ? 钱(用的.项目溢价) : "—"}{用的 && 用的.项目溢价 === 0 && 用的.成交金额 < 用的.项目底价 && <span style={淡}>（成交金额低于底价，溢价算 0）</span>}</div>}
      <div className="pd-cm-row">
        <span className="pd-cm-k">预估提成</span>
        {公式口径 ? (t.公式?.预估 ? <span>{钱(t.公式.预估.合计)} <span style={淡}>按公式</span></span> : <span style={淡}>{(!隐底价 && (t.提示 ?? t.等确认 ?? t.公式?.没数 ?? t.分档没数?.话)) || "暂时算不出来"}</span>) : 金额口径 ? (t.结算金额预估 ? <span>{钱(t.结算金额预估.合计)} {t.结算金额预估.结算金额比例 != null && <span style={淡}>= 成交金额 × {t.结算金额预估.结算金额比例}%（结算金额口径）</span>}</span> : <span style={淡}>{t.比例隐 ? "暂时算不出来" : "待配比例，不出数"}</span>) : 隐底价 ? (t.预估合计 != null ? 钱(t.预估合计) : <span style={淡}>暂时算不出来</span>) : t.预估 && t.比例 ? <span>{钱(t.预估.合计)} <span style={淡}>= {低于底价(t.预估.成交金额, t.预估.项目底价) ? "成交金额（低于底价，按比例折算）" : "底价"} × {t.比例.底价比例}%（{钱(t.预估.底价提成)}）+ {t.比例.溢价分档 ? "溢价" : "溢价 ×"}{溢价比例话(t.比例)}（{钱(t.预估.溢价提成)}），{t.单设 === "全部" ? "按负责人单设的比例" : t.单设 === "部分" ? `按负责人单设的比例（没设的那项按${t.范围}）` : `按${t.范围}比例`}</span></span> : <span style={淡}>{t.提示 ?? t.等确认 ?? t.分档没数?.话 ?? (t.本人填 && t.项目底价 != null ? `确认结算后按 ${填币} 算` : `填了${底价叫}才算得出来`)}</span>}
      </div>
      {公式口径 && !隐底价 && !固定了 && <公式明细行 快照={t.公式?.预估?.快照} 钱={钱} />}
      {!不摆溢价 && !固定了 && <分档明细行 算={t.预估} 钱={钱} 币种={t.币种} />}
      <div className="pd-cm-row">
        <span className="pd-cm-k">实际提成</span>
        {公式实际
          ? <span>{钱(公式实际.合计)} <span style={淡}>{公式实际.按算式 != null ? `（总管理员已更正；按公式是 ${钱(公式实际.按算式)}）` : `（${固定行说明(t)}）`}</span></span>
          : 实际金额
          ? <span>{钱(实际金额.合计)} <span style={淡}>{实际金额.按算式 != null
              ? `（总管理员已更正；按算式是 ${钱(实际金额.按算式)}）`
              : `（${固定行说明(t)}）`}</span></span>
          : t.实际
          ? <span>{钱(t.实际.合计)} <span style={淡}>{t.实际.按算式 != null
              ? `（总管理员已更正；按算式是 ${钱(t.实际.按算式)}）`
              : `（${固定行说明(t)}）`}</span></span>
          : 金额口径
            ? <span style={淡}>{t.结算金额比例 == null && !t.比例隐 ? "待配比例，配好后才固定" : 结算开 ? "由财务确认结算后固定" : "赢单（进到订单阶段）时固定"}</span>
          : !隐底价 && t.提示
            ? <span style={淡}>{t.能填底价 ? "重填底价后固定" : "请项目负责人重填底价后固定"}</span>
          : !隐底价 && t.分档没数?.后
            ? <span style={淡}>{t.分档没数.后}</span>
          : t.公式?.后
            ? <span style={淡}>{t.公式.后}</span>
            : t.待补底价
              ? <span style={淡}>—</span>
              : !结算开
                ? <span style={淡}>赢单（进到订单阶段）时固定{缺底价 ? "；底价要先填" : ""}</span>
                : <span style={淡}>由财务确认结算后固定{缺底价 ? `；${底价叫}要先填` : ""}</span>}
        {t.能更正 && <Button type="link" size="small" disabled={忙} onClick={() => set更正开着(true)}>更正</Button>}
      </div>
      {!隐底价 && <公式明细行 快照={公式实际?.快照} 钱={钱} />}
      {t.实际 && <分档明细行 算={t.实际} 钱={钱} 币种={t.币种} />}

      <div style={{ marginTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <strong>分配</strong>
        {t.能改 && !不摆改 && <Button type="link" size="small" disabled={忙} onClick={() => set分开着(true)}>改分配</Button>}
      </div>
      {t.每人.length > 1 && <SplitBar 段们={t.每人.filter((x) => !x.组长).map((x) => ({ userId: x.userId, name: x.name, 比例: x.比例 }))} 组长名={t.每人.find((x) => x.组长)?.name} />}
      {t.每人.map((x) => (
        <div key={x.userId} className="pd-cm-share">
          <span>{x.name}{x.组长 && <Tag style={{ marginLeft: 6 }}>{t.换过负责人 ? "固定时的负责人" : "项目负责人"}</Tag>}</span>
          <span>{x.比例}%</span>
          <span>{钱(x.金额)}</span>
        </div>
      ))}
      <div style={{ ...淡, marginTop: 4 }}>项目负责人把提成按比例分给已进组的组员，剩下的归项目负责人{固定了 ? "" : "；金额按预估算，赢单后按实际提成算"}</div>
      {t.换过负责人 && !t.能改 && <div style={淡}>负责人换过，分配请总管理改</div>}
        </>
      )}
      {!t.线下结清 && !t.待判定 && t.能标线下结清 && (
        <div className="pd-cm-row">
          <Button type="link" size="small" disabled={忙} onClick={() => void 问后果({ 题: "标记为提成已线下结清？", 后果: [{ 标: "之后", 级: "警", 话: "标记后这个项目不再在系统里计提成（底价照样能填），以后可以撤销" }], 是: "标记", 危: false, 做: () => 跑给按钮(跑, () => 标项目提成已线下结清(projectId, true), "已标记") })}>标记为提成已线下结清</Button>
        </div>
      )}

      {分开着 && <SplitModal projectId={projectId} t={t} onClose={() => set分开着(false)} />}
      {更正开着 && (t.实际 || 实际金额 || 公式实际) && <FixModal projectId={projectId} 现在={(t.实际 ?? 实际金额 ?? 公式实际)!.合计} 钱={钱} 币种={t.币种} 跑={跑} onClose={() => set更正开着(false)} />}
    </Card>
  );
}

/**
 * 分配条（dt.team）：一根横条按比例分段，组员一段一段、剩下的归组长；改分配框里边输边变（宽度过渡只用动效令牌）。
 * 合计超 100 时组长那段为 0、条标红
 */
export function SplitBar({ 段们, 组长名 = "项目负责人" }: { 段们: { userId: string; name: string; 比例: number }[]; 组长名?: string }) {
  const 给出去 = 段们.reduce((a, x) => a + Math.max(0, x.比例 || 0), 0);
  const 留 = Math.max(0, 100 - 给出去);
  const 超 = 给出去 > 100.0001;
  return (
    <div className={`pd-split${超 ? " is-over" : ""}`} role="img" aria-label={`提成分配：${段们.map((x) => `${x.name} ${两位(x.比例 || 0)}%`).join("，")}${段们.length ? "，" : ""}${组长名} ${两位(留)}%`}>
      {段们.map((x, i) => (
        <span key={x.userId} className="pd-split-seg" data-i={i % 6} data-who={x.userId} style={{ flexBasis: `${Math.min(100, Math.max(0, x.比例 || 0))}%` }} title={`${x.name} ${两位(x.比例 || 0)}%`} />
      ))}
      <span className="pd-split-seg is-lead" data-who="组长" style={{ flexBasis: `${留}%` }} title={`${组长名} ${两位(留)}%`} />
    </div>
  );
}

/** 改分配框：提成卡上的「改分配」打开（11-01 起项目页头不再摆） */
export function SplitModal({ projectId, t, onClose }: { projectId: string; t: 提成卡; /** 旧接口留着：保存改成就地反馈，不再经页面的 跑 弹提示 */ 跑?: 跑法; onClose: () => void }) {
  const router = useRouter();
  const [分, set分] = useState<Record<string, 比例格>>(() => ({ ...t.分配 }));
  // 填错的格是原文字符串（T-0749）：不算进合计、不让存；清空仍当 0
  const 数 = Object.fromEntries(Object.entries(分).filter(([, v]) => typeof v === "number")) as 分配;
  const 错格 = t.组员.map((m) => { const 错 = 比例格问题(分[m.userId] ?? null, "提成比例"); return 错 && `${m.name}：${错}`; }).find(Boolean);
  const 给出去 = 两位(Object.values(数).reduce((a, v) => a + Math.round((v || 0) * 100), 0) / 100);
  const 问题 = 错格 || 分配问题(数);
  // 原型 dt.team：保存在按钮里转圈 →「已保存 ✓」放完再关框、卡上的分配条跟着变；没存上原因浮在按钮上方，框不关（SaveButton / g.save）
  const 存 = async () => {
    const r = await 存提成分配(projectId, 数).catch((出错) => ({ ok: false as const, error: 动作出错话(出错, "没存上，请稍后再试") }));
    if (!r.ok) return { ok: false, error: r.error ?? "没存上，请稍后再试" };
    router.refresh();
  };
  return (
    <Modal
      open title="改提成分配" onCancel={onClose}
      footer={(
        <Space>
          <Button onClick={onClose}>取消</Button>
          <WhyOff why={问题} placement="topRight"><SaveButton disabled={!!问题} 做={存} 成了={onClose}>保存</SaveButton></WhyOff>
        </Space>
      )}
    >
      {t.组员.length === 0 ? (
        <div style={淡}>项目组里还没有已进组的组员（邀请要对方同意了才算），提成全归项目负责人</div>
      ) : (
        t.组员.map((m) => (
          <div key={m.userId} className="pd-split-edit-row">
            <span className="pd-split-edit-name">{m.name}</span>
            <span className="pd-split-edit-in">
              <RateInput aria-label={`${m.name}的提成比例`} value={分[m.userId] ?? 0} 改={(v) => set分((o) => ({ ...o, [m.userId]: v ?? 0 }))} />
            </span>
          </div>
        ))
      )}
      {t.组员.length > 0 && <SplitBar 段们={t.组员.map((m) => ({ userId: m.userId, name: m.name, 比例: 数[m.userId] ?? 0 }))} />}
      <div style={{ marginTop: 8, color: 问题 ? "var(--danger-text)" : "var(--text-muted)" }} aria-live="polite">
        {问题 ?? <>分出去 <b className="pd-split-num"><CountUp 值={给出去} 记号={`split-out:${projectId}`} 只滚变化 格式={(n) => String(两位(n))} /></b>%，项目负责人留 <b className="pd-split-num"><CountUp 值={两位(100 - 给出去)} 记号={`split-lead:${projectId}`} 只滚变化 格式={(n) => String(两位(n))} /></b>%</>}
      </div>
      {(t.实际 || t.结算金额实际 || t.公式?.实际) && <div data-testid="split-fixed-tell" className="split-fixed-tell">提成已固定，合计不变；保存后会告诉份额变了的组员和财务</div>}
    </Modal>
  );
}

function FixModal({ projectId, 现在, 钱, 币种, 跑, onClose }: { projectId: string; 现在: number; 钱: (n: number) => string; 币种: string; 跑: 跑法; onClose: () => void }) {
  const [金额, set金额] = useState<number | null>(现在);
  const [原因, set原因] = useState("");
  const [忙, set忙] = useState(false);
  /** 没更正成的原因：写在框里、框不关（不弹顶部提示） */
  const [错, set错] = useState<string | null>(null);
  const 问题 = 更正问题(金额, 原因);
  // 更正原因打了没交的字留草稿（复盘第 1 类）；更正成了、点取消就删。金额不进草稿（隔几天再带回旧数不妥，重填一下）
  const 稿 = useFormDraft({ 键: `更正提成:${projectId}`, 值: { 原因 }, 带回: (v) => { if (v.原因 !== undefined) set原因(v.原因); } });
  return (
    <Modal
      open title="更正已固定提成" okText="更正" cancelText="取消" onCancel={() => { 稿.丢掉(); onClose(); }}
      okButtonProps={{ disabled: !!问题 || 金额 === 现在 || 忙, loading: 忙 }}
      onOk={async () => {
        set忙(true);
        const ok = await 跑(() => 更正实际提成(projectId, 金额, 原因), "已更正实际提成", { 报错: set错 });
        set忙(false);
        if (ok) {
          稿.存好了();
          onClose();
        }
      }}
    >
      {稿.提示}
      <div style={{ ...淡, marginBottom: 12 }}>现在的实际提成 {钱(现在)}。更正后组员按原来的比例分新金额，操作记录里留更正前后的金额和原因。保存后会告诉金额变了的人和财务</div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <span style={{ flex: "0 0 auto" }}>更正为</span>
        <AmountInput aria-label="更正后的实际提成" min={0} precision={2} style={{ width: 180 }} currency={币种} value={金额} onChange={(v) => set金额(v ?? null)} />
      </div>
      <Input.TextArea aria-label="更正原因" rows={3} maxLength={更正原因上限} showCount placeholder="更正原因（必填），比如：回款少了一笔，按实收重算" value={原因} onChange={(e) => set原因(e.target.value)} />
      <框里原因 话={错} />
    </Modal>
  );
}
