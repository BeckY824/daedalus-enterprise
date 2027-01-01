import { describe, it, expect } from "vitest";
import { 预览, 高危等级, 包开关值, 包能力值, 包名们, 不入包开关, 指纹of, type 现状值 } from "@/lib/enterprise/scene-packs";
import { 开关表, 开关of } from "@/lib/enterprise/switch-table";
import { 能力层级, 能力表 } from "@/lib/capability-data";

const 默认现状: 现状值 = { 开关: {}, 能力: {} };
const 全关: 现状值 = { 开关: Object.fromEntries(开关表.map((s) => [s.k, typeof s.默认 === "string" ? s.默认 : false])), 能力: {} };

describe("包取值表守卫", () => {
  it("每个开关都在表里；不入包的就是那 23 项（轻量另不写 no_quota）", () => {
    for (const s of 开关表) expect(包开关值[s.k]).toBeTruthy();
    // 外贸 WhatsApp 要先有手机号（wa_need_phone）：默认关、由人单独打开，不入包
    // 首页粘贴聊天 4 项（二阶段 5.1）是新功能，按场景包「新功能默认不进包」不入包
    expect([...不入包开关].sort()).toEqual(["attach_usage", "auto_assign", "bulk_transfer", "coach_rec", "coach_scope", "contract_ocr", "create_roles", "dedup_trace_card", "feishu_inbound", "feishu_notice_card", "feishu_push", "finance_board", "finance_mgmt", "follow_rec", "hide_nurture", "invoice_ocr", "lead_quota", "market_judge", "multi_contract", "no_reach", "onboarding_guide", "paste_autoadvance", "paste_autofill", "paste_confirm_first", "paste_direct_write", "payment_fx", "pending_claim_remind", "pool_by_line", "pool_rating", "prebrief_push", "receipt_ocr", "receive_calendar", "recording_star", "return_judge", "script_library", "settle_base_off", "settle_pick", "share_confirm", "short_judge", "stop_clock", "sync_feishu", "wa_need_phone", "weekend_clock"]);
  });
  it("子开关打开的包里父开关也打开（父关着子打不开）", () => {
    for (const 包 of 包名们) for (const s of 开关表) {
      if (!s.parent || s.默认 === true) continue; // no_quota 默认就开（父关着也是开），轻量写开 = 保持默认，不算「打开」
      if (包开关值[s.k][包] === true) expect(包开关值[s.parent][包]).toBe(true);
    }
  });
  it("二选一的值都在选项里", () => {
    for (const 包 of 包名们) expect(开关of.push_perm.opts!.map((o) => o[0])).toContain(包开关值.push_perm[包]);
  });
  it("能力值：只含增强层、不含 scene-pack；协同 ⊇ 轻量打开的；强管控三项明写 true", () => {
    for (const 包 of 包名们) for (const k of Object.keys(包能力值[包])) {
      expect(能力层级(k as never)).toBe("增强");
      expect(k).not.toBe("scene-pack");
    }
    // E-771 + E-1018：轻量 = 新客户默认值，七项关、其余增强全开；底线三项不在包里（不受预设影响）
    for (const k of ["ai-assistant", "ai-research", "coach-recording", "coach-topic", "objection-judge", "prebrief", "review-card"] as const) expect(包能力值.轻量[k], k).toBe(false);
    for (const [k, v] of Object.entries(包能力值.轻量)) if (!["ai-assistant", "ai-research", "coach-recording", "coach-topic", "objection-judge", "prebrief", "review-card"].includes(k)) expect(v, k).toBe(true);
    for (const k of ["dedup-trace", "recycle-bin", "audit-log", "soft-delete", "dedup-trace-card", "onboarding-guide", "personal-export", "prebrief-push"]) for (const 包 of 包名们) expect(k in 包能力值[包]).toBe(false);
    expect(包能力值.轻量["ai-assistant"]).toBe(false);
    expect(包能力值.协同["ai-assistant"]).toBe(true);
    expect(包能力值.协同["objection-judge"]).toBe(true);
    expect(包能力值.协同["coach-recording"]).toBe(false);
    for (const k of ["attachment-perm", "follow-perm", "release-cap"] as const) expect(包能力值.强管控[k]).toBe(true);
    expect(Object.keys(包能力值.轻量).length).toBe(Object.values(能力表).filter((k) => 能力层级(k) === "增强" && k !== "scene-pack" && k !== "dedup-trace-card" && k !== "ai-card-trace" && k !== "onboarding-guide" && k !== "delete-request" && k !== "personal-export" && k !== "coach-desk" && k !== "skill-score" && k !== "script-library" && k !== "recording-star" && k !== "finance-mgmt" && k !== "multi-contract" && k !== "invoice-ocr" && k !== "receipt-ocr" && k !== "contract-ocr" && k !== "receive-calendar" && k !== "lead-exempt" && k !== "prebrief-push" && !["settle-pick", "settle-base-off", "finance-board", "payment-fx", "attach-usage", "home-paste-direct-write", "guide-agent", "mobile-bottom-nav", "cold-21-43", "invoice-by-amount", "finance-proof", "reason-write", "feishu-notice-card", "line-fix", "playbook", "suggest-reply"].includes(k)).length);
  });
});

