/**
 * 新线索超时提醒和自动转的随机核对（T-1408）：随机动作走产品入口，每步后核对不变量。
 * 放大组数：FUZZ_GROUPS=300 FUZZ_STEPS=30；复现单组：FUZZ_SEED=<种子>。时钟是注入的固定时刻。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { 接收日历开着 } from "@/lib/enterprise/receive-tier";
import { 接收现在, 设接收时钟 } from "@/lib/enterprise/receive-clock";
import { 写能力开关 } from "@/lib/capability-store";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 超时转扫一遍, 已自动转次数, 超时通知种类, 超时转生效key, 不执行 } from "@/lib/enterprise/reply-overdue";
import { 分配线索 } from "@/app/(app)/leads/assign-actions";
import { 记项目沟通Action, 编辑项目, 放回项目公海, 领取项目 } from "@/app/(app)/projects/actions";
import { 改我的接收设置, deactivateUser } from "@/app/(app)/settings/actions";
import { 加请假, 设停表开关 } from "@/lib/enterprise/stop-clock-settings";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 补内贸线 } from "./helpers/seed-line";

/** 固定的起点（北京时间周三 10:00），和 ent-c2-journeys 用的是同一个瞬间 */
const 起点 = 1_700_013_600_000;
const 钉的 = 接收现在();
const 分 = 60_000;
const 组数 = Number(process.env.FUZZ_GROUPS) || 30;
const 步数 = Number(process.env.FUZZ_STEPS) || 12;

type 人 = { id: string; name: string };
let 老板: 人;
let 销售: 人[] = [];
let 管: 人;
async function 造人(name: string, bizRole: string, line?: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `u${name}`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name };
}
const 当 = <T,>(n: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...mocks.user, id: n.id, name: n.name, email: `u${n.name}`, role: n === 管 ? "ADMIN" : "SALES" };
  return fn();
};

async function 重置() {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.setSystemTime(起点);
  老板 = await 造人("老板", "director");
  销售 = [];
  for (const n of ["甲", "乙", "丙", "丁"]) 销售.push(await 造人(n, "sales", "内贸"));
  销售.push(await 造人("戊", "sales", "外贸"));
  管 = await 造人("管", "director");
  await prisma.user.update({ where: { id: 管.id }, data: { role: "ADMIN" } });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止", [管.id]: "禁止" });
  await setSetting(超时转生效key, new Date(起点 - 323 * 86400_000).toISOString());
  invalidateSettingsCache();
  await 补内贸线();
}

