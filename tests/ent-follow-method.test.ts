/**
 * 企业版沟通方式（10-31，dict-kinds.ts followMethod + lib/follow-method.ts + dict.ts 定沟通方式 / 认跟进方式）。
 * 钉的是：默认 19 种；选方式定 type（对不上的记 OTHER）；没带方式按 type 补；改旧记录没带方式、type 没变留原方式；
 * 停用的、不在字典里的不认；任务提醒没有方式；记项目沟通和客户页记跟进都把方式存进 FollowUp.method；开关关着不管方式。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 企业字典, 改字典项, 定沟通方式, 认跟进方式 } from "@/lib/biz-core/dict";
import { 方式对类型, 类型对方式, 对得上的方式, 跟进方式名, 筛选方式名, 补的方式 } from "@/lib/follow-method";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";

let 老板: string, 销售: string, 客户: string, 项目: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 沟通 = (x: Record<string, unknown> = {}) => ({ type: "PHONE", content: "聊了报价", occurredAt: "2026-10-20 10:00", 阶段: "线索", 明确回复: true, 下一步: "周五前发报价单", ...x });
const 最新 = () => prisma.followUp.findFirst({ orderBy: { createdAt: "desc" }, select: { type: true, method: true } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 人 = async (email: string, name: string, role = "SALES", bizRole?: string) => {
    const id = (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
    if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 人("boss", "老板", "ADMIN", "director"); // 11-01 权限只认业务角色
  // M-权限-09 原口径（11-09）：改沟通只给身为负责人的管理，这里的负责人用销售管理
  销售 = await 人("s1", "小王", "SALES", "sales_mgr");
  客户 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "示例客户", phone: "13800000001", salesOwnerId: 销售 } })).id;
  项目 = (await prisma.project.create({ data: { customerId: 客户, ownerId: 销售, creatorId: 销售, name: "示例项目", phase: "线索", node: "潜客培育" } })).id;
  当(销售);
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("纯函数", () => {
  it("方式 ↔ 类型；对不上的记 OTHER；任务提醒没有方式；显示有方式叫方式", () => {
    expect(方式对类型("微信沟通")).toBe("WECHAT");
    expect(方式对类型("客户来访")).toBe("VISIT");
    expect(方式对类型("Telegram")).toBe("OTHER");
    expect(类型对方式("EMAIL")).toBe("邮件沟通");
    expect(类型对方式("OTHER")).toBe("其他方式");
    expect(类型对方式("TASK")).toBeNull();
    expect(对得上的方式("WECHAT", "微信沟通")).toBe("微信沟通");
    expect(对得上的方式("PHONE", "微信沟通")).toBeUndefined();
    expect(跟进方式名({ type: "OTHER", method: "Telegram" })).toBe("Telegram");
    expect(跟进方式名({ type: "PHONE" })).toBe("电话沟通");
  });

  it("没填方式的「其他」类（11-17）：显示「—」不显示「其他记录」；拼在一行里的传空串省掉；补方式时不补「其他方式」", () => {
    expect(跟进方式名({ type: "OTHER", method: null })).toBe("—");
    expect(跟进方式名({ type: "OTHER", method: "" })).toBe("—");
    expect(跟进方式名({ type: "OTHER" }, "")).toBe("");
    expect(跟进方式名({ type: "OTHER", method: "其他方式" })).toBe("其他方式");
    expect(跟进方式名({ type: "TASK" })).toBe("跟进任务");
    expect(补的方式("OTHER")).toBeNull();
    expect(补的方式("EMAIL")).toBe("邮件沟通");
    expect(补的方式("REMIND")).toBeNull();
  });
});

describe("看板沟通方式筛选的叫法", () => {
  it("OTHER 这档含选了「其他方式」的和没填方式的，筛选显示「其他 / —」（没填一律显示「—」，11-17 第 2 题 A）；别的档照旧", () => {
    expect(筛选方式名("OTHER")).toBe("其他 / —");
    expect(筛选方式名("PHONE")).toBe(类型对方式("PHONE"));
    expect(筛选方式名("没这档")).toBe("没这档");
  });
  it("补方式的 类型对方式 不动；行内显示记录自己的方式", () => {
    expect(类型对方式("OTHER")).toBe("其他方式");
    expect(跟进方式名({ type: "OTHER", method: "未注明" })).toBe("未注明");
  });
});

describe("字典与校验", () => {
  it("默认 19 种，「其他方式」在里面", async () => {
    const 项 = await 企业字典("followMethod");
    expect(项).toHaveLength(19);
    expect(项.map((x) => x.name)).toContain("其他方式");
  });

  it("定沟通方式：选的定 type、没带按 type 补、改旧的留原方式、不认的拦、任务没有方式", async () => {
    expect(await 定沟通方式("Telegram", "PHONE")).toEqual({ ok: true, method: "Telegram", type: "OTHER" });
    expect(await 定沟通方式(" 微信沟通 ", "PHONE")).toEqual({ ok: true, method: "微信沟通", type: "WECHAT" });
    expect(await 定沟通方式(undefined, "EMAIL")).toEqual({ ok: true, method: "邮件沟通", type: "EMAIL" });
    expect(await 定沟通方式(null, "OTHER", "Telegram")).toEqual({ ok: true, method: "Telegram", type: "OTHER" });
    expect(await 定沟通方式(null, "PHONE", "Telegram")).toEqual({ ok: true, method: "手机通话", type: "PHONE" });
    expect(await 定沟通方式("飞鸽传书", "PHONE")).toMatchObject({ ok: false, error: expect.stringContaining("不在") });
    expect(await 定沟通方式("微信沟通", "TASK")).toEqual({ ok: true, method: null, type: "TASK" });
    // 11-17：「其他」类没带方式不再补成「其他方式」，留空（显示「—」）；人选了「其他方式」照存
    expect(await 定沟通方式(undefined, "OTHER")).toEqual({ ok: true, method: null, type: "OTHER" });
    expect(await 定沟通方式(null, "OTHER", null)).toEqual({ ok: true, method: null, type: "OTHER" });
    expect(await 定沟通方式("其他方式", "PHONE")).toEqual({ ok: true, method: "其他方式", type: "OTHER" });
  });

  it("停用的方式新记不认；旧记录原来就是它的照留", async () => {
    const t = (await 企业字典("followMethod")).find((x) => x.name === "Telegram")!;
    当(老板, "ADMIN");
    expect(await 改字典项({ id: 老板, role: "ADMIN" }, t.id, { active: false })).toMatchObject({ ok: true });
    expect(await 定沟通方式("Telegram", "OTHER")).toMatchObject({ ok: false });
    expect(await 定沟通方式("Telegram", "OTHER", "Telegram")).toEqual({ ok: true, method: "Telegram", type: "OTHER" });
  });

  it("认跟进方式：不认的回 error；开关关着原样回去", async () => {
    expect(await 认跟进方式({ type: "PHONE", method: "飞鸽传书" })).toMatchObject({ error: expect.stringContaining("不在") });
    expect(await 认跟进方式({ type: "PHONE", method: "LinkedIn" })).toEqual({ type: "OTHER", method: "LinkedIn", initiator: "我方发起" }); // 11-01 新记补默认发起主体
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 认跟进方式({ type: "PHONE", method: "飞鸽传书" })).toEqual({ type: "PHONE", method: "飞鸽传书" });
  });
});

describe("存进库", () => {
  it("项目上记沟通：方式存 method、type 跟着方式走；没带方式按 type 补", async () => {
    expect(await 记项目沟通Action(项目, 沟通({ method: "WhatsApp" }))).toMatchObject({ ok: true });
    expect(await 最新()).toEqual({ type: "WHATSAPP", method: "WhatsApp" });
    expect(await 记项目沟通Action(项目, 沟通({ type: "EMAIL" }))).toMatchObject({ ok: true });
    expect(await 最新()).toEqual({ type: "EMAIL", method: "邮件沟通" });
    expect(await 记项目沟通Action(项目, 沟通({ method: "飞鸽传书" }))).toMatchObject({ ok: false });
  });

  it("客户页记跟进：方式存 method；改的时候没带方式、type 没变不冲掉", async () => {
    const base = { customerId: 客户, type: "PHONE", content: "打了个电话", status: "已完成", occurredAt: new Date().toISOString() };
    expect(await saveFollowUp({ ...base, method: "展会面聊" })).toMatchObject({ ok: true });
    const f = (await prisma.followUp.findFirst({ orderBy: { createdAt: "desc" } }))!;
    expect({ type: f.type, method: f.method }).toEqual({ type: "OTHER", method: "展会面聊" });
    // 11-02 改沟通是负责人的事：销售自己改
    expect(await saveFollowUp({ ...base, id: f.id, type: "OTHER", content: "改了内容" })).toMatchObject({ ok: true });
    expect(await prisma.followUp.findUnique({ where: { id: f.id }, select: { method: true, content: true } })).toEqual({ method: "展会面聊", content: "改了内容" });
  });

  it("没填方式的老记录（c2 11-17 把「未注明」清成空）：改内容时方式还是空，不自动填成「其他方式」", async () => {
    const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 销售, type: "OTHER", method: null, title: "", content: "导入的", status: "已完成", occurredAt: new Date() } });
    expect(await saveFollowUp({ customerId: 客户, id: f.id, type: "OTHER", content: "改了内容", status: "已完成", occurredAt: new Date().toISOString() })).toMatchObject({ ok: true });
    expect(await prisma.followUp.findUnique({ where: { id: f.id }, select: { type: true, method: true, content: true } })).toEqual({ type: "OTHER", method: null, content: "改了内容" });
  });
});
