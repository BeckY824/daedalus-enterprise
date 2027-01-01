"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { App } from "antd";
import dayjs from "dayjs";
import DatePicker from "@/components/BusinessDatePicker";
import { 改签约日期Action, 读签约日期Action } from "@/actions/sign-date-actions";

/**
 * 项目详情「签约日期」一行（188）：只有日期，不能填未来；订单阶段还空着标「还没填」（有进订单记录：暂按进订单那天算；导入的老订单没记录：没算进业绩），不挡别的操作。
 * 谁能填跟合同金额同一级（能改 由页面传，服务端再判一遍）。读写都走 sign-date-actions，不占 ProjectDetail 的数据口。
 */
export default function ProjectSignDateRow({ 项目id, 订单阶段, 能改, 行属性, 键 }: {
  项目id: string; 订单阶段: boolean; 能改: boolean;
  行属性: { className: string; style?: CSSProperties }; 键: { className: string };
}) {
  const { message } = App.useApp();
  const [日期, set日期] = useState<string | null | undefined>(undefined);
  const [有记录, set有记录] = useState(true);
  const [忙, set忙] = useState(false);
  useEffect(() => {
    let 在 = true;
    void 读签约日期Action(项目id).then((r) => { if (在) { set日期("ok" in r && r.ok ? r.日期 : null); set有记录("ok" in r && r.ok ? r.有进订单记录 : true); } });
    return () => { 在 = false; };
  }, [项目id]);
  const 存 = async (值: string | null) => {
    set忙(true);
    const r = await 改签约日期Action(项目id, 值);
    set忙(false);
    if ("ok" in r && r.ok) set日期(值);
    else message.error("error" in r && r.error ? r.error : "没存上，刷新再试");
  };
  return (
    <div {...行属性} data-testid="proj-sign-date">
      <span {...键}>签约日期</span>
      {能改 ? (
        <DatePicker
          aria-label="签约日期" size="small" allowClear={!订单阶段} disabled={忙 || 日期 === undefined}
          value={日期 ? dayjs(日期) : null}
          disabledDate={(x) => x.isAfter(dayjs(), "day")}
          onChange={(d) => { if (d || !订单阶段) void 存(d ? d.format("YYYY-MM-DD") : null); }}
        />
      ) : <span className="proj-one">{日期 ?? "—"}</span>}
      {订单阶段 && 日期 === null && (有记录
        ? <span className="proj-one muted" data-testid="proj-sign-date-empty">还没填，业绩暂按点进订单那天算</span>
        : <span className="proj-one muted" data-testid="proj-sign-date-empty-nolog">还没填，这一单没算进业绩；填了签约日期才算</span>)}
    </div>
  );
}
