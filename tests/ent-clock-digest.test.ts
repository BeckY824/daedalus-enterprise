/**
 * E-496 PR-3：钟上定时发的 5 类通知，飞书按人每轮合成 1 条（站内仍逐条）。
 * 客户口径（P-全局-14）：同一人同一轮一条汇总，同一人几种都有也合 1 条、正文分段；N=1 保持原单条；时刻不变。
 * 5 类：指定回复提醒 / 交接预告·作废 / 扫库检测 / 线索验证时限（提醒·落定）/ 定时分配到点（分不出去提醒 + 「分给你」）。
 * 钉的是：一人多条 → 飞书 1 条、站内 N 条；N=1 原文；重扫不重发；失败 / 没绑 / 没开：站内一条不少、记「失败 / 没推」；
 * 一轮里中途抛错已记的照发；不开一轮的单次人为操作仍逐条。
 */
import { 北京日, 北京日期 } from "./helpers/beijing-date";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

// 不取原模块：取了会绕一圈再引回 scheduled-assign，那一圈拿到的是没替换的原函数，拦不住
vi.mock("@/app/(app)/leads/assign-actions", () => ({
  定时分出去: vi.fn(async () => { throw new Error("SQLITE_BUSY: database is locked"); }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 是工作日 } from "@/lib/biz-core/cn-workday";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 等通知推完, notify } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";
import { 指定回复提醒扫一遍 } from "@/lib/enterprise/reply-notice";
import { 挂起移交作废, 移交预告键 } from "@/lib/enterprise/handover-expire";
import { 钟上扫库检测 } from "@/lib/enterprise/scan-notice";
import { 验证时限扫一遍, 验证时限通知种类 } from "@/lib/flows/lead-verify-timeout";
import { 验证时限生效key, 初判计时生效key, 九十拍生效key } from "@/lib/project-core/lead-verify-timeout";
import { 销售初判 } from "@/lib/project/lead-verify";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 定时分配扫一遍 } from "@/lib/enterprise/scheduled-assign";
import { 分配通知 } from "@/lib/enterprise/notice-sources";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 月份 } from "@/lib/biz-core/lead-assign";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
const 京外 = 京;

/**
 * 基准周三（不写死年月日，注入时钟）：从北京「今天」往后找第一个周三，要求它前 3 天到后 7 天里每一天 是工作日 都等于「周一到周五」（窗口里没有法定假日、调休）；
 * 本文件新写 / 改的用例，各时刻都按它的偏移算（周三 +0、周四 +1、周五 +2、下周二 +6），期望值跟着基准走。生效 key 只要早于用例，用固定的早值
 */
const 日加 = (日: string, n: number) => 北京日(new Date(Date.parse(`${日}T00:00:00Z`) + n * 86400e3));
const 基准周三 = (() => {
  let 日 = 北京日期(0);
  for (let i = 0; i < 400; i++, 日 = 日加(日, 1)) {
    if (new Date(`${日}T00:00:00Z`).getUTCDay() !== 3 || !是工作日(日)) continue;
    let 整齐 = true;
    for (let n = -3; n <= 7 && 整齐; n++) {
      const d = 日加(日, n);
      const 周几 = new Date(`${d}T00:00:00Z`).getUTCDay();
      if (是工作日(d) !== (周几 >= 1 && 周几 <= 5)) 整齐 = false;
    }
    if (整齐) return 日;
  }
  throw new Error("找不到符合条件的基准周三");
})();
const 距基准 = (n: number) => 日加(基准周三, n);
const 令牌地址 = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";
const 回 = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
const 环境 = { ...process.env };
let 发消息失败 = false;
const 人: Record<string, string> = {};