describe("高危等级", () => {
  it("红 / 黄 / 无", () => {
    for (const k of ["tri_state", "node_timeout", "org_scope"]) expect(高危等级(k)).toBe("红");
    for (const k of ["field_perm", "hold_cap", "push_perm", "node_advance", "reply_overdue", "repeat_sleep_assign"]) expect(高危等级(k)).toBe("黄");
    for (const k of ["no_quota", "market_review", "feishu_push", "不存在"]) expect(高危等级(k)).toBe("无");
  });
});

describe("预览（P2-L3j 补）", () => {
  it("关掉 field_perm 至少标黄；多选值 push_perm 的文案是「改成…」", () => {
    const 开 = { ...全关, 开关: { ...全关.开关, field_perm: true, push_perm: "仅上级推" } };
    const p = 预览("轻量", 开);
    expect(p.关掉.find((x) => x.键 === "field_perm")?.级).toBe("黄");
    const 推 = p.关掉.find((x) => x.键 === "push_perm");
    expect(推?.话).toBe("改成「负责人可推」");
    const q = 预览("强管控", 全关);
    expect(q.打开.find((x) => x.键 === "push_perm")?.话).toBe("改成「仅上级推」");
  });
});

describe("预览", () => {
  it("四块 + 指纹齐全；不入包的 18 项永远在不动里", () => {
    for (const 包 of 包名们) {
      const p = 预览(包, 默认现状);
      // 轻量另不写 no_quota（Even 认过的预览稿轻量不动不设配额）
      const 基 = ["attach_usage", "auto_assign", "bulk_transfer", "coach_rec", "coach_scope", "contract_ocr", "create_roles", "dedup_trace_card", "feishu_inbound", "feishu_notice_card", "feishu_push", "finance_board", "finance_mgmt", "follow_rec", "hide_nurture", "invoice_ocr", "lead_quota", "market_judge", "multi_contract", "no_reach", "onboarding_guide", "paste_autoadvance", "paste_autofill", "paste_confirm_first", "paste_direct_write", "payment_fx", "pending_claim_remind", "pool_by_line", "pool_rating", "prebrief_push", "receipt_ocr", "receive_calendar", "recording_star", "return_judge", "script_library", "settle_base_off", "settle_pick", "share_confirm", "short_judge", "stop_clock", "sync_feishu", "wa_need_phone", "weekend_clock"];
      expect(p.不动.不入包.sort()).toEqual(包 === "轻量" ? [...基, "no_quota"].sort() : 基);
      expect(p.指纹).toMatch(/^[0-9a-f]{16}$/);
      expect(p.关掉.every((x) => x.到 !== x.从)).toBe(true);
      expect(p.打开.every((x) => x.到 !== x.从)).toBe(true);
    }
  });

  it("从 c2 式默认现状切轻量：醒目关掉 4 个默认开着的（扫库、超时转、市场复核、无意义沟通）", () => {
    const p = 预览("轻量", 默认现状);
    const 开关关掉 = p.关掉.filter((x) => !x.键.startsWith("cap:")).map((x) => x.键).sort();
    expect(开关关掉).toEqual(["block_meaningless", "market_review", "reply_overdue", "scan_detect"]);
    expect(p.需二次确认).toBe(true); // 关掉 ≥3
    expect(p.打开.filter((x) => !x.键.startsWith("cap:")).map((x) => x.键)).toEqual([]);
  });

  it("从全关切强管控：红项都在打开里，二次确认，org_scope 单独一行提醒", () => {
    const p = 预览("强管控", 全关);
    const 红 = p.打开.filter((x) => x.级 === "红").map((x) => x.键).sort();
    expect(红).toEqual(["node_timeout", "org_scope", "tri_state"]);
    expect(p.需二次确认).toBe(true);
    expect(p.要注意.some((s) => s.includes("按组织架构看客户") && s.includes("打开"))).toBe(true);
    expect(p.打开.find((x) => x.键 === "push_perm")).toMatchObject({ 从: "负责人可推", 到: "仅上级推", 级: "黄" });
  });

  it("切到和现状完全一致的包：四块都空，不用二次确认", () => {
    const 现开关: Record<string, boolean | string> = {};
    for (const s of 开关表) 现开关[s.k] = 包开关值[s.k].协同 ?? (s.默认 as boolean | string);
    const p = 预览("协同", { 开关: 现开关, 能力: { ...包能力值.协同 }, 节点范围: "新建" });
    expect(p.关掉).toEqual([]);
    expect(p.打开).toEqual([]);
    expect(p.需二次确认).toBe(false);
    expect(p.不动.已一致).toBeGreaterThan(20);
  });

  it("只含黄项的变化不需要二次确认", () => {
    const 现开关: Record<string, boolean | string> = {};
    for (const s of 开关表) 现开关[s.k] = 包开关值[s.k].协同 ?? (s.默认 as boolean | string);
    现开关.hold_cap = false;
    const p = 预览("协同", { 开关: 现开关, 能力: { ...包能力值.协同 }, 节点范围: "新建" });
    expect(p.打开.map((x) => x.键)).toEqual(["hold_cap"]);
    expect(p.需二次确认).toBe(false);
  });

  it("授权未含的能力：不进打开 / 关掉，列在不动里并提示", () => {
    const p = 预览("协同", { 开关: {}, 能力: {}, 授权未含: ["ai-assistant"] });
    expect(p.不动.授权未含).toEqual(["ai-assistant"]);
    expect(p.打开.find((x) => x.键 === "cap:ai-assistant")).toBeUndefined();
    expect(p.要注意.some((s) => s.includes("授权未包含"))).toBe(true);
  });

  it("空转提示、当场数、全员人数进要注意", () => {
    const p = 预览("强管控", { ...全关, 全员: 37, 空转: { node_timeout: "进程时长都没设" }, 当场数: { node_timeout: 12 } });
    expect(p.要注意.some((s) => s.includes("超时回收") && s.includes("12"))).toBe(true);
    expect(p.要注意.some((s) => s.includes("没起作用") || s.includes("不会起作用"))).toBe(true);
    expect(p.要注意.some((s) => s.includes("37"))).toBe(true);
  });

  it("指纹：同输入同值；现状变一项就变；包名不同就不同；全员 / 提示文字不影响", () => {
    const a = 预览("协同", 默认现状).指纹;
    expect(预览("协同", { 开关: {}, 能力: {}, 全员: 99 }).指纹).toBe(a);
    expect(预览("协同", { 开关: { hold_cap: true }, 能力: {} }).指纹).not.toBe(a);
    expect(预览("轻量", 默认现状).指纹).not.toBe(a);
    expect(预览("协同", { 开关: {}, 能力: { channel: false } }).指纹).not.toBe(a);
    expect(指纹of("a")).not.toBe(指纹of("b"));
  });

  it("纯函数：不改入参", () => {
    const 现: 现状值 = { 开关: { hold_cap: true }, 能力: { channel: false } };
    const 快 = JSON.stringify(现);
    预览("强管控", 现);
    expect(JSON.stringify(现)).toBe(快);
  });
});

