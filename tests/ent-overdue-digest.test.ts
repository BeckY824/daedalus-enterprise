/**
 * E-489：超时提醒的飞书按负责人每轮合成 1 条（站内仍逐条）。
 * 客户原话：同一个负责人同一轮只发一条，写「超时 N 条」、列最早超时的几个项目；站内待办照旧一条一条；两步走和时刻不变。
 * 钉的是：同轮 3 条 → 飞书 1 条（标题「超时 3 条」）、站内 3 条；两位负责人各一条；只有 1 条的照旧单条；
 * N 超过 5 只列最早 5 个 + 「等 N 条」；第二轮只含新超时的、已提醒过的不再进；飞书失败 / 没绑 / 没开：站内一条不少。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 抛一次 = vi.hoisted(() => ({ 要抛: false }));
vi.mock("@/app/(app)/leads/assign-actions", async (orig) => {
  const m = await orig<typeof import("@/app/(app)/leads/assign-actions")>();
  return { ...m, 超时转出: (...a: Parameters<typeof m.超时转出>) => { if (抛一次.要抛) { 抛一次.要抛 = false; return Promise.reject(new Error("boom")); } return m.超时转出(...a); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 超时转扫一遍, 超时通知种类, 超时转生效key, 超时汇总文, 汇总列几个, 转出汇总文, 收回话, 汇总转时, 超时次数话, 首条转出到期 } from "@/lib/enterprise/reply-overdue";
import { 截止钟点话 } from "@/lib/project/time-fields";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 分配通知 } from "@/lib/enterprise/notice-sources";
import { 快轮到kind } from "@/lib/enterprise/assign-eta";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌 } from "@/lib/enterprise/feishu-push";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
const 令牌地址 = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";
const 回 = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type 人 = { id: string; name: string };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人;
let fetchMock: ReturnType<typeof vi.fn>;
const 环境 = { ...process.env };
let 发消息失败 = false;

async function 造人(email: string, name: string, feishuOpenId: string | null): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x", feishuOpenId } });
  return { id: u.id, name: u.name };
}
let 序 = 0;
/** 老板分给 owner 的一条线索，指定回复结束时间 = 结 */
async function 建(owner: 人, 结: string, 名?: string) {
  序++;
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
  const p = await prisma.project.create({ data: { name: 名 ?? `线索${序}`, customerId: cid, ownerId: owner.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸", replyEndAt: 京(结) } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: owner.id, fromUserId: 老板.id, byUserId: 老板.id, month: "2026-11", counted: false, createdAt: 京("2026-11-20 09:00") } });
  return p.id;
}
/** 发出去的飞书消息：{ 收, 标题, 正文, 链接们 } */
function 发出的() {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).includes("/im/v1/messages"))
    .map(([, init]) => {
      const b = JSON.parse(String((init as { body: string }).body)) as { receive_id: string; content: string };
      const c = JSON.parse(b.content) as { zh_cn: { title: string; content: { tag: string; text: string; href?: string }[][] } };
      return { 收: b.receive_id, 标题: c.zh_cn.title, 正文: c.zh_cn.content[0]?.map((x) => x.text).join("") ?? "", 链接们: c.zh_cn.content.flat().filter((x) => x.href).map((x) => x.href) };
    });
}
const 超时行 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } });
const 扫 = async (t: string) => {
  const r = await 超时转扫一遍(京(t));
  await 等通知推完();
  return r;
};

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
  老板 = await 造人("boss", "老板", null);
  甲 = await 造人("jia", "甲", "ou_jia");
  乙 = await 造人("yi", "乙", "ou_yi");
  丙 = await 造人("bing", "丙", null); // 没绑飞书
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 甲.id, bizRole: "sales", line: "内贸" },
      { userId: 乙.id, bizRole: "sales", line: "内贸" },
      { userId: 丙.id, bizRole: "sales", line: "内贸" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止" });
  await setSetting(超时转生效key, 京("2026-01-01 00:00").toISOString());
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

describe("超时提醒飞书按负责人每轮合成 1 条", () => {
  it("同一负责人同轮 3 条：飞书 1 条（标题「超时 3 条」，列 3 个项目，链到首页）、站内仍 3 条逐条", async () => {
    await 建(甲, "2026-11-20 15:00", "项目A");
    await 建(甲, "2026-11-20 14:30", "项目B");
    await 建(甲, "2026-11-20 14:00", "项目C");
    expect(await 扫("2026-11-20 16:00")).toMatchObject({ 提醒: 3 });
    const 站内 = await 超时行(甲.id);
    expect(站内.map((r) => r.title).sort()).toEqual(["超时未跟进：项目A", "超时未跟进：项目B", "超时未跟进：项目C"]);
    const 发 = 发出的();
    expect(发).toHaveLength(1);
    expect(发[0].收).toBe("ou_jia");
    expect(发[0].标题).toBe("超时未跟进：3 条");
    // 最早超时在前
    expect(发[0].正文).toMatch(/1\. 项目C[\s\S]*2\. 项目B[\s\S]*3\. 项目A/);
    expect(发[0].正文).not.toContain("等 3 条");
    expect(发[0].正文).toContain("待回复客户");
    expect(发[0].链接们).toEqual(["https://crm.example.test/dashboard"]);
    // 那 3 行都记已推（合并）
    expect(站内.every((r) => r.feishuStatus === "已推" && r.feishuError?.includes("合并进 1 条汇总"))).toBe(true);
  });

  it("钟上（外层已开一轮）：超时提醒不自己发，和同一人同一轮别类的钟上提醒合成 1 条；站内仍逐条", async () => {
    await 建(甲, "2026-11-20 15:00", "项目A");
    await 建(甲, "2026-11-20 14:30", "项目B");
    const 别类 = { 种: "别类", 类名: "别类提醒", kind: "指定回复", 文: (c: readonly unknown[]) => ({ 标题: `别${c.length}`, 正文: "x", 链接: null }) };
    await 在一轮里(async (轮) => {
      expect(await 扫("2026-11-20 16:00")).toMatchObject({ 提醒: 2 });
      await 轮.记([甲.id], 别类, "别一", { kind: "指定回复", title: "别一", body: "", link: null, key: "别一" });
      expect(发出的()).toHaveLength(0);
    });
    await 等通知推完();
    expect(await 超时行(甲.id)).toHaveLength(2);
    const 发 = 发出的();
    expect(发).toHaveLength(1);
    expect(发[0].收).toBe("ou_jia");
    expect(发[0].标题).toBe("3 条通知");
    expect(发[0].正文.split("\n").sort()).toEqual(["超时未跟进 2 条", "别类提醒 1 条"].sort());
  });

  it("钟上攒进一轮：别人分的和自建的两条链都是 30/60/90（E-843），汇总正文写同一个收回时刻", async () => {
    // 老板分给甲、没填指定回复时间，20:30 分的；甲 16:00 自己建的；北京 21:45 扫（夜里，收回时刻顺延到次日）
    const c1 = await prisma.customer.create({ data: { name: "一时客户", phone: "", salesOwnerId: 甲.id, contacts: { create: { name: "联一", phone: "13900001111", isPrimary: true } } } });
    const p1 = await prisma.project.create({ data: { name: "一时线索", customerId: c1.id, ownerId: 甲.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京("2026-12-01 20:30") } });
    await prisma.entLeadAssign.create({ data: { projectId: p1.id, toUserId: 甲.id, fromUserId: 老板.id, byUserId: 老板.id, month: "2026-11", counted: false, createdAt: 京("2026-12-01 20:30") } });
    const c4 = await prisma.customer.create({ data: { name: "四时客户", phone: "", salesOwnerId: 甲.id, contacts: { create: { name: "联四", phone: "13900002222", isPrimary: true } } } });
    await prisma.project.create({ data: { name: "四时线索", customerId: c4.id, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京("2026-12-01 16:00") } });
    const 现 = 京("2026-12-01 21:45");
    await 在一轮里(async () => { expect(await 超时转扫一遍(现)).toMatchObject({ 提醒: 2 }); });
    await 等通知推完();
    const 发 = 发出的();
    expect(发).toHaveLength(1);
    // 夜里 21:45 提醒：再提醒顺延到次日 08:00、收回 08:30，两条一样
    const 止 = 首条转出到期({ overdueAt: 现 });
    expect(止).toEqual(京("2026-12-02 08:30"));
    expect(发[0].正文).toContain(`${截止钟点话(止, 现)} 前还没记`);
  }, 60_000);

  it("两位负责人各 1 条：各发各的单条（照旧原文，带自己项目名）", async () => {
    await 建(甲, "2026-11-20 15:00", "项目甲");
    await 建(乙, "2026-11-20 15:00", "项目乙");
    await 扫("2026-11-20 16:00");
    const 发 = 发出的();
    expect(发.map((x) => x.标题).sort()).toEqual(["超时未跟进：项目乙", "超时未跟进：项目甲"]);
    expect(发.map((x) => x.收).sort()).toEqual(["ou_jia", "ou_yi"]);
  });

  it("两位各多条：每人 1 条汇总，互不串", async () => {
    await setSetting(自动分配不参与key, { [老板.id]: "禁止", [丙.id]: "禁止", [甲.id]: "禁止" }); // 甲、丙的都只能转给乙
    invalidateSettingsCache();
    await 建(甲, "2026-11-20 15:00", "甲1");
    await 建(甲, "2026-11-20 14:50", "甲2");
    await 建(乙, "2026-11-20 15:00", "乙1");
    await 建(乙, "2026-11-20 14:50", "乙2");
    await 建(乙, "2026-11-20 14:40", "乙3");
    await 扫("2026-11-20 16:00");
    const 发 = 发出的();
    expect(发).toHaveLength(2);
    const 甲发 = 发.find((x) => x.收 === "ou_jia")!, 乙发 = 发.find((x) => x.收 === "ou_yi")!;
    expect(甲发.标题).toBe("超时未跟进：2 条");
    expect(乙发.标题).toBe("超时未跟进：3 条");
    expect(甲发.正文).not.toContain("乙");
    expect(乙发.正文).not.toContain("甲");
  });

  it("N 超过 5：正文只列最早超时的 5 个，再写「等 N 条」", async () => {
    // 7 条，结束时间 13:00 .. 15:00，名字按先后编号 01 最早
    const 结们 = ["13:00", "13:20", "13:40", "14:00", "14:20", "14:40", "15:00"];
    for (const [i, 结] of 结们.entries()) await 建(甲, `2026-11-20 ${结}`, `项目0${i + 1}`);
    await 扫("2026-11-20 16:00");
    const 发 = 发出的();
    expect(发).toHaveLength(1);
    expect(发[0].标题).toBe("超时未跟进：7 条");
    for (const n of ["01", "02", "03", "04", "05"]) expect(发[0].正文).toContain(`项目${n}`);
    for (const n of ["06", "07"]) expect(发[0].正文).not.toContain(`项目${n}`);
    expect(发[0].正文).toContain("等 7 条");
    expect(汇总列几个).toBe(5);
    expect(await 超时行(甲.id)).toHaveLength(7);
  });

  it("第二轮只含新超时的；已提醒过的不再进汇总（重复扫也不再发）", async () => {
    await 建(甲, "2026-11-20 15:00", "老1");
    await 建(甲, "2026-11-20 14:50", "老2");
    await 扫("2026-11-20 16:00");
    expect(发出的()).toHaveLength(1);
    await 建(甲, "2026-11-20 15:05", "新1");
    await 建(甲, "2026-11-20 15:08", "新2");
    await 扫("2026-11-20 16:10"); // 老的还没到 30 分钟转出点
    const 发 = 发出的();
    expect(发).toHaveLength(2);
    expect(发[1].标题).toBe("超时未跟进：2 条");
    expect(发[1].正文).toMatch(/新1[\s\S]*新2/);
    expect(发[1].正文).not.toContain("老1");
    await 扫("2026-11-20 16:11"); // 同一轮再扫：都提醒过了
    expect(发出的()).toHaveLength(2);
    expect(await 超时行(甲.id)).toHaveLength(4);
  });

  it("飞书发失败：站内 3 条照旧，3 行都记失败，不抛", async () => {
    发消息失败 = true;
    await 建(甲, "2026-11-20 15:00");
    await 建(甲, "2026-11-20 14:50");
    await 建(甲, "2026-11-20 14:40");
    expect(await 扫("2026-11-20 16:00")).toMatchObject({ 提醒: 3 });
    const 站内 = await 超时行(甲.id);
    expect(站内).toHaveLength(3);
    expect(站内.every((r) => r.feishuStatus === "失败")).toBe(true);
    expect(发出的()).toHaveLength(1);
  });

  it("没绑飞书的负责人：站内 3 条，不发飞书，3 行记「没绑飞书」；绑了的另一位不受影响", async () => {
    await 建(丙, "2026-11-20 15:00");
    await 建(丙, "2026-11-20 14:50");
    await 建(丙, "2026-11-20 14:40");
    await setSetting(自动分配不参与key, { [老板.id]: "禁止", [丙.id]: "禁止", [甲.id]: "禁止" }); // 甲、丙的都只能转给乙
    invalidateSettingsCache();
    await 建(甲, "2026-11-20 15:00", "甲1");
    await 建(甲, "2026-11-20 14:50", "甲2");
    await 扫("2026-11-20 16:00");
    const 丙行 = await 超时行(丙.id);
    expect(丙行).toHaveLength(3);
    expect(丙行.every((r) => r.feishuStatus === "没推" && r.feishuError === "没绑飞书")).toBe(true);
    expect(发出的().map((x) => x.收)).toEqual(["ou_jia"]);
  });

  it("飞书推送开关关着：一次飞书请求都不发，站内照旧", async () => {
    await setSetting(飞书推送开关键, false);
    invalidateSettingsCache();
    await 建(甲, "2026-11-20 15:00");
    await 建(甲, "2026-11-20 14:50");
    await 扫("2026-11-20 16:00");
    expect(fetchMock).not.toHaveBeenCalled();
    const 站内 = await 超时行(甲.id);
    expect(站内).toHaveLength(2);
    expect(站内.every((r) => r.feishuStatus === "没推")).toBe(true);
  });

  it("两步走变三步（E-843）：30 / 60 分钟提醒、90 分钟收回、收回通知逐条、站内去重键不变", async () => {
    const a = await 建(甲, "2026-11-20 15:00");
    await 建(甲, "2026-11-20 14:50");
    await 扫("2026-11-20 16:00");
    const 站内 = await 超时行(甲.id);
    expect(站内[0].dedupeKey).toMatch(new RegExp(`^reply-overdue:(${a}|[^:]+):${甲.id}:`));
    expect(await 扫("2026-11-20 16:29")).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 扫("2026-11-20 16:30")).toMatchObject({ 提醒: 2, 转出: 0 }); // 60 分钟再提醒
    expect(await 扫("2026-11-20 16:59")).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 扫("2026-11-20 17:00")).toMatchObject({ 转出: 2 }); // 90 分钟收回
    const 收回 = await prisma.entNotice.findMany({ where: { userId: 甲.id, kind: 超时通知种类, dedupeKey: { startsWith: "reply-overdue-out:" } } });
    expect(收回).toHaveLength(2);
  });
});