/** 可复现的随机数（mulberry32） */
function 随机(种子: number) {
  let a = 种子 >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 库里 @default(now()) 走的是真实时钟（晚于注入的时刻）：把这次新写的行对到注入的钟上，不改任何业务状态 */
async function 对钟() {
  const 现 = new Date(), 晚于 = { gt: 现 };
  await prisma.project.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
  await prisma.entLeadAssign.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
  await prisma.followUp.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
  await prisma.projectNodeLog.updateMany({ where: { at: 晚于 }, data: { at: 现 } });
  await prisma.customerOwnerLog.updateMany({ where: { at: 晚于 }, data: { at: 现 } });
  await prisma.entNotice.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
}

let 序 = 0;
type 线索 = { id: string; customerId: string };
/** 造一条还在老板手上的线索（只是造数），分配走产品入口 */
async function 分配新线索(给: 人): Promise<线索 | null> {
  序++;
  const c = await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: 老板.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: c.id, ownerId: 老板.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸" } });
  const r = await 当(老板, () => 分配线索({ projectId: p.id, toUserId: 给.id }));
  await 对钟();
  return r.ok ? { id: p.id, customerId: c.id } : null;
}

const 项目of = (id: string) => prisma.project.findUniqueOrThrow({ where: { id }, include: { customer: { include: { pool: true } } } });
type 态 = {
  线索们: 线索[];
  动作们: string[];
  停: Set<string>; // 「线索:人」记过有效沟通
  手转过: Map<string, Set<string>>; // 本人手动转出过（累计排除）
  超时过: Map<string, Set<string>>; // 这一轮超时过
  暂停: Set<string>;
  停用: Set<string>;
  成功: Map<string, number>;
};
const 有效话 = "今天和客户电话沟通了产品参数和报价方案，客户说下周内部评估后回复我们";
const 集 = (m: Map<string, Set<string>>, k: string) => m.get(k) ?? m.set(k, new Set()).get(k)!;

/** 最多自动转 3 次（满了持有人不再自动变）；持有人只能随自动转次数一起变 */
function 核转次数(次: number, 原次: number, 变了: boolean) {
  expect(次, "最多自动转 3 次").toBeLessThanOrEqual(3);
  if (原次 >= 3) expect(变了, "转满以后持有人不再自动变").toBe(false);
  expect(变了, "扫描换了人就要记一次自动转").toBe(次 === 原次 + 1);
}
async function 核接手人(新: string, 不该给: ReadonlySet<string>, 暂停: ReadonlySet<string> = new Set()) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: 新 } });
  const m = await prisma.entMember.findUnique({ where: { userId: 新 } });
  expect(u.active, "接手人在职").toBe(true);
  expect(m?.line, "接手人同一条业务线").toBe("内贸");
  expect(m?.bizRole, "接手人是销售").toBe("sales");
  expect(暂停.has(新), "接手人没暂停").toBe(false);
  expect(不该给.has(新), "接手人不是放弃过的人").toBe(false);
}
/** 记过有效沟通就停：不转、不再发超时提醒 */
function 核停了(记过: boolean, 转了: boolean, 新提醒: number) {
  if (!记过) return;
  expect(转了, "记过有效沟通就不转").toBe(false);
  expect(新提醒, "记过有效沟通就不再提醒").toBe(0);
}
/** 约定时间没到不转 */
function 核约定(约: Date | null, 现: Date, 转了: boolean) {
  if (约 && 约 > 现) expect(转了, "约定时间没到不转").toBe(false);
}
/** 客户跟着线索：不在公海就有负责人；原来客户在原负责人名下的，转后归接手人 */
function 核客户(c: { pool: unknown; salesOwnerId: string }, 转前客户主: string, 原: string, 新: string) {
  if (c.pool) return;
  expect(c.salesOwnerId, "不在公海的客户有负责人").toBeTruthy();
  if (原 !== 新 && 转前客户主 === 原) expect(c.salesOwnerId, "客户跟着线索").toBe(新);
}
type 通知行 = { userId: string; dedupeKey: string; user: { active: boolean } };
/** 一次自动转：原负责人、接手人各至多一条；这一遍发出的收件人都在职 */
function 核通知(新发: 通知行[], id: string, 原: string, 新: string) {
  expect(新发.filter((n) => n.userId === 原 && n.dedupeKey.startsWith(`reply-overdue-out:${id}:`)).length, "原负责人至多一条").toBeLessThanOrEqual(1);
  expect(新发.filter((n) => n.userId === 新 && n.dedupeKey.startsWith("assign:") && n.dedupeKey.includes(id)).length, "接手人至多一条").toBeLessThanOrEqual(1);
}
const 核在职 = (新发: 通知行[]) => expect(新发.filter((n) => !n.user.active).map((n) => n.dedupeKey.split(":")[0]).join(","), "收件人都在职").toBe("");
/** 同一时刻扫两遍：第二遍不多转、不多发 */
function 核两遍(前: string, 后: string) {
  expect(后, "第二遍不多转不多发").toBe(前);
}

/** 夜里、休息日不提醒也不转；在公海的不提醒也不转 */
function 核不该动(歇着: boolean, 在公海: boolean, 变了: boolean, 新提醒: number) {
  if (歇着) expect([变了, 新提醒], "夜里和休息日不提醒也不转").toEqual([false, 0]);
  if (在公海) expect([变了, 新提醒], "在公海的不提醒也不转").toEqual([false, 0]);
}
/** 每步之后：不在公海的线索，负责人是真有的人 */
function 核有主(在公海: boolean, 主: string, 人们: ReadonlySet<string>) {
  if (!在公海) expect(人们.has(主), "不在公海就有一位负责人").toBe(true);
}
async function 核都有主(s: 态) {
  const 人们 = new Set([老板, 管, ...销售].map((u) => u.id));
  for (const l of s.线索们) { const p = await 项目of(l.id); 核有主(!!p.pooledAt, p.ownerId, 人们); }
}

