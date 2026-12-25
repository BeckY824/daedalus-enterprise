/**
 * K-03 新建沟通：只带附件（录音 / 聊天记录文件）时文字可留空；无附件仍必填（原提示不变）。
 * 服务端同口径（saveFollowUp、记项目沟通Action），判定层（E-848）已成立；空文字沟通的列表摘要显示「—」。
 * 日期一律注入固定时钟的相对值，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 首条起键, 无效沟通原因of, 挂词表属性, 默认占位词 } from "@/lib/enterprise/tri-state-quota";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 记项目沟通Action } from "@/app/(app)/projects/actions";
import { 规整沟通 } from "@/lib/project/wizard";
import { 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";

let 甲: { id: string; name: string };
let 序 = 0;
const 现在 = () => new Date().toISOString();
async function 线索() {
  序++;
  const c = await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: `虚构客户${序}`, phone: `1380000${String(序).padStart(4, "0")}`, salesOwnerId: 甲.id } });
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育", bizLine: "内贸" } });
  return { id: p.id, customerId: c.id };
}
const 记客户 = (a: { id: string; customerId: string }, content: string, 另: Record<string, unknown> = {}) =>
  saveFollowUp({ customerId: a.customerId, projectId: a.id, type: "PHONE", title: "", content, status: "已完成", occurredAt: 现在(), ...另 });
const 记项目 = (a: { id: string }, content: string, 附件摘要?: Record<string, unknown>) =>
  记项目沟通Action(a.id, { type: "PHONE", content, occurredAt: 现在(), 阶段: "线索", 下一步: "明天再打一次", 下一步时间: null }, undefined, 附件摘要 as never);
const 条数 = (customerId: string) => prisma.followUp.count({ where: { customerId } });

describe("规整沟通（项目沟通共用）：内容可空只在调用方说带附件时开", () => {
  const 条 = { type: "PHONE", content: "  ", occurredAt: new Date(Date.now() - 60_000).toISOString() };
  it("默认空内容仍报「请填写…沟通内容」；内容可空 = 放行且内容存成空串", () => {
    expect(规整沟通(条, { 要下一步: false })).toEqual({ error: "请填写跟进的沟通内容" });
    const 好 = 规整沟通(条, { 要下一步: false, 内容可空: true });
    expect("error" in 好).toBe(false);
    if (!("error" in 好)) expect(好.content).toBe("");
  });
});

describe("判定层：空文字 + 录音 / 聊天记录文件算有效（三态钟认）", () => {
  it("启用首条门槛后，空文字带录音 / 聊天记录文件 = 有效；只带截图 / 其它文件 / 什么都没带 = 空", () => {
    const 表 = 挂词表属性([...默认占位词], "首条", { 起: new Date(0), 字: 10, 词: 5 });
    expect(无效沟通原因of("", { 占位词: 表, 附件: { 录音通话: true } })).toBeNull();
    expect(无效沟通原因of("", { 占位词: 表, 附件: { 聊天记录文件: true } })).toBeNull();
    expect(无效沟通原因of("", { 占位词: 表, 附件: { 图片: true } })).toBe("空");
    expect(无效沟通原因of("", { 占位词: 表, 附件: { 其它: true } })).toBe("空");
    expect(无效沟通原因of("", { 占位词: 表 })).toBe("空");
  });
});

describe("服务端（企业版）", () => {
  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const u = await prisma.user.create({ data: { email: "jia", name: "销售甲", title: "", role: "SALES", password: "x" } });
    甲 = { id: u.id, name: u.name };
    await prisma.entMember.createMany({ data: [{ userId: 甲.id, bizRole: "sales", line: "内贸" }] });
    await setSetting("business", { projectMode: true });
    await setSetting(首条起键, new Date(0).toISOString());
    invalidateSettingsCache();
    mocks.user = { ...mocks.user, id: 甲.id, name: 甲.name };
  });
  afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it("客户页（saveFollowUp）：无附件空文字仍拦、原提示不变；带录音 / 聊天记录文件空文字能存；只带截图空文字被判无意义拦", async () => {
    const a = await 线索();
    expect(await 记客户(a, "")).toMatchObject({ ok: false, error: "请填写沟通内容" });
    expect(await 记客户(a, "  ", { 附件摘要: {} })).toMatchObject({ ok: false, error: "请填写沟通内容" });
    expect(await 记客户(a, "", { 附件摘要: { 录音通话: "yes" } })).toMatchObject({ ok: false, error: "请填写沟通内容" }); // 只认布尔 true
    expect(await 条数(a.customerId)).toBe(0);
    expect(await 记客户(a, "", { 附件摘要: { 图片: true } })).toMatchObject({ ok: false, 无意义: true });
    const 录 = await 记客户(a, "", { 附件摘要: { 录音通话: true } });
    expect(录.ok).toBe(true);
    expect((await 记客户(a, "   ", { 附件摘要: { 聊天记录文件: true } })).ok).toBe(true);
    expect(await 条数(a.customerId)).toBe(2);
    const 行 = await prisma.followUp.findMany({ where: { customerId: a.customerId } });
    expect(行.every((x) => x.content === "")).toBe(true);
  });

  it("客户页：编辑已有的沟通不因带附件摘要放开（附件摘要只对新建）、待办 / 提醒空文字仍拦", async () => {
    const a = await 线索();
    const 存 = await 记客户(a, "电话聊了开店的预算和下月开业的安排");
    if (!存.ok) throw new Error(存.error);
    const 原 = await prisma.followUp.findUniqueOrThrow({ where: { id: 存.id } });
    const r = await saveFollowUp({ id: 存.id, 版本: 原.updatedAt.toISOString(), customerId: a.customerId, type: "PHONE", title: "", content: "", status: "已完成", occurredAt: 原.occurredAt.toISOString(), 附件摘要: { 录音通话: true } });
    expect(r).toMatchObject({ ok: false, error: "请填写沟通内容" });
    expect(await 记客户(a, "", { type: "TASK", title: "回电", 附件摘要: { 录音通话: true } })).toMatchObject({ ok: false, error: "请填写沟通内容" });
  });

  it("项目页（记项目沟通Action）：无附件空文字仍拦；带录音空文字能存", async () => {
    const a = await 线索();
    expect(await 记项目(a, "")).toMatchObject({ ok: false, 无意义: true }); // 无附件：原样被挡（改前就是无意义那句）
    expect(await 记项目(a, "", { 图片: true })).toMatchObject({ ok: false, 无意义: true });
    expect(await 条数(a.customerId)).toBe(0);
    const r = await 记项目(a, "  ", { 录音通话: true });
    expect(r.ok).toBe(true);
    expect(await 条数(a.customerId)).toBe(1);
  });

  it("无意义拦的开关关着：无附件空文字仍报必填（规整沟通那句），带附件空文字照存", async () => {
    const { 规则 } = await import("@/lib/enterprise/rules");
    await setSetting(规则.无意义沟通拦.key, false);
    invalidateSettingsCache();
    const a = await 线索();
    expect(await 记项目(a, "")).toMatchObject({ ok: false, error: "请填写跟进的沟通内容" });
    expect(await 记客户(a, "")).toMatchObject({ ok: false, error: "请填写沟通内容" });
    expect((await 记项目(a, "", { 录音通话: true })).ok).toBe(true);
    expect((await 记客户(a, "", { 附件摘要: { 聊天记录文件: true } })).ok).toBe(true);
  });

  it("列表最近一句：最近一条是空文字沟通（无标题）时给「—」，不是整格消失", async () => {
    const a = await 线索();
    expect((await 记客户(a, "", { 附件摘要: { 录音通话: true } })).ok).toBe(true);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: a.customerId }, select: { id: true, lastFollowAt: true } });
    const 句 = await 列表最近一句们({ id: 甲.id, role: "SALES" }, [c], false);
    expect(句[a.customerId]).toBe("—");
  });
});