describe("超时汇总文（纯函数）", () => {
  const 条 = (name: string, since: string, 转: "转" | "再提醒" | "自留" | "满" = "转") => ({ name, since: 京(since), 转 });
  it("标题带「超时 N 条」；最早的在前；打码；名字过长截断；按种类写尾巴", () => {
    const 项 = [条("13800138000 的需求", "2026-11-20 15:00"), 条("甲".repeat(40), "2026-11-20 14:00", "自留"), 条("丙", "2026-11-20 14:30", "再提醒")];
    const r = 超时汇总文(项, "16:30");
    expect(r.标题).toBe("超时未跟进：3 条");
    expect(r.正文).toContain("需负责人本人记录有效沟通");
    expect(r.正文).not.toContain("13800138000");
    expect(r.正文).toContain(`${"甲".repeat(29)}…`);
    expect(r.正文.indexOf("甲甲")).toBeLessThan(r.正文.indexOf("丙"));
    expect(r.正文).toContain("其中 1 条 16:30 前还没记有效沟通的，会自动收回");
    expect(r.正文).toContain("其中 1 条转出时间落在非工作时段");
    expect(r.正文).toContain("其中 1 条是你自己留着跟的，不会自动转走");
  });
  it("次数话：已转 N 次写第 N+1 次；转满后不写第 N 次；汇总里每个线索名后带（第 N 次）", () => {
    expect(超时次数话(0)).toBe("（第 1 次超时提醒，已自动转 0 次，满 3 次不再自动转）");
    expect(超时次数话(2)).toBe("（第 3 次超时提醒，已自动转 2 次，满 3 次不再自动转）");
    expect(超时次数话(3)).toBe("（已自动转满 3 次，不会再自动转走）");
    expect(超时次数话(3)).not.toContain("第");
    const r = 超时汇总文([{ ...条("甲", "2026-11-20 14:00"), 次: 1 }, { ...条("乙", "2026-11-20 15:00"), 次: 3 }, { ...条("丙", "2026-11-20 16:00", "满"), 次: 4 }], "16:30");
    expect(r.标题).toBe("超时未跟进：3 条");
    expect(r.正文).toContain("1. 甲（第 1 次）");
    expect(r.正文).toContain("2. 乙（第 3 次）");
    expect(r.正文).toContain("3. 丙（已转满 3 次）");
  });
  it("合并条只在转 / 再提醒带（第 N 次），自留和转满不带；转满条不出现「自己留着跟」", () => {
    const r = 超时汇总文([{ ...条("甲", "2026-11-20 14:00", "转"), 次: 2 }, { ...条("乙", "2026-11-20 15:00", "再提醒"), 次: 1 }, { ...条("丙", "2026-11-20 15:30", "自留"), 次: 1 }], "16:30");
    expect(r.正文).toContain("1. 甲（第 2 次）");
    expect(r.正文).toContain("2. 乙（第 1 次）");
    expect(r.正文).toContain("3. 丙\n");
    expect(r.正文).not.toContain("丙（第");
    const 满 = 超时汇总文([{ ...条("丁", "2026-11-20 14:00", "满"), 次: 4 }], "");
    expect(满.正文).toContain("丁（已转满 3 次）");
    expect(满.正文).not.toContain("自己留着跟");
  });

  it("端到端：自动转 1 次后新负责人单条正文含「第 2 次超时提醒」，合并条含「（第 2 次）」", async () => {
    await prisma.user.update({ where: { id: 丙.id }, data: { feishuOpenId: "ou_bing" } });
    for (const n of ["A", "B", "C", "D"]) await 建(甲, "2026-11-20 15:00", `项目${n}`);
    await 扫("2026-11-20 16:00");
    await 扫("2026-11-20 16:30"); // 再提醒
    await 扫("2026-11-20 17:00"); // 转给乙 / 丙
    const 们 = await prisma.project.findMany({ where: { name: { startsWith: "项目" } }, select: { ownerId: true } });
    const 数 = new Map<string, number>();
    for (const x of 们) 数.set(x.ownerId!, (数.get(x.ownerId!) ?? 0) + 1);
    const [新主, 条数] = [...数.entries()].sort((a, b) => b[1] - a[1])[0];
    expect(条数).toBeGreaterThanOrEqual(2);
    const 开 = fetchMock.mock.calls.length;
    await 扫("2026-11-20 17:30"); // 新负责人 17:00 接手满 30 分钟 → 第 2 次提醒
    const 站内 = (await 超时行(新主)).filter((r) => r.body.includes("第 2 次超时提醒"));
    expect(站内).toHaveLength(条数);
    const 发 = 发出的().slice(0).filter((x) => x.标题 === `超时未跟进：${条数} 条`);
    expect(发.length).toBeGreaterThanOrEqual(1);
    expect(发.at(-1)!.正文).toContain("（第 2 次）");
    expect(fetchMock.mock.calls.length).toBeGreaterThan(开);
  });

  it("转满的条写「已自动转满 3 次，不会再自动转走」，不算自留；汇总转时不计入", () => {
    const r = 超时汇总文([条("甲", "2026-11-20 14:00", "满"), 条("乙", "2026-11-20 15:00", "满"), 条("丙", "2026-11-20 15:30", "自留")], "");
    expect(r.正文).toContain("其中 2 条已自动转满 3 次，不会再自动转走");
    expect(r.正文).toContain("其中 1 条是你自己留着跟的，不会自动转走");
    expect(r.正文).not.toContain("其中 3 条是你自己留着跟的");
    expect(汇总转时([{ 转: "满", 截止: 京("2026-11-20 16:00") }], 京("2026-11-20 15:00"))).toBe("");
  });
});

