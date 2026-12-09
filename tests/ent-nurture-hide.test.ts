/**
 * 隐藏潜客培育（M-节点-12，Even E-789 四；org-rules 阶段.隐藏潜客培育，默认关）：
 *   关着：行为完全不变（回归）；开着：② 潜客培育必填不再按必填走、线索验证的必填照旧；④ 初判不能选「还需培育」；
 *   ③ 挪动：清单数 = 挪动数、留痕、重复点不重复挪、清单变了不挪、仅记录用 / 公海 / 有结局的不挪、待分配标记不动、关回不回挪。
 * 时间：测试里不写日历日期，远期按当前时间往后算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规整组织规则, 默认组织规则 } from "@/lib/project/org-rules";
import { 节点必填 } from "@/lib/project/required";
import { 销售初判 } from "@/lib/project/lead-verify";
import { 判MQLAction } from "@/app/(app)/projects/actions";
import { 改节点 } from "@/lib/project/db";
import { 仅记录用来源 } from "@/lib/project/system-created";
import { 挪动清单of, 挪动理由 } from "@/lib/project/nurture-hide-move";
import { 读挪动清单, 确认挪动潜客培育 } from "@/app/(app)/settings/nurture-hide-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人;
let 甲: 人;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 序 = 0;
const 远期 = beijingDay(new Date(Date.now() + 400 * 86_400_000));
const 项目 = async (补: Record<string, unknown> = {}) => {
  序 += 1;
  const c = await prisma.customer.create({ data: { name: `客户${序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 甲.id } });
  return (await prisma.project.create({ data: { name: `项${序}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育", ...补 } })).id;
};
const 确认 = (n: number, 指纹?: string) => 以(总管, async () => {
  const c = await 读挪动清单();
  return 确认挪动潜客培育(n, 指纹 ?? (c.ok ? c.清单.指纹 : "x"));
});
const 项目of = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 设隐藏 = async (on: boolean) => {
  await setSetting("orgRules", { ...默认组织规则, 阶段: { ...默认组织规则.阶段, 隐藏潜客培育: on } });
  invalidateSettingsCache();
  忘掉企业版范围();
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "ADMIN", "director");
  甲 = await 造人("jia", "SALES", "sales");
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("开关与必填（纯规则）", () => {
  it("默认关；规整后保持关，开了读得回来", () => {
    expect(规整组织规则(null).阶段.隐藏潜客培育).toBe(false);
    expect(规整组织规则({ 阶段: { 隐藏潜客培育: true } }).阶段.隐藏潜客培育).toBe(true);
  });
  it("关着：潜客培育必填照旧；开着：潜客培育不再按必填走，线索验证照旧（默认选填、总管理勾了才必填）", () => {
    const 配 = { 节点推进: { 开: true, 必填: { 潜客培育: ["需求"], 线索验证: ["需求描述"] }, 生效于: null, 范围: "全部" as const } };
    const 关 = 规整组织规则({ ...配, 阶段: { 隐藏潜客培育: false } });
    const 开 = 规整组织规则({ ...配, 阶段: { 隐藏潜客培育: true } });
    expect(节点必填(关, "潜客培育")).toEqual(["需求"]);
    expect(节点必填(开, "潜客培育")).toEqual([]);
    expect(节点必填(关, "线索验证")).toEqual(["需求描述"]);
    expect(节点必填(开, "线索验证")).toEqual(["需求描述"]);
    // 没勾的线索验证：开着也不自动加（默认选填）
    const 没勾 = 规整组织规则({ 节点推进: { 开: true, 必填: { 潜客培育: ["需求"] }, 生效于: null, 范围: "全部" }, 阶段: { 隐藏潜客培育: true } });
    expect(节点必填(没勾, "线索验证")).toEqual([]);
  });
});

describe("销售初判不给「还需培育」", () => {
  const 判 = async () => {
    const L = await 项目({ node: "线索验证" });
    return { L, r: await 销售初判({ id: 甲.id, role: 甲.role }, L, "还需培育", { 下一步时间: 远期, 计划内容: "下次聊预算" }) };
  };
  it("关着：照旧回潜客培育", async () => {
    await 设隐藏(false);
    const { L, r } = await 以(甲, 判);
    expect(r.ok).toBe(true);
    expect((await 项目of(L)).node).toBe("潜客培育");
  });
  it("开着：拒绝、项目不动、提示用跟进计划 / 待办", async () => {
    await 设隐藏(true);
    const { L, r } = await 以(甲, 判);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("跟进计划");
    expect((await 项目of(L)).node).toBe("线索验证");
  });
  it("开着：判无效照常能判（有效要先有有效沟通，不在这里测）", async () => {
    await 设隐藏(true);
    const L = await 项目({ node: "线索验证" });
    const r = await 以(甲, () => 销售初判({ id: 甲.id, role: 甲.role }, L, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }));
    expect(r.ok).toBe(true);
  });
});

describe("一次性挪动", () => {
  it("清单只含在推的潜客培育：仅记录用、公海、有结局、已删、别的节点都不含；只出项目号和负责人", async () => {
    const 要 = [await 项目(), await 项目({ source: "别的来源" })];
    await 项目({ source: 仅记录用来源 });
    await 项目({ pooledAt: new Date(0) });
    await 项目({ result: "线索流失" });
    await 项目({ deletedAt: new Date(0) });
    await 项目({ node: "线索验证" });
    const 单 = await 挪动清单of(prisma);
    expect(单.个数).toBe(2);
    expect(单.项目们.map((x) => x.项目号).sort()).toEqual([...要].sort());
    expect(Object.keys(单.项目们[0]).sort()).toEqual(["负责人", "项目号"]);
  });

  it("开关没开：不让挪；开了之后：清单数 = 挪动数，留痕，待分配标记不动，别的不动", async () => {
    const 待分配 = await 项目({ awaitAssignAt: new Date(0), source: "x" });
    const 普通 = await 项目();
    const 不挪 = await 项目({ source: 仅记录用来源 });
    expect((await 确认(2)).ok).toBe(false);
    expect((await 项目of(普通)).node).toBe("潜客培育");
    await 设隐藏(true);
    const 清 = await 以(总管, () => 读挪动清单());
    expect(清.ok && 清.清单.个数).toBe(2);
    expect(清.ok && 清.开着).toBe(true);
    const r = await 确认(2);
    expect(r).toMatchObject({ ok: true, 挪了: 2 });
    expect((await 项目of(普通)).node).toBe("线索验证");
    const 待 = await 项目of(待分配);
    expect(待.node).toBe("线索验证");
    expect(待.awaitAssignAt).not.toBeNull();
    expect((await 项目of(不挪)).node).toBe("潜客培育");
    const 日志 = await prisma.projectNodeLog.findMany({ where: { reason: 挪动理由 } });
    expect(日志).toHaveLength(2);
    expect(日志.every((l) => l.fromNode === "潜客培育" && l.toNode === "线索验证" && l.userId === 总管.id)).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: "nurtureHideMove" } })).toBe(1);
  });

  it("重复点不重复挪、不重复留痕；清单变了（个数对不上）一个都不挪", async () => {
    await 设隐藏(true);
    await 项目(); await 项目();
    const 错 = await 确认(5);
    expect(错.ok).toBe(false);
    expect(await prisma.projectNodeLog.count({ where: { reason: 挪动理由 } })).toBe(0);
    expect(await 确认(2)).toMatchObject({ ok: true, 挪了: 2 });
    expect(await 确认(0)).toMatchObject({ ok: true, 挪了: 0 });
    expect((await 确认(2)).ok).toBe(false);
    expect(await prisma.projectNodeLog.count({ where: { reason: 挪动理由 } })).toBe(2);
    expect((await 以(总管, () => 读挪动清单()))).toMatchObject({ ok: true, 清单: { 个数: 0 } });
  });

  it("只有总管理能看清单和确认；关回只恢复显示、不回挪", async () => {
    await 设隐藏(true);
    const p = await 项目();
    expect((await 以(甲, () => 读挪动清单())).ok).toBe(false);
    expect((await 以(甲, () => 确认挪动潜客培育(1, "x"))).ok).toBe(false);
    expect((await 项目of(p)).node).toBe("潜客培育");
    expect((await 确认(1)).ok).toBe(true);
    await 设隐藏(false);
    expect((await 项目of(p)).node).toBe("线索验证");
  });
});

describe("opus 审第一段后补的几条", () => {
  it("判 MQL 不合格：开着被拦、项目仍在线索验证；关着照旧回潜客培育；合格不受影响", async () => {
    const L = await 项目({ node: "线索验证" });
    await 设隐藏(true);
    const r = await 以(甲, () => 判MQLAction(L, false, 远期, "下次聊预算"));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("跟进计划");
    expect((await 项目of(L)).node).toBe("线索验证");
    await 设隐藏(false);
    expect((await 以(甲, () => 判MQLAction(L, false, 远期, "下次聊预算"))).ok).toBe(true);
    expect((await 项目of(L)).node).toBe("潜客培育");
  });

  it("开着：手动退回 / 改节点到潜客培育被拦；关着照旧", async () => {
    const L = await 项目({ node: "线索验证" });
    await 设隐藏(true);
    const r = await 以(甲, () => 改节点({ id: 甲.id, role: 甲.role }, L, { phase: "线索", node: "潜客培育" }));
    expect(r.ok).toBe(false);
    expect((await 项目of(L)).node).toBe("线索验证");
    await 设隐藏(false);
    expect((await 以(甲, () => 改节点({ id: 甲.id, role: 甲.role }, L, { phase: "线索", node: "潜客培育" }))).ok).toBe(true);
  });

  it("指纹：个数相同但名单换了人，一个都不挪", async () => {
    await 设隐藏(true);
    const a = await 项目(); await 项目();
    const 清 = await 以(总管, () => 读挪动清单());
    const 指纹 = 清.ok ? 清.清单.指纹 : "";
    await prisma.project.update({ where: { id: a }, data: { deletedAt: new Date(0) } });
    await 项目();
    const r = await 确认(2, 指纹);
    expect(r.ok).toBe(false);
    expect(await prisma.projectNodeLog.count({ where: { reason: 挪动理由 } })).toBe(0);
  });

  it("挪动：未完成的自动培育计划转成普通跟进计划保留，清单带条数；审计一条", async () => {
    await 设隐藏(true);
    const p = await 项目();
    const c = (await 项目of(p)).customerId;
    const 计划 = await prisma.followPlan.create({ data: { subject: "潜客培育：下次聊预算", plannedAt: new Date(), plannedOn: 远期, plannedHasTime: false, customerId: c, ownerId: 甲.id, projectId: p, autoBy: "mql-nurture" } });
    const 清 = await 以(总管, () => 读挪动清单());
    expect(清.ok && 清.清单.转普通计划数).toBe(1);
    expect(await 确认(1)).toMatchObject({ ok: true, 挪了: 1, 转了计划: 1 });
    const 后 = await prisma.followPlan.findUnique({ where: { id: 计划.id } });
    expect(后).not.toBeNull();
    expect(后?.autoBy).toBeNull();
    expect(后?.done).toBe(false);
    expect(await prisma.auditLog.count({ where: { entityId: "nurtureHideMove" } })).toBe(1);
  });
});