async function 全部通知() {
  const 在 = new Set((await prisma.user.findMany({ where: { active: true }, select: { id: true } })).map((u) => u.id));
  return (await prisma.entNotice.findMany({ select: { id: true, userId: true, dedupeKey: true } })).map((n) => ({ ...n, user: { active: 在.has(n.userId) } }));
}
async function 快照(s: 态) {
  const 们 = await Promise.all(s.线索们.map(async (l) => `${(await 项目of(l.id)).ownerId}/${await 已自动转次数(l.id)}`));
  return `${们.join(",")}|${(await 全部通知()).map((n) => n.id).sort().join(",")}`;
}
async function 扫一遍() {
  await 超时转扫一遍(new Date());
  await 等通知推完();
  await 对钟();
}
async function 扫(s: 态) {
  const 现 = new Date();
  const 前 = await Promise.all(s.线索们.map(async (l) => {
    const p = await 项目of(l.id);
    return { l, p, 主: p.ownerId, 客户主: p.customer.salesOwnerId, 次: await 已自动转次数(l.id) };
  }));
  const 旧通知 = new Set((await 全部通知()).map((n) => n.id));
  await 扫一遍();
  const 新发 = (await 全部通知()).filter((n) => !旧通知.has(n.id));
  // 收回通知（reply-overdue-out:）仍发给停用的原负责人（T-1452 没改）；超时提醒类一条都不该给停用的人
  核在职(新发.filter((n) => !(s.停用.has(n.userId) && n.dedupeKey.startsWith("reply-overdue-out:"))));
  for (const x of 前) {
    const p = await 项目of(x.l.id);
    const 后 = p.ownerId, 次 = await 已自动转次数(x.l.id), 变了 = 后 !== x.主;
    核转次数(次, x.次, 变了);
    // 约了回复时间落在夜里的，夜里照常（E-978 4A），不在这条里核
    const 约了 = !!(x.p.replyEndAt ?? x.p.replyStartAt);
    核不该动(!约了 && 不执行(现), !!x.p.pooledAt, 变了, 新发.filter((n) => n.dedupeKey.startsWith(`reply-overdue:${x.l.id}:`)).length);
    核停了(s.停.has(`${x.l.id}:${x.主}`), 变了, 新发.filter((n) => n.dedupeKey.startsWith(`reply-overdue:${x.l.id}:${x.主}:`)).length);
    核约定(x.p.replyEndAt ?? x.p.replyStartAt, 现, 变了);
    核客户(p.customer, x.客户主, x.主, 后);
    if (!变了) continue;
    const 试过 = 集(s.超时过, x.l.id), 手 = 集(s.手转过, x.l.id);
    试过.add(x.主);
    // 这一轮能接的人都超时过了才开新一轮
    if (试过.has(后) && 销售.slice(0, 4).every((u) => 试过.has(u.id) || 手.has(u.id) || s.暂停.has(u.id) || s.停用.has(u.id))) {
      试过.clear();
      试过.add(x.主);
    }
    await 核接手人(后, new Set([...试过, ...手]), s.暂停);
    核通知(新发, x.l.id, x.主, 后);
    s.成功.set("自动转", (s.成功.get("自动转") ?? 0) + 1);
  }
}

const 新态 = (): 态 => ({ 线索们: [], 动作们: [], 停: new Set(), 手转过: new Map(), 超时过: new Map(), 暂停: new Set(), 停用: new Set(), 成功: new Map() });
function 记(s: 态, 类: string, 话: string, ok: boolean) {
  s.动作们.push(`${话}${ok ? "" : "(拒)"}`);
  if (ok) s.成功.set(类, (s.成功.get(类) ?? 0) + 1);
}

const 沟通 = (content: string) => ({ type: "PHONE", initiator: "我方发起", content, occurredAt: 墙钟(Date.now()), 阶段: "线索", 明确回复: true, 下一步: "跟进报价", 下一步时间: 墙钟(Date.now() + 1440 * 分) }) as never;

