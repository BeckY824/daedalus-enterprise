"use client";

import { LeftOutlined, RightOutlined } from "@/components/icons";
import { Read钮 } from "@/components/ViewAsContext";
import { useListKeep } from "@/lib/list-keep";
import { useCallback, useEffect, useRef, useState } from "react";
import { Switch } from "antd";
import { 读我的接收月历, 设我的日例外, 加我的请假, 删我的请假, 改我的接收时段 } from "./receive-actions";
import type { 月历 } from "@/lib/enterprise/receive-calendar";
import { WhyOff } from "@/components/SchemeC";
import { 跳到项事件 } from "@/lib/settings-jump";
import { 接收日历项ids } from "@/lib/enterprise/settings-registry";
import { useFlip } from "./use-flip";

/**
 * 接收日历（付费档，T-0423 / E-1141 第 1 条）：按天点亮 / 点灭；工作日默认亮、不能点；周末和节假日点一下改一次（回到默认 = 清掉这一天的设置）。
 * 右上角「设置」展开：夜间 / 周末 / 节假日 / 请假期间 四个「也接收」开关（开 = 该时段照常接收，关 = 停表）；夜间起止只读，以管理侧免打扰设置为准。
 * 请假：选起止日期（按天）加一段，可删。改一个存一个；存不上就复原并写原因。
 */