/** E-493：转出那一步的飞书也按人每轮合成 1 条（原负责人「收回 N 条」、接手人「分到 N 条」），站内仍逐条 */
describe("转出那一步飞书按人每轮合成 1 条（E-493）", () => {
  /** 只让乙能接：老板、丙都禁止自动分配 */
  beforeEach(async () => {
    await setSetting(自动分配不参与key, { [老板.id]: "禁止", [丙.id]: "禁止" });
    invalidateSettingsCache();
  });
  /** 「分配后估算推送」（快轮到）不动，另算：这里只看分配、收回那几条 */
  const 不含快轮到 = <T extends { 标题: string }>(l: T[]) => l.filter((x) => !x.标题.includes("快轮到"));
  const 转 = async () => {
    await 扫("2026-11-20 16:00"); // 提醒（E-489 汇总）
    await 扫("2026-11-20 16:30"); // 再提醒
    fetchMock.mockClear();
    return 扫("2026-11-20 17:00"); // 收回
  };
  const 收回行 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 超时通知种类, dedupeKey: { startsWith: "reply-overdue-out:" } } });
  const 分配行 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "自动分配" } });

  it("同轮转出 3 条：原负责人 1 条「收回 3 条」、接手人 1 条「分到 3 条」；站内各 3 条逐条；原来的逐条 6 条飞书不再发", async () => {
    await 建(甲, "2026-11-20 15:00", "项目A");
    await 建(甲, "2026-11-20 14:30", "项目B");
    await 建(甲, "2026-11-20 14:00", "项目C");
    expect(await 转()).toMatchObject({ 转出: 3 });
    const 发 = 不含快轮到(发出的());
    expect(发).toHaveLength(2);
    const 甲发 = 发.find((x) => x.收 === "ou_jia")!;
    const 乙发 = 发.find((x) => x.收 === "ou_yi")!;
    expect(甲发.标题).toBe(`${收回话}：这一轮收回 3 条`);
    expect(甲发.正文).toMatch(/1\. 项目C[\s\S]*2\. 项目B[\s\S]*3\. 项目A/);
    expect(甲发.链接们).toEqual([]); // 线索已不在他名下，首页看不到，不带链接
    expect(甲发.正文).not.toContain("点开首页");
    expect(乙发.标题).toBe("超时转来的线索：这一轮分到 3 条");
    expect(乙发.正文).toMatch(/1\. 项目C[\s\S]*3\. 项目A/);
    expect(乙发.链接们).toEqual(["https://crm.example.test/dashboard"]);
    // 站内逐条
    const 收 = await 收回行(甲.id);
    expect(收.map((r) => r.title).sort()).toEqual([`${收回话}：项目A`, `${收回话}：项目B`, `${收回话}：项目C`]);
    expect(收.every((r) => r.feishuStatus === "已推" && r.feishuError?.includes("合并进 1 条汇总"))).toBe(true);
    const 分 = await 分配行(乙.id);
    expect(分).toHaveLength(3);
    expect(分.every((r) => r.title === "自动分配给你一条新线索：项目A" || /^自动分配给你一条新线索：项目[ABC]$/.test(r.title))).toBe(true);
    expect(分.every((r) => r.feishuStatus === "已推" && r.feishuError?.includes("合并进 1 条汇总"))).toBe(true);
  });

  it("只转 1 条：各发单条原文（收回单条、分配单条带放弃链接），文案同改之前", async () => {
    await 建(甲, "2026-11-20 15:00", "项目A");
    expect(await 转()).toMatchObject({ 转出: 1 });
    const 发 = 不含快轮到(发出的());
    expect(发.map((x) => x.标题).sort()).toEqual([`${收回话}：项目A`, "自动分配给你一条新线索：项目A"].sort());
    expect(发.find((x) => x.收 === "ou_yi")!.链接们[0]).toContain("/projects/");
  });

  it("超过 5 条：只列最早的 5 个再写「等 6 条」", async () => {
    for (let i = 1; i <= 6; i++) await 建(甲, `2026-11-20 14:0${i}`, `项目${i}`);
    expect(await 转()).toMatchObject({ 转出: 6 });
    const 乙发 = 不含快轮到(发出的()).find((x) => x.收 === "ou_yi")!;
    expect(乙发.标题).toBe("超时转来的线索：这一轮分到 6 条");
    expect(乙发.正文).toContain("5. 项目5");
    expect(乙发.正文).not.toContain("6. 项目6");
    expect(乙发.正文).toContain("等 6 条");
  });

  it("两位原负责人各转几条给同一接手人：各自收回 1 条，接手人合成 1 条「分到 4 条」", async () => {
    await setSetting(自动分配不参与key, { [老板.id]: "禁止", [丙.id]: "禁止", [甲.id]: "禁止" }); // 甲、丙的都只能转给乙
    invalidateSettingsCache();
    await 建(甲, "2026-11-20 15:00", "甲1");
    await 建(甲, "2026-11-20 14:50", "甲2");
    await 建(丙, "2026-11-20 14:40", "丙1");
    await 建(丙, "2026-11-20 14:30", "丙2");
    expect(await 转()).toMatchObject({ 转出: 4 });
    const 发 = 不含快轮到(发出的());
    expect(发.find((x) => x.收 === "ou_jia")!.标题).toBe(`${收回话}：这一轮收回 2 条`);
    expect(发.filter((x) => x.收 === "ou_yi")).toHaveLength(1);
    expect(发.find((x) => x.收 === "ou_yi")!.标题).toBe("超时转来的线索：这一轮分到 4 条");
    expect(await 收回行(丙.id)).toHaveLength(2); // 丙没绑飞书：站内照旧
  });

  it("某一项中途抛错：另两条照转，每人仍只收 1 条汇总、不重复（finally 路径）", async () => {
    await 建(甲, "2026-11-20 15:00", "项目A");
    await 建(甲, "2026-11-20 14:30", "项目B");
    await 建(甲, "2026-11-20 14:00", "项目C");
    // 超时转出 第一次调用时抛（只抛一次）：这一项算没转成，其余照走
    await 扫("2026-11-20 16:00"); // 提醒
    await 扫("2026-11-20 16:30"); // 再提醒
    fetchMock.mockClear();
    抛一次.要抛 = true;
    const 明细 = await 扫("2026-11-20 17:00");
    expect(明细).toMatchObject({ 转出: 2, 没转成: 1 });
    const 发 = 不含快轮到(发出的());
    expect(发.filter((x) => x.收 === "ou_jia")).toHaveLength(1);
    expect(发.find((x) => x.收 === "ou_jia")!.标题).toBe(`${收回话}：这一轮收回 2 条`);
    expect(发.filter((x) => x.收 === "ou_yi")).toHaveLength(1);
    expect(发.find((x) => x.收 === "ou_yi")!.标题).toBe("超时转来的线索：这一轮分到 2 条");
    expect(await 收回行(甲.id)).toHaveLength(2);
    expect(await 分配行(乙.id)).toHaveLength(2);
  });

  const 快轮到行 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 快轮到kind } });

  it("快轮到：同轮转出 3 条，候选人只在整遍扫完后推 1 条（原来逐条各调一次、键随条数变）", async () => {
    await 建(甲, "2026-11-20 15:00", "项目A");
    await 建(甲, "2026-11-20 14:30", "项目B");
    await 建(甲, "2026-11-20 14:00", "项目C");
    expect(await 转()).toMatchObject({ 转出: 3 });
    await 等通知推完();
    const 行 = await 快轮到行(乙.id);
    // 3 条分完后 乙 前面排几个看数据，进不进 3 条以内都可能；要紧的是最多 1 条、键是整遍的累计 3（原来逐条调会有 :1、:2 的行）
    expect(行.length).toBeLessThanOrEqual(1);
    expect(发出的().filter((x) => x.标题.includes("快轮到") && x.收 === "ou_yi").length).toBeLessThanOrEqual(1);
    // 键仍是「月份 + 累计分配条数」，累计 3 条
    for (const r of 行) expect(r.dedupeKey).toMatch(/^assign-eta:\d{4}-\d{2}:3$/);
  });

  it("快轮到：只转 1 条（N=1）和不传汇总的入口，各自照旧推（累计条数为 1 / 2）", async () => {
    await 建(甲, "2026-11-20 15:00", "项目A");
    expect(await 转()).toMatchObject({ 转出: 1 });
    await 等通知推完();
    const 一 = await 快轮到行(乙.id);
    expect(一).toHaveLength(1);
    expect(一[0].dedupeKey).toMatch(/:1$/);
    // 清掉上面那条，再走不传汇总的入口：分配通知末尾照旧调一次，把同键的一条补回来
    await prisma.entNotice.deleteMany({ where: { userId: 乙.id, kind: 快轮到kind } });
    const b = await 建(甲, "2026-11-20 15:00", "项目B");
    await 分配通知(老板, [{ projectId: b, toUserId: 乙.id }], true);
    await 等通知推完();
    const 二 = await 快轮到行(乙.id);
    expect(二).toHaveLength(1);
    expect(二[0].dedupeKey).toBe(一[0].dedupeKey);
  });

  it("其他入口不变：直接调 分配通知（手动、自动分配走的）仍按接手人一条、立即推飞书", async () => {
    const a = await 建(甲, "2026-11-20 15:00", "项目A");
    const b = await 建(甲, "2026-11-20 15:00", "项目B");
    await 分配通知(老板, [{ projectId: a, toUserId: 乙.id }, { projectId: b, toUserId: 乙.id }], true);
    await 等通知推完();
    const 发 = 不含快轮到(发出的());
    expect(发).toHaveLength(1);
    expect(发[0].收).toBe("ou_yi");
    expect(发[0].标题).toBe("自动分配给你 2 条新线索");
    const 行 = await 分配行(乙.id);
    expect(行).toHaveLength(1);
    expect(行[0].feishuStatus).toBe("已推");
    expect(行[0].feishuError ?? "").not.toContain("合并");
  });
});