async function 走一组(种子: number, s: 态) {
  const r = 随机(种子);
  const 挑 = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  await 重置();
  const 加 = async () => { const g = 挑(销售.slice(0, 4)); const l = await 分配新线索(g); 记(s, "分配", `分配给${g.name}`, !!l); if (l) s.线索们.push(l); };
  const 拨 = (m: number) => vi.setSystemTime(Date.now() + m * 分);
  await 加();
  expect(s.线索们.length, "起手那条要分得出去").toBe(1);
  try {
    for (let i = 0; i < 步数; i++) {
      const x = r();
      const l = 挑(s.线索们), p = await 项目of(l.id);
      const 主 = 销售.find((u) => u.id === p.ownerId);
      if (x < 0.08) await 加();
      else if (x < 0.15) {
        if (!主) continue;
        const g = await 当(主, () => 记项目沟通Action(l.id, 沟通(有效话)));
        await 对钟();
        记(s, "有效沟通", `${主.name}记有效沟通`, g.ok);
        if (g.ok) s.停.add(`${l.id}:${主.id}`);
      } else if (x < 0.22) {
        if (!主) continue;
        const g = await 当(主, () => 记项目沟通Action(l.id, { ...(沟通("打了两次电话都没人接") as object), 明确回复: false, 没联系上: true, 再联系时间: 墙钟(Date.now() + 1440 * 分) } as never));
        await 对钟();
        记(s, "无效沟通", `${主.name}记无效沟通`, g.ok);
      } else if (x < 0.3) {
        const 时 = 墙钟(Date.now() + (30 + Math.floor(r() * 300)) * 分);
        const g = await 当(老板, () => 编辑项目(l.id, { 指定回复结束: 时 }));
        await 对钟();
        记(s, "约时间", `约回复时间 ${l.id.slice(-4)}`, g.ok);
      } else if (x < 0.38) {
        const 给 = 挑(销售.slice(0, 4).filter((u) => u.id !== p.ownerId));
        const 谁 = 主 && r() < 0.5 ? 主 : 老板;
        const g = await 当(谁, () => 编辑项目(l.id, { ownerId: 给.id }));
        await 对钟();
        记(s, "手动转让", `${谁.name}手动转给${给.name}`, g.ok);
        if (g.ok) {
          s.超时过.delete(l.id);
          if (主 && 谁 === 主) 集(s.手转过, l.id).add(主.id);
        }
      } else if (x < 0.44) {
        const u = 挑(销售.slice(0, 4));
        if (s.停用.has(u.id)) continue;
        const 开 = s.暂停.has(u.id);
        const g = await 当(u, () => 改我的接收设置({ 接收: 开 }));
        await 对钟();
        记(s, "暂停", `${u.name}${开 ? "恢复" : "暂停"}接收`, g.ok);
        if (g.ok) { if (开) s.暂停.delete(u.id); else s.暂停.add(u.id); }
      } else if (x < 0.47) {
        if (s.停用.size) continue;
        const u = 挑(销售.slice(0, 4));
        const g = await 当(管, () => deactivateUser(u.id, ""));
        await 对钟();
        记(s, "停用", `停用${u.name}`, g.ok);
        if (g.ok) s.停用.add(u.id);
      } else if (x < 0.52) {
        if (!主 || s.停用.has(主.id)) continue;
        const g = await 当(主, () => 放回项目公海(l.id, "其他：暂时跟不动"));
        await 对钟();
        记(s, "放回公海", `${主.name}放回公海`, g.ok && !("待审批" in g));
      } else if (x < 0.58) {
        const 海: 线索[] = [];
        for (const k of s.线索们) if ((await 项目of(k.id)).pooledAt) 海.push(k);
        const 谁 = 挑(销售.slice(0, 4).filter((u) => !s.停用.has(u.id)));
        if (!海.length) continue;
        const k = 挑(海);
        const g = await 当(谁, () => 领取项目(k.id));
        await 对钟();
        记(s, "领取", `${谁.name}从公海领取`, g.ok);
        if (g.ok) s.超时过.delete(k.id);
      } else if (x < 0.61) {
        if (!主) continue;
        const g = await 当(老板, () => 记项目沟通Action(l.id, 沟通(有效话)));
        await 对钟();
        记(s, "旁人记", `老板在${主.name}的线索上记有效沟通`, g.ok);
      } else if (x < 0.64) {
        const m = 300 + Math.floor(r() * 600);
        拨(m);
        记(s, "跨夜", `过${m}分扫`, true);
        await 扫(s);
      } else {
        const m = 10 + Math.floor(r() * 31);
        拨(m);
        s.动作们.push(`过${m}分扫`);
        await 扫(s);
        if (r() < 0.3) {
          const 前 = await 快照(s);
          await 扫一遍();
          核两遍(前, await 快照(s));
          记(s, "连扫", "同一时刻再扫", true);
        }
      }
      await 核都有主(s);
    }
  } catch (e) {
    throw new Error(`种子 ${种子}；动作：${s.动作们.join(" → ")}\n${e instanceof Error ? e.message : String(e)}`);
  }
}
const 墙钟 = (t: number) => new Date(t + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { 设接收时钟(() => 钉的); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

const 类们 = ["分配", "有效沟通", "无效沟通", "约时间", "手动转让", "暂停", "停用", "放回公海", "领取", "旁人记", "跨夜", "连扫", "自动转"];

describe("超时自动转：随机核对", () => {
  it(`${组数} 组、每组 ${步数} 步，每步后不变量成立`, async () => {
    const 只跑 = process.env.FUZZ_SEED;
    const 总 = new Map<string, number>();
    for (let n = 1; n <= (只跑 ? 1 : 组数); n++) {
      const s = 新态();
      await 走一组(只跑 ? Number(只跑) : n, s);
      for (const [k, v] of s.成功) 总.set(k, (总.get(k) ?? 0) + v);
    }
    if (!只跑 && 组数 >= 30) expect(类们.filter((k) => !总.get(k)), "每种动作都至少成过一次").toEqual([]);
  }, 组数 * 4000);

  it("只拨时钟的长序列：转满 3 次后不再换人", async () => {
    await 重置();
    const s = 新态();
    const l = await 分配新线索(销售[0]);
    s.线索们.push(l!);
    let 满后 = 0;
    for (let i = 0; i < 600 && 满后 < 20; i++) {
      vi.setSystemTime(Date.now() + 30 * 分);
      await 扫(s);
      if ((await 已自动转次数(l!.id)) === 3) 满后++;
    }
    expect(await 已自动转次数(l!.id), "走到了转满 3 次").toBe(3);
    expect(满后, "转满以后又扫过多遍").toBe(20);
  }, 120_000);

  it("停用的负责人收不到超时提醒，改发别人", async () => {
    await 重置();
    const l = await 分配新线索(销售[0]);
    expect((await 当(管, () => deactivateUser(销售[0].id, ""))).ok).toBe(true);
    await 对钟();
    const 旧 = new Set((await 全部通知()).map((n) => n.id));
    vi.setSystemTime(Date.now() + 61 * 分);
    await 扫一遍();
    expect(l).toBeTruthy();
    const 发给停用的 = (await 全部通知()).filter((n) => !旧.has(n.id) && !n.user.active).map((n) => n.dedupeKey.split(":")[0]);
    expect(发给停用的).toEqual([]);
    const 新 = (await 全部通知()).filter((n) => !旧.has(n.id) && n.dedupeKey.startsWith("reply-overdue:"));
    expect(新.length).toBeGreaterThan(0);
  });

  const 提醒给 = async (id: string, 人: 人) => (await 全部通知()).filter((n) => n.userId === 人.id && n.dedupeKey.startsWith(`reply-overdue:${id}:`)).length;
  const 过 = async (m: number) => { vi.setSystemTime(Date.now() + m * 分); await 扫一遍(); };

  it("从公海领走：按领取那一刻重新计时，原负责人不再收提醒", async () => {
    await 重置();
    const [甲, 乙] = 销售, l = (await 分配新线索(甲))!;
    await 过(20);
    expect((await 当(甲, () => 放回项目公海(l.id, "其他：暂时跟不动"))).ok).toBe(true);
    await 对钟();
    await 过(40);
    expect((await 当(乙, () => 领取项目(l.id))).ok).toBe(true);
    await 对钟();
    await 过(25);
    expect([await 提醒给(l.id, 甲), await 提醒给(l.id, 乙)], "领取 25 分钟：都没提醒").toEqual([0, 0]);
    await 过(6);
    expect([await 提醒给(l.id, 甲), await 提醒给(l.id, 乙)], "领取 31 分钟：只提醒领的人").toEqual([0, 1]);
  });

  it("别人记的有效沟通不算：照常提醒、照常转", async () => {
    await 重置();
    const [甲] = 销售, l = (await 分配新线索(甲))!;
    expect((await 当(老板, () => 记项目沟通Action(l.id, 沟通(有效话)))).ok).toBe(true);
    await 对钟();
    await 过(31);
    expect(await 提醒给(l.id, 甲)).toBe(1);
    await 过(31);
    await 过(31);
    expect((await 项目of(l.id)).ownerId).not.toBe(甲.id);
  });

  it("接收日历开着：请假的人不接手", async () => {
    await 重置();
    await 设停表开关(true, new Date());
    // 接收日历关着时请假不挡分配（标准版），前提要开着
    await 写能力开关("receive-calendar", true);
    invalidateSettingsCache();
    expect(接收日历开着()).toBe(true);
    设接收时钟(null); // 全局钉在别的工作日（setup-receive-clock），这里要跟用例拨的钟走，请假那天才对得上
    const [甲, 乙, 丙, 丁] = 销售, 日 = 北京日(new Date());
    for (const u of [乙, 丙]) expect(await 加请假(u.id, 日, 日, new Date())).toBeNull();
    const l = (await 分配新线索(甲))!;
    for (let i = 0; i < 4; i++) await 过(31);
    expect((await 项目of(l.id)).ownerId).toBe(丁.id);
  });

  it("核对函数喂坏输入会红", async () => {
    expect(() => 核转次数(4, 3, true)).toThrow("最多自动转 3 次");
    expect(() => 核转次数(3, 3, true)).toThrow("转满以后");
    expect(() => 核转次数(0, 0, true)).toThrow("记一次自动转");
    expect(() => 核停了(true, true, 0)).toThrow("就不转");
    expect(() => 核停了(true, false, 1)).toThrow("不再提醒");
    expect(() => 核约定(new Date(起点 + 分), new Date(起点), true)).toThrow("约定时间没到");
    expect(() => 核客户({ pool: null, salesOwnerId: "原" }, "原", "原", "新")).toThrow("客户跟着线索");
    const 发 = (userId: string, dedupeKey: string, active = true) => ({ userId, dedupeKey, user: { active } });
    expect(() => 核通知([发("原", "reply-overdue-out:p:a"), 发("原", "reply-overdue-out:p:b")], "p", "原", "新")).toThrow("原负责人至多一条");
    expect(() => 核通知([发("新", "assign:auto:p:1"), 发("新", "assign:auto:p:2")], "p", "原", "新")).toThrow("接手人至多一条");
    expect(() => 核在职([发("原", "k", false)])).toThrow("收件人都在职");
    expect(() => 核不该动(true, false, true, 0)).toThrow("夜里和休息日");
    expect(() => 核不该动(false, true, false, 1)).toThrow("在公海的");
    expect(() => 核有主(false, "没这人", new Set(["甲"]))).toThrow("有一位负责人");
    expect(() => 核两遍("a/0|", "b/1|")).toThrow("第二遍");
    await 重置();
    await expect(核接手人(销售[4].id, new Set())).rejects.toThrow("同一条业务线");
    await expect(核接手人(销售[0].id, new Set([销售[0].id]))).rejects.toThrow("放弃过的人");
    await expect(核接手人(销售[0].id, new Set(), new Set([销售[0].id]))).rejects.toThrow("没暂停");
    await prisma.user.update({ where: { id: 销售[1].id }, data: { active: false } });
    await expect(核接手人(销售[1].id, new Set())).rejects.toThrow("接手人在职");
  });
});
