"use client";

import { useState } from "react";
import { Select, Switch } from "antd";
import { 改我的接收设置 } from "@/actions/member-admin-actions";
import ReceiveCalendar from "./ReceiveCalendar";

/**
 * 接收设置·本人开关（E-1141 / T-0222，放在设置里、不放首页）：只有能接收线索的人有这一块。
 * 改一个存一个（开关即存）；存不上就拨回去并写原因。管理员暂停（回收次数满）时本人开着也不接收，这里写明，本人改不了。
 */
/** 档：按人停表总开关开着才有；付费 = 接收日历等付费项（receive-calendar）开着。没有 档 = 总开关没开，界面和原来一样 */
export type 接收档 = { 付费: boolean; 今天: string };
export default function ReceiveBlock({ 初值, 档 = null }: { 初值: { 接收: boolean; 周末假日接收: boolean; 管理员暂停: boolean; 提醒间隔?: number }; 档?: 接收档 | null }) {
  const [值, set值] = useState({ 接收: 初值.接收, 周末假日接收: 初值.周末假日接收 });
  const [间隔, set间隔] = useState(初值.提醒间隔 ?? 1);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  async function 拨(改: Partial<typeof 值>) {
    const 旧 = 值;
    set值({ ...值, ...改 });
    set忙(true);
    set错(null);
    try {
      const r = await 改我的接收设置(改);
      if (!r.ok) { set值(旧); set错(r.error); }
    } catch {
      set值(旧);
      set错("保存失败，请刷新确认结果后重试");
    } finally { set忙(false); }
  }
  async function 改间隔(n: number) {
    const 旧 = 间隔;
    set间隔(n);
    set忙(true);
    set错(null);
    try {
      const r = await 改我的接收设置({ 提醒间隔: n });
      if (!r.ok) { set间隔(旧); set错(r.error); }
    } catch {
      set间隔(旧);
      set错("保存失败，请刷新确认结果后重试");
    } finally { set忙(false); }
  }
  return (
    <div data-testid="receive-block" data-set-find="接收设置" className="receive-block">
      <div className="receive-title">接收设置</div>
      <div className="muted receive-note">关了以后，系统不再把新的线索、客户分给你（自动、指定、转给你都不分），你自己去公海领取也不行；手上已有的不动</div>
      {初值.管理员暂停 && (
        <div className="muted receive-note" data-testid="receive-admin-pause">你因回收次数已满被暂停接收，需上级或系统管理员确认恢复；暂停期间你自己的开关不起作用</div>
      )}
      <div className="receive-row">
        <span>接收新线索</span>
        <Switch data-set-id="profile.receive" data-testid="receive-main" checked={值.接收} disabled={忙} onChange={(v) => 拨({ 接收: v })} aria-label="接收新线索" />
      </div>
      {!值.接收 && (
        <div className="receive-row">
          <span>隔几天提醒</span>
          <Select data-set-id="profile.receive_remind" data-testid="receive-remind" value={间隔} disabled={忙} onChange={改间隔} aria-label="隔几天提醒" popupMatchSelectWidth={false}
            options={[0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: n, label: n === 0 ? "不提醒" : n === 1 ? "每个工作日" : `每 ${n} 天` }))} />
        </div>
      )}
      {档?.付费 && 值.接收 && <ReceiveCalendar 今天={档.今天} />}
      {!档 && <div className={值.接收 ? "receive-row" : "receive-row receive-row-off"}>
        <span>周末、节假日也接收</span>
        <Switch className={值.接收 ? undefined : "receive-weekend-sw-off"} data-set-id="profile.receive_weekend" data-testid="receive-weekend" checked={值.周末假日接收} disabled={忙 || !值.接收} onChange={(v) => 拨({ 周末假日接收: v })} aria-label="周末、节假日也接收" />
      </div>}
      {错 && <div role="alert" data-testid="receive-error" className="receive-error">{错}</div>}
    </div>
  );
}
