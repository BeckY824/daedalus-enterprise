"use client";

/**
 * 「公司自定放假日 / 补班日」（P-转-49）：国务院节假日表之外，公司自己定的放假、补班。系统管理员录，别人只读；
 * 超时转、合并申请、离职交接、线索验证超时这些按工作日算的时限都认它。打开时自己取一遍，页签不用多传。
 */
import { CardSave, DirtyMark } from "@/components/settings/SaveBar";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Input, Segmented, Space } from "antd";
import dayjs from "dayjs";
import BusinessDatePicker from "@/components/BusinessDatePicker";
import SaveButton from "@/components/SaveButton";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 公司自定日 } from "@/lib/biz-core/cn-workday";
import { 读公司自定日, 存公司自定日, type 公司自定日现状 } from "./holiday-actions";
import { WhyOff } from "@/components/SchemeC";
import { 没改话, 没改放弃话 } from "@/lib/disabled-why";
import { fmtMonthDayTime } from "@/lib/utils";

const 周几 = ["日", "一", "二", "三", "四", "五", "六"];
const 星期 = (d: string) => `周${周几[new Date(`${d}T00:00:00Z`).getUTCDay()]}`;

/** 读回来的要有这几样才画（没读到 / 格式不对 = 不显示这张卡） */
const 好 = (x: Awaited<ReturnType<typeof 读公司自定日>>) => (x.ok && Array.isArray(x.列表) && Array.isArray(x.最近) ? { ...x, 缺表年: Array.isArray(x.缺表年) ? x.缺表年 : [] } : null);

export default function HolidayCard({ 去业务配置改 = false }: { 去业务配置改?: boolean } = {}) {
  const [现状, set现状] = useState<公司自定日现状 | null | undefined>(undefined);
  // 看 = 动手改时列表上的样子，存的时候带上，别人刚改的不盖掉（T-1594）
  const [草稿, set草稿] = useState<{ 看: 公司自定日[]; 表: 公司自定日[] } | null>(null);
  const [日, set日] = useState<string | null>(null);
  const [类型, set类型] = useState<公司自定日["类型"]>("放假");
  const [说明, set说明] = useState("");

  const 取 = () => 读公司自定日().then((x) => set现状(好(x)), () => set现状(null));
  useEffect(() => {
    let 还在 = true;
    void 读公司自定日().then((x) => 还在 && set现状(好(x)), () => 还在 && set现状(null));
    return () => {
      还在 = false;
    };
  }, []);

  if (!现状) return null;
  const 列 = 草稿?.表 ?? 现状.列表, 看到的 = 草稿?.看 ?? 现状.列表;
  const 改了 = 草稿 != null && JSON.stringify(草稿.表) !== JSON.stringify(看到的);
  const 改成 = (表: 公司自定日[]) => set草稿({ 看: 看到的, 表 });
  const 加 = () => {
    if (!日) return;
    改成([...列.filter((x) => x.日 !== 日), { 日, 类型, 说明: 说明.trim().slice(0, 40) }].sort((a, b) => (a.日 < b.日 ? -1 : 1)));
    set日(null);
    set说明("");
  };
  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 存公司自定日(列, 看到的);
      if (!r.ok) return r;
      // 现状先换成交出去的这份（不等重读），途中又改了的草稿留着
      set现状((x) => x && { ...x, 列表: 列 });
      set草稿((x) => (x === 草稿 || !x ? null : { ...x, 看: 列 }));
      await 取();
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    }
  }

  return (
    <Card data-set-id="business.holiday" className="set-days-card"
      title="公司自定放假日 / 补班日"
      data-testid="company-days"
      extra={!现状.能改 && !去业务配置改 && <span className="muted">只有系统管理员能改</span>}
    >
      <p className="muted set-days-intro">
        法定节假日、调休已按国务院通知录好。公司自己另放假、另补班的日子在这里录：放假日整天不计时（开着「周末、节假日也接收」的人，按规则「周末白天计时」白天照常），补班日（含周末）照常计时。
        超时自动转、合并申请 5 个工作日、离职交接 15 个工作日、线索验证超时都认这里。改了马上生效，正在计时的线索也按新的算。改动会留痕。
      </p>
      {现状.缺表年.length > 0 && (
        <Alert
          type="warning"
          showIcon
          data-testid="holiday-table-missing"
          title={`${现状.缺表年.join("、")} 年的法定节假日安排还没录入系统，这几年暂按周一到周五算（不扣法定节假日、不认调休）。国务院通知发布后请联系开发录入。`}
        />
      )}
      {现状.能改 && (
        <Space wrap className="set-days-add">
          <BusinessDatePicker data-set-id="business.holiday_date"
            aria-label="日期"
            data-testid="company-days-date"
            value={日 ? dayjs(日) : null}
            onChange={(v) => set日(v ? v.format("YYYY-MM-DD") : null)}
            className="set-days-date"
          />
          <Segmented data-set-id="business.holiday_kind"
            aria-label="日子类型"
            value={类型}
            onChange={(v) => set类型(v as typeof 类型)}
            options={[{ value: "放假", label: "放假" }, { value: "补班", label: "补班" }]}
          />
          <Input data-set-id="business.holiday_note" aria-label="说明" placeholder="说明（可不写）" maxLength={40} value={说明} onChange={(e) => set说明(e.target.value)} className="set-days-note" />
          <WhyOff why={!日 && "先选日期"}><Button data-set-id="business.act.holidaycard1" disabled={!日} onClick={加} data-testid="company-days-add">加入</Button></WhyOff>
        </Space>
      )}
      {列.length === 0 ? (
        <p className="muted" data-testid="company-days-empty">还没录公司自定的日子</p>
      ) : (
        <ul className="set-days-list" data-testid="company-days-list">
          {列.map((x) => (
            <li key={x.日} className="set-days-i">
              <span className="set-days-d">{x.日} {星期(x.日)}</span>
              <b className="set-days-t">{x.类型}</b>
              <span className="muted set-days-n" title={x.说明}>{x.说明}</span>
              {现状.能改 && <Button data-set-id="business.act.holidaycard2" size="small" type="text" onClick={() => 改成(列.filter((y) => y.日 !== x.日))} aria-label={`删除 ${x.日}`}>删除</Button>}
            </li>
          ))}
        </ul>
      )}
      {现状.能改 && (
        <Space wrap className="set-days-save">
          <WhyOff why={!改了 && 没改放弃话}><Button data-set-id="business.act.holidaycard3" disabled={!改了} onClick={() => set草稿(null)}>放弃修改</Button></WhyOff>
          <DirtyMark k="company-days" n={改了 ? 1 : 0} 动作={{ 名: "公司自定放假日 / 补班日", 存, 弃: () => set草稿(null) }} />
          <CardSave><WhyOff why={!改了 && 没改话}><SaveButton disabled={!改了} data-testid="company-days-save" 做={存}>保存</SaveButton></WhyOff></CardSave>
        </Space>
      )}
      {现状.最近.length > 0 && (
        <div className="set-days-log" data-testid="company-days-log">
          <b>最近改动</b>
          <ul>
            {现状.最近.map((l, i) => (
              <li key={i} className="muted">{fmtMonthDayTime(l.时间)} {l.谁}：{l.话}</li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
