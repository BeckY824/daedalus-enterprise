"use client";

import { useState } from "react";
import { createSharedRead } from "@/app/(app)/settings/seg/shared-read";
import { Switch, Tag } from "antd";
import { HeadBadge, LastLine } from "@/app/(app)/settings/SegExtras";
import { 读飞书推送, 设飞书推送, type 飞书推送概况 } from "@/app/(app)/notice-actions";
import { useSettingsNote } from "@/app/(app)/settings/InlineNote";
import { useFlip } from "@/app/(app)/settings/use-flip";

const 推送读 = createSharedRead<飞书推送概况>();
const 读推送 = async () => { const r = await 读飞书推送(); return r && "开" in r ? r : null; };

/** 这颗开关：原段和「功能开关」页同一份读法、同一个保存动作、同一套权限判断。读 = false 时不读（这个人看不到这一栏） */
export function useFeishuPush({ 凭据齐了, 读 = true }: { 凭据齐了?: boolean; 读?: boolean } = {}) {
  // 不弹顶部提示（原型 g.save / g.notice）：成没成写在这一块底部的就地小条（InlineNote，出错 role=alert）
  const [就地, 提示条] = useSettingsNote();
  const 概况 = 推送读.useValue(读 ? 读推送 : undefined);
  const [忙, set忙] = useState(false);
  const [显, 先变] = useFlip();
  if (!概况) return null;
  const 改 = async (开: boolean) => {
    set忙(true);
    try {
      const r = await 先变(!开, 开, () => 设飞书推送(开));
      if (!r.ok) return void 就地.error(r.error);
      推送读.放(r.概况);
      就地.success(开 ? "飞书推送已打开" : "飞书推送已关掉");
    } catch {
      就地.error("没改成，请稍后再试");
    } finally {
      set忙(false);
    }
  };
  // 上面的凭据刚保存时用卡片传来的，不用等这里重读（D9-1：凭据没填时开关灰着）
  const 缺凭据 = !(凭据齐了 ?? 概况.配了应用);
  const 打不开 = !概况.开 && 缺凭据;
  const 缺 = [缺凭据 && "还没填 App ID / Secret", !概况.配了地址 && "系统网址还没配好，消息里不带链接，请联系我们"].filter(Boolean);
  const 开关 = <Switch data-set-id="org.feishu_push" size="small" checked={显(概况.开)} loading={忙} disabled={!概况.能改 || 打不开} title={打不开 ? "先在上面填好飞书的 App ID 和 App Secret 再打开" : undefined} onChange={(v) => void 改(v)} aria-label="飞书推送" />;
  return { 概况, 开关, 打不开, 缺, 提示条 };
}

/**
 * 设置 → 组织架构 → 飞书一栏 →「飞书推送」（企业版，11-01）：开了以后站内通知（铃铛里的每一条）同时用飞书应用机器人推给本人。
 * 默认关；只有业务角色是总管理员的人能开关。没绑飞书的人照旧只有站内通知。
 */
export default function FeishuPushSwitch({ 凭据齐了 }: { 凭据齐了?: boolean }) {
  const x = useFeishuPush({ 凭据齐了 });
  if (!x) return null;
  const { 概况, 开关, 打不开, 缺, 提示条 } = x;
  return (
    <div style={{ marginTop: 12, display: "grid", gap: 4 }}>
      <HeadBadge 段="feishu"><Tag color={缺.length ? "error" : "success"}>{缺.length ? "飞书推送没就绪" : "飞书推送就绪"}</Tag></HeadBadge>
      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {开关}
        <span>飞书推送</span>
      </label>
      <LastLine k="feishu_push" 值={概况.开} />
      <span className="muted">
        打开后，铃铛里的每条通知也会通过飞书应用机器人发给本人（要先用飞书登录或同步过通讯录）。
        {!概况.能改 ? "只有总管理员能改。" : 打不开 && "先在上面填好飞书的 App ID 和 App Secret 才能打开。"}
      </span>
      {概况.开 && 缺.length > 0 && <span className="muted">注意：{缺.join("；")}。</span>}
      {提示条}
    </div>
  );
}
