"use client";

import { DirtyMark } from "@/components/settings/SaveBar";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Space, Tooltip } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 设统计起算日期 } from "./org-actions";
import { 试算统计起算 } from "./stats-start-trial-actions";
import type { 试算行 } from "@/lib/flows/stats-start-trial";
import { 起算在今天之后 } from "@/lib/biz-core/stats-start-pure";
import { 动作出错话 } from "@/lib/stale-deploy";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

/**
 * 设置 → 组织架构 →「数据核算起始时间」（T-0220）：系统管理员填一个北京日期，建档在这天之前的项目只留存、不进数据页统计；空 = 不启用。其他能看设置的人只读。
 * 电脑、手机网页是同一个设置页组件。
 */
export default function StatsStartRow({ 日期, 能改, 现在 }: { 日期: string | null; 能改: boolean; /** 注入的时钟（测试用），不传取当前时刻 */ 现在?: Date }) {
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const [草稿, set草稿] = useState<{ 基于: string | null; 日: string } | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const [试算, set试算] = useState<{ 日: string; 行: 试算行[] } | null>(null);
  const [试忙, set试忙] = useState(false);
  const 试 = async () => {
    if (试忙) return;
    set试忙(true);
    set错(null);
    try {
      const r = await 试算统计起算(日);
      if (r.ok) set试算({ 日, 行: r.行 });
      else set错(r.error);
    } catch (e) {
      set错(动作出错话(e, "试算没成，请稍后再试"));
    } finally { set试忙(false); }
  };
  const 日 = 草稿 && 草稿.基于 === 日期 ? 草稿.日 : (日期 ?? "");
  const 改了 = 日 !== (日期 ?? "");

  const 存 = async (新: string | null) => {
    if (忙) return;
    set忙(true);
    set错(null);
    try {
      const 成了 = await 问后果(新 ? {
        题: `把数据核算起始时间设成 ${新}？`,
        后果: [
          { 标: "全员", 级: "警", 话: `全站的统计从 ${新}（北京）起算：建档在这天之前的项目 / 客户只留存，不再进数据页、复盘、渠道页（投入按投入日期）、首页各张卡、卡点 / 沟通看板和首页 AI 问数的各项数字；项目、客户名单和导出不截；提成、开票、结算不受影响` },
          ...(起算在今天之后(新, 现在 ?? new Date()) ? [{ 标: "数据页为 0", 级: "警" as const, 话: "核算起始时间在今天之后，到那天之前全站统计都为 0" }] : []),
          { 标: "能改回", 话: "随时可以改日期，或改成不启用，数字立刻按新的算" },
        ],
        是: "确认保存",
        做: async () => {
          const r = await 设统计起算日期(新);
          if (r.ok) set草稿(null);
          return r;
        },
      } : {
        题: "把数据核算起始时间改成不启用？",
        后果: [{ 标: "全员", 级: "警", 话: "全站的统计恢复成所有项目都计入" }],
        是: "确认不启用",
        做: async () => {
          const r = await 设统计起算日期(null);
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
    <div className="org-rule-sub" data-testid="org-stats-start" data-own-save="stats-start">
      <DirtyMark k="stats-start" n={能改 && 改了 ? 1 : 0} 动作="单独" />
      {后果框}
      <b className="org-hist-line">数据核算起始时间</b>
      <Tooltip title={日期 ?? "不启用"}>
        <span className="org-hist-line org-hist-from-line" data-testid="org-stats-start-value">
          {日期 ? `${日期} 起算` : "不启用"}
        </span>
      </Tooltip>
      {能改 && (
        <Space wrap className="org-hist-ctl">
          <Input data-set-id="org.stats_start" type="date" value={日} disabled={忙} aria-label="数据核算起始时间" data-testid="org-stats-start-input"
            className="org-hist-date" onChange={(e) => set草稿({ 基于: 日期, 日: e.target.value })} />
          <WhyOff why={!日期 && "现在就是不启用"}><Button data-set-id="org.act.statsstartrow2" disabled={忙 || !日期} data-testid="org-stats-start-clear" onClick={() => void 存(null)}>改成不启用</Button></WhyOff>
          <WhyOff why={!日 && "先选日期"}><Button data-set-id="org.act.statsstartrow3" disabled={忙 || 试忙 || !日} loading={试忙} data-testid="org-stats-start-trial" onClick={() => void 试()}>试算</Button></WhyOff>
          <WhyOff why={!改了 ? 没改话 : !日 && "先选日期"}><Button data-set-id="org.act.statsstartrow1" type="primary" disabled={忙 || !改了 || !日} data-testid="org-stats-start-save" onClick={() => void 存(日)}>保存</Button></WhyOff>
        </Space>
      )}
      {试算 && 试算.日 === 日 && (
        <table className="muted org-hist-note org-trial-table" data-testid="org-stats-start-trial-table" aria-label="试算（只读，还没保存）">
          <caption>按 {试算.日} 起算之后各处的数（只读，还没保存）</caption>
          <thead><tr><th>位置</th><th>现在</th><th>以后</th></tr></thead>
          <tbody>{试算.行.map((r) => <tr key={r.名}><td>{r.名}</td><td>{r.现在 ?? "—"}</td><td>{r.以后 ?? "—"}</td></tr>)}</tbody>
        </table>
      )}
      {错 && <p className="org-hist-err" role="alert">{错}</p>}
      <p className="muted org-hist-note">
        启用后所有统计一律从这个时间算起
      </p>
    </div>
  );
}
