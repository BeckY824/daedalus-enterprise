"use client";

import { useSaved } from "@/lib/settings-draft";
import { CardSave } from "@/components/settings/SaveBar";
import { 规则名话 } from "@/lib/biz-core/rules-table";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 空值符 } from "@/lib/empty-value";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { 连着才刷新 } from "@/lib/refresh-online";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Card, InputNumber, Segmented, Switch, Tag } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 设配额, 设自动分配参与, 存回收上限设置, 解除回收暂停动作, type 分配情况, type 回收上限块, type 回收暂停成员 } from "@/actions/lead-assign-actions";
// lead-assign 那边连着库，这里只拿类型
import type { 参与状态 } from "@/lib/biz-core/lead-assign";
import type { 回收次数 } from "@/lib/enterprise/recycle-cap";
import { 动作出错话 } from "@/lib/stale-deploy";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { 真回车 } from "@/lib/enter-key";
import LeadAssignFilter, { 不筛, 筛名单, type 名单条件 } from "./LeadAssignFilter";

const 参与选项: 参与状态[] = ["允许", "暂停", "禁止"];
/** 和 assign-eta.ts 估算说明 同一句（那边连着库，这里不 import 值） */
const 估算说明 = "这是估算：指定分配、有人暂停或新同事加入都会让它变";
/** 「前面约几条」那一格 */
const 轮到格 = (x: 分配情况[number]["轮到"]) => (!x ? 空值符 : x === "暂无法估算" ? "暂无法估算" : x.数 === 0 ? "下一条就轮到" : `约 ${x.数} 条`);

/**
 * 设置 → 组织架构 →「线索分配」（企业版 D-38，规则「线索分配和配额」开着才出现）。
 * 一屏看每个能接线索的人：业务线、本月已分 / 配额、当前持有、参与没参与自动分配。
 * - 配额：默认他的直属上级、虚线上级和老板能改，「后台设置谁能改」里可以再勾总管理员等（B2 第 6 条）；空着 = 手动分不限，但不参与自动分配（10-25），0 也不分。
 * - 参与：允许 / 暂停 / 禁止三态（10-26），系统管理员能改（11-01 A9）；暂停 = 暂时不参与、可随时恢复（一键恢复为允许），禁止 = 不参与；
 *   两种都不进自动分配轮转，手动分配照常。市场管理（客户 11-21 选 A）单有一栏「线索分配」，只能在允许 / 暂停之间拨，
 *   已经禁止的人那一格灰着（禁止只有系统管理员能设、能改）；每行能选哪几态看服务端给的 参与可选。
 * - 不限额（10-30）：规则里选了「不设配额」，配额不起作用：配额框灰掉、不显示满额，设过的数留着，关掉照旧。
 * - 前面约几条（11-18 客户定第 2 题 A，assign-eta.ts）：按自动分配挑人规则估的「再分几条轮到他」；分配线索的人、总管理看全部，
 *   销售管理只看本组，别的行、不参加自动分配的人写「—」；系统里还没有分配记录写「暂无法估算」。
 */
