"use client";

import { DirtyMark } from "@/components/settings/SaveBar";
import { 按时段写, type 免打扰时段 } from "@/lib/biz-core/quiet-hours";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Space } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 设历史起算日期, 预估历史起算 } from "./org-actions";
import { 动作出错话 } from "@/lib/stale-deploy";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

export type 历史起算 = {
  /** 已设的起算日期（北京，YYYY-MM-DD）；null = 不启用 */
  日期: string | null;
  /** 起算时刻已经到了（线索已经在按它计时） */
  已到: boolean;
  /** 今天（北京，YYYY-MM-DD）：只能选它以后的日期 */
  今天: string;
  /** 「超时未跟进自动转」的生效时刻（北京时间，YYYY-MM-DD HH:mm）；没记过 = null */
  生效于: string | null;
};

/** 起算时刻的统一说法（显示、确认框、说明共用）：起算日当天 08:30 起计时，遇周末、法定节假日顺延 */
const 起算说 = "当天 08:30 起计时，遇周末、节假日顺延到下一个工作日 08:30";
const 三步说 = "09:00 提醒、09:30 再提醒、10:00 转走";

const 明天 = (今天: string) => new Date(new Date(`${今天}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);

/**
 * 设置 → 组织规则 →「超时未跟进自动转」下面的「历史数据起算日期」（E-572）：
 * 系统管理员填一个北京日期就能开，空 = 不启用；其他能看设置的人只读。保存前弹确认，写明从哪天几点起算、按当前数据约多少条进计时。
 * 电脑设置页、手机网页设置页是同一个设置页组件（飞书里打开的也是它）
 */
export default function HistoryFromRow({ 值, 能改, 规则开着 = true, 免打扰时段 }: { 值: 历史起算; 能改: boolean; 规则开着?: boolean; /** 钟点照现在设的写；不给 = 默认 */ 免打扰时段?: 免打扰时段 }) {
  const router = useRouter();
  const 写 = (文: string) => 按时段写(文, 免打扰时段);
  const [问后果, 后果框] = useConsequence();
  const [草稿, set草稿] = useState<{ 基于: string | null; 日: string } | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const 日 = 草稿 && 草稿.基于 === 值.日期 ? 草稿.日 : (值.日期 ?? "");
  const 改了 = 日 !== (值.日期 ?? "");
  const 最早 = 明天(值.今天);

  const 存 = async (新: string | null) => {
    if (忙) return;
    set忙(true);
    set错(null);
    try {
      let 数: number | null = null;
      if (新) {
        const e = await 预估历史起算(新);
        if (!e.ok) { set错(e.error); return; }
        数 = e.数;
      }
      const 成了 = await 问后果(新 ? {
        题: `把历史数据起算日期设成 ${新}？`,
        后果: [
          { 标: "全员", 级: "警", 话: `${新} 起算（${写(起算说)}），负责人在该客户上一条有效沟通都没记过的历史线索开始计时，${写(三步说)}` },
          { 标: "预估", 话: 数 != null ? `按现在的数据，约 ${数} 条线索会进计时` : "线索较多，条数这会儿算不出来；起算当天会按上面的规则开始计时" },
          ...(值.已到 ? [{ 标: "已过起算日", 话: 写("改成新日期后，正在计时的历史线索先停下，到新日期 08:30 重新计时") }] : []),
          { 标: "能改回", 话: "起算日之前随时可以改日期，或清空成不启用" },
        ],
        是: "确认保存",
        做: async () => {
          const r = await 设历史起算日期(新);
          if (r.ok) set草稿(null);
          return r;
        },
      } : {
        题: "把历史数据起算改成不启用？",
        后果: [
          { 标: "全员", 级: "警", 话: "不再把历史线索拉进计时；正在计时、还没转走的历史线索会停下、不再转；已经转走的不收回" },
          { 标: "能改回", 话: "随时可以再填一个日期" },
        ],
        是: "确认不启用",
        做: async () => {
          const r = await 设历史起算日期(null);
          if (r.ok) set草稿(null);
          return r;
        },
      });
      if (成了) router.refresh();
    } catch (e) {
      set错(动作出错话(e, "没存上，请稍后再试"));
    } finally {
      set忙(false);
    }
  };

  return (
    <div className="org-rule-sub" data-testid="org-history-from" data-own-save="history-from">
      <DirtyMark k="history-from" n={能改 && 改了 ? 1 : 0} 动作="单独" />
      {后果框}
      <b className="org-hist-line">历史数据起算日期</b>
      <span className="org-hist-line org-hist-from-line" title={值.日期 ?? "不启用"} data-testid="org-history-from-value">
        {值.日期 ? `${值.日期} 起算 · ${值.已到 ? "已到" : "未到"}` : "不启用"}
      </span>
      {能改 && (
        <Space wrap className="org-hist-ctl">
          <Input data-set-id="org.history_from" type="date" min={最早} value={日} disabled={忙} aria-label="历史数据起算日期" data-testid="org-history-from-input"
            className="org-hist-date" onChange={(e) => set草稿({ 基于: 值.日期, 日: e.target.value })} />
          <WhyOff why={!值.日期 && "现在就是不启用"}><Button data-set-id="org.act.historyfromrow2" disabled={忙 || !值.日期} data-testid="org-history-from-clear" onClick={() => void 存(null)}>改成不启用</Button></WhyOff>
          <WhyOff why={!改了 ? 没改话 : !日 && "先选日期"}><Button data-set-id="org.act.historyfromrow1" type="primary" disabled={忙 || !改了 || !日} data-testid="org-history-from-save" onClick={() => void 存(日)}>保存</Button></WhyOff>
        </Space>
      )}
      {错 && <p className="org-hist-err" role="alert">{错}</p>}
      <p className="muted org-hist-note">
        {能改 ? "只能选今天以后的日期，留空 = 不启用。" : ""}
        {规则开着 ? "" : "规则关着：到日期也不计时；之后打开规则，历史线索从打开那一刻起计时。"}
        到起算日（{写(起算说)}），负责人在该客户上一条有效沟通都没记过的历史线索开始计时，{写(三步说)}。
      </p>
      <span className="muted org-hist-line org-hist-since" title={值.生效于 ?? "—"} data-testid="org-history-since">
        自动转的生效时刻（北京时间）：{值.生效于 ?? "—"}
      </span>
    </div>
  );
}
