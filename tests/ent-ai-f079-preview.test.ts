/**
 * 首页 AI 卡判无效预告写准 + 确认以服务端为准（F-079 尾巴，件 10）：
 *   - 预告由服务端出卡时按 改送市场复核 同一套判法算好带进卡（算判无效预告），前端不另判
 *   - 市场成员负责 / 待分配 / 仅记录用的线索：预告「照旧」，卡上写定结局，确认后直接结束、回话不带送复核
 *   - 出卡后、点确认前状态被别人改了：以服务端那一刻为准（回话 / 记录不沿用出卡时的预告）
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "ADMIN", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { describeProposal, type Proposal } from "@/lib/agent/proposals";
import { type 项目卡, 项目卡缺 } from "@/lib/agent/project-proposals";
import { 写能力开关, 载入能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 算判无效预告 } from "@/lib/project/lead-verify-terminate";
import { 仅记录用来源 } from "@/lib/project/system-created";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 乙: 人, 市场: 人;
let 客户id: string;

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; 忘掉企业版范围(); };
const b = { ...DEFAULT_BUSINESS, projectMode: true };
async function 出(name: string, args: Record<string, unknown>, me: 人) {
  当(me);
  const c = { userId: me.id, userName: me.name, b, recordOffset: 0, proposals: [] as Proposal[] };
  await 以谁的身份(me.id, () => TOOLS.find((t) => t.name === name)!.run(args, c as never));
  return c.proposals[0] as 项目卡 | undefined;
}
async function 确认(p: Proposal, me: 人) {
  当(me);
  return 以谁的身份(me.id, () => applyProposal(p));
}
const 终止 = (project: string) => ({ project, 目标: "终止", 原因: "预算砍了", reason: "人说丢了" });

async function 建(名: string, data: Record<string, unknown>) {
  return (await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 乙.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", ...data } as never })).id;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.clearAllMocks();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  乙 = await 造人("yi", "乙", "SALES");
  市场 = await 造人("shi", "市场甲", "SALES");
  await prisma.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙.id, bizRole: "sales" }, { userId: 市场.id, bizRole: "marketing_mgr" }] });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  客户id = (await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: 乙.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("预告写准（服务端算好带进卡）", () => {
  it("销售负责、别人建的：预告送复核（或送管理员），卡上写会送…，不写「当场结束」", async () => {
    await 建("甲项目", {});
    const 卡 = (await 出("propose_project_node", 终止("甲项目"), 乙))!;
    expect(["送市场复核", "送管理员最终确认"]).toContain(卡.kind === "project_node" ? 卡.判无效预告 : "");
    expect(describeProposal(卡, "客户")).toMatch(/会送管理员(复核|最终确认)/);
    expect(describeProposal(卡, "客户")).not.toContain("当场结束");
  });

  it("销售自己建的：预告当场结束", async () => {
    await 建("乙自建", { creatorId: 乙.id });
    const 卡 = (await 出("propose_project_node", 终止("乙自建"), 乙))!;
    expect(卡).toMatchObject({ 判无效预告: "当场结束" });
    expect(describeProposal(卡, "客户")).toContain("当场结束");
    expect(describeProposal(卡, "客户")).not.toMatch(/送市场复核|送管理员/);
  });

  it("市场成员负责的线索：预告照旧，卡上写定结局、不写判无效；确认后直接结束、回话不带送复核", async () => {
    const id = await 建("市场名下", { ownerId: 市场.id, creatorId: 市场.id });
    const 卡 = (await 出("propose_project_node", 终止("市场名下"), 市场))!;
    expect(卡).toMatchObject({ 判无效预告: "照旧" });
    const 话 = describeProposal(卡, "客户");
    expect(话).toContain("定结局");
    expect(话).not.toContain("判无效");
    expect(话).not.toMatch(/送市场复核|送管理员/);
    const r = await 确认(卡, 老板);
    expect(r).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBe("线索流失");
    expect(await prisma.entLeadVerify.count({ where: { projectId: id, pending: { not: null } } })).toBe(0);
    if (r.ok) { expect(r.message).not.toMatch(/送市场复核|送管理员/); expect(r.结果话 ?? "").not.toContain("会送"); }
  });

  it("仅记录用的项目：预告照旧，卡上写定结局；确认后直接结束", async () => {
    const id = await 建("仅记录", { ownerId: 乙.id, creatorId: 老板.id, source: 仅记录用来源 });
    const 卡 = (await 出("propose_project_node", 终止("仅记录"), 乙))!;
    expect(卡).toMatchObject({ 判无效预告: "照旧" });
    expect(describeProposal(卡, "客户")).toContain("定结局");
    expect(describeProposal(卡, "客户")).not.toContain("判无效");
    const r = await 确认(卡, 乙);
    expect(r.ok).toBe(true);
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBe("线索流失");
    if (r.ok) expect(r.message).not.toMatch(/送市场复核|送管理员|已判无效/);
  });

  it("待分配占位：占位人自己点确认被拒（待分配不能动），项目不动、无记录；系统管理员点放行，直接结束", async () => {
    const 待 = { ownerId: 乙.id, creatorId: 老板.id, awaitAssignAt: new Date(1_000_000_000_000) };
    const 甲 = await 建("占位甲", 待);
    const 卡甲 = (await 出("propose_project_node", 终止("占位甲"), 乙))!;
    expect(卡甲).toMatchObject({ 判无效预告: "照旧" });
    const 拒 = await 确认(卡甲, 乙);
    expect(拒.ok).toBe(false);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 甲 } })).result).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(0);
    const 过 = await 确认(卡甲, 老板);
    expect(过.ok).toBe(true);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 甲 } })).result).toBe("线索流失");
    if (过.ok) expect(过.message).not.toMatch(/送市场复核|送管理员/);
  });

  it("已经在等复核时出卡：预告写「已在等复核」、不写「会送」", async () => {
    const id = await 建("等复核中", {});
    await prisma.entLeadVerify.create({ data: { projectId: id, pending: "市场复核" } as never });
    const 卡 = (await 出("propose_project_node", 终止("等复核中"), 乙))!;
    expect(卡).toMatchObject({ 判无效预告: "已在等复核" });
    const 话 = describeProposal(卡, "客户");
    expect(话).toContain("已在等复核");
    expect(话).not.toContain("会送");
  });

  it("待分配占位的线索：服务端同一处算出照旧（算判无效预告，和 改送市场复核 共用可判无效）", async () => {
    const 待分配 = { ownerId: 乙.id, creatorId: 老板.id, awaitAssignAt: new Date(1_000_000_000_000), phase: "线索", node: "潜客培育" };
    expect(await 算判无效预告(待分配)).toBe("照旧");
    expect(await 算判无效预告({ ...待分配, awaitAssignAt: null })).toMatch(/送/);
    expect(await 算判无效预告({ ...待分配, awaitAssignAt: null, ownerId: 市场.id })).toBe("照旧");
    expect(await 算判无效预告({ ...待分配, awaitAssignAt: null, source: 仅记录用来源 })).toBe("照旧");
  });
});

describe("线索验证卡初判无效：确认后回话写清已送复核还是已结束", () => {
  const 验卡 = (name: string) => ({ project: name, 判: "无效", 无效原因: "联系方式无效", 说明: "打了三次", reason: "人说是空号" });
  it("别人建的：回话写「已送…」，库里有待复核", async () => {
    const id = await 建("验甲", { node: "线索验证" });
    const 卡 = (await 出("propose_lead_verify", 验卡("验甲"), 乙))!;
    const r = await 确认(卡, 乙);
    expect(r.ok ? "" : r.error).toBe("");
    if (r.ok) expect(r.message).toMatch(/已送(管理员复核|管理员最终确认)/);
    expect(await prisma.entLeadVerify.count({ where: { projectId: id, pending: { not: null } } })).toBe(1);
  });
  it("销售自己建的：回话写「已结束」，不写已送", async () => {
    const id = await 建("验乙", { creatorId: 乙.id, node: "线索验证" });
    const 卡 = (await 出("propose_lead_verify", 验卡("验乙"), 乙))!;
    const r = await 确认(卡, 乙);
    expect(r.ok ? "" : r.error).toBe("");
    if (r.ok) { expect(r.message).toContain("已结束"); expect(r.message).not.toContain("已送"); }
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBe("线索流失");
  });
});

describe("出卡后、点确认前状态被别人改了：以服务端为准", () => {
  it("出卡时预告送复核，确认前负责人转给了市场成员：原负责人点确认被拒，项目不动、无 ai_apply 记录", async () => {
    const id = await 建("会变的甲", {});
    const 卡 = (await 出("propose_project_node", 终止("会变的甲"), 乙))!;
    expect(卡).toMatchObject({ 判无效预告: expect.stringMatching(/^送/) });
    await prisma.project.update({ where: { id }, data: { ownerId: 市场.id } });
    const r = await 确认(卡, 乙);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBeTruthy();
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBeNull();
    expect(await prisma.entLeadVerify.count({ where: { projectId: id, pending: { not: null } } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(0);
  });

  it("同一情形系统管理员点确认：放行，直接结束（线索流失），无待复核，结果话写「定结局」、不沿用「送复核」", async () => {
    const id = await 建("会变的乙", {});
    const 卡 = (await 出("propose_project_node", 终止("会变的乙"), 乙))!;
    expect(卡).toMatchObject({ 判无效预告: expect.stringMatching(/^送/) });
    await prisma.project.update({ where: { id }, data: { ownerId: 市场.id } });
    const r = await 确认(卡, 老板);
    expect(r.ok).toBe(true);
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBe("线索流失");
    expect(await prisma.entLeadVerify.count({ where: { projectId: id, pending: { not: null } } })).toBe(0);
    if (r.ok) {
      expect(r.message).not.toMatch(/已送(市场复核|管理员)/);
      expect(r.结果话 ?? "").toContain("定结局");
      expect(r.结果话 ?? "").not.toContain("会送");
    }
    const 记 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply" } });
    expect(记.summary).not.toMatch(/会送市场复核|会送管理员/);
  });

  it("推进卡：补齐必填后项目自己已经到了要去的那一步，再点确认收成办成、不再多推；到了别处才叫重新出卡（T-1587）", async () => {
    const id = await 建("补齐自动推", { node: "潜客培育", creatorId: 乙.id });
    const 卡 = (await 出("propose_project_node", { project: "补齐自动推", 目标: "下一步", reason: "人说推到下一步" }, 乙))! as Extract<项目卡, { kind: "project_node" }>;
    expect(卡.到?.node).toBeTruthy();
    await prisma.project.update({ where: { id }, data: { phase: 卡.到!.phase, node: 卡.到!.node } });
    // 出卡后项目转给了别人，TA 留在项目组里还看得到，但改不了进程：照样拒，不记成办成
    await prisma.project.update({ where: { id }, data: { ownerId: 市场.id } });
    await prisma.projectMember.create({ data: { projectId: id, userId: 乙.id } });
    忘掉企业版范围();
    expect(await 以谁的身份(乙.id, () => prisma.project.findUnique({ where: { id }, select: { id: true } }))).not.toBeNull();
    expect(await 确认({ ...卡, id: "c-改不了" }, 乙)).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id }, data: { ownerId: 乙.id } });
    忘掉企业版范围();
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(0);
    const r = await 确认(卡, 乙);
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("没有重复推"), 提示: expect.stringContaining("没有重复推") });
    const 记 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply" } });
    expect(记.summary).toContain("没有重复推"); expect(记.summary).not.toContain("推到");
    expect(await prisma.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ phase: 卡.到!.phase, node: 卡.到!.node, result: null });
    await prisma.project.update({ where: { id }, data: { phase: "商机", node: "方案敲定" } });
    expect(await 确认({ ...卡, id: "c-别处" }, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("项目进程已经变了") });
  });

  it("出卡后项目已被别人先推进了：服务端拒、原因写出来，项目不动、不留 ai_apply 记录", async () => {
    const id = await 建("被推走", {});
    const 卡 = (await 出("propose_project_node", 终止("被推走"), 乙))!;
    await prisma.project.update({ where: { id }, data: { node: "线索推进" } });
    const r = await 确认(卡, 乙);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("项目进程已经变了");
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(0);
  });

  it("出卡后已被别人送去复核（等复核中）：服务端拒、卡不写「已判无效」", async () => {
    const id = await 建("已送审", {});
    const 卡 = (await 出("propose_project_node", 终止("已送审"), 乙))!;
    await prisma.entLeadVerify.create({ data: { projectId: id, pending: "市场复核" } as never });
    const r = await 确认(卡, 乙);
    expect(r.ok).toBe(false);
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBeNull();
  });
});

describe("T-1086 手写原因开着：X³ 判无效卡收手写整句，不按字典拦", () => {
  const 句 = "对方今年没有预算了，明年再说"; // 编造
  const 开 = async (v: boolean) => { await 写能力开关(能力表.原因填写, v); await 载入能力开关(); };
  afterEach(async () => { await 开(false); 清能力缓存(); });
  const 验 = (无效原因: string) => ({ project: "手写甲", 判: "无效", 无效原因, reason: "人说的" });

  it("开着：出卡带门槛、没有字典下拉；字数不够「确认」灰着；确认后存的就是那句", async () => {
    const id = await 建("手写甲", { node: "线索验证", creatorId: 乙.id });
    await 开(true);
    const 卡 = (await 出("propose_lead_verify", 验(句), 乙)) as 项目卡 & { kind: "lead_verify" };
    expect(卡).toMatchObject({ 无效原因: 句, 手写门槛: { 字: expect.any(Number), 词: expect.any(Number) } });
    expect(卡.无效原因们).toBeUndefined();
    expect(项目卡缺(卡)).toEqual([]);
    expect(项目卡缺({ ...卡, 无效原因: "没预算" })).toEqual(["无效原因"]);
    const r = await 确认(卡, 乙);
    expect(r.ok ? "" : r.error).toBe("");
    expect((await prisma.entLeadVerify.findUniqueOrThrow({ where: { projectId: id } })).invalidReason).toBe(句);
  });

  it("开着的认领卡选「退回公海」：没写「确认」灰着，写了才退得成、进留痕；选「继续」不问", async () => {
    const id = await 建("手写甲", { node: "线索验证" });
    await prisma.contact.create({ data: { customerId: 客户id, name: "编造联系人", phone: "13900000021" } }); // 退公海要客户有联系方式
    await prisma.entLeadVerify.create({ data: { projectId: id, pending: "销售认领", verdict: "有效线索", finalResult: "有效线索" } });
    await 开(true);
    const 卡 = (await 出("propose_lead_verify", { project: "手写甲", 判: "退回公海", reason: "人说的" }, 乙)) as 项目卡 & { kind: "lead_verify" };
    expect(项目卡缺(卡)).toEqual(["退回原因"]);
    expect(项目卡缺({ ...卡, 判: "继续" })).toEqual([]);
    const r = await 确认({ ...卡, 退回原因: 句 } as 项目卡, 乙);
    expect(r.ok ? "" : r.error).toBe("");
    expect((await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: id, kind: "pool-release" } })).reason).toContain(句);
  });

  it("开着的终止卡：原因字数不够「确认」灰着", async () => {
    await 建("手写甲", {});
    await 开(true);
    const 卡 = (await 出("propose_project_node", { ...终止("手写甲"), 原因: "没预算" }, 乙))!;
    expect(项目卡缺(卡)).toEqual(["原因"]);
    expect(项目卡缺({ ...卡, 原因: 句 } as 项目卡)).toEqual([]);
  });

  it("关着：照旧按字典拦，卡上不带门槛", async () => {
    await 建("手写甲", { node: "线索验证", creatorId: 乙.id });
    expect(await 出("propose_lead_verify", 验(句), 乙)).toBeUndefined();
    const 卡 = (await 出("propose_lead_verify", 验(""), 乙))!;
    expect(卡).not.toHaveProperty("手写门槛");
    expect(卡).toHaveProperty("无效原因们");
  });
});
