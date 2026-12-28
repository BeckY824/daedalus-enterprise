/**
 * 设置开关 N7（11-23）守卫：开关文案表、总览、原卡三处对得上。漏一处不报错，只会是总览少一项、两边说法不一样。
 *   - switch-table 和 开关键 名单一一对得上、键不重复；组织规则 8 条每条都有对应的总览开关（rule-switch-map 规则开关）
 *   - 子开关的父开关在表里；二选一有默认那一项
 *   - 原卡（ProjectSettingsTab）和总览（SwitchesTab）用同一个确认钩子、同一份后果文案
 *   - 后果框：父开关关掉时写「连带」；仅上级推在「按组织架构看客户」关着时写不起作用
 *   - 不再说「本线下一位」（客户 11-23）
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 开关表, 开关of, 开关后果of, 改回全部项目后果, 改的人, type 开关键 } from "@/lib/enterprise/switch-table";
import { 规则名们, 规则, 关掉后果 } from "@/lib/enterprise/rules-table";
import { 设置项们 } from "@/lib/enterprise/settings-registry";

const 读 = (p: string) => fs.readFileSync(path.resolve(__dirname, "../src", p), "utf8");

describe("开关文案表", () => {
  it("和 开关键 名单一一对得上、键不重复；子开关的父开关在表里；二选一的默认是其中一项", () => {
    const 名单 = [...读("lib/enterprise/switch-table.ts").match(/export type 开关键 =([^;]+);/)![1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    expect(名单.length).toBeGreaterThan(50);
    expect(开关表.map((s) => s.k).sort()).toEqual([...名单].sort());
    expect(new Set(名单).size).toBe(名单.length);
    for (const s of 开关表) {
      if (s.parent) expect(开关of[s.parent]).toBeTruthy();
      if (s.opts) expect(s.opts.map(([v]) => v)).toContain(s.默认);
      expect(s.what).not.toContain("本线下一位");
    }
    expect(改的人).toBe("总管理（系统管理员）");
  });

  it("关「免打扰」两处都写清：新线索马上按不免打扰算，已经在计时的仍按原来写明的时刻收（T-0469）", () => {
    for (const 话 of [关掉后果.免打扰, 开关of.quiet_hours.off]) {
      expect(话).toContain("新来的线索马上按不免打扰算");
      expect(话).toContain("已经在计时的仍按原来写明的时刻收");
      expect(话).not.toContain("立即提醒或收回");
    }
  });

  it("组织规则每一条都在总览里（lib/enterprise/rule-switch-map 的 规则开关 映射齐全；设置页和首页 AI 都从它引、不各抄）", () => {
    const src = 读("lib/enterprise/rule-switch-map.ts");
    for (const n of 规则名们) expect(src).toMatch(new RegExp(`${n}: "[a-z_]+"`));
    for (const f of ["app/(app)/settings/switch-actions.ts", "lib/agent/usage-tool.ts"]) {
      const u = 读(f);
      expect(u).toContain('from "@/lib/enterprise/rule-switch-map"');
      expect(u).not.toMatch(/const 规则开关[:\s]/);
    }
    for (const n of 规则名们) expect(规则[n].说明).not.toContain("本线下一位");
  });

  it("原卡用先数钩子、同一份后果文案", () => {
    // 单 2 拆段后：先数钩子在 seg/Timeout、seg/HoldCap；项目推进的后果文案在 seg/Advance
    for (const f of ["app/(app)/settings/seg/Timeout.tsx", "app/(app)/settings/seg/HoldCap.tsx"]) {
      expect(读(f), f).toContain('from "../use-count-confirm"');
    }
    const 推进 = 读("app/(app)/settings/seg/Advance.tsx");
    expect(推进).toContain("开关后果of");
    expect(推进).toContain("改回全部项目后果");
  });
});

describe("后果文案", () => {
  it("关父开关写连带；打开写会怎样、影响谁（带人数）、生效", () => {
    const 关 = 开关后果of("lead_assign", false, { 全员: 43, 开着的子开关: ["lead_giveup"] });
    expect(关.题).toBe("关掉「线索分配和配额」？");
    expect(关.后果.map((x) => x.标)).toEqual(["会怎样", "连带", "影响谁", "生效"]);
    expect(关.危).toBe(true);
    const 开 = 开关后果of("first_two", true, { 全员: 43 });
    expect(开.后果.find((x) => x.标 === "影响谁")?.话).toBe("全员（43 人）的项目");
    expect(开.危).toBe(false);
    // 不知道人数（原卡）：只说全员
    expect(开关后果of("first_two", true).后果.find((x) => x.标 === "影响谁")?.话).toBe("全员的项目");
  });

  it("仅上级推：按组织架构看客户关着写不起作用；开着写依赖", () => {
    expect(开关后果of("push_perm", "仅上级推", { 按组织看客户: false }).后果.map((x) => x.话).join()).toContain("选了也不起作用");
    expect(开关后果of("push_perm", "仅上级推", { 按组织看客户: true }).后果.map((x) => x.话).join()).toContain("总管理照旧能推");
  });

  it("改回全部项目：存量项目也按必填走", () => {
    expect(改回全部项目后果(43).后果[0].话).toContain("开启之前建的项目也按必填走");
  });
});

/**
 * 开关都有设置页入口（12-09）：12-07 删开关总览后四个开关丢了入口而没有用例变红。
 * 穷举表的类型是 Record<开关键, id>：以后加新开关不填这张表，类型检查就红。
 * 填的 id 都核过源码：该锚在设置页里是一个能拨的 Switch（push_perm 是 Radio.Group 选项）；8 条组织规则共用 org.rule.switch（循环渲染）。
 */
