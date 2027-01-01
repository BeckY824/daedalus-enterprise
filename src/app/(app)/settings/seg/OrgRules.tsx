"use client";

import SinceLines, { 超时转起算行 } from "../SinceLines";
import { useState } from "react";
import { Card, InputNumber, Switch } from "antd";
import { 最多豁免次数, 是豁免次数, 没这项话 } from "@/lib/enterprise/lead-giveup-core";
import { 设豁免次数 } from "../exempt-actions";
import { 最多顺延次数, 是顺延次数 } from "@/lib/enterprise/no-reach-max";
import { 设顺延次数 } from "../no-reach-actions";
import { 规则, 规则名们, 默认开的规则, 关掉后果, 规则名话, 规则说明话, type 规则名 } from "@/lib/biz-core/rules-table";
import { 父关着打不开 } from "@/lib/enterprise/switch-table";
import { 规则开关 } from "@/lib/enterprise/rule-switch-map";
import { 设规则 } from "../org-actions";
import HistoryFromRow from "../HistoryFromRow";
import QuietHoursRow from "./QuietHoursRow";
import { 按时段写 } from "@/lib/biz-core/quiet-hours";
import type { OrgCtx } from "./org-shared";
import { LastLine } from "../SegExtras";
import { DescLine, GoDetail } from "./SwitchDesc";
import { useFlip } from "@/components/settings/use-flip";

/** 开关的 data-testid：第一条沿用老名字，E2E 在用 */
/** 每条规则外层 div 的锚（注册表 org.rule.<key 末段>）：搜索 / 地址 # 跳过来滚到这一条并闪一下 */
const 规则锚: Record<规则名, string> = { 按组织看客户: "org.rule.org_scope", 线索分配: "org.rule.lead_assign", 字段权限: "org.rule.field_perm", 市场复核: "org.rule.market_review", 超时自动转: "org.rule.reply_overdue", 免打扰: "org.rule.quiet_hours", 周末白天计时: "org.rule.weekend_clock", 共享确认: "org.rule.share_confirm", 退回前判断: "org.rule.return_judge", 主动放弃: "org.rule.lead_giveup", 没联系上顺延: "org.rule.no_reach", 无意义沟通拦: "org.rule.block_meaningless", 短句AI看意思: "org.rule.short_judge", WhatsApp要手机号: "org.rule.wa_need_phone" };
const 规则testid: Record<规则名, string> = { 按组织看客户: "org-rule-scope", 线索分配: "org-rule-lead-assign", 字段权限: "org-rule-field-perm", 市场复核: "org-rule-market-review", 超时自动转: "org-rule-reply-overdue", 主动放弃: "org-rule-lead-giveup", 没联系上顺延: "org-rule-no-reach", 无意义沟通拦: "org-rule-block-meaningless", 短句AI看意思: "org-rule-short-judge", WhatsApp要手机号: "org-rule-wa-need-phone", 免打扰: "org-rule-quiet-hours", 周末白天计时: "org-rule-weekend-clock", 共享确认: "org-rule-share-confirm", 退回前判断: "org-rule-return-judge" };
/** 「线索分配」下的子项「不设配额」：默认跟在父开关下面；线索分配一段里单摆在第③步（T-1090） */
export function 不设配额行({ ctx, 子 = false }: { ctx: OrgCtx; 子?: boolean }) {
  const { 能改, 忙, 不设配额, 拨不设 } = ctx;
  return (
    <div className={子 ? "org-rule org-rule-sub" : "org-rule"}>
      <Switch data-set-id="org.rule.no_quota" size="small" checked={不设配额} disabled={!能改 || 忙("不设配额")} aria-label="不设配额（人人参与、不限额）"
        data-testid="org-rule-lead-no-quota" onChange={(v) => void 拨不设(v)} />
      <span className="org-rule-name">不设配额（人人参与、不限额）</span>
      <LastLine k="no_quota" 值={不设配额} />
      <DescLine 文="开了以后：自动分配在参与的销售里挑本月白天已分最少的，一样多先给最早进分配池的；手动分也不查满额。设过的配额留着，关掉就照旧按配额分。" />
    </div>
  );
}

