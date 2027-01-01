/**
 * 三态飞书合成（E-496，客户 P-全局-14）：「已回公海」「交接挂起兜底」同一人同一轮飞书只发一条汇总，站内逐条照旧，N=1 保持原单条文案。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 已回公海通知, 交接挂起兜底 } from "@/lib/enterprise/tri-state-notice";
import { 待交接理由 } from "@/lib/enterprise/tri-state-db";
import { 读组织 } from "@/lib/biz-core/org";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";
import { beijingDay } from "@/lib/business-clock";
import { 钟上三态提醒, 钟上交接挂起兜底 } from "@/lib/enterprise/tri-state-notice";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 加天 } from "@/lib/biz-core/tri-state";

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
  vi.useRealTimers();
  await 等通知推完();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("已回公海：飞书按收件人合成", () => {
  it("同一负责人 3 位客户：站内按收件人合成 1 条，飞书原负责人 1 条；第 2 次起上级也只 1 条", async () => {
    const org = await 读组织();
    await 已回公海通知([收("c1", "一"), 收("c2", "二"), 收("c3", "三")], org, 今天);
    await 等通知推完();
    expect(await 站内(乙, "tri-pooled:")).toHaveLength(1);
    expect(await 站内(甲, "tri-pooled:")).toHaveLength(1);
    const 飞 = 发出的();
    expect(飞).toHaveLength(2);
    const 乙飞 = 飞.find((x) => x.receive_id === "ou_yi")!;
    const 甲飞 = 飞.find((x) => x.receive_id === "ou_jia")!;
    expect(乙飞.content).toContain("今天 3 位客户即将回收阶段期满没人处理，已回客户公海");
    expect(乙飞.content).toContain("客户一");
    expect(甲飞.content).toContain("下属今天 3 位客户被自动收回");
    const 行 = await 站内(乙, "tri-pooled:");
    expect(行.every((n) => n.feishuStatus === "已推")).toBe(true);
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
    expect(await 站内(甲, "tri-pooled:")).toHaveLength(1);
    const 飞 = 发出的().filter((x) => x.receive_id === "ou_jia");
    expect(飞).toHaveLength(1);
    expect(飞[0].content).toContain("停用账号名下今天 2 位客户");
  });
});

describe("已回公海：重扫、失败、长列表、号码打码", () => {
  it("同一批扫两遍：飞书条数不增、站内行数不变", async () => {
    const 批 = [收("c1", "一"), 收("c2", "二")];
    await 已回公海通知(批, await 读组织(), 今天);
    await 等通知推完();
    expect(发出的()).toHaveLength(2);
    await 已回公海通知(批, await 读组织(), 今天);
    await 等通知推完();
    expect(发出的()).toHaveLength(2);
    expect(await 站内(乙, "tri-pooled:")).toHaveLength(1);
    expect(await 站内(甲, "tri-pooled:")).toHaveLength(1);
  });

  it("飞书返回出错码：合并的几行都记失败且有原因，站内行在", async () => {
    fetchMock.mockImplementation(async (url: string) => (String(url).includes("tenant_access_token") ? 回({ code: 0, tenant_access_token: "tok", expire: 7200 }) : 回({ code: 230001, msg: "bad request" })));
    await 已回公海通知([收("c1", "一"), 收("c2", "二")], await 读组织(), 今天);
    await 等通知推完();
    const 行 = await 站内(乙, "tri-pooled:");
    expect(行).toHaveLength(1);
    for (const n of 行) {
      expect(n.feishuStatus).toBe("失败");
      expect(n.feishuError ?? "").not.toBe("");
      expect(n.feishuError).not.toContain("合并进");
    }
  });

  it("收件人没绑飞书：合并的几行都记没推（没绑飞书），站内行在", async () => {
    const 戊 = await 建人("wu", "sales", 甲, null);
    await 已回公海通知([{ ...收("c1", "一"), 原负责人: 戊 }, { ...收("c2", "二"), 原负责人: 戊 }], await 读组织(), 今天);
    await 等通知推完();
    const 行 = await 站内(戊, "tri-pooled:");
    expect(行).toHaveLength(1);
    expect(行.every((n) => n.feishuStatus === "没推" && n.feishuError === "没绑飞书")).toBe(true);
    expect(发出的().filter((x) => x.receive_id === "ou_yi")).toHaveLength(0);
  });

  it("7 位客户同一组：站内 1 条、飞书 1 条，正文逐家列全（30 家以内不截）", async () => {
    await 已回公海通知(Array.from({ length: 7 }, (_, i) => 收(`c${i}`, `号${i}`)), await 读组织(), 今天);
    await 等通知推完();
    const 文 = 发出的().find((x) => x.receive_id === "ou_yi")!.content;
    expect(文).toContain("今天 7 位客户");
    for (let i = 0; i < 7; i++) expect(文).toContain(`客户号${i}`);
    expect(文).not.toContain("另有");
  });

  it("客户名本身是号码：汇总正文不出现明文号码", async () => {
    await 已回公海通知([收("c1", "13812345678"), 收("c2", "二")], await 读组织(), 今天);
    await 等通知推完();
    const 乙飞 = 发出的().find((x) => x.receive_id === "ou_yi")!;
    expect(乙飞.content).toContain("2 位客户");
    expect(乙飞.content).not.toContain("13812345678");
  });
});

describe("同一人几种合成 1 条", () => {
  it("同一上级同一轮收到两组抄送：飞书标题的家数 = 两组客户数之和", async () => {
    const 丙 = await 建人("bing", "sales", 甲, null);
    const 抄 = (id: string, 外: string, 负责: string) => ({ ...收(id, 外), 原负责人: 负责 });
    const org = await 读组织();
    // E-838 不留底：同晚第二次并进已有那条时从当晚留痕重建，所以这 5 位要有真实留痕（自动进公海 2 次 + pool-release）
    const 夜 = new Date(`${今天}T01:00:00+08:00`);
    for (const [id, 外, 负责] of [["c1", "一", 乙], ["c2", "二", 乙], ["c3", "三", 乙], ["c4", "四", 丙], ["c5", "五", 丙]]) {
      await prisma.customer.create({ data: { id, name: `客户${外}`, phone: `1390000000${id.slice(1)}`, salesOwnerId: 负责 } });
      for (const 前 of [10, 0]) await prisma.entCustomerStateLog.create({ data: { customerId: id, fromState: "待回收", toState: "公海", via: "自动", reason: "自动进客户公海", at: new Date(夜.getTime() - 前 * 86400_000) } });
      await prisma.customerOwnerLog.create({ data: { customerId: id, userId: 负责, kind: "pool-release", fromOwnerId: 负责, toOwnerId: null, at: new Date(夜.getTime() + 1000) } });
    }
    // 同一轮里调两次：乙名下 3 位、丙名下 2 位，第 2 次起都抄送上级 甲 → 甲在这一轮收到 2 组（3 + 2 位）
    await 在一轮里(async () => {
      await 已回公海通知([抄("c1", "一", 乙), 抄("c2", "二", 乙), 抄("c3", "三", 乙)], org, 今天);
      await 已回公海通知([抄("c4", "四", 丙), 抄("c5", "五", 丙)], org, 今天);
    });
    await 等通知推完();
    // E-838：同一晚同一收件人同一种只一条站内，两组抄送并成一条（5 位）
    expect(await 站内(甲, "tri-pooled:")).toHaveLength(1);
    const 甲飞 = 发出的().filter((x) => x.receive_id === "ou_jia");
    expect(甲飞).toHaveLength(1);
    expect(甲飞[0].content).toContain("下属今天 5 位客户");
    expect(甲飞[0].content).not.toContain("下属今天 2 位客户");
  });

  it("同一人既是原负责人又是别人的上级：飞书只 1 条，正文分段", async () => {
    // 乙 自己 1 位客户（本人），又是丁的上级：丁的 1 位客户第 2 次收回抄送乙
    const 丁 = await 建人("ding", "sales", 乙, "ou_ding");
    await 已回公海通知([收("c1", "一"), { ...收("c2", "二"), 原负责人: 丁 }], await 读组织(), 今天);
    await 等通知推完();
    expect(await 站内(乙, "tri-pooled:")).toHaveLength(2);
    const 乙飞 = 发出的().filter((x) => x.receive_id === "ou_yi");
    expect(乙飞).toHaveLength(1);
    expect(乙飞[0].content).toContain("2 条三态通知");
  });
});

describe("交接挂起兜底：系统管理员合成", () => {
  const 停用并标待交接 = async (email: string, 现在 = Date.now()) => {
    const 停 = await 建人(email, "sales", 甲, null, { active: false });
    const c = await prisma.customer.create({ data: { name: `挂${++序}`, phone: `1370000${String(序).padStart(4, "0")}`, salesOwnerId: 停 } });
    await prisma.entCustomerStateLog.create({ data: { customerId: c.id, toState: "待交接", reason: 待交接理由, fromOwnerId: 停, at: new Date(现在 - 40 * 86_400_000) } });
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

  it("同一批扫两遍：飞书条数不增、站内行数不变", async () => {
    await 停用并标待交接("g1");
    await 停用并标待交接("g2");
    await 交接挂起兜底(await 读组织(), beijingDay(new Date()));
    await 等通知推完();
    expect(发出的()).toHaveLength(2);
    await 交接挂起兜底(await 读组织(), beijingDay(new Date()));
    await 等通知推完();
    expect(发出的()).toHaveLength(2);
    for (const u of [系, 系2]) expect(await 站内(u, "tri-offboard-stuck:")).toHaveLength(2);
  });

  it("没配飞书应用：合并的几行记没推，站内行在", async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "");
    await 停用并标待交接("g1");
    await 停用并标待交接("g2");
    await 交接挂起兜底(await 读组织(), beijingDay(new Date()));
    await 等通知推完();
    const 行 = await 站内(系, "tri-offboard-stuck:");
    expect(行).toHaveLength(2);
    expect(行.every((n) => n.feishuStatus === "没推" && (n.feishuError ?? "") !== "")).toBe(true);
    expect(发出的()).toHaveLength(0);
  });

  // 真钟分别停在免打扰夜里、白天：「是不是夜里」只认传进来的时刻，和跑用例的钟点无关（T-1787）
  it.each([["夜里", 1_700_000_000_000], ["白天", 1_700_020_000_000]])("真钟在%s｜08:00 那一遍（同一轮里 钟上三态提醒 + 钟上交接挂起兜底）：补跑夜扫的「已回公海」+ 每日汇总 + 交接挂起兜底，同一位系统管理员飞书只 1 条", async (_名, 真钟) => {
    vi.useFakeTimers({ toFake: ["Date"], now: 真钟 }); // 注入的固定时钟
    const 日 = (n: number) => 加天("2026-11-01", n);
    const 早 = (n: number) => new Date(`${日(n)}T00:10:00+08:00`);
    const 八点 = (n: number) => new Date(`${日(n)}T08:40:00+08:00`);
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: "2026-11-01" }, 三态: { ...默认三态规则, 开: true } });
    await prisma.customer.create({ data: { name: "老客户", phone: "13800000001", salesOwnerId: 系, createdAt: new Date("2026-10-01T10:00:00+08:00") } });
    for (const n of [180, 181, 190, 200, 209]) {
      await 三态夜扫(早(n));
      await 钟上三态提醒(八点(n));
    }
    await 等通知推完();
    await 停用并标待交接("g1", 八点(210).getTime());
    fetchMock.mockClear();
    // 第 210 天 00:05 没跑（停机）：08:00 这一遍补跑夜扫（老客户回公海，通知系）、再发交接挂起兜底（也通知系）
    // 生产里 nightly 把同一分钟的钟任务包在一轮里（三态提醒、交接兜底各自独立，Z4 起 钟上三态提醒 不再带交接挂起）：这里照样包一轮
    await 在一轮里(async () => {
      await 钟上三态提醒(八点(210));
      await 钟上交接挂起兜底(八点(210));
    });
    await 等通知推完();
    const 行 = [...(await 站内(系, "tri-pooled:")), ...(await 站内(系, `tri-daily:${日(210)}`)), ...(await 站内(系, "tri-offboard-stuck:"))];
    expect(行).toHaveLength(3);
    const 系飞 = 发出的().filter((x) => x.receive_id === "ou_sys");
    expect(系飞).toHaveLength(1);
    expect(系飞[0].content).toContain("3 条三态通知");
    for (const 段 of ["客户已回公海 1 条", "三态每日汇总 1 条", "交接挂起超期 1 条"]) expect(系飞[0].content).toContain(段);
    expect(行.every((n) => n.feishuStatus === "已推")).toBe(true);
    // 系2 只收到挂起 1 条原文
    expect(发出的().filter((x) => x.receive_id === "ou_sys2")).toHaveLength(1);
  });
});