const 周头 = ["一", "二", "三", "四", "五", "六", "日"];
const 月加 = (月: string, n: number) => { const d = new Date(Date.UTC(+月.slice(0, 4), +月.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };

export default function ReceiveCalendar({ 今天 }: { 今天: string }) {
  const [月, set月] = useState(今天.slice(0, 7));
  const [历, set历] = useState<月历 | null>(null);
  const [错, set错] = useState<string | null>(null);
  const [忙, set忙] = useState(false);
  const [显, 先变] = useFlip();
  const [展开, set展开] = useListKeep("list-keep:settings:receive-cal", false);
  const [起, set起] = useState("");
  const [止, set止] = useState("");
  const 读 = useCallback(async (m: string) => {
    const r = await 读我的接收月历(m);
    if (r.ok) { set历(r.历); set错(null); } else set错(r.error);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 进页 / 换月拉一次服务端月历，读回后才有东西可显示
  useEffect(() => { void 读(月); }, [月, 读]);

  // 设置搜索 / 地址 # 指到收着的项：自动展开（T-1120）。已挂着的听事件，后挂上的读地址栏
  const 展开Ref = useRef(set展开);
  useEffect(() => { 展开Ref.current = set展开; });
  useEffect(() => {
    const 认 = (id: string) => { if (接收日历项ids.includes(id)) 展开Ref.current(true); };
    const 听 = (e: Event) => 认((e as CustomEvent<string>).detail);
    认(window.location.hash.slice(1)); // 项 id 全是英文和点，不用解码（坏的 % 解码会抛错）
    window.addEventListener(跳到项事件, 听);
    return () => window.removeEventListener(跳到项事件, 听);
  }, []);

  async function 跑(f: () => Promise<{ ok: boolean; error?: string }>) {
    set忙(true); set错(null);
    try { const r = await f(); if (!r.ok) { set错(r.error ?? "保存失败"); return false; } await 读(月); return true; } catch { set错("保存失败，请刷新确认结果后重试"); return false; } finally { set忙(false); }
  }
  const 点日 = (d: 月历["天们"][number]) => {
    if (!历 || d.类 === "工作日" || d.请假) return;
    const 默认 = d.类 === "周末" ? 历.设置.周末 : 历.设置.节假日;
    const 目标 = !d.接收;
    return 跑(() => 设我的日例外(d.日, 目标 === 默认 ? null : 目标));
  };
  const 偏 = 历 ? (历.天们[0]!.周 + 6) % 7 : 0;
  return (
    <div className="receive-cal" data-testid="receive-calendar">
      <div className="receive-cal-head">
        <Read钮 className="receive-cal-nav" aria-label="上个月" data-testid="receive-cal-prev" onClick={() => set月(月加(月, -1))}><LeftOutlined aria-hidden /></Read钮>
        <span className="receive-cal-month" data-testid="receive-cal-month">{月.slice(0, 4)} 年 {+月.slice(5)} 月</span>
        <Read钮 className="receive-cal-nav" aria-label="下个月" data-testid="receive-cal-next" onClick={() => set月(月加(月, 1))}><RightOutlined aria-hidden /></Read钮>
        <Read钮 className="receive-cal-gear" aria-expanded={展开} data-testid="receive-cal-gear" onClick={() => set展开(!展开)}>设置</Read钮>
      </div>
      {展开 && 历 && (
        <div className="receive-cal-set" data-testid="receive-cal-set">
          <div className="receive-row">
            <span>夜间也接收</span>
            <Switch data-set-id="profile.receive_night" data-testid="receive-sw-夜间" checked={显(历.设置.夜间, "夜间")} disabled={忙} aria-label="夜间也接收" onChange={(v) => void 先变(历.设置.夜间, v, () => 跑(() => 改我的接收时段({ 夜间: v })), "夜间")} />
          </div>
          <div className="receive-row">
            <span>周末也接收</span>
            <Switch data-set-id="profile.receive_cal_weekend" data-testid="receive-sw-周末" checked={显(历.设置.周末, "周末")} disabled={忙} aria-label="周末也接收" onChange={(v) => void 先变(历.设置.周末, v, () => 跑(() => 改我的接收时段({ 周末: v })), "周末")} />
          </div>
          <div className="receive-row">
            <span>节假日也接收</span>
            <Switch data-set-id="profile.receive_holiday" data-testid="receive-sw-节假日" checked={显(历.设置.节假日, "节假日")} disabled={忙} aria-label="节假日也接收" onChange={(v) => void 先变(历.设置.节假日, v, () => 跑(() => 改我的接收时段({ 节假日: v })), "节假日")} />
          </div>
          <div className="receive-row">
            <span>请假期间也接收</span>
            <Switch data-set-id="profile.receive_leave_on" data-testid="receive-sw-请假" checked={显(历.设置.请假, "请假")} disabled={忙} aria-label="请假期间也接收" onChange={(v) => void 先变(历.设置.请假, v, () => 跑(() => 改我的接收时段({ 请假: v })), "请假")} />
          </div>
          <div className="muted receive-note" data-testid="receive-cal-night">{历.夜里 ? `夜间 ${历.夜里}（管理员在组织规则里设置，这里只读）` : "夜间免打扰没开，夜里照常接收"}</div>
          <div className="receive-leave">
            <span>请假</span>
            <input type="date" data-set-id="profile.receive_leave_from" value={起} aria-label="请假开始日期" data-testid="receive-leave-from" onChange={(e) => set起(e.target.value)} />
            <span>至</span>
            <input type="date" data-set-id="profile.receive_leave_to" value={止} aria-label="请假结束日期" data-testid="receive-leave-to" onChange={(e) => set止(e.target.value)} />
            <WhyOff why={(!起 || !止) && "先选请假的开始和结束日期"}><button type="button" disabled={忙 || !起 || !止} data-testid="receive-leave-add" onClick={() => 跑(async () => { const r = await 加我的请假(起, 止); if (r.ok) { set起(""); set止(""); } return r; })}>加</button></WhyOff>
          </div>
          {历.请假段们.map((x) => (
            <div className="receive-row" key={x.id} data-testid="receive-leave-row">
              <span>{x.起 === x.止 ? x.起 : `${x.起} 至 ${x.止}`}</span>
              <button type="button" disabled={忙} onClick={() => 跑(() => 删我的请假(x.id))}>删除</button>
            </div>
          ))}
        </div>
      )}
      <div className="receive-cal-grid" role="grid" aria-label="接收日历">
        {周头.map((w) => <span key={w} className="receive-cal-wd" role="columnheader">{w}</span>)}
        {Array.from({ length: 偏 }, (_, i) => <span key={`空${i}`} />)}
        {历?.天们.map((d) => {
          const 能点 = d.类 !== "工作日" && !d.请假;
          return (
            <button key={d.日} type="button" role="gridcell" disabled={忙 || !能点} data-testid={`receive-day-${d.日}`}
              data-on={d.接收 ? "1" : "0"} data-kind={d.类} data-mark={d.点 ?? ""} data-leave={d.请假 ? "1" : "0"} data-today={d.日 === 历.今天 ? "1" : "0"}
              className="receive-cal-day" aria-label={`${d.日} ${d.类}${d.请假 ? " 请假" : ""} ${d.接收 ? "接收" : "不接收"}`} onClick={() => void 点日(d)}>
              {+d.日.slice(8)}
            </button>
          );
        })}
      </div>
      <div className="muted receive-note receive-cal-legend">描边 = 接收，淡字没框 = 不接收；周末和节假日点一下切换，工作日要不接收请用请假</div>
      {错 && <div role="alert" data-testid="receive-cal-error" className="receive-error">{错}</div>}
    </div>
  );
}
