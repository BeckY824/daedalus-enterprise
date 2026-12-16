"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Space, Tooltip } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 设统计起算日期 } from "./org-actions";
import { 起算在今天之后 } from "@/lib/enterprise/stats-start-pure";
import { 动作出错话 } from "@/lib/stale-deploy";

/** 第 3 批上线时删除：客户总数、渠道页、报表改完按起算时间算之后，把这个开关改 false（并删掉下面的提示行）。不按日期自动消失。 */
const 统计起算临时提示 = true;
const 统计起算临时提示文字 = "目前数据页、渠道页、首页「本月新增」按这个时间算；客户总数、看板其余几块、业绩榜、首页 AI 还没有按它算，改完后去掉本行。";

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
          { 标: "全员", 级: "警", 话: `数据页的统计从 ${新}（北京）起算：建档在这天之前的项目只留存，不再进「数据」页的各项数字；渠道页（线索、商机、订单数，投入按投入日期）和首页「本月新增」也按它算` },
          ...(起算在今天之后(新, 现在 ?? new Date()) ? [{ 标: "数据页为 0", 级: "警" as const, 话: "核算起始时间在今天之后，到那天之前数据页统计都为 0" }] : []),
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
        后果: [{ 标: "全员", 级: "警", 话: "数据页的统计恢复成所有项目都计入" }],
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
    <div className="org-rule-sub" data-testid="org-stats-start">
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
          <Button data-set-id="org.act.statsstartrow1" type="primary" disabled={忙 || !改了 || !日} data-testid="org-stats-start-save" onClick={() => void 存(日)}>保存</Button>
          <Button data-set-id="org.act.statsstartrow2" disabled={忙 || !日期} data-testid="org-stats-start-clear" onClick={() => void 存(null)}>改成不启用</Button>
        </Space>
      )}
      {错 && <p className="org-hist-err" role="alert">{错}</p>}
      <p className="muted org-hist-note">
        启用后所有统计一律从这个时间算起
      </p>
      {统计起算临时提示 && (
        <p className="muted org-hist-note" data-testid="org-stats-start-pending">{统计起算临时提示文字}</p>
      )}
    </div>
  );
}
