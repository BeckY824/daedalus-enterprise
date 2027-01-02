"use client";

import { useSettingsNote } from "@/components/settings/InlineNote";
import { useDirtyMark } from "@/lib/settings-dirty";
import { useCellDraft, 回表 } from "@/lib/project/three-way-draft";
import type { 看到的规则, 规则表 } from "@/lib/project/org-rules-merge";
import { useRouter } from "next/navigation";
import { Button, Card, InputNumber, Space, Switch } from "antd";
import { 改组织规则 } from "@/actions/project-rule-actions";
import { 时长最大, type 组织规则, type 规则改动 } from "@/lib/project-core/org-rules";
import BusinessDatePicker from "@/components/BusinessDatePicker";
import { useConsequence } from "@/components/ConsequenceDialog";
import { useCountConfirm } from "../use-count-confirm";
import { dayjs } from "@/lib/utils";
import type { 时限范围 } from "@/lib/biz-core/edit-perm-table";
import { 结果, 节点们, 默认天数, 含后售注 } from "@/components/settings/project-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { LastLine } from "../SegExtras";
import { useFlip } from "@/components/settings/use-flip";

/** 总开关和它的确认框：原卡和「功能开关」页同一份。就地 = 成没成写在哪（原卡和自己那块小条是同一个） */
export function useTimeoutSwitch({ 规则, 挡, 范围, 忙, 跑, 就地 }: {
  规则: 组织规则["超时回收"]; 挡: string | null; 范围: 时限范围; 忙: boolean;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 就地: ReturnType<typeof useSettingsNote>[0];
}) {
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const 全能 = 范围 === "全部";
  const [先数, 数框] = useCountConfirm();
  const [显, 先变] = useFlip();
  /** 先数会回收几个，有就确认；改完提示真收了几个（和开关总览共用 use-count-confirm.tsx，N8） */
  const 确认后存 = async (改: 规则改动, 成了: string, 存成?: (表?: 规则表) => void, 看到的?: 看到的规则) => {
    const r = await 先数.超时回收(改, async () => {
      const 存 = () => 跑(async () => {
        const r = await (看到的 ? 改组织规则(改, 看到的) : 改组织规则(改));
        if (r.ok) {
          存成?.(回表(r));
          就地.success(r.收回 ? `${成了}，${r.收回} 个项目回到了线索公海` : 成了);
        }
        return r;
      });
      // 只有拨开关这一路带着「开」；改天数、起算日不动开关
      const 开 = 改.超时回收?.开;
      await (开 === undefined ? 存() : 先变(规则.开, 开, 存));
      // 没成的原因 跑 已经写在就地小条里：框照旧关掉（同原来）
      return { ok: true };
    }, 规则.开, 看到的);
    if (r && !r.ok) {
      就地.error(r.error ?? "没改成，请稍后再试");
      router.refresh(); // 别人刚改过同一格：取回最新的，点「放弃」才回得去
    }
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
      做: () => 先变(规则.开, false, async () => {
        const r = await 改组织规则({ 超时回收: { 开: false } });
        if (r.ok) router.refresh();
        return r;
      }),
    });

  const 开关 = (
    <Switch data-set-id="project.timeout.switch"
      aria-label="超时回收"
      checked={显(规则.开)}
      disabled={!!挡 || !全能 || 忙}
      onChange={(开) => void (开 ? 确认后存({ 超时回收: { 开 } }, "已开超时回收") : 关掉())}
    />
  );
  return { 确认后存, 开关, 框: <>{后果框}{数框}</> };
}

/**
 * 超时回收（企业版组织规则，默认关）：线索、商机阶段按节点设最长处理天数，超过还没跟进的项目自动回到项目公海、负责人收到提醒。
 * 没设天数的节点按默认天数（企业版字典，7 天）回收；订单阶段不回收。开了以后在项目上记沟通要填下一步时间。
 * 保存前先按新设置数一遍「现在会回收几个」，有的话让老板确认
 */
