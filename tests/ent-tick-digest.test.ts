/**
 * E-496 PR-4：飞书「同一人同一轮一条」的「一轮」统一成「同一次钟上 tick」（同一分钟所有钟任务）。
 * 钉的是：同一 tick 里分配通知 + 指定回复提醒 → 同一人 1 条飞书（站内各自逐条）；
 * 三态改用 digest-round 后「N 条三态通知」的叫法不变、与别类合成时叫「N 条通知」；
 * 同事待分配随客户通知：同一轮里同一位同事几次收到 → 飞书 1 条（人手批量 = 一轮），不开一轮仍逐条。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 这轮 = vi.hoisted(() => ({ 项目ids: [] as string[], 甲: "" }));
vi.mock("@/lib/enterprise/scheduled-assign", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/scheduled-assign")>();
  return {
    ...m,
    // 钟上「定时分配」那一格：到点分给甲 2 条（走 分配通知 → 记或发，吃外层 tick 这一轮）
    钟上定时分配: vi.fn(async () => {
      const { 分配通知 } = await import("@/lib/enterprise/notice-sources");
      for (const id of 这轮.项目ids) await 分配通知({ id: "system", name: "系统" } as never, [{ projectId: id, toUserId: 这轮.甲 }], true, "按定时分配");
      return null as never;
    }),
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌 } from "@/lib/enterprise/feishu-push";
import { 在一轮里, type 汇总种 } from "@/lib/enterprise/digest-round";
import { 同事待分配随客户通知, 分配通知 } from "@/lib/enterprise/notice-sources";
import { 进公海挂靠通知 } from "@/lib/enterprise/attach-approval";
import { 收拾卡住的推送 } from "@/lib/enterprise/feishu-push";
import { 启动夜扫, 停夜扫, 夜扫在跑 } from "@/lib/project/nightly";

const 令牌地址 = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";
const 回 = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
const 环境 = { ...process.env };
const 人: Record<string, string> = {};

async function 造人(k: string, bizRole: string, 飞书: string | null) {
  人[k] = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x", feishuOpenId: 飞书 } })).id;
  await prisma.entMember.create({ data: { userId: 人[k], bizRole, managerId: null, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
}
function 发出的() {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).includes("/im/v1/messages"))
    .map(([, init]) => {
      const b = JSON.parse(String((init as { body: string }).body)) as { receive_id: string; content: string };
      const c = JSON.parse(b.content) as { zh_cn: { title: string; content: { tag: string; text: string }[][] } };
      return { 收: b.receive_id, 标题: c.zh_cn.title, 正文: c.zh_cn.content[0]?.map((x) => x.text).join("") ?? "" };
    });
}
let 序 = 0;
async function 项目(owner: string, 名: string, extra: Record<string, unknown> = {}) {
  序++;
  const c = await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner, contacts: { create: { name: `联系人${序}`, phone: `1390001${String(序).padStart(4, "0")}`, isPrimary: true } } } });
  return prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: owner, creatorId: owner, phase: "线索", node: "潜客培育", ...extra } });
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清飞书推送令牌();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  fetchMock = vi.fn(async (url: string) => (url === 令牌地址 ? 回({ code: 0, tenant_access_token: "tok", expire: 7200 }) : 回({ code: 0, data: { message_id: "om_1" } })));
  vi.stubGlobal("fetch", fetchMock);
  process.env.ENT_FEISHU_APP_ID = "cli_test";
  process.env.ENT_FEISHU_APP_SECRET = "s3cr3t";
  process.env.ENT_PUBLIC_URL = "https://crm.example.test";
  await 造人("总管", "director", "ou_boss");
  await 造人("甲", "sales", "ou_jia");
  await 造人("乙", "sales", "ou_yi");
  await 造人("丙", "sales", "ou_bing");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(飞书推送开关键, true);
  invalidateSettingsCache();
});
afterEach(async () => {
  停夜扫();
  await 夜扫在跑();
  await 等通知推完();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  process.env = { ...环境 };
  忘掉企业版范围();
  invalidateSettingsCache();
});
afterAll(async () => { await prisma.$disconnect(); });

describe("同一次钟上 tick = 一轮", () => {
  it("同一 tick 里「定时分配给甲 2 条」+「甲有项目到指定回复时间」→ 站内 3 条、甲飞书 1 条", async () => {
    这轮.甲 = 人["甲"];
    这轮.项目ids = [(await 项目(人["乙"], "线索一")).id, (await 项目(人["乙"], "线索二")).id];
    await 项目(人["甲"], "回复项目", { replyEndAt: new Date(Date.now() + 15 * 60_000) });
    启动夜扫(3_600_000);
    await 夜扫在跑();
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { userId: 人["甲"], kind: "自动分配" } })).toBe(2);
    expect(await prisma.entNotice.count({ where: { userId: 人["甲"], kind: "指定回复" } })).toBe(1);
    const 甲发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(甲发).toHaveLength(1);
    expect(甲发[0].标题).toBe("3 条通知");
    expect(甲发[0].正文.split("\n")).toEqual(["自动分给你 2 条", "快到指定回复时间 1 条"]);
  });
  it("非钟上单独调用各自成轮：两次 在一轮里 → 各发各的", async () => {
    const 种 = { 种: "t", kind: "指定回复", 文: (c: readonly unknown[]) => ({ 标题: `${c.length} 条`, 正文: "x", 链接: null }) };
    for (const k of ["k1", "k2"]) await 在一轮里((轮) => 轮.记([人["甲"]], 种, k, { kind: "指定回复", title: k, body: "", link: null, key: k }));
    await 等通知推完();
    expect(发出的().filter((x) => x.收 === "ou_jia").map((x) => x.标题)).toEqual(["k1", "k2"]);
  });
  it("叫法：同是三态 → 「N 条三态通知」；和别类合成 → 「N 条通知」", async () => {
    const 三态 = { 种: "a", kind: "三态", 称: "三态通知", 文: (c: readonly unknown[]) => ({ 标题: `三态${c.length}`, 正文: "x", 链接: null }) };
    const 三态二 = { ...三态, 种: "a2" };
    const 别 = { 种: "b", kind: "指定回复", 文: (c: readonly unknown[]) => ({ 标题: `别${c.length}`, 正文: "y", 链接: null }) };
    const 记 = (人k: string, 种: 汇总种, k: string) => ({ 人k, 种, k });
    await 在一轮里(async (轮) => {
      for (const x of [记("乙", 三态, "a1"), 记("乙", 三态二, "a2"), 记("丙", 三态, "c1"), 记("丙", 别, "c2")]) {
        await 轮.记([人[x.人k]], x.种, x.k, { kind: x.种.kind, title: x.k, body: "", link: null, key: x.k });
      }
    });
    await 等通知推完();
    const 发 = 发出的();
    expect(发.find((x) => x.收 === "ou_yi")?.标题).toBe("2 条三态通知");
    expect(发.find((x) => x.收 === "ou_bing")?.标题).toBe("2 条通知");
  });
});

describe("挂靠进公海通知 / 收拾卡住的推送（E-496 r4）", () => {
  async function 关掉的挂靠() {
    const 项 = await 项目(人["乙"], "被回收项目");
    const 行 = await prisma.entDupeHit.create({ data: { action: "申请挂靠", userId: 人["甲"], customerId: 项.customerId, keyType: "客户名", keyValue: "x", status: "客户已进公海", decidedAt: new Date() } });
    return { 项, 行 };
  }
  it("钟上外层一轮里：超时回收顺带的「挂靠进公海」通知和同一人别类合成 1 条飞书，站内逐条", async () => {
    const { 行 } = await 关掉的挂靠();
    const 种: 汇总种 = { 种: "t", kind: "指定回复", 文: (c) => ({ 标题: `${c.length} 条`, 正文: "x", 链接: null }) };
    await 在一轮里(async (轮) => {
      await 进公海挂靠通知([(await prisma.entDupeHit.findUniqueOrThrow({ where: { id: 行.id } })).customerId]);
      await 轮.记([人["甲"]], 种, "回复", { kind: "指定回复", title: "回复", body: "", link: null, key: "r1" });
    });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { userId: 人["甲"], kind: "挂靠" } })).toBe(1);
    const 甲发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(甲发).toHaveLength(1);
    expect(甲发[0].标题).toBe("2 条通知");
  });
  it("没有外层一轮（人手放进公海）：照旧逐条单发，原文不变", async () => {
    const { 行 } = await 关掉的挂靠();
    await 进公海挂靠通知([(await prisma.entDupeHit.findUniqueOrThrow({ where: { id: 行.id } })).customerId]);
    await 等通知推完();
    const 甲发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(甲发).toHaveLength(1);
    expect(甲发[0].标题).toContain("挂靠申请已关闭");
  });
  it("收拾卡住的推送：只收拾早于本轮开始的行；本轮开始之后记的待推行不动", async () => {
    const 现在 = new Date();
    const 旧 = await prisma.entNotice.create({ data: { userId: 人["甲"], kind: "挂靠", title: "旧", dedupeKey: "d-old", body: "", feishuStatus: "待推", createdAt: new Date(现在.getTime() - 30 * 60_000) } });
    const 本轮 = await prisma.entNotice.create({ data: { userId: 人["甲"], kind: "挂靠", title: "本轮", dedupeKey: "d-new", body: "", feishuStatus: "待推", createdAt: new Date(现在.getTime() - 20 * 60_000) } });
    // 本轮开始 = 25 分钟前：20 分钟前记的行晚于它，不收拾；30 分钟前的收拾
    expect(await 收拾卡住的推送(现在, true, new Date(现在.getTime() - 25 * 60_000))).toBe(1);
    expect((await prisma.entNotice.findUniqueOrThrow({ where: { id: 旧.id } })).feishuStatus).toBe("失败");
    expect((await prisma.entNotice.findUniqueOrThrow({ where: { id: 本轮.id } })).feishuStatus).toBe("待推");
  });
});

describe("同事待分配随客户通知 进一轮", () => {
  async function 造(n: number) {
    const 条们: { id: string; 原: string; customerId: string }[] = [];
    for (let i = 0; i < n; i++) {
      const p = await 项目(人["甲"], `待分配项目${i + 1}`);
      条们.push({ id: p.id, 原: 人["甲"], customerId: p.customerId });
    }
    return 条们;
  }
  it("一次人手操作（一轮）里 3 次通知同一位同事 → 站内 3 条、飞书 1 条", async () => {
    const 条们 = await 造(3);
    await 在一轮里(async () => {
      for (const x of 条们) await 同事待分配随客户通知(人["乙"], 人["丙"], [x]);
    });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { userId: 人["甲"], kind: "交接" } })).toBe(3);
    const 发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(发).toHaveLength(1);
    expect(发[0].标题).toBe("你名下待分配的 3 个项目随客户转给了别人");
    expect(发[0].正文).toMatch(/待分配项目3/);
  });
  it("只 1 次（N=1）仍是原来那条；不开一轮仍逐条", async () => {
    const 条们 = await 造(3);
    await 在一轮里(() => 同事待分配随客户通知(人["乙"], 人["丙"], [条们[2]]));
    await 等通知推完();
    expect(发出的().filter((x) => x.收 === "ou_jia").map((x) => x.标题)[0]).toMatch(/把客户/);
    const 前 = 发出的().length;
    for (const x of 条们.slice(0, 2)) await 同事待分配随客户通知(人["乙"], 人["丙"], [x]);
    await 等通知推完();
    expect(发出的().slice(前).filter((x) => x.收 === "ou_jia")).toHaveLength(2);
  });
});

describe("一次人手操作里不同类型合成且分行（E-503）", () => {
  it("标题 N 前后一致：只一类时也数实际条数（分给甲 2 次各 3 条 → 「分给你 6 条新线索」，不是站内行数 2）", async () => {
    const 点 = { id: 人["总管"], name: "总管" } as never;
    const 批 = async (名: string) => (await Promise.all([1, 2, 3].map((i) => 项目(人["乙"], `${名}${i}`)))).map((p) => ({ projectId: p.id, toUserId: 人["甲"] }));
    const 一 = await 批("一批"), 二 = await 批("二批");
    await 在一轮里(async () => {
      await 分配通知(点, 一, false);
      await 分配通知(点, 二, false);
    });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { userId: 人["甲"], kind: "分配" } })).toBe(2);
    const 发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(发).toHaveLength(1);
    expect(发[0].标题).toBe("分给你 6 条新线索");
  });
  it("手动分给甲 2 条 + 甲名下待分配项目随客户转走 1 条 → 站内 2 条、飞书 1 条，每类一行；只一类 1 条仍是原文", async () => {
    const 点 = { id: 人["总管"], name: "总管" } as never;
    const 新们 = [(await 项目(人["乙"], "新甲一")).id, (await 项目(人["乙"], "新甲二")).id];
    const 待 = await 项目(人["甲"], "待分配项目X");
    await 在一轮里(async () => {
      await 分配通知(点, 新们.map((projectId) => ({ projectId, toUserId: 人["甲"] })), false);
      await 同事待分配随客户通知(人["乙"], 人["丙"], [{ id: 待.id, 原: 人["甲"], customerId: 待.customerId }]);
    });
    await 等通知推完();
    const 发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(发).toHaveLength(1);
    expect(发[0].标题).toBe("3 条通知");
    expect(发[0].正文.split("\n")).toEqual(expect.arrayContaining(["分给你 2 条", "名下待分配项目转走 1 条"]));
    const 前 = 发出的().length;
    const 单 = (await 项目(人["乙"], "单条线索")).id;
    await 在一轮里(() => 分配通知(点, [{ projectId: 单, toUserId: 人["甲"] }], false));
    await 等通知推完();
    expect(发出的().slice(前).filter((x) => x.收 === "ou_jia").map((x) => x.标题)[0]).toMatch(/分给你一条新线索：单条线索/);
  });
});