/** 裸 = 只出规则行、不带卡片标题（线索分配 5 步里用）；不摆不设 = 「不设配额」另摆 */
export default function OrgRulesCard({ ctx, 题 = "组织规则", 只: 只摆, 裸, 不摆不设, 只拨 }: { ctx: OrgCtx; 题?: string; 只?: readonly 规则名[]; 裸?: boolean; 不摆不设?: boolean; /** 「功能开关」页：只出开关行，明细设置留在原段，给一个过去的链接 */ 只拨?: boolean }) {
  const { value, 能改, 忙, 占, 刷新, 问后果, 只看, 跑, 就地 } = ctx;
  // 豁免次数没存（填得不对 / 服务端没成）：换 key 重画，框里还原成页面上的原值
  const [次数还原, set次数还原] = useState(0);
  const 存次数 = async (填的: string) => {
    const n = 填的.trim() ? Number(填的) : NaN, 原 = value.豁免!.次数;
    if (n === 原) return;
    if (!是豁免次数(n)) 就地.error(`每人每月次数填 1 到 ${最多豁免次数} 的整数，没保存，已还原成 ${原} 次`);
    else if (await 跑("豁免次数", () => 设豁免次数(n, 原), `每人每月豁免改成 ${n} 次`)) return;
    set次数还原((x) => x + 1);
  };
  const [顺延还原, set顺延还原] = useState(0);
  const 存顺延次数 = async (填的: string) => {
    const n = 填的.trim() ? Number(填的) : NaN, 原 = value.顺延次数!;
    if (n === 原) return;
    if (!是顺延次数(n)) 就地.error(`次数填 1 到 ${最多顺延次数} 的整数，没保存，已还原成 ${原} 次`);
    else if (await 跑("顺延次数", () => 设顺延次数(n, 原), `没联系上多给半小时改成最多 ${n} 次`)) return;
    set顺延还原((x) => x + 1);
  };
  /** 说明里的钟点照现在设的免打扰时段写 */
  const 说明 = (名: 规则名) => 按时段写(规则说明话(名, value.没限额), value.免打扰时段);
  // 确认后先按拨的显示，不等服务端
  const [显, 先变] = useFlip();
  const 开着 = (名: 规则名) => 显(value.规则开着[名], 名);
  /**
   * 组织规则开关（原型 st.switch，P-界面-40「组织规则开关」= 后果框）：影响全员，先说清后果再生效，不确认不动；
   * 只这一个开关在等，不锁整页：忙只算这一个开关（规则-名）
   */
  const 拨 = async (名: 规则名, v: boolean) => {
    const 键 = `规则-${名}`;
    if (忙(键)) return;
    占(键, true);
    const 成了 = await 问后果({
      题: `${v ? "打开" : "关掉"}「${规则名话(名, value.没限额)}」？`,
      后果: [
        { 标: "全员", 级: "警", 话: v ? 说明(名) : 关掉后果[名] ?? `关掉以后不再按「${规则名话(名, value.没限额)}」管，所有人回到没开时的样子` },
        { 标: "能改回", 话: "随时可以再拨回来，已有的客户、项目、记录不会删" },
      ],
      是: v ? "确认打开" : "确认关掉",
      危: !v,
      做: () => 先变(value.规则开着[名], v, () => 设规则(v, 名), 名),
    });
    占(键, false);
    if (成了) 刷新(键);
  };
  const 行们 = (
    <>
        {/* 每条：开关 + 名字一行，说明在下面（globals.css .org-rule：电脑上说明缩进对齐名字，手机 390 宽下说明占满整行、不挤成一窄列） */}
        <div className="org-rules">
          {规则名们.filter((n) => !只摆 || 只摆.includes(n)).map((名) => {
            // 「主动放弃」跟着「线索分配和配额」（设置开关 11-23）：父开关关着只拦「打开」，开着的照样能关
            const 打不开 = 名 === "主动放弃" && !开着("线索分配") && !开着(名);
            const 不起作用 = 名 === "主动放弃" && !开着("线索分配") && 开着(名);
            // 豁免（付费，T-0737）：授权没含就灰着，存过开的也不起作用（还能关掉）
            const 没买 = 名 === "主动放弃" && value.豁免?.可用 === false;
            return (
            <div className={`org-rule${名 === "主动放弃" ? " org-rule-kid" : ""}${打不开 || 不起作用 ? " org-rule-off" : ""}`} key={名} data-set-id={规则锚[名]}>
              <Switch data-set-id="org.rule.switch" checked={开着(名)} disabled={!能改 || 忙(`规则-${名}`) || 打不开 || (没买 && !开着(名))} aria-label={规则名话(名, value.没限额)} data-testid={规则testid[名]}
                title={没买 ? 没这项话 : 打不开 ? 父关着打不开(规则名话("线索分配", value.没限额)) : undefined}
                onChange={(v) => void 拨(名, v)} />
              <b className="org-rule-name">{规则名话(名, value.没限额)}</b>
              <DescLine 文={说明(名)} />
              <LastLine k={规则开关[名]} 值={value.规则开着[名]} />
              {没买 && <p className="org-rule-say org-rule-lock" role="note" data-testid="org-rule-lead-giveup-none">{没这项话}{开着(名) ? "；现在开着不起作用，可以关掉" : ""}</p>}
              {!没买 && (打不开 || 不起作用) && (
                <p className="org-rule-say org-rule-lock" role="note">
                  {父关着打不开(规则名话("线索分配", value.没限额))}{不起作用 ? "；现在开着不起作用，可以关掉" : "，现在打不开"}
                </p>
              )}
              {只拨 ? (名 === "超时自动转" || 名 === "免打扰" || 名 === "主动放弃" || 名 === "没联系上顺延") && <GoDetail 锚={规则锚[名]} tab="lead" /> : <>
              {名 === "超时自动转" && value.起算时刻 && <SinceLines 行们={超时转起算行(value.起算时刻, false)} 关着={!开着(名)} />}
              {名 === "超时自动转" && value.历史起算 && <HistoryFromRow 值={value.历史起算} 能改={能改} 规则开着={开着(名)} 免打扰时段={value.免打扰时段} />}
              {名 === "免打扰" && value.免打扰时段 && <QuietHoursRow ctx={ctx} 值={value.免打扰时段} />}
              {名 === "主动放弃" && !没买 && 开着(名) && value.豁免 && (
                <div className="org-rule org-rule-sub">
                  <span className="org-rule-name">每人每月</span>
                  {/* 不给 min / max / precision：给了 antd 会把 15 悄悄改成 10，提示就出不来 */}
                  <InputNumber data-set-id="org.rule.lead_giveup_monthly" key={`${value.豁免.次数}-${次数还原}`} size="small" defaultValue={value.豁免.次数} disabled={!能改 || 忙("豁免次数")}
                    aria-label="每人每月豁免次数" data-testid="org-rule-lead-giveup-monthly"
                    onBlur={(e) => void 存次数(e.target.value)} />
                  <span className="org-rule-name">次</span>
                  <p className="muted org-rule-say">1 到 {最多豁免次数} 次，按北京自然月算；改了立即生效，按本月已经用掉的次数比。</p>
                </div>
              )}
              {名 === "没联系上顺延" && 开着(名) && value.顺延次数 != null && (
                <div className="org-rule org-rule-sub">
                  <span className="org-rule-name">多给半小时，最多</span>
                  <InputNumber data-set-id="org.rule.no_reach_max" key={`${value.顺延次数}-${顺延还原}`} size="small" defaultValue={value.顺延次数} disabled={!能改 || 忙("顺延次数")}
                    aria-label="没联系上多给半小时的次数" data-testid="org-rule-no-reach-max"
                    onBlur={(e) => void 存顺延次数(e.target.value)} />
                  <span className="org-rule-name">次</span>
                  <p className="muted org-rule-say">1 到 {最多顺延次数} 次，同一条线索、同一位负责人分别算；改了立即生效。</p>
                </div>
              )}
              </>}
              {名 === "线索分配" && !不摆不设 && 开着(名) && value.线索不设配额 != null && <不设配额行 ctx={ctx} 子 />}
            </div>
            );
          })}
        </div>
    </>
  );
  if (裸) return 行们;
  return (
      <Card title={题} extra={只看} data-testid="org-rules">
        {(!只摆 || 只摆.includes("按组织看客户")) && <p className="muted">每条规则单独开关，除了{默认开的规则.map((n) => `「${规则[n].名}」`).join("")}都默认关着：关着时按原来的方式看客户。先在「成员与部门」把部门和上级填好再打开。</p>}
        {行们}
      </Card>
  );
}