async function 造人(k: string, bizRole: string, 飞书: string | null, managerId?: string | null) {
  人[k] = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x", feishuOpenId: 飞书 } })).id;
  await prisma.entMember.create({ data: { userId: 人[k], bizRole, managerId: managerId ?? null, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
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
const 行们 = (userId: string, kind: string) => prisma.entNotice.findMany({ where: { userId, kind }, orderBy: { createdAt: "asc" } });
let 序 = 0;
async function 客户(ownerId: string) {
  序++;
  return (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清飞书推送令牌();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  发消息失败 = false;
  fetchMock = vi.fn(async (url: string) => {
    if (url === 令牌地址) return 回({ code: 0, tenant_access_token: "tok", expire: 7200 });
    return 发消息失败 ? 回({ code: 230001, msg: "boom" }, 400) : 回({ code: 0, data: { message_id: "om_1" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  process.env.ENT_FEISHU_APP_ID = "cli_test";
  process.env.ENT_FEISHU_APP_SECRET = "s3cr3t";
  process.env.ENT_PUBLIC_URL = "https://crm.example.test";
  await 造人("总管", "director", "ou_boss");
  await 造人("上级", "sales_mgr", "ou_up");
  await 造人("甲", "sales", "ou_jia", 人["上级"]);
  await 造人("乙", "sales", "ou_yi", 人["上级"]);
  await 造人("市场", "marketing_mgr", "ou_mkt");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(飞书推送开关键, true);
  invalidateSettingsCache();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  process.env = { ...环境 };
  忘掉企业版范围();
  invalidateSettingsCache();
});
afterAll(async () => { await prisma.$disconnect(); });

describe("① 指定回复提醒", () => {
  async function 建(owner: string, 名: string) {
    const cid = await 客户(owner);
    return (await prisma.project.create({ data: { name: 名, customerId: cid, ownerId: owner, creatorId: owner, phase: "线索", node: "潜客培育", replyEndAt: 京("2026-11-20 17:00") } })).id;
  }
  const 扫 = async () => { const n = await 指定回复提醒扫一遍(京("2026-11-20 16:40")); await 等通知推完(); return n; };

  it("同一负责人同一轮 3 个项目：站内 3 条、飞书 1 条（列 3 个项目）；重扫不重发；3 行记合并", async () => {
    await 建(人["甲"], "项目A"); await 建(人["甲"], "项目B"); await 建(人["甲"], "项目C");
    expect(await 扫()).toBe(3);
    const 站内 = await 行们(人["甲"], "指定回复");
    expect(站内).toHaveLength(3);
    const 发 = 发出的();
    expect(发).toHaveLength(1);
    expect(发[0].收).toBe("ou_jia");
    expect(发[0].标题).toBe("3 个项目到指定回复时间");
    expect(发[0].正文).toMatch(/项目A/);
    expect(发[0].正文).toMatch(/项目C/);
    expect(站内.every((r) => r.feishuStatus === "已推" && r.feishuError?.includes("合并进 1 条汇总"))).toBe(true);
    expect(await 扫()).toBe(0);
    expect(发出的()).toHaveLength(1);
  });

  it("N=1 原文：两位各 1 个项目 → 各发原来那条单条", async () => {
    await 建(人["甲"], "项目甲"); await 建(人["乙"], "项目乙");
    await 扫();
    const 标题们 = 发出的().map((x) => x.标题).sort();
    expect(标题们).toHaveLength(2);
    expect(标题们[0]).toMatch(/^指定回复时间 .+：项目乙$/);
    expect(标题们[1]).toMatch(/^指定回复时间 .+：项目甲$/);
  });

  it("飞书发失败：站内照旧 3 条，3 行记失败；没绑飞书的记没推", async () => {
    发消息失败 = true;
    await 建(人["甲"], "项目A"); await 建(人["甲"], "项目B");
    await 扫();
    const 站内 = await 行们(人["甲"], "指定回复");
    expect(站内).toHaveLength(2);
    expect(站内.every((r) => r.feishuStatus === "失败")).toBe(true);
    await prisma.user.update({ where: { id: 人["乙"] }, data: { feishuOpenId: null } });
    await 建(人["乙"], "项目X"); await 建(人["乙"], "项目Y");
    发消息失败 = false;
    await 扫();
    expect((await 行们(人["乙"], "指定回复")).every((r) => r.feishuStatus === "没推" && r.feishuError === "没绑飞书")).toBe(true);
  });
});

describe("② 交接预告 / 作废", () => {
  const 天 = 24 * 3_600_000;
  // 到点落在夜里会推到早上：从固定的北京上午起算，和跑用例的钟点无关（T-1781）
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 1_700_020_000_000 }); });
  afterEach(() => { vi.useRealTimers(); });
  async function 建交接(from: string, to: string, 前: number) {
    const 现在 = new Date();
    return prisma.entHandover.create({ data: { kind: "转让", fromUserId: from, toUserId: to, byUserId: from, customerIds: JSON.stringify([await 客户(from)]), createdAt: new Date(现在.getTime() - 前) } });
  }
  it("同一发起人 / 接手人 2 笔同时到预告：各人飞书 1 条、站内各 2 条；重扫不重发", async () => {
    const h1 = await 建交接(人["甲"], 人["乙"], 6.5 * 天);
    const h2 = await 建交接(人["甲"], 人["乙"], 6.5 * 天);
    await 挂起移交作废();
    await 等通知推完();
    for (const u of ["甲", "乙"]) {
      expect(await prisma.entNotice.count({ where: { userId: 人[u], dedupeKey: { in: [移交预告键(h1.id), 移交预告键(h2.id)] } } })).toBe(2);
    }
    const 发 = 发出的();
    expect(发.map((x) => x.收).sort()).toEqual(["ou_jia", "ou_yi"]);
    expect(发.every((x) => x.标题 === "2 笔移交申请即将自动作废")).toBe(true);
    await 挂起移交作废();
    await 等通知推完();
    expect(发出的()).toHaveLength(2);
  });
  it("N=1 原文：只有 1 笔 → 两人各收原来那条预告", async () => {
    await 建交接(人["甲"], 人["乙"], 6.5 * 天);
    await 挂起移交作废();
    await 等通知推完();
    const 发 = 发出的();
    expect(发).toHaveLength(2);
    expect(发.every((x) => x.标题.includes("明天（满 7 天）自动作废"))).toBe(true);
  });
  it("预告和作废同一轮同一人都有：合 1 条，正文分两段", async () => {
    const 旧 = await 建交接(人["甲"], 人["乙"], 8 * 天);
    // 旧的预告早发过（满 24 小时）：本轮作废；另一笔本轮才预告
    await notify([人["甲"], 人["乙"]], { kind: "交接", title: "旧预告", body: "", link: null, key: 移交预告键(旧.id), 不推飞书: true });
    await prisma.entNotice.updateMany({ where: { dedupeKey: 移交预告键(旧.id) }, data: { createdAt: new Date(Date.now() - 2 * 天) } });
    await 建交接(人["甲"], 人["乙"], 6.5 * 天);
    expect(await 挂起移交作废()).toBe(1);
    await 等通知推完();
    const 甲发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(甲发).toHaveLength(1);
    expect(甲发[0].标题).toBe("2 条通知");
    // E-503：每类单独一行，不糊成一句
    expect(甲发[0].正文.split("\n")).toEqual(expect.arrayContaining(["移交申请即将作废 1 条", "移交申请已作废 1 条"]));
  });
});

describe("③ 扫库检测", () => {
  // T-0672：扫库通知 08:30 起发（原 08:00）。下面各用例写「08:00」的发通知钟点，这里统一顺延到 08:30 整点（可发）；其余钟点照旧
  const 京 = (s: string) => 京外(s.replace(/ 08:00$/, " 08:30"));
  async function 造查询(userId: string, day: string, n: number, hit: number) {
    await prisma.entScanQuery.createMany({ data: Array.from({ length: n }, (_, i) => ({ userId, day, keyType: "号码", keyHash: `${userId}-${day}-${i}`, hit: i < hit })) });
  }
  it("上级名下 2 位成员昨日撞号率超阈值：上级站内 2 条、飞书 1 条；重跑不重发", async () => {
    await 造查询(人["甲"], "2026-11-20", 62, 41);
    await 造查询(人["乙"], "2026-11-20", 70, 50);
    await 钟上扫库检测(京("2026-11-21 00:10"));
    await 钟上扫库检测(京("2026-11-21 08:00"));
    await 等通知推完();
    expect(await 行们(人["上级"], "扫库检测")).toHaveLength(2);
    const 发 = 发出的();
    expect(发).toHaveLength(1);
    expect(发[0].收).toBe("ou_up");
    expect(发[0].标题).toBe("扫库检测：2 条撞号率超阈值");
    expect(发[0].正文).not.toMatch(/\d{11}/);
    // 列项条名够短，撞号率不被截
    expect(发[0].正文).toMatch(/甲 11-20 撞号率 66%/);
    expect(发[0].正文).toContain("%");
    await 钟上扫库检测(京("2026-11-21 09:00"));
    await 等通知推完();
    expect(发出的()).toHaveLength(1);
  });
  it("N=1 原文", async () => {
    await 造查询(人["甲"], "2026-11-20", 62, 41);
    await 钟上扫库检测(京("2026-11-21 00:10"));
    await 钟上扫库检测(京("2026-11-21 08:00"));
    await 等通知推完();
    const 发 = 发出的();
    expect(发).toHaveLength(1);
    expect(发[0].标题).toMatch(/^扫库检测：甲 11-20 查询 62 次，撞上 41 次/);
  });
  it("停机补发 3 天：同一收件人合 1 条", async () => {
    await 造查询(人["甲"], "2026-11-18", 62, 41);
    await 造查询(人["甲"], "2026-11-19", 62, 41);
    await prisma.entScanTrigger.createMany({ data: [{ day: "2026-11-18", userId: 人["甲"], queries: 62, hits: 41 }, { day: "2026-11-19", userId: 人["甲"], queries: 62, hits: 41 }] });
    await 钟上扫库检测(京("2026-11-20 08:00"));
    await 等通知推完();
    expect(await 行们(人["上级"], "扫库检测")).toHaveLength(2);
    expect(发出的()).toHaveLength(1);
  });
});

describe("④ 线索验证时限", () => {
  async function 建验证(名: string) {
    const cid = await 客户(人["甲"]);
    const id = (await prisma.project.create({ data: { name: 名, customerId: cid, ownerId: 人["甲"], creatorId: 人["市场"], node: "线索验证", source: "repeat-inquiry" } })).id;
    await prisma.entLeadAssign.create({ data: { projectId: id, toUserId: 人["甲"], byUserId: 人["市场"], month: 月份() } });
    await 销售初判({ id: 人["甲"], role: "SALES" } as never, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }, 京("2026-12-02 10:00"));
    return id;
  }
  // 通知的 createdAt 是真实时钟，钟上读它当「提醒发出的时刻」：每扫一遍把这一遍新记的通知改成模拟的那一刻
  const 验扫 = async (时: Date) => {
    const 旧 = new Set((await prisma.entNotice.findMany({ select: { id: true } })).map((n) => n.id));
    const r = await 验证时限扫一遍(时);
    const 新 = (await prisma.entNotice.findMany({ select: { id: true } })).map((n) => n.id).filter((i) => !旧.has(i));
    if (新.length) await prisma.entNotice.updateMany({ where: { id: { in: 新 } }, data: { createdAt: 时 } });
    return r;
  };
  beforeEach(async () => {
    const 早 = new Date(0).toISOString(); // 这一组的时刻是固定的，生效也用固定的早值，不跟真钟走
    await setSetting(超时转生效key, 早);
    await setSetting(验证时限生效key, 早);
    await setSetting(初判计时生效key, 早);
    await setSetting(九十拍生效key, 早);
  });
  it("被等的市场同一轮 2 条线索提醒：站内 2 条、飞书 1 条；同一分钟重扫不重发", async () => {
    await 建验证("线索甲"); await 建验证("线索乙");
    expect((await 验扫(京("2026-12-02 11:00"))).提醒).toBe(2);
    await 等通知推完();
    const 站内 = (await 行们(人["市场"], 验证时限通知种类)).filter((r) => r.title.startsWith("线索验证待处理"));
    expect(站内).toHaveLength(2);
    const 发 = 发出的().filter((x) => x.收 === "ou_mkt");
    expect(发).toHaveLength(1);
    expect(发[0].标题).toBe("2 条线索验证待处理");
    expect(发[0].正文).toMatch(/1\. 线索.（等你复核，选「判有效」或「判无效」）/); // T-0886：每条后面写清他要做什么
    expect(发[0].正文).toMatch(/2\. 线索.（等你复核/);
    expect((await 验扫(京("2026-12-02 11:00"))).提醒).toBe(0);
    await 等通知推完();
    expect(发出的().filter((x) => x.收 === "ou_mkt")).toHaveLength(1);
  });
  it("N=1 原文", async () => {
    await 建验证("线索甲");
    await 验扫(京("2026-12-02 11:00"));
    await 等通知推完();
    expect(发出的().filter((x) => x.收 === "ou_mkt").map((x) => x.标题)).toEqual(["线索验证待处理：线索甲"]);
  });
  it("不再自动落定（E-850）：到期后只留提醒，不发落定、不发卡住", async () => {
    await 建验证("线索甲"); await 建验证("线索乙");
    await 验扫(京("2026-12-02 11:00"));
    await 等通知推完();
    const 前 = 发出的().length;
    const r = await 验扫(京("2026-12-02 11:30"));
    await 等通知推完();
    expect(r).toMatchObject({ 落定: 0, 没落成: 0 });
    expect(发出的().slice(前).filter((x) => x.标题.includes("自动落定"))).toHaveLength(0);
  });
});

describe("轮已发之后晚到的记", () => {
  it("发完后再 记：退回单发（不攒进已清空的轮），打一行告警", async () => {
    let 轮外: Parameters<Parameters<typeof 在一轮里>[0]>[0] | null = null;
    await 在一轮里(async (轮) => { 轮外 = 轮; });
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    const 种 = { 种: "t", kind: "指定回复", 文: (c: readonly unknown[]) => ({ 标题: `${c.length} 条`, 正文: "x", 链接: null }) };
    const n = await 轮外!.记([人["甲"]], 种, "晚到", { kind: "指定回复", title: "晚到的一条", body: "", link: null, key: "late1" });
    const 警数 = 警.mock.calls.length;
    警.mockRestore();
    await 等通知推完();
    expect(n).toBe(1);
    expect(警数).toBeGreaterThan(0);
    expect(发出的().map((x) => x.标题)).toEqual(["晚到的一条"]);
  });
});

describe("⑤ 定时分配到点", () => {
  async function 建定时(名: string) {
    const cid = await 客户(人["甲"]);
    return prisma.project.create({ data: { name: 名, customerId: cid, ownerId: 人["甲"], creatorId: 人["甲"], phase: "线索", awaitAssignAt: new Date(Date.now() - 3_600_000), scheduledAssignAt: new Date(Date.now() - 60_000), scheduledAssignTo: null } });
  }
  it("同一分钟 2 条分不出去：录入人站内 2 条、飞书 1 条", async () => {
    await 建定时("定时A"); await 建定时("定时B");
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await 定时分配扫一遍(new Date());
    错.mockRestore();
    await 等通知推完();
    expect(r.没分出去).toBe(2);
    expect((await 行们(人["甲"], "待分配")).filter((n) => n.title.includes("定时分配没分出去"))).toHaveLength(2);
    const 甲发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(甲发.map((x) => x.标题)).toEqual(["定时分配没分出去：2 条"]);
    // 每个人这一轮只 1 条飞书
    const 各人 = new Map<string, number>();
    for (const x of 发出的()) 各人.set(x.收, (各人.get(x.收) ?? 0) + 1);
    expect([...各人.values()].every((n) => n === 1)).toBe(true);
    // 只收待分配提醒的人（能分配、不是录入人）：汇总标题 + 正文列 2 项
    const 市场发 = 发出的().filter((x) => x.收 === "ou_up"); // 夹具里能分配的是上级（销售管理）和总管，市场管理不在其内
    expect(市场发).toHaveLength(1);
    expect(市场发[0].标题).toMatch(/^待分配：2 /);
    expect(市场发[0].正文).toContain("1. ");
    expect(市场发[0].正文).toContain("2. ");
  });
  it("N=1：只 1 条没分出去 → 录入人收原来那条", async () => {
    await 建定时("定时A");
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    await 定时分配扫一遍(new Date());
    错.mockRestore();
    await 等通知推完();
    expect(发出的().filter((x) => x.收 === "ou_jia").map((x) => x.标题)).toEqual(["定时分配没分出去：定时A"]);
  });
  it("同一人几种都有：市场既是录入人又能分配 → 站内 2 条、飞书 1 条（分两段）", async () => {
    const cid = await 客户(人["市场"]);
    await prisma.project.create({ data: { name: "市场录的", customerId: cid, ownerId: 人["市场"], creatorId: 人["市场"], phase: "线索", awaitAssignAt: new Date(Date.now() - 3_600_000), scheduledAssignAt: new Date(Date.now() - 60_000), scheduledAssignTo: null } });
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    await 定时分配扫一遍(new Date());
    错.mockRestore();
    await 等通知推完();
    expect(await 行们(人["市场"], "待分配")).toHaveLength(2);
    const 发 = 发出的().filter((x) => x.收 === "ou_mkt");
    expect(发).toHaveLength(1);
    expect(发[0].标题).toBe("2 条通知");
    expect(发[0].正文.split("\n")).toEqual(expect.arrayContaining(["定时分配没分出去 1 条", "新线索没自动分出去 1 条"]));
  });
  it("「分给你」：一轮里分给同一人 2 条 → 飞书 1 条、站内 2 条；不开一轮的单次操作仍逐条", async () => {
    const 项目ids: string[] = [];
    for (const 名 of ["线索一", "线索二"]) {
      const cid = await 客户(人["市场"]);
      项目ids.push((await prisma.project.create({ data: { name: 名, customerId: cid, ownerId: 人["甲"], creatorId: 人["市场"], phase: "线索" } })).id);
    }
    const 系统 = { id: "system", name: "系统" } as never;
    await 在一轮里(async () => {
      for (const id of 项目ids) await 分配通知(系统, [{ projectId: id, toUserId: 人["甲"] }], true, "按定时分配");
    });
    await 等通知推完();
    expect(await 行们(人["甲"], "自动分配")).toHaveLength(2);
    const 发 = 发出的().filter((x) => x.收 === "ou_jia");
    expect(发).toHaveLength(1);
    expect(发[0].标题).toBe("自动分配给你 2 条新线索");
    // 不开一轮：照旧逐条
    const 前 = 发出的().length;
    for (const id of 项目ids) await 分配通知(系统, [{ projectId: id, toUserId: 人["乙"] }], true);
    await 等通知推完();
    expect(发出的().slice(前).filter((x) => x.收 === "ou_yi")).toHaveLength(2);
  });
  it("一轮中途抛错：已记的照发（finally）", async () => {
    await expect(在一轮里(async (轮) => {
      await 轮.记([人["甲"]], { 种: "t", kind: "指定回复", 文: (c) => ({ 标题: `${c.length} 条`, 正文: "x", 链接: null }) }, "a", { kind: "指定回复", title: "a", body: "", link: null, key: "k1" });
      await 轮.记([人["甲"]], { 种: "t", kind: "指定回复", 文: (c) => ({ 标题: `${c.length} 条`, 正文: "x", 链接: null }) }, "b", { kind: "指定回复", title: "b", body: "", link: null, key: "k2" });
      throw new Error("boom");
    })).rejects.toThrow("boom");
    await 等通知推完();
    expect(发出的().map((x) => x.标题)).toEqual(["2 条"]);
  });
});
