"use client";

import { useSaved, 存记 } from "@/lib/settings-draft";
import { useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Card, Segmented, Select, Space, Switch } from "antd";
import { 改组织规则 } from "@/app/(app)/projects/actions";
import { type 组织规则, type 节点推进范围 } from "@/lib/project/org-rules";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 开关后果of, 改回全部项目后果 } from "@/lib/enterprise/switch-table";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "../SaveBar";
import { 写xlsx } from "@/lib/xlsx-write";
import type { 导出必填拦截Action } from "../required-block-actions";
import type { 试算必填Action } from "../revert-trial-actions";
import { RequiredTrialBar } from "../RevertTrial";
import { dayjs } from "@/lib/utils";
import { useBusinessTimeZone } from "@/lib/business-client";
import { 企业版字典, 本套节点名 } from "@/lib/project/stage-dict";
import { 必填项们, 必填叫法, 能配必填的节点, 建议必填, 是宽的, 宽严互斥 } from "@/lib/project/required";
import { 财务必填项们 } from "@/lib/project/finance-board/required-slots";
import { 存法, 结果, 节点们, 含后售注 } from "./project-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { LastLine } from "../SegExtras";
import { useFlip } from "../use-flip";

// 备货状态、物流状态（选了任一项就算）是旧的那一档，和「已备货」「已签收」同一列、互斥（客户 11-19 定稿，宽严互斥）
const 财务项名 = new Set<string>(财务必填项们.map((x) => x.key));
const 必填选项 = 必填项们.map((x) => ({ value: x.key, label: 是宽的(x.key) ? `${必填叫法(x.key)}（选了任一项就算·旧）` : 必填叫法(x.key), title: x.说明 }));
const 同一份 = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x === b[i]);

/** 总开关和它的后果框：原卡和「功能开关」页同一份 */
export function useAdvanceSwitch({ 规则, 挡, 忙, 跑 }: {
  规则: 组织规则["节点推进"]; 挡: string | null; 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
}) {
  const [问后果, 后果框] = useConsequence();
  const [显, 先变] = useFlip();
  const 拨 = (开: boolean) => void 问后果({
    ...开关后果of("node_advance", 开, { 节点推进范围: 规则.范围 }),
    做: async () => ({ ok: await 先变(规则.开, 开, () => 跑(() => 改组织规则({ 节点推进: { 开 } }), 开 ? "已开节点推进" : "已关节点推进")) }),
  });
  const 开关 = (
    <Switch data-set-id="project.advance.switch"
      aria-label="节点推进"
      checked={显(规则.开)}
      disabled={!!挡 || 忙}
      onChange={拨}
    />
  );
  return { 问后果, 后果框, 开关 };
}

/**
 * 节点推进（企业版组织规则，默认关）：老板给节点配「必填哪几样」，项目在这个节点上填齐了自动推到下一节点。
 * 配了必填的节点，缺着必填谁都不能往前推（客户 11-19 定稿全员统一）；一次只自动推一格；没配的节点照原来手动推。最后一个节点由人点结局（团队版成功交付 / 企业版交付结清），不能配。
 * 改了清单不当场推：项目下次保存（改项目、记沟通、改客户资料）时按新清单走。
 * 管哪些项目（规则.范围）：默认「全部项目」——客户 11-19 最新口径「不论是存量项目还是新增项目都需要按这一规则执行」；
 * 「开启之后新建的」是第 25 题那版（只管开关第一次打开之后新建的，规则.生效于 由服务端 合上改动 记，关了再开不刷新），留作可选。
 * 改范围当场存（和开关一样），存量项目下次保存或点「完成节点」时按必填走
 */
