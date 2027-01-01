/**
 * F-062 阶段二：其余入口的下一步时间——AI 卡收口径（没说钟点 08:30、说了原样）、选择器取值 / 补钟点、
 * 禁选今天已过去的钟点、提醒正文带钟点。纯函数，不靠宿主时区。
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { 补默认钟点, 选择器取值, 解析下一步时间 } from "@/lib/project-core/next-step-time";
import { 禁已过钟点, 几天后默认钟点, 下一步选择器属性 } from "@/lib/project-core/next-step-picker";
import { 收下一步时间, buildProposal } from "@/lib/agent/proposals";
import { buildProjectProposal, 项目卡缺 } from "@/lib/agent/project-proposals";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import type { BusinessConfig } from "@/lib/business";
import { 项目沟通预填 } from "@/lib/project-core/project-fields";
import { dayjs } from "@/lib/utils";
import { 北京日 } from "./helpers/beijing-date";

afterEach(() => { vi.useRealTimers(); });

describe("补默认钟点 / 选择器取值", () => {
  it("纯日期、00:00 补 08:30；有钟点原样；秒去掉；认不出原样；空 = 空", () => {
    expect(补默认钟点("2026-12-04")).toBe("2026-12-04 08:30");
    expect(补默认钟点("2026-12-04 00:00")).toBe("2026-12-04 08:30");
    expect(补默认钟点("2026-12-04T00:00:00")).toBe("2026-12-04 08:30");
    expect(补默认钟点("2026-12-04 15:00")).toBe("2026-12-04 15:00");
    expect(补默认钟点("2026-12-04 15:00:30")).toBe("2026-12-04 15:00");
    expect(补默认钟点("明天")).toBe("明天");
    expect(补默认钟点(null)).toBe("");
    expect(选择器取值("2026-12-04")).toBe("2026-12-04 08:30");
    expect(选择器取值("")).toBeNull();
  });
});

describe("AI：下一步时间", () => {
  it("收下一步时间：没给 = 空；纯日期 -> 08:30；带钟点原样；年月日 / 斜杠写法也收；看不懂报错", () => {
    expect(收下一步时间(undefined)).toEqual({ ok: true, at: "" });
    expect(收下一步时间("2026-12-04")).toEqual({ ok: true, at: "2026-12-04 08:30" });
    expect(收下一步时间("2026-12-04 15:00")).toEqual({ ok: true, at: "2026-12-04 15:00" });
    expect(收下一步时间("2026/12/4")).toEqual({ ok: true, at: "2026-12-04 08:30" });
    expect(收下一步时间("2026年12月4日")).toEqual({ ok: true, at: "2026-12-04 08:30" });
    expect(收下一步时间("下周三")).toEqual({ ok: false });
    expect(解析下一步时间("2026-12-04 08:30")).toEqual(new Date("2026-12-04T08:30:00+08:00"));
  });

  it("新线索卡 nextAt：不再落 UTC ISO，也不落 00:00", () => {
    const b = { ...DEFAULT_BUSINESS, currency: "CNY" } as BusinessConfig & { currency: string };
    const 日 = buildProposal("a", "add_lead", { id: "", name: "" }, { name: "甲", reason: "r", nextAt: "2026-12-04" }, b);
    expect(日.ok && (日.proposal as { nextAt?: string }).nextAt).toBe("2026-12-04 08:30");
    const 钟 = buildProposal("a", "add_lead", { id: "", name: "" }, { name: "甲", reason: "r", nextAt: "2026-12-04 15:00" }, b);
    expect(钟.ok && (钟.proposal as { nextAt?: string }).nextAt).toBe("2026-12-04 15:00");
    expect(buildProposal("a", "add_lead", { id: "", name: "" }, { name: "甲", reason: "r", nextAt: "随便" }, b)).toMatchObject({ ok: false });
  });

  it("项目沟通卡 project_followup：纯日期 -> 08:30，带钟点原样，没给留空", () => {
    const 基 = { id: "a", customerId: "c", customerName: "客", reason: "r" };
    const 造 = (t?: string) => buildProjectProposal(基, "project_followup", { type: "PHONE", content: "聊了", 下一步: "发报价", ...(t ? { 下一步时间: t } : {}) }, DEFAULT_BUSINESS as BusinessConfig);
    expect(造("2026-12-04")).toMatchObject({ ok: true, proposal: { 下一步时间: "2026-12-04 08:30" } });
    expect(造("2026-12-04 10:15")).toMatchObject({ ok: true, proposal: { 下一步时间: "2026-12-04 10:15" } });
    expect(造()).toMatchObject({ ok: true, proposal: { 下一步时间: "" } });
    expect(造("乱写")).toMatchObject({ ok: false });
  });

  it("项目沟通卡：晚上说「改到今天」没说几点，默认 08:30 已过就空着、必须补；早上说、说了钟点、别的日子照旧（T-1445）", () => {
    const 基 = { id: "a", customerId: "c", customerName: "客", reason: "r" };
    const 造 = (t: string, 现在: string) => {
      const r = buildProjectProposal(基, "project_followup", { targetId: "p", type: "PHONE", content: "聊了", 下一步: "发报价", 下一步时间: t }, DEFAULT_BUSINESS as BusinessConfig, new Date(现在));
      if (!r.ok) throw new Error(r.error);
      return r.proposal as typeof r.proposal & { 下一步时间: string; 要时间?: boolean };
    };
    const 晚 = "2000-01-04T23:20:00+08:00", 早 = "2000-01-04T07:00:00+08:00";
    for (const t of ["2000-01-04", "2000/1/4", "2000-01-04 00:00"]) {
      const p = 造(t, 晚);
      expect(p.下一步时间).toBe("");
      expect(p.要时间).toBe(true);
      expect(项目卡缺(p)).toContain("下一步时间");
    }
    expect(造("2000-01-04", 早).下一步时间).toBe("2000-01-04 08:30");
    expect(造("2000-01-04 10:00", 晚).下一步时间).toBe("2000-01-04 10:00");
    const 明 = 造("2000-01-05", 晚);
    expect(明.下一步时间).toBe("2000-01-05 08:30");
    expect(明.要时间).toBeUndefined();
  });

  it("记沟通弹窗的 AI 预填：下一步时间带 HH:mm；日期零点补 08:30", () => {
    const 草稿 = (plannedAt: string) => ({ followUp: { type: "PHONE", content: "聊了", title: "", occurredAt: "" }, tasks: [], plan: { subject: "回电", plannedAt } }) as never;
    const 远日 = 北京日(new Date(Date.now() + 50 * 365 * 86400e3)); // 远将来：当下 +50 年，不写死年份
    expect(项目沟通预填(草稿(`${远日} 00:00`), ["PHONE"]).下一步时间).toBe(`${远日} 08:30`);
    expect(项目沟通预填(草稿(`${远日} 16:00`), ["PHONE"]).下一步时间).toBe(`${远日} 16:00`);
  });
});

describe("选择器：默认钟点与禁选已过钟点", () => {
  it("几天后默认钟点 = 北京那天 08:30；选择器属性：分钟步长 5、带 HH:mm、默认时刻 08:30", () => {
    expect(几天后默认钟点(3)).toBe(`${dayjs().add(3, "day").format("YYYY-MM-DD")} 08:30`);
    const 属 = 下一步选择器属性();
    expect(属.format).toBe("YYYY-MM-DD HH:mm");
    expect(属.showTime.minuteStep).toBe(5);
    expect(属.showTime.defaultValue.format("HH:mm")).toBe("08:30");
  });

  it("今天只禁已过去的钟点，别的日子全开", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T07:20:00+08:00"));
    const 今 = 禁已过钟点(dayjs());
    expect(今.disabledHours!()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(今.disabledMinutes!(7)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(今.disabledMinutes!(8)).toEqual([]);
    expect(禁已过钟点(dayjs().add(1, "day"))).toEqual({});
    expect(禁已过钟点(null)).toEqual({});
  });
});