describe("阶段二：开了也不起作用 / 节点推进范围", () => {
  const 全关现状 = (改: Partial<Parameters<typeof 预览>[1]> = {}) => ({ 开关: Object.fromEntries(开关表.map((s) => [s.k, false])) as Record<string, boolean>, 能力: {}, ...改 });
  it("字段权限表没改过 / 没配必填：强管控预览各给一条提示并带跳转；改过 / 配过就没有", () => {
    const 空 = 预览("强管控", 全关现状({ 字段权限表改过: false, 必填进程数: 0 }));
    expect(空.提示们.find((t) => t.话.includes("字段权限") && t.话.includes("打开了也不会起作用"))?.去).toBeTruthy();
    expect(空.提示们.find((t) => t.话.includes("节点推进") && t.话.includes("打开了也不会起作用"))?.去?.tab).toBeTruthy();
    expect(空.要注意).toEqual(空.提示们.map((t) => t.话));
    const 有 = 预览("强管控", 全关现状({ 字段权限表改过: true, 必填进程数: 2 }));
    expect(有.要注意.some((t) => t.includes("打开了也不会起作用"))).toBe(false);
  });
  it("仅上级推但组织看客户没开（包也没开它）：提示；包里开了就不提示", () => {
    const 现 = 全关现状();
    expect(预览("强管控", 现).要注意.some((t) => t.includes("仅上级推") || t.includes("没有上下级"))).toBe(false); // 强管控同时开 org_scope
    // 现状里 org_scope 关、包也不开它的情形，用不开 org_scope 的包定义模拟
    const 原 = 包开关值.org_scope.强管控;
    (包开关值.org_scope as Record<string, boolean>).强管控 = false;
    try {
      expect(预览("强管控", 现).要注意.some((t) => t.includes("按组织架构看客户") && t.includes("打开了也不会起作用"))).toBe(true);
    } finally {
      (包开关值.org_scope as Record<string, boolean>).强管控 = 原 as boolean;
    }
  });
  it("节点推进范围：协同 = 新建、强管控 = 全部，进打开列表、进指纹；轻量不写范围", () => {
    const 协 = 预览("协同", 全关现状({ 节点范围: "全部" }));
    expect(协.打开.find((x) => x.键 === "node_range")).toMatchObject({ 从: "全部", 到: "新建" });
    const 强 = 预览("强管控", 全关现状({ 节点范围: "新建" }));
    expect(强.打开.find((x) => x.键 === "node_range")).toMatchObject({ 从: "新建", 到: "全部" });
    expect(预览("轻量", 全关现状({ 节点范围: "新建" })).打开.some((x) => x.键 === "node_range")).toBe(false);
    expect(预览("协同", 全关现状({ 节点范围: "全部" })).指纹).not.toBe(预览("协同", 全关现状({ 节点范围: "新建" })).指纹);
  });
  it("轻量包不写 no_quota", () => {
    expect(包开关值.no_quota.轻量).toBeUndefined();
  });
});
