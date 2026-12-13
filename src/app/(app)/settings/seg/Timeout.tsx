"use client";

import { useSettingsNote } from "../InlineNote";
import { useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { useRouter } from "next/navigation";
import { Button, Card, InputNumber, Space, Switch } from "antd";
import { 改组织规则 } from "@/app/(app)/projects/actions";
import { 时长最大, type 组织规则, type 规则改动 } from "@/lib/project/org-rules";
import BusinessDatePicker from "@/components/BusinessDatePicker";
import { useConsequence } from "@/components/ConsequenceDialog";
import { useCountConfirm } from "../use-count-confirm";
import { dayjs } from "@/lib/utils";
import type { 时限范围 } from "@/lib/enterprise/edit-perm-table";
import { 结果, 节点们, 默认天数, 含后售注 } from "./project-shared";

/**
 * 超时回收（企业版组织规则，默认关）：线索、商机阶段按节点设最长处理天数，超过还没跟进的项目自动回到项目公海、负责人收到提醒。
 * 没设天数的节点按默认天数（企业版字典，7 天）回收；订单阶段不回收。开了以后在项目上记沟通要填下一步时间。
 * 保存前先按新设置数一遍「现在会回收几个」，有的话让老板确认
 */
export default function TimeoutCard({
  规则, 挡, 范围, 忙, 跑,
}: {
  规则: 组织规则["超时回收"]; 挡: string | null; 范围: 时限范围; 忙: boolean;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
}) {
  const [就地, 提示条] = useSettingsNote();
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const [天数, set天数] = useState<Record<string, number | null>>(规则.节点天数);
  // 外贸那套（C7）：空着 = 和内贸一样
  const [外贸天数, set外贸天数] = useState<Record<string, number | null>>(规则.外贸节点天数 ?? {});
  const 节点 = [...节点们.线索, ...节点们.商机];
  const 全能 = 范围 === "全部";
  const 能改 = (n: string) => !挡 && (全能 || 范围.includes(n));
  const 改了 = 节点.some((n) => (天数[n] ?? null) !== (规则.节点天数[n] ?? null) || (外贸天数[n] ?? null) !== (规则.外贸节点天数?.[n] ?? null));
  useDirtyMark("seg-timeout", 改了 ? 1 : 0);

  const [先数, 数框] = useCountConfirm();
  /** 先数会回收几个，有就确认；改完提示真收了几个（和开关总览共用 use-count-confirm.tsx，N8） */
  const 确认后存 = async (改: 规则改动, 成了: string) => {
    const r = await 先数.超时回收(改, async () => {
      await 跑(async () => {
        const r = await 改组织规则(改);
        if (r.ok) 就地.success(r.收回 ? `${成了}，${r.收回} 个项目回到了线索公海` : 成了);
        return r;
      });
      // 没成的原因 跑 已经写在就地小条里：框照旧关掉（同原来）
      return { ok: true };
    }, 规则.开);
    if (r && !r.ok) 就地.error(r.error ?? "没改成，请稍后再试");
  };

  /**
   * 关开关（PR10b ⑤）：组织规则开关按 P-界面-40 用后果框确认，原来一点就关、全员的项目从此不再超时回收。
   * 不确认不生效：取消了开关还是开着（Switch 受控，checked 跟着服务端的 规则.开）
   */
  const 关掉 = () =>
    问后果({
      题: "关掉超时回收？",
      后果: [
        { 标: "全员", 级: "警", 话: "所有人的线索、商机项目不再按进程时长自动回线索公海，也不再发超时提醒" },
        { 标: "不变", 话: "已经回到公海的项目不会回来；各进程填的天数留着，再打开照旧按它算" },
        { 标: "之后", 话: "记沟通不再必须填下一步时间" },
      ],
      是: "确认关掉",
      做: async () => {
        const r = await 改组织规则({ 超时回收: { 开: false } });
        if (r.ok) router.refresh();
        return r;
      },
    });

  return (
    <Card
      title="超时回收"
      data-set-find="进程时限"
      extra={
        <Space>
          {挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}
          <Switch data-set-id="project.timeout.switch"
            aria-label="超时回收"
            checked={规则.开}
            disabled={!!挡 || !全能 || 忙}
            onChange={(开) => void (开 ? 确认后存({ 超时回收: { 开 } }, "已开超时回收") : 关掉())}
          />
        </Space>
      }
    >
      {后果框}
      {数框}
      {提示条}
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        开了以后，线索、商机阶段的项目在一个进程上超过处理时长还没跟进，自动回到线索公海，负责人会收到提醒；下一步时间到期、逾期只提醒，不会因此回收。项目上记沟通要填下一步时间。{默认天数 ? `打开后，没填天数的进程按 ${默认天数} 天算` : "打开后，没填天数的进程不回收"}，订单阶段不回收。默认关。
        内贸、外贸项目各按各的时长算（按项目的业务线）；外贸空着 = 和内贸一样。业务线选「暂不分配」的、老项目没填业务线的负责人也没设的，按内贸算。
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <span>计时起算日</span>
        <BusinessDatePicker data-set-id="project.timeout.start"
          aria-label="超时计时起算日"
          format="YYYY-MM-DD"
          style={{ width: 160 }}
          placeholder="不设"
          disabled={!!挡 || !全能 || 忙}
          value={规则.起算日 ? dayjs(规则.起算日) : null}
          onChange={(d) => {
            const 起算日 = d ? d.format("YYYY-MM-DD") : null;
            if (起算日 !== 规则.起算日) void 确认后存({ 超时回收: { 起算日 } }, "已改起算日");
          }}
        />
        <span style={{ color: "var(--text-muted)" }}>所有项目从这天起才开始计超时，之前的日子不算。清空 = 不设，照原来的起点算。</span>
      </div>
      {/* 「仅记录用」项目也超时回收（X-147，默认关）：超时回收开着才拨得开（开关总览里它是 node_timeout 的子开关）；打开同样先数会收几个 */}
      <div className="org-rule org-rule-gap">
        <Switch data-set-id="project.timeout.record_only"
          aria-label="「仅记录用」项目也超时回收"
          size="small"
          checked={规则.仅记录用也回收 === true}
          disabled={!!挡 || !全能 || 忙 || (!规则.开 && 规则.仅记录用也回收 !== true)}
          onChange={(v) => void (v ? 确认后存({ 超时回收: { 仅记录用也回收: true } }, "已打开「仅记录用」项目也超时回收") : 跑(() => 改组织规则({ 超时回收: { 仅记录用也回收: false } }), "已关掉「仅记录用」项目也超时回收"))}
        />
        <span className="org-rule-name">「仅记录用」项目也超时回收</span>
        <p className="muted org-rule-say">开了：为记沟通建的「仅记录用」项目（还停在潜客培育的）和普通项目一样按时长回收。关着不回收、不发「明天收回」提醒。默认关{规则.开 ? "" : "；先打开超时回收才能打开"}</p>
      </div>
      {!挡 && !全能 && (
        <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
          {范围.length ? `你能改${范围.map((n) => `「${n}」`).join("")}的时限；其他进程、开关和起算日由总管理员改。` : "进程时限、开关和起算日由总管理员改。"}
        </div>
      )}
      {!规则.开 && <p className="muted" data-testid="timeout-off-note">超时回收关着，天数可以先改、先存，打开开关后才生效</p>}
      {(["线索", "商机"] as const).map((阶段) => (
        <div key={阶段} style={{ marginBottom: 8 }}>
          <div style={{ fontWeight: 500, marginBottom: 8 }}>{阶段}阶段{阶段 === "线索" && 含后售注}</div>
          {节点们[阶段].map((n) => (
            <div key={n} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0, flexWrap: "wrap" }}>
              <span style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={n}>{n}</span>
              <span className="set-timeout-pair"><span style={{ flex: "0 0 auto", color: "var(--text-muted)" }}>内贸</span>
              <InputNumber data-set-id="project.timeout.days"
                aria-label={`「${n}」的处理时长`}
                min={1} max={时长最大} precision={0} suffix="天" style={{ width: 120, flex: "0 0 auto" }}
                placeholder={默认天数 ? `默认 ${默认天数} 天` : "不回收"}
                disabled={!能改(n)}
                value={天数[n] ?? null}
                onChange={(v) => set天数((m) => ({ ...m, [n]: v }))}
              /></span>
              <span className="set-timeout-pair"><span style={{ flex: "0 0 auto", color: "var(--text-muted)" }}>外贸</span>
              <InputNumber data-set-id="project.timeout.warn"
                aria-label={`「${n}」的外贸处理时长`}
                min={1} max={时长最大} precision={0} suffix="天" style={{ width: 120, flex: "0 0 auto" }}
                placeholder="同内贸"
                disabled={!能改(n)}
                value={外贸天数[n] ?? null}
                onChange={(v) => set外贸天数((m) => ({ ...m, [n]: v }))}
              /></span>
            </div>
          ))}
        </div>
      ))}
      {节点.some(能改) && (
        <Button data-set-id="project.act.projectsettingstab2" type="primary" style={{ marginTop: 4 }} disabled={忙 || !改了} onClick={() => void 确认后存({ 超时回收: { 节点天数: 天数, 外贸节点天数: 外贸天数 } }, "已保存")}>保存</Button>
      )}
    </Card>
  );
}
