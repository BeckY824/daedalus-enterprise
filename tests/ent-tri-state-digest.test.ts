/**
 * 三态飞书合成（E-496，客户 P-全局-14）：「已回公海」「交接挂起兜底」同一人同一轮飞书只发一条汇总，站内逐条照旧，N=1 保持原单条文案。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 已回公海通知, 交接挂起兜底 } from "@/lib/enterprise/tri-state-notice";
import { 待交接理由 } from "@/lib/enterprise/tri-state-db";
import { 读组织 } from "@/lib/enterprise/org";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌 } from "@/lib/enterprise/feishu-push";
import { beijingDay } from "@/lib/business-clock";

const 今天 = "2026-11-02";
let fetchMock: ReturnType<typeof vi.fn>;
let 乙: string, 甲: string, 系: string, 系2: string, 序 = 0;
const 回 = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const 建人 = async (email: string, bizRole: string, managerId: string | null, 飞书: string | null, 额外: { role?: string; active?: boolean } = {}) => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role: 额外.role ?? "SALES", password: "x", feishuOpenId: 飞书, active: 额外.active ?? true } })).id;
  if (额外.active !== false) await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 收 = (id: string, 外: string) => ({ id, name: `客户${外}`, shortName: null, customerNo: null, 原负责人: 乙, 第几次: 2, bizLine: null as string | null });
const 发出的 = () =>
  fetchMock.mock.calls.filter((c) => String(c[0]).includes("/im/v1/messages")).map((c) => JSON.parse((c[1] as { body: string }).body) as { receive_id: string; content: string });
const 站内 = (u: string, 前缀: string) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: { startsWith: 前缀 } }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清飞书推送令牌();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "s3cr3t");
  vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test/");
  await setSetting(飞书推送开关键, true);
  系 = await 建人("sys", "director", null, "ou_sys", { role: "ADMIN" });
  系2 = await 建人("sys2", "director", null, "ou_sys2", { role: "ADMIN" });
  甲 = await 建人("jia", "sales_mgr", null, "ou_jia");
  乙 = await 建人("yi", "sales", 甲, "ou_yi");
  fetchMock = vi.fn(async (url: string) => (String(url).includes("tenant_access_token") ? 回({ code: 0, tenant_access_token: "tok", expire: 7200 }) : 回({ code: 0, data: { message_id: "om_1" } })));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await 等通知推完();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("已回公海：飞书按收件人合成", () => {
  it("同一负责人 3 位客户：站内逐条 3 条，飞书原负责人 1 条汇总；第 2 次起上级也只 1 条", async () => {
    const org = await 读组织();
    await 已回公海通知([收("c1", "一"), 收("c2", "二"), 收("c3", "三")], org, 今天);
    await 等通知推完();
    expect(await 站内(乙, "tri-pooled:")).toHaveLength(3);
    expect(await 站内(甲, "tri-pooled:")).toHaveLength(3);
    const 飞 = 发出的();
    expect(飞).toHaveLength(2);
    const 乙飞 = 飞.find((x) => x.receive_id === "ou_yi")!;
    const 甲飞 = 飞.find((x) => x.receive_id === "ou_jia")!;
    expect(乙飞.content).toContain("3 位客户阶段期满没人处理，已回客户公海");
    expect(乙飞.content).toContain("客户一");
    expect(甲飞.content).toContain("下属 3 位客户被自动收回");
    const 行 = await 站内(乙, "tri-pooled:");
    expect(行.every((n) => n.feishuStatus === "已推" && n.feishuError?.includes("合并进 1 条汇总（共 3 条）"))).toBe(true);
  });

  it("只 1 位：照旧发原单条文案，不是汇总", async () => {
    const org = await 读组织();
    await 已回公海通知([收("c1", "一")], org, 今天);
    await 等通知推完();
    const 飞 = 发出的();
    expect(飞).toHaveLength(2);
    expect(飞.find((x) => x.receive_id === "ou_yi")!.content).toContain("「客户一」即将回收阶段期满没人处理，已回客户公海");
    expect(飞.find((x) => x.receive_id === "ou_jia")!.content).toContain("下属的客户「客户一」第 2 次被自动收回，已回客户公海");
    expect((await 站内(乙, "tri-pooled:"))[0].feishuError ?? "").not.toContain("汇总");
  });

  it("原负责人停用：改发的上级收 1 条「停用账号名下 N 位」汇总", async () => {
    const 停 = await 建人("gone", "sales", 甲, null, { active: false });
    await prisma.user.update({ where: { id: 停 }, data: { active: false } });
    const org = await 读组织();
    const 条 = (id: string, 外: string) => ({ ...收(id, 外), 原负责人: 停, 第几次: 1 });
    await 已回公海通知([条("c1", "一"), 条("c2", "二")], { ...org, 离职上级: new Map([[停, 甲]]) } as typeof org, 今天);
    await 等通知推完();
    expect(await 站内(甲, "tri-pooled:")).toHaveLength(2);
    const 飞 = 发出的().filter((x) => x.receive_id === "ou_jia");
    expect(飞).toHaveLength(1);
    expect(飞[0].content).toContain("停用账号名下 2 位客户");
  });
});

describe("同一人几种合成 1 条", () => {
  it("同一人既是原负责人又是别人的上级：飞书只 1 条，正文分段", async () => {
    const org = await 读组织();
    // 乙 自己 1 位客户（本人），又是丁的上级：丁的 1 位客户第 2 次收回抄送乙
    const 丁 = await 建人("ding", "sales", 乙, "ou_ding");
    await 已回公海通知([收("c1", "一"), { ...收("c2", "二"), 原负责人: 丁 }], await 读组织(), 今天);
    await 等通知推完();
    expect(await 站内(乙, "tri-pooled:")).toHaveLength(2);
    const 乙飞 = 发出的().filter((x) => x.receive_id === "ou_yi");
    expect(乙飞).toHaveLength(1);
    expect(乙飞[0].content).toContain("2 条三态通知");
    expect(org).toBeTruthy();
  });
});

describe("交接挂起兜底：系统管理员合成", () => {
  const 停用并标待交接 = async (email: string) => {
    const 停 = await 建人(email, "sales", 甲, null, { active: false });
    const c = await prisma.customer.create({ data: { name: `挂${++序}`, phone: `1370000${String(序).padStart(4, "0")}`, salesOwnerId: 停 } });
    await prisma.entCustomerStateLog.create({ data: { customerId: c.id, toState: "待交接", reason: 待交接理由, fromOwnerId: 停, at: new Date(Date.now() - 40 * 86_400_000) } });
  };

  it("几项同时超期：每位系统管理员站内逐条、飞书各 1 条汇总", async () => {
    await 停用并标待交接("g1");
    await 停用并标待交接("g2");
    await 停用并标待交接("g3");
    expect(await 交接挂起兜底(await 读组织(), beijingDay(new Date()))).toBe(3);
    await 等通知推完();
    for (const u of [系, 系2]) expect(await 站内(u, "tri-offboard-stuck:")).toHaveLength(3);
    const 飞 = 发出的();
    expect(飞).toHaveLength(2);
    expect(飞.map((x) => x.receive_id).sort()).toEqual(["ou_sys", "ou_sys2"]);
    expect(飞[0].content).toContain("3 项交接挂起超期没人处理");
  });

  it("只 1 项：照旧发原单条文案", async () => {
    await 停用并标待交接("g1");
    await 交接挂起兜底(await 读组织(), beijingDay(new Date()));
    await 等通知推完();
    const 飞 = 发出的();
    expect(飞).toHaveLength(2);
    expect(飞[0].content).toContain("停用账号名下 1 位客户待交接超过");
  });
});