export default function LeadAssignCard({ rows, 不限额: 不设配额 = false, 只拨暂停 = false, 回收上限 = null, 仅回收暂停 = null, 表外暂停们 = [], 规则没限额 = false }: {
  rows: 分配情况;
  /** 「线索分配」规则关着：只摆回收上限块和被暂停成员的确认恢复行（暂停照样生效，入口不能跟着关），不摆配额表；null = 正常 */
  仅回收暂停?: 回收暂停成员[] | null;
  /** 规则开着时：不在成员表里（不是销售）却被暂停的人，另列一段给确认恢复（T-0880） */
  表外暂停们?: 回收暂停成员[];
  /** 没开通每人每月限额（T-0834）：规则关着时没有成员行带标记，由外面说 */
  规则没限额?: boolean;
  /** 回收次数上限设置块（E-926）：系统管理员可改、市场管理只读；null = 不摆（销售管理的「线索配额」栏不摆） */
  回收上限?: 回收上限块 | null;
  不限额?: boolean;
  /** 市场管理那一栏「线索分配」（客户 11-21 选 A）：只能暂停 / 允许，右上角写明禁止只有系统管理员能改 */
  只拨暂停?: boolean;
}) {
  const router = useRouter();
  // 没开通每人每月限额（付费，T-0813）：服务端每行带标记，这张卡一个「配额」字都不出现
  const 没限额 = rows.some((r) => r.不显配额);
  const 不限额 = 不设配额 || 没限额;
  // 就地提示（PR9：不弹顶部 message）
  const [就地, 提示条] = useSettingsNote();
  const [忙, set忙] = useState<string | null>(null);
  // 正在改的配额：失焦或回车才存
  const [草稿, set草稿] = useState<Record<string, number | null>>({});
  // 刚选的参与状态：存成功后和新数据一起换掉，不先弹回旧值（10-25 质量：连着拨要刷新才对）
  const [拨了, set拨了] = useState<Record<string, 参与状态>>({});
  // 存好到新数据回来之前整张表都别动：这时候页面上还是旧数
  const [刷新中, 开始刷新] = useTransition();
  const 能改参与 = rows.some((r) => r.能改参与);
  // 通知里的「确认恢复」链到这里并高亮那一行（?highlight=<userId>），不另做弹框页
  const 高亮 = useSearchParams().get("highlight");
  const 高亮行 = useRef<HTMLTableRowElement | null>(null);
  const [条件, set条件] = useState<名单条件>(不筛);
  useEffect(() => { 高亮行.current?.scrollIntoView?.({ block: "center" }); }, [高亮]);
  // 回收次数上限设置块的草稿
  const [上限草稿, set上限草稿] = useState<{ 超时: number | null; 沉睡: number | null; 能自领公海: boolean } | null>(null);
  // 回收次数上限、配额框改了还没存：离开这一组先弹离开提示
  // 上限草稿与现值逐项相同（改了又改回去）不算脏
  const [上限底, 记上限] = useSaved(回收上限 ? { 超时: 回收上限.超时, 沉睡: 回收上限.沉睡, 能自领公海: 回收上限.能自领公海 } : null);
  const 上限脏 = !!上限草稿 && !!上限底 && (上限草稿.超时 !== 上限底.超时 || 上限草稿.沉睡 !== 上限底.沉睡 || 上限草稿.能自领公海 !== 上限底.能自领公海);
  useDirtyMark("quota-recycle-cap", 上限脏 ? 1 : 0, { 名: "回收次数上限", 存: () => 存上限(), 弃: () => set上限草稿(null) });
  // 配额格是行内改（离开格子就存）：只管离开提示，浮条不接
  useDirtyMark("quota-inline", Object.keys(草稿).length);
  const 上限值 = 上限草稿 ?? 上限底;

  const 清 = (id: string) => {
    set草稿(({ [id]: _, ...别的 }) => 别的);
    set拨了(({ [id]: _, ...别的 }) => 别的);
  };
  const 跑 = async (id: string, f: () => Promise<{ ok: boolean; error?: string }>, 成了: string) => {
    set忙(id);
    let ok = false;
    let 因 = "没改成，请稍后再试";
    try {
      const r = await f();
      ok = r.ok;
      if (!r.ok) 就地.error((因 = r.error ?? 因));
      else 就地.success(成了);
    } catch (出错) {
      就地.error((因 = 动作出错话(出错, 因)));
    } finally {
      set忙(null);
      // 成了：草稿和新数据同一个过渡里换，新数据到了才一起显示。
      // 没成：配额格马上退回页面上的值（单格、错误提示就在旁边，退回后与页面一致、不留脏标记）；
      // 回收上限块是三项一起填的，保存失败要保留草稿和脏标记，别冲掉用户刚填的
      if (ok) 开始刷新(() => { 连着才刷新(router); 清(id); });
      else if (id !== "__cap") 清(id);
    }
    return ok ? { ok: true } : { ok: false, error: 因 };
  };

  const 存配额 = (r: 分配情况[number]) => {
    if (忙 || 刷新中 || !(r.userId in 草稿)) return;
    const v = 草稿[r.userId];
    if (v === r.设的配额) return set草稿(({ [r.userId]: _, ...别的 }) => 别的);
    void 跑(r.userId, () => 设配额(r.userId, v), v === null ? `${r.name} 的配额清空了，不再参与自动分配` : `${r.name} 的配额改成每月 ${v} 条`);
  };

  const 存上限 = () => {
    if (!上限草稿 || 忙 || 刷新中) return { ok: false, error: "上一下还在存" };
    const 交 = 上限草稿;
    return 跑("__cap", () => 存回收上限设置(交), "回收次数上限存好了").then((r) => {
      if (r.ok) {
        记上限(交);
        set上限草稿((x) => (x === 交 ? null : x));
      }
      return r;
    });
  };

  const [问后果, 后果框] = useConsequence();
  const 回收暂停格 = (userId: string, name: string, 停: { 本月次数: 回收次数; 能确认恢复: boolean; 由: "直属上级" | "系统管理员" }) => (
    <span className="org-recycle-paused-row">
      <Tag color="error" className="org-recycle-tag" data-testid={`org-lead-recycle-paused-${userId}`}
        title={`本月被系统收回：超时 ${停.本月次数.超时} 次、沉睡 ${停.本月次数.沉睡} 次`}>暂停（回收次数已满）</Tag>
      {停.能确认恢复 ? (
        <Button data-set-id="quota.act.leadassigncard1" size="small" type="link" disabled={忙 !== null || 刷新中} data-testid={`org-lead-recycle-resume-${userId}`} onClick={() => void 问后果({
          题: `确认恢复「${name}」？`,
          后果: [{ 标: "之后", 话: "恢复后本月从现在起重新计数" }],
          是: "确认恢复", 危: false, 做: () => 跑(userId, () => 解除回收暂停动作(userId), `${name} 已恢复，本月从现在起重新计数`),
        })}>确认恢复</Button>
      ) : (
        <span className="muted" data-testid={`org-lead-recycle-wait-${userId}`}>等{停.由}确认</span>
      )}
    </span>
  );

  const 暂停名单 = (们: 回收暂停成员[]) => (
    <ul className="org-recycle-only-list">
      {们.map((m) => (
        <li key={m.userId} data-testid={`org-lead-assign-${m.userId}`} ref={m.userId === 高亮 ? (el) => { 高亮行.current = el as unknown as HTMLTableRowElement | null; } : undefined}
          className={m.userId === 高亮 ? "org-lead-assign-highlight" : undefined} data-highlight={m.userId === 高亮 ? "1" : undefined}>
          <span className="org-lead-assign-name" title={m.name}>{m.name}</span>{回收暂停格(m.userId, m.name, m)}
        </li>
      ))}
    </ul>
  );
  // 成员表里一个人都没有、只为表外暂停的人摆出来：不摆空表和配额说明
  const 不摆表 = !!仅回收暂停 || (rows.length === 0 && 表外暂停们.length > 0);
  const 筛出 = 筛名单(rows, 条件);

  return (
    <Card id="lead-assign" title={仅回收暂停 ? "回收次数上限" : "分配上限"} data-testid="org-lead-assign" data-set-find="配额">
      {/* 11-21 r30：这句原放在卡片头右侧 extra，390 宽把标题挤成「线.」→ 挪进正文第一行 */}
      {仅回收暂停 ? null : 只拨暂停 ? <p className="muted" data-testid="org-lead-pause-only">你能暂停 / 恢复；「禁止」只有系统管理员能改</p>
        : !能改参与 && <p className="muted">参与状态只有系统管理员能改（市场管理能暂停 / 恢复）</p>}
      {提示条}
      {回收上限 && 上限值 && (
        <div className="org-recycle-cap" data-testid="org-recycle-cap">
          <p className="muted org-recycle-cap-note">
            回收次数上限（按自然月数、每月归零）：被系统收回（超时转走 / 沉睡进公海）的次数满了就暂停接收新客户和分配，不会自动恢复，由他的直属上级确认恢复（没有直属上级时系统管理员确认）。留空 = 不限。改次数只管以后的收回：不会当场暂停谁，已暂停的也不会因此恢复；本月已收回的次数会算进去。
          </p>
          <span className="org-recycle-cap-row">
            <span>超时转走每月</span>
            <InputNumber data-set-id="quota.recycle_cap.overdue" size="small" min={1} max={999} precision={0} placeholder="不限" className="org-recycle-cap-num" aria-label="超时转走每月上限" disabled={!回收上限.能改}
              value={上限值.超时} onChange={(v) => set上限草稿({ ...上限值, 超时: typeof v === "number" ? v : null })} data-testid="org-recycle-cap-overdue" />
            <span>次</span>
            <span>沉睡进公海每月</span>
            <InputNumber data-set-id="quota.recycle_cap.sleep" size="small" min={1} max={999} precision={0} placeholder="不限" className="org-recycle-cap-num" aria-label="沉睡进公海每月上限" disabled={!回收上限.能改}
              value={上限值.沉睡} onChange={(v) => set上限草稿({ ...上限值, 沉睡: typeof v === "number" ? v : null })} data-testid="org-recycle-cap-sleep" />
            <span>次</span>
            <span>暂停期间可自己去公海领</span>
            <Switch data-set-id="quota.recycle_cap.self_claim" size="small" aria-label="暂停期间可自己去公海领" disabled={!回收上限.能改} checked={上限值.能自领公海}
              onChange={(v) => set上限草稿({ ...上限值, 能自领公海: v })} data-testid="org-recycle-cap-self-claim" />
            {回收上限.能改
              ? <CardSave><WhyOff why={!上限草稿 && 没改话}><Button data-set-id="quota.act.leadassigncard2" size="small" type="primary" disabled={!上限草稿 || 忙 !== null || 刷新中} onClick={() => void 存上限()} data-testid="org-recycle-cap-save">保存</Button></WhyOff></CardSave>
              : <span className="muted" data-testid="org-recycle-cap-readonly">只有系统管理员能改</span>}
          </span>
        </div>
      )}
      {仅回收暂停 && (
        <div data-testid="org-recycle-only">
          <p className="muted">「{规则名话("线索分配", 规则没限额)}」规则没开：{规则没限额 ? "" : "配额和"}自动分配先不用，但回收次数已满的暂停照样生效，下面能确认恢复。</p>
          {仅回收暂停.length === 0 ? <p className="muted" data-testid="org-recycle-only-empty">现在没有因回收次数已满而暂停的人</p> : 暂停名单(仅回收暂停)}
        </div>
      )}
      {表外暂停们.length > 0 && (
        <div data-testid="org-recycle-outside">
          <p className="muted">不接线索、但回收次数已满被暂停接收的成员：</p>
          {暂停名单(表外暂停们)}
        </div>
      )}
      {不摆表 ? null : 不限额 ? (
        <p className="muted" data-testid="org-lead-no-quota-note">
          {没限额 ? "" : "现在是「不设配额」："}自动分配在 线索 页点「自动分配」，挑参与的人里本月白天已分最少的（夜间、休息日接的不算在内），一样多先给最早进分配池的{没限额 ? "" : "；配额不起作用，手动分也不查满额"}。
          「参与」选暂停或禁止的人照样不自动分给他。暂停 = 不接收任何新的客户、项目、线索（转让、公海分配、自己领、自己新建都不行），撤回和退回不受影响；禁止 = 不参加自动分配、不能被指定。{没限额 ? "" : "下面的配额先灰着、数留着，系统管理员在组织规则里关掉「不设配额」就照旧按配额分。"}分配数每月 1 日清零，持有数不清。
          分给他的线索最终判成无效的、他豁免的，都记「待补 N」：下一条自动分配在合格的人里优先补发给他，多人待补按记上的先后，用掉为止；
          补发写在本月已分后面的「另补 M」里，不算本月已分、不影响轮转（本轮正常轮到他照常给），判无效那条照算、不退。
          白天分的按「本月白天分到的最少」轮流；夜间、周末、节假日来的线索单独轮流，谁上一次夜间 / 休息日分到的时间最早先给谁、没分到过的最先，不影响白天的轮次{没限额 ? "" : "，但算进配额"}。
        </p>
      ) : (
      <p className="muted">
        自动分配在 线索 页点「自动分配」：挑参与的、填了配额、本月没分满的人里「本月白天已分 ÷ 配额」比例（白天分到的条数占配额的几成，夜间、休息日接的不算在内）最低的，比例一样先给最早进分配池的。
        没填配额（或填 0）的人不参与自动分配。「参与」：暂停 = 不接收任何新的客户、项目、线索（转让、公海分配、自己领、自己新建都不行），撤回和退回不受影响，可随时恢复；禁止 = 不参加自动分配、不能被指定。手动分配不看配额。分配数每月 1 日清零，持有数不清。
        分给他的线索最终判成无效的、他豁免的，都记「待补」：下一条自动分配在合格的人里优先补发给他（分满了也补），补发写在「另补」里、不算本月已分、不占配额；
        判无效那条照算、不退。配额后面的 +N 是 11-20 之前判无效加的配额。
        白天分的按「本月白天分到的最少」轮流；夜间、周末、节假日来的线索单独轮流，谁上一次夜间 / 休息日分到的时间最早先给谁、没分到过的最先，不影响白天的轮次，但算进配额。
      </p>
      )}
      {!不摆表 && <>
      <p className="muted org-lead-eta-note" data-testid="org-lead-eta-note">「前面约几条」= 按自动分配挑人的规则、按现在的数估的再分几条轮到他。{估算说明}。</p>
      <LeadAssignFilter 条件={条件} 改={set条件} 筛出={筛出.length} 共={rows.length} />
      <div className="org-lead-list">
        <table className="org-field-perm org-lead-assign">
          <thead>
            <tr>
              <th>姓名</th>
              <th>部门路径</th>
              <th>业务线</th>
              <th>参与自动分配</th>
              <th>本月已分</th>
              {没限额 ? null : <th>配额</th>}
              <th>当前持有</th>
              <th title={估算说明}>前面约几条</th>
            </tr>
          </thead>
          <tbody>
            {筛出.map((r) => {
              const 满 = !不限额 && r.配额 !== null && r.已分 >= r.配额;
              return (
                <tr key={r.userId} data-testid={`org-lead-assign-${r.userId}`} ref={r.userId === 高亮 ? 高亮行 : undefined}
                  className={r.userId === 高亮 ? "org-lead-assign-highlight" : undefined}
                  data-highlight={r.userId === 高亮 ? "1" : undefined}>
                  <th scope="row"><span className="org-lead-assign-name" title={r.name}>{r.name}</span></th>
                  <td data-label="部门" className="org-lead-dept" data-testid={`org-lead-dept-${r.userId}`}>{r.部门路径 || 空值符}</td>
                  <td data-label="业务线">{r.bothLines ? "两边都做" : r.line ?? "没设"}</td>
                  <td data-label="参与自动分配" className="org-lead-part">
                    {r.只看某人 ? <span className="muted" data-testid={`org-lead-watch-${r.userId}`}>不参与：设了「只看某人」，不分给他</span> : (() => {
                      const 现在 = r.userId in 拨了 ? 拨了[r.userId] : r.参与状态;
                      const 不能动 = !r.能改参与 || 忙 !== null || 刷新中;
                      // 这一行能选的几态（市场管理只有允许 / 暂停）；一态都不能选的照三态摆出来、灰着，看得见现在是什么
                      const 可选 = r.参与可选.length && r.参与可选.includes(现在) ? r.参与可选 : 参与选项;
                      const 灰话 = !r.能改参与 && 只拨暂停 && 现在 === "禁止" ? "「禁止」只有系统管理员能改" : undefined;
                      const 改成 = (v: 参与状态) => {
                        if (v === 现在) return;
                        set拨了((x) => ({ ...x, [r.userId]: v }));
                        const 说 = v === "允许" ? `${r.name} 恢复参与自动分配` : v === "暂停" ? `${r.name} 已暂停：不接收任何新的客户、项目、线索，可随时恢复` : `${r.name} 已禁止：不参加自动分配、不能被指定`;
                        void 跑(r.userId, () => 设自动分配参与(r.userId, v), 说);
                      };
                      return (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <Segmented data-set-id="assign.auto" size="small" options={可选} value={现在} disabled={不能动} title={灰话}
                            aria-label={`${r.name} 参与自动分配`} data-testid={`org-lead-auto-${r.userId}`}
                            onChange={(v) => 改成(v as 参与状态)} />
                          {现在 === "暂停" && (
                            <>
                              <Tag color="processing" style={{ marginInlineEnd: 0 }} data-testid={`org-lead-paused-${r.userId}`}>可随时恢复</Tag>
                              {r.能改参与 && (
                                <Button data-set-id="quota.act.leadassigncard1" size="small" type="link" disabled={不能动} data-testid={`org-lead-resume-${r.userId}`}
                                  onClick={() => 改成("允许")}>恢复</Button>
                              )}
                            </>
                          )}
                        </span>
                      );
                    })()}
                    {r.回收暂停 && 回收暂停格(r.userId, r.name, r.回收暂停)}
                    {!不限额 && r.参与 && r.配额 === null && (
                      <span className="muted" style={{ marginInlineStart: 8 }} data-testid={`org-lead-noquota-${r.userId}`}>没填配额，不参与自动分配</span>
                    )}
                  </td>
                  <td data-label="本月已分">
                    <span className="org-lead-assign-quota">
                      <span>{r.已分}{r.另补 > 0 && <span className="muted" title="判无效补发的，不算进本月已分、不影响轮转" data-testid={`org-lead-extra-${r.userId}`}>（另补 {r.另补}）</span>}{r.夜间 > 0 && <span className="muted" data-testid={`org-lead-night-${r.userId}`}>（其中夜间、休息日 {r.夜间}）</span>}</span>
                      {满 && <Tag color="warning" style={{ marginInlineEnd: 0 }}>满额</Tag>}
                      {r.待补 > 0 && (
                        <span className="muted" title={`有 ${r.待补} 条待补（分给他的线索最终判了无效、或他豁免记的），下一条自动分配优先补发给他（补发不算本月已分），用掉为止`} data-testid={`org-lead-makeup-${r.userId}`}>
                          待补 {r.待补}
                        </span>
                      )}
                    </span>
                  </td>
                  {没限额 ? null : (
                  <td data-label="配额">
                    <span className="org-lead-assign-quota">
                      {r.能设配额 ? (
                        <InputNumber data-set-id="quota.person" size="small" min={0} max={10000} precision={0} placeholder="没填" style={{ width: 84 }}
                          aria-label={`${r.name} 的每月配额`} disabled={不限额 || 忙 === r.userId || 刷新中}
                          title={不限额 ? "现在不设配额，配额不起作用" : undefined}
                          value={r.userId in 草稿 ? 草稿[r.userId] : r.设的配额}
                          onChange={(v) => set草稿((d) => ({ ...d, [r.userId]: typeof v === "number" ? v : null }))}
                          onBlur={() => 存配额(r)} onPressEnter={(e) => 真回车(e) && 存配额(r)} />
                      ) : (
                        <span className={不限额 ? "muted" : undefined}>{r.设的配额 ?? 空值符}</span>
                      )}
                      {!不限额 && r.加额 > 0 && (
                        <span className="muted" title={`本月有 ${r.加额} 条线索最终判成无效，配额多给 ${r.加额} 条，下月清零`} data-testid={`org-lead-bonus-${r.userId}`}>
                          +{r.加额}
                        </span>
                      )}
                    </span>
                  </td>
                  )}
                  <td data-label="当前持有">{r.持有}{(r.待认领 ?? 0) > 0 ? <sup className="muted" title={`另有 ${r.待认领} 个待认领，不算持有`} data-testid={`org-lead-pending-${r.userId}`}> 待认领 {r.待认领}</sup> : null}</td>
                  <td className="org-lead-eta" data-label="前面约几条" data-testid={`org-lead-eta-${r.userId}`} title={r.轮到 ? 估算说明 : undefined}>{轮到格(r.轮到)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {筛出.length === 0 && rows.length > 0 && <p className="muted" data-testid="org-lead-none">没有符合的人，改一下搜索或筛选</p>}
      </div>
      </>}
      {后果框}
    </Card>
  );
}