describe("转出汇总文（纯函数）", () => {
  const 条 = (name: string, since: string) => ({ name, since: 京(since) });
  it("收回 / 分到标题带条数；最早的在前；打码；名字过长截断；超 5 条写「等 N 条」", () => {
    const 项 = [条("13800138000 的需求", "2026-11-20 15:00"), 条("甲".repeat(40), "2026-11-20 14:00"), ...[1, 2, 3, 4, 5].map((i) => 条(`丙${i}`, `2026-11-20 14:1${i}`))];
    const 收 = 转出汇总文("收回", 项);
    expect(收.标题).toBe(`${收回话}：这一轮收回 7 条`);
    expect(转出汇总文("分到", 项).标题).toBe("超时转来的线索：这一轮分到 7 条");
    expect(收.正文).not.toContain("13800138000");
    expect(收.正文).toContain(`1. ${"甲".repeat(29)}…`);
    expect(收.正文).toContain("等 7 条");
    expect(收.正文.split("\n").filter((l) => /^\d\. /.test(l))).toHaveLength(汇总列几个);
  });
});

describe("汇总里的转走时刻：第一次提醒和再提醒的混在一轮（E-843 30/60/90）", () => {
  it("北京 21:45 发提醒：取会收回的最早截止，写法同单条；再提醒那条次日 08:00、第一次提醒那条次日 08:30", () => {
    const 现在 = new Date("2026-12-01T13:45:00Z"); // 北京 12-01（周二）21:45
    const 再提醒截止 = 首条转出到期({ overdueAt: new Date(现在.getTime() - 30 * 60_000), overdue2At: 现在 });
    const 第一次截止 = 首条转出到期({ overdueAt: 现在 });
    expect(再提醒截止).toEqual(京("2026-12-02 08:00"));
    expect(第一次截止).toEqual(京("2026-12-02 08:30"));
    const 条们 = [
      { 转: "转" as const, 截止: 第一次截止 },
      { 转: "转" as const, 截止: 再提醒截止 },
      { 转: "自留" as const, 截止: new Date(0) },
    ];
    const 话 = 汇总转时(条们, 现在);
    expect(话).toBe(`最早 ${截止钟点话(再提醒截止, 现在)}`);
    expect(话).toContain("08:00");
  });
  it("只有自留 / 再提醒：不写转走时刻", () => {
    const 现在 = new Date("2026-12-01T05:00:00Z");
    expect(汇总转时([{ 转: "自留", 截止: 现在 }, { 转: "再提醒", 截止: 现在 }], 现在)).toBe("");
  });
});