export default function TimeoutCard({
  规则, 三态开, 挡, 范围, 忙, 跑,
}: {
  规则: 组织规则["超时回收"]; 三态开?: boolean; 挡: string | null; 范围: 时限范围; 忙: boolean;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
}) {
  const [就地, 提示条] = useSettingsNote();
  const 内 = useCellDraft<number | null>(规则.节点天数);
  // 外贸那套（C7）：空着 = 和内贸一样
  const 外 = useCellDraft<number | null>(规则.外贸节点天数 ?? {});
  const 天数 = 内.值, 外贸天数 = 外.值;
  const 节点 = [...节点们.线索, ...节点们.商机];
  const 全能 = 范围 === "全部";
  const 能改 = (n: string) => !挡 && (全能 || 范围.includes(n));
  // 存成了当场按服务端合出来的比，不等整页重取
  const 改了 = 内.改了 || 外.改了;
  const 存天数 = () => 确认后存({ 超时回收: { 节点天数: 天数, 外贸节点天数: 外贸天数 } }, "已保存",
    (表) => { 内.存成(天数, 表?.节点天数); 外.存成(外贸天数, 表?.外贸节点天数); },
    { 节点天数: 内.看到的, 外贸节点天数: 外.看到的 });
  useDirtyMark("seg-timeout", 改了 ? 1 : 0, "单独");

  const { 确认后存, 开关, 框 } = useTimeoutSwitch({ 规则, 挡, 范围, 忙, 跑, 就地 });

  return (
    <Card
      title="超时回收"
      data-own-save="seg-timeout"
      data-set-find="进程时限"
      extra={
        <Space>
          {挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}
          {开关}
        </Space>
      }
    >
      <LastLine k="node_timeout" 值={规则.开} />
      {框}
      {提示条}
      {三态开 && <p className="muted" data-testid="timeout-tri-note">客户现在按沉睡、待回收走，这里不会收回项目，也不发超时提醒；记沟通要填下一步时间照旧</p>}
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
      {!挡 && !全能 && (
        <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
          {范围.length ? `你能改${范围.map((n) => `「${n}」`).join("")}的时限；其他进程、开关和起算日由总管理员改。` : "进程时限、开关和起算日由总管理员改。"}
        </div>
      )}
      {!规则.开 && <p className="muted" data-testid="timeout-off-note">超时回收关着，天数可以先改、先存，打开开关后才生效</p>}
      {(["线索", "商机"] as const).map((阶段) => (
        <div key={阶段} style={{ marginBottom: 8 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>{阶段}阶段{阶段 === "线索" && 含后售注}</div>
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
                onChange={(v) => 内.改((m) => ({ ...m, [n]: v }))}
              /></span>
              <span className="set-timeout-pair"><span style={{ flex: "0 0 auto", color: "var(--text-muted)" }}>外贸</span>
              <InputNumber data-set-id="project.timeout.warn"
                aria-label={`「${n}」的外贸处理时长`}
                min={1} max={时长最大} precision={0} suffix="天" style={{ width: 120, flex: "0 0 auto" }}
                placeholder="同内贸"
                disabled={!能改(n)}
                value={外贸天数[n] ?? null}
                onChange={(v) => 外.改((m) => ({ ...m, [n]: v }))}
              /></span>
            </div>
          ))}
        </div>
      ))}
      {节点.some(能改) && (
        <Space style={{ marginTop: 4 }}>
          <WhyOff why={!改了 && 没改话}><Button data-set-id="project.act.projectsettingstab2" type="primary" disabled={忙 || !改了} onClick={() => void 存天数()}>保存</Button></WhyOff>
          {改了 && <Button data-set-id="recycle.act.timeoutdrop" type="text" data-testid="seg-timeout-drop" disabled={忙} onClick={() => { 内.弃(); 外.弃(); }}>放弃</Button>}
        </Space>
      )}
    </Card>
  );
}