export default function AdvanceCard({
  规则, 挡, 导出, 试算, 忙, 跑, 存, 财务 = false,
}: {
  规则: 组织规则["节点推进"]; 挡: string | null; 导出?: typeof 导出必填拦截Action; 试算?: typeof 试算必填Action; 忙: boolean;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法;
  /** 财务板块开着：必填目录才列它加的项（T-1056） */
  财务?: boolean;
}) {
  const [必填, set必填] = useState<Record<string, string[]>>(规则.必填);
  const [底, 记存] = useSaved(规则.必填);
  const 改了 = 能配必填的节点.some((n) => !同一份(必填[n], 底[n]));
  const 存必填 = () => 存记(() => 存(() => 改组织规则({ 节点推进: { 必填 } })), () => 记存(必填));
  useDirtyMark("seg-advance", 改了 ? 1 : 0, {
    名: "节点推进", 存: 存必填,
    弃: () => set必填(底),
  });
  const 阶段们 = (["线索", "商机", "订单"] as const).map((阶段) => ({ 阶段, 节点: 节点们[阶段].filter((n) => 能配必填的节点.includes(n)) }));
  const 时区 = useBusinessTimeZone();
  const 只管新建 = 规则.范围 === "新建";
  /*
    开关、「管哪些项目」改回全部项目都会立刻改全员能不能往前推（设置开关 N6）：先弹后果框，不确认不动；
    文案和开关总览同一份（switch-table.ts 开关后果of / 改回全部项目后果）。改成「开启之后新建的」只少管，不问
  */
  const { 问后果, 后果框, 开关 } = useAdvanceSwitch({ 规则, 挡, 忙, 跑 });
  const 改范围 = (范围: 节点推进范围) => {
    const 存 = () => 跑(() => 改组织规则({ 节点推进: { 范围 } }), "已保存");
    if (范围 !== "全部") return void 存();
    void 问后果({ ...改回全部项目后果(), 做: async () => ({ ok: await 存() }) });
  };

  return (
    <Card
      title={<span className="set-advance-title">{开关}节点推进</span>}
      className="set-card-fit"
      data-set-find="必填"
      extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}
    >
      <LastLine k="node_advance" 值={规则.开} />
      {后果框}
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        开了以后，给进程配上必填的几样，项目在这个进程上填齐了自动推到下一个进程（一次只推一格），进程变更里记一行「必填齐了，自动推进」。没填齐也能保存，项目页上会列出还差哪几样。配了必填的进程，没填齐谁都不能往前推（导入的历史订单除外），往后退照旧；没配的进程照原来手动推。改了清单以后，项目下次保存时按新清单走。默认关。
      </div>
      {/* 导不了的人（能导入导出 以外）不摆导出：点了也是服务端回「只有总管理能用」 */}
      {导出 && <RequiredBlockExport 导出={导出} 跑={跑} 忙={忙} />}
      {规则.开 && (
        <>
          <div className="set-advance-scope">
            <span>管哪些项目</span>
            <Segmented data-set-id="project.advance.scope"
              size="small" aria-label="节点推进管哪些项目" disabled={!!挡 || 忙}
              value={只管新建 ? "新建" : "全部"}
              onChange={(v) => 改范围(v as 节点推进范围)}
              options={[{ value: "全部", label: "全部项目" }, { value: "新建", label: "开启之后新建的" }]}
            />
          </div>
          <div className="set-advance-since" data-testid="节点推进生效时刻">
            {只管新建
              ? 规则.生效于
                ? `生效时刻：${dayjs(规则.生效于).format("YYYY-MM-DD HH:mm")}（${时区 ? "北京时间" : "本机时间"}），这之后新建的项目按必填走；之前的照手动推`
                : "开启之后新建的项目按必填走；之前的照手动推"
              : "存量项目和新建的项目都按必填走：存量项目点「完成节点」时缺的必填当场补齐"}
          </div>
          {阶段们.map(({ 阶段, 节点 }) => (
            <div key={阶段} style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>{阶段}阶段{节点.includes("潜客培育") && 含后售注}</div>
              {节点.map((n) => (
                <div key={n} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0, flexWrap: "wrap" }}>
                  <span style={{ flex: "0 0 96px", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={n}>{n}</span>
                  <Select data-set-id="project.advance.required"
                    aria-label={`「${n}」的必填`}
                    mode="multiple"
                    allowClear
                    style={{ flex: "1 1 240px", minWidth: 0 }}
                    placeholder="不配，照原来手动推"
                    disabled={!!挡}
                    options={财务 ? 必填选项 : 必填选项.filter((x) => !财务项名.has(x.value))}
                    value={必填[n] ?? []}
                    onChange={(v: string[]) => set必填((m) => ({ ...m, [n]: 宽严互斥(v, m[n] ?? []) }))}
                  />
                </div>
              ))}
            </div>
          ))}
          {!挡 && 试算 && <RequiredTrialBar 必填={必填} 改了={改了} 试算={试算} />}
          {!挡 && (
            <Space wrap style={{ marginTop: 4 }}>
              <Button data-set-id="project.act.projectsettingstab7" disabled={忙} onClick={() => set必填(Object.fromEntries(Object.entries(建议必填).map(([n, v]) => [本套节点名(n, 企业版字典), 财务 ? v.map((k) => (k === "底价" ? "建议成交价" as const : k)) : v])))}>用建议清单</Button>
              <CardSave><WhyOff why={!改了 && 没改话}><SaveButton disabled={忙 || !改了} 做={存必填}>保存</SaveButton></WhyOff></CardSave>
            </Space>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * 必填拦截记录导出（2026-11-23，lib/project/required-block.ts）：往前推被缺必填拦下的每一次都记着（开关关着也记线索验证那道），
 * 这里导近 N 天的明细、按节点分布、卡超 24 小时的项目数。开关开不开都摆（关着也有线索验证的拦截）；只摆给能导入导出的人，导不导服务端再判一遍
 */
function RequiredBlockExport({ 导出, 跑, 忙 }: { 导出: typeof 导出必填拦截Action; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 忙: boolean }) {
  const [天, set天] = useState(30);
  // 这段时间超过一次能导的行数：只导了最新的那些，按钮旁边说清从哪一刻起（汇总表里也写着）
  const [截断话, set截断话] = useState<string | null>(null);
  const 导 = () => 跑(async () => {
    const r = await 导出(天);
    if (!r.ok) return r;
    const d = r.数据;
    const 截断 = d.汇总.截断 ? `是：记录太多，只导了最新的 ${d.汇总.次数} 行（从 ${d.汇总.最早 ?? d.汇总.起} 起）；要看更早的，缩短天数分段导` : "否";
    set截断话(d.汇总.截断 ? `记录太多，只导了最新的 ${d.汇总.次数} 行（从 ${d.汇总.最早 ?? d.汇总.起} 起）` : null);
    const 汇总表 = {
      名: "汇总", 表头: ["项", "值"],
      行: [
        ["起", d.汇总.起], ["止", d.汇总.止], ["被拦次数", String(d.汇总.次数)], ["涉及项目数", String(d.汇总.项目数)], ["卡超 24 小时的项目数", String(d.汇总.卡超24小时项目数)],
        ["是否截断", 截断],
      ],
      列宽: [24, 24],
    };
    const bytes = 写xlsx([汇总表, { 名: "按节点", ...d.按节点 }, { 名: "拦截明细", ...d.明细 }]);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `必填拦截记录-近${天}天-${dayjs().format("YYYYMMDD")}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return { ok: true };
  }, "已导出必填拦截记录");
  return (
    <div className="set-advance-scope" data-testid="必填拦截导出">
      <span>必填拦截记录</span>
      <Select data-set-id="project.block_export"
        size="small" aria-label="导出近几天的必填拦截记录" value={天} onChange={set天} className="set-block-days"
        options={[7, 30, 90, 365].map((n) => ({ value: n, label: `近 ${n} 天` }))}
      />
      <Button data-set-id="project.act.projectsettingstab8" size="small" disabled={忙} onClick={() => void 导()}>导出</Button>
      {截断话 && <span className="set-block-cut" role="status">{截断话}</span>}
    </div>
  );
}