const 开关入口: Record<开关键, string> = {
  org_scope: "org.rule.switch", field_perm: "org.rule.switch", lead_assign: "org.rule.switch", lead_giveup: "org.rule.switch",
  market_review: "org.rule.switch", reply_overdue: "org.rule.switch", block_meaningless: "org.rule.switch", short_judge: "org.rule.switch", wa_need_phone: "org.rule.switch", quiet_hours: "org.rule.switch", weekend_clock: "org.rule.switch", share_confirm: "org.rule.switch", return_judge: "org.rule.switch", no_reach: "org.rule.switch",
  no_quota: "org.rule.no_quota",
  scan_detect: "org.switch.scan_detect", repeat_sleep_assign: "org.switch.repeat_sleep", pending_claim_remind: "org.switch.pending_claim", market_judge: "org.switch.market_judge", pool_by_line: "org.switch.pool_by_line", pool_rating: "org.switch.pool_rating", create_roles: "org.switch.create_roles",
  node_advance: "project.advance.switch", first_two: "project.stage.talk", hide_nurture: "project.stage.hide_nurture",
  push_perm: "project.stage.push", hold_cap: "project.limit.switch", node_timeout: "project.timeout.switch",
  tri_state: "recycle.switch", feishu_push: "org.feishu_push", sync_feishu: "org.sync.switch", coach_rec: "asr.switch", follow_rec: "asr.follow",
  paste_direct_write: "org.switch.paste_direct_write", paste_confirm_first: "org.switch.paste_confirm_first", paste_autofill: "org.switch.paste_autofill",
  paste_autoadvance: "org.switch.paste_autoadvance", feishu_inbound: "org.switch.feishu_inbound", feishu_notice_card: "org.switch.feishu_notice_card", script_library: "org.switch.script_library", recording_star: "org.switch.recording_star", finance_mgmt: "org.switch.finance_mgmt", multi_contract: "org.switch.multi_contract", invoice_ocr: "org.switch.invoice_ocr", payment_fx: "org.switch.payment_fx", finance_board: "org.switch.finance_board", receipt_ocr: "org.switch.receipt_ocr", contract_ocr: "org.switch.contract_ocr", settle_pick: "org.switch.settle_pick", settle_base_off: "org.switch.settle_base_off", attach_usage: "org.switch.attach_usage", onboarding_guide: "org.switch.onboarding_guide", dedup_trace_card: "org.switch.dedup_trace_card", receive_calendar: "org.switch.receive_calendar", prebrief_push: "org.switch.prebrief_push", auto_assign: "org.switch.auto_assign", bulk_transfer: "org.switch.bulk_transfer", lead_quota: "org.switch.lead_quota", stop_clock: "org.switch.stop_clock", coach_scope: "org.switch.coach_scope",
};

describe("开关都有设置页入口", () => {
  it("开关表每一项都在入口表里，入口 id 都在设置注册表", () => {
    expect(Object.keys(开关入口).sort()).toEqual(开关表.map((s) => s.k).sort());
    const ids = new Set(设置项们.map((x) => x.id));
    for (const [k, id] of Object.entries(开关入口)) expect(ids.has(id), `${k} → ${id}`).toBe(true);
  });
});

describe("话术库开关说明不再写「全员」（1212A-65b）", () => {
  it("名单里的角色能看，默认总管理、销售管理", () => {
    const 段 = JSON.stringify(开关of.script_library);
    expect(段).not.toContain("全员能查看");
    expect(段).not.toContain("所有成员能看");
    expect(段).not.toContain("全员（看）");
    expect(段).toContain("默认总管理、销售管理、系统管理员");
    expect(段).toContain("销售要另外勾进名单");
  });
});

describe("市场判定开关说明（T-0449）", () => {
  it("说明写「多两列」、列名 MQL 合格率 / SQL 有效率，并写明兼职不用判", () => {
    const w = 开关of.market_judge.what;
    expect(w).toContain("渠道列表多两列");
    expect(w).toContain("「MQL 合格率」");
    expect(w).toContain("「SQL 有效率」");
    expect(w).not.toContain("多一列");
    expect(w).toContain("兼销售或销售管理的不用判");
    expect(w).toContain("渠道列表多两列「MQL 合格率」「SQL 有效率」；渠道看板原「有效率」改叫「SQL 有效率（销售验证）」");
    expect(w).toContain("导入、批量转让、重复咨询、查重领取不用判");
  });
});
