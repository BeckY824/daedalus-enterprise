import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-skill-score-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
const 视图 = vi.hoisted(() => ({ 中: false }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => 视图.中 }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { 现在, 上月钟, 下月钟, 下月初 } from "./helpers/score-clock";
import { defaultClient as raw } from "@/lib/prisma";
import { 能力键前缀, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读能力矩阵, 设公司权重 as 设公司原, 设个人权重 as 设个人原, 设参与方 as 设参与方原, 读参与基准, 能力矩阵入口of, 设打分开关, 读权重存档, 读打分设置 } from "@/packs/coach/lib/skill-score-db";
import { 读操作日志 } from "@/lib/enterprise/log-read";
import { 提交分数 } from "@/packs/coach/lib/skill-score-entry";
import { 能给他打 } from "@/packs/coach/lib/skill-score-who";
import { 生效存档, 解读权重存档 } from "@/packs/coach/lib/skill-score-rules";
import { 开关键, 校验分数, 合成综合, 挪月, 月份标签, 分数范围 } from "@/packs/coach/lib/skill-score-rules";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";


/**
 * 能力打分按 Even E-1269 / E-1273 回改（12-13）：只有直属上级能打；只有角色含「销售」的人被打；本人看上级分要先交自评；权重 / 占比从次月起。
 * 用拷出来的一份库；时钟全部注入（固定时刻，月份期望值跟着输入算），不依赖今天。
 */
const 人 = {
  老板: "k_boss", 线总: "k_line", 大组长: "k_big", 组长: "k_mgr", 虚管: "k_dot", 甲: "k_a", 乙: "k_b", 丙: "k_c", 兼销: "k_both", 只管: "k_only", 管理员: "k_adm",
} as const;
type 谁 = keyof typeof 人;
const 当 = (r: 谁) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: r === "管理员" ? "ADMIN" : "SALES" }; return 登录.user; };
// 时钟统一从 helpers/score-clock 来（可用 SCORE_TEST_NOW 换月份扫一遍）；上月钟 = 现在的上个月最后一天，用它改设置，起始月正好 = 现在这个月
const 本月 = 月份标签(现在);
const 次月 = 月份标签(下月钟);
const 存 = async (key: string, v: unknown) => { await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); invalidateSettingsCache(); };
const 全5 = (n: number) => ({ cognition: n, expertise: n, relationship: n, negotiation: n, execution: n });

async function 建() {
  for (const t of ["EntSkillScore", "AuditLog", "Setting", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 名 === "管理员" ? "ADMIN" : "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 人.老板, bizRole: "director" },
      { userId: 人.线总, bizRole: "director", line: "外贸" },
      { userId: 人.大组长, bizRole: "sales_mgr" },
      { userId: 人.组长, bizRole: "sales_mgr", managerId: 人.大组长 },
      { userId: 人.虚管, bizRole: "sales_mgr" },
      { userId: 人.甲, bizRole: "sales", line: "外贸", managerId: 人.组长, dottedManagerId: 人.虚管 },
      { userId: 人.兼销, bizRole: "sales_mgr,sales", managerId: 人.组长 },
      { userId: 人.只管, bizRole: "sales_mgr", managerId: 人.大组长 },
      { userId: 人.乙, bizRole: "sales", line: "内贸" }, // 没有直属上级
      { userId: 人.丙, bizRole: "sales", managerId: 人.老板 }, // 总管理本人就是直属上级
      { userId: 人.管理员, bizRole: "admin" },
    ],
  });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}
const 开 = async () => { await 存(能力键前缀 + 开关键, true); 清能力缓存(); };
/** 设参与方：页面基准默认取库里当前的（等于刚打开页面）；钟在第三位，同本文件原来的写法 */
const 设参与方 = async (me: Parameters<typeof 设参与方原>[0], p: unknown, 钟: Date) => 设参与方原(me, p, await 读参与基准(), 钟);
const 版本 = async () => (await 读权重存档()).版本;
const 设公司 = async (钟: Date, w: unknown) => 设公司原(当("老板"), w, await 版本(), 钟);
const 设个人 = async (钟: Date, id: string, w: unknown) => 设个人原(当("老板"), id, w, await 版本(), 钟);
/** 开关即时生效；占比从次月起 —— 测试里用「上个月」的时钟设，起始月正好是现在这个月 */
const 设参与 = async (p: { 上级评: boolean; 自评: boolean; 上级比例: number }) => { const r = await 设参与方(当("老板"), p, 上月钟); expect(r.ok).toBe(true); };
const 打 = (谁人: 谁, 被评人: 谁, 方: "上级" | "自评", 分: unknown = 全5(4), 钟 = 现在, 页面月 = 月份标签(钟)) => 提交分数(当(谁人), { 被评人: 人[被评人], 方, 分, 页面版本: 0, 页面月 }, 钟);
const 看 = async (谁人: 谁, 被评人: 谁, 钟 = 现在, 月?: string) => (await 读能力矩阵(当(谁人), 钟, 月))!.行们.find((x) => x.id === 人[被评人]);

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; }, 60_000);
beforeEach(async () => { 清能力缓存(); 视图.中 = false; await 建(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("1 谁能打：只有实线直属上级", () => {
  beforeEach(async () => { await 开(); });
  it("直属（销售管理、总管理本人）能打；条线总管理、系统管理员代打、隔级、虚线、自己、只读角色都拒，话是「只有直属上级能打分」", async () => {
    expect((await 打("组长", "甲", "上级")).ok).toBe(true);
    expect((await 打("老板", "丙", "上级")).ok).toBe(true); // 总管理本人就是直属上级：照常
    const 全 = await 读能力矩阵(当("老板"), 现在);
    expect(全!.行们.find((r) => r.id === 人.丙)!.能.上级).toBe(true);
    expect(全!.行们.find((r) => r.id === 人.甲)!.能.上级).toBe(false);
    for (const [谁人, 被] of [["线总", "甲"], ["老板", "乙"], ["老板", "甲"], ["大组长", "甲"], ["虚管", "甲"], ["管理员", "甲"]] as [谁, 谁][]) {
      const r = await 打(谁人, 被, "上级");
      expect(r.ok, `${谁人}→${被}`).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/只有直属上级能打分|只读角色|没有权限/);
    }
    expect(await 打("老板", "甲", "上级")).toEqual({ ok: false, error: "只有直属上级能打分" });
    expect(await 打("甲", "甲", "上级")).toMatchObject({ ok: false });
    expect(await raw.entSkillScore.count()).toBe(2);
  });
  it("没有能打的直属上级（没设上级）：矩阵那一格标「无人能打」，有直属上级的不标；上级评关着不标", async () => {
    expect((await 看("老板", "乙"))!.无人能打).toBe(true);
    expect((await 看("老板", "甲"))!.无人能打).toBe(false);
    await 设参与({ 上级评: false, 自评: true, 上级比例: 50 });
    expect((await 看("老板", "乙"))!.无人能打).toBe(false);
  });
});

describe("5 谁被打：角色里含「销售」", () => {
  beforeEach(async () => { await 开(); });
  it("只任销售管理的不被打、不自评、矩阵不列；兼销售的要被打；他们照样给直属的销售打", async () => {
    expect(await 打("大组长", "只管", "上级")).toMatchObject({ ok: false });
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 });
    expect(await 打("只管", "只管", "自评")).toMatchObject({ ok: false });
    expect(await 打("兼销", "兼销", "自评")).toMatchObject({ ok: true });
    expect((await 打("大组长", "兼销", "上级")).ok).toBe(false); // 兼销的直属是组长
    expect((await 打("组长", "兼销", "上级")).ok).toBe(true);
    expect((await 打("组长", "甲", "上级")).ok).toBe(true); // 销售管理照样给直属销售打
    const 数据 = (await 读能力矩阵(当("大组长"), 现在))!;
    expect(数据.行们.map((r) => r.id)).not.toContain(人.只管);
    expect(数据.行们.map((r) => r.id)).not.toContain(人.组长);
    expect(数据.行们.map((r) => r.id)).toContain(人.兼销);
    expect(((await 读能力矩阵(当("只管"), 现在))!).行们.map((r) => r.id)).not.toContain(人.只管); // 自评开着也不列自己
    expect((await 读能力矩阵(当("兼销"), 现在))!.行们.map((r) => r.id)).toContain(人.兼销);
  });
  it("单独设权重的候选只有被打分的人；给只任销售管理的设会拒", async () => {
    await 设参与({ 上级评: true, 自评: false, 上级比例: 50 });
    const 概 = await 读打分设置(当("老板"), 现在);
    const ids = 概!.候选.map((c) => c.id);
    expect(ids).toContain(人.甲);
    expect(ids).toContain(人.兼销);
    expect(ids).not.toContain(人.只管);
    expect(ids).not.toContain(人.组长);
    expect(await 设个人(上月钟, 人.只管, { cognition: 40, expertise: 15, relationship: 15, negotiation: 15, execution: 15 })).toMatchObject({ ok: false });
  });
  it("角色后来去掉「销售」：已打的分留着、旧月照看、不能再打", async () => {
    expect((await 打("组长", "甲", "上级", 全5(5))).ok).toBe(true);
    await raw.entMember.update({ where: { userId: 人.甲 }, data: { bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    expect((await 打("组长", "甲", "上级")).ok).toBe(false);
    const 旧行 = await 看("组长", "甲", 现在);
    expect(旧行?.合计).toBe(100); // 本月已打的分照看
    expect(旧行?.能.上级).toBe(false);
    expect(await raw.entSkillScore.count()).toBe(1);
  });
});

describe("2 本人看上级的分", () => {
  beforeEach(async () => { await 开(); });
  const 盖 = (r: Awaited<ReturnType<typeof 看>>) => JSON.stringify({ ...r, 能: undefined });
  it("没开自评：上级一打就看得到上级分和综合分", async () => {
    expect((await 看("甲", "甲"))!.上级).toBeNull();
    expect((await 打("组长", "甲", "上级", 全5(4))).ok).toBe(true);
    const r = (await 看("甲", "甲"))!;
    expect(r.上级?.分).toEqual(全5(4));
    expect(r.合计).toBe(80);
    expect(r.上级分待自评).toBe(false);
  });
  it("开着自评、没交自评：上级的分、综合分、锁定权重、本月按都不泄露（打前打后逐字段一样）；交了自评才看得到，并锁定自评", async () => {
    await 设参与({ 上级评: true, 自评: true, 上级比例: 70 });
    const 前 = await 看("甲", "甲");
    expect(前!.上级分待自评).toBe(true);
    await 打("组长", "甲", "上级", 全5(5));
    const 后 = await 看("甲", "甲");
    expect(盖(后)).toBe(盖(前)); // 一个字段都不变：看不出上级打没打
    expect(后).toMatchObject({ 上级: null, 合计: null, 仅: null });
    expect(后!.本月按).toBe("上级评 70% + 自评 30%");
    expect((await 打("甲", "甲", "自评", 全5(3))).ok).toBe(true);
    const 见 = (await 看("甲", "甲"))!;
    expect(见.上级?.分).toEqual(全5(5));
    expect(见.合计).toBe(88);
    expect(见.自评已锁).toBe(true);
    expect(见.能.自评).toBe(false);
    const 再 = await 打("甲", "甲", "自评", 全5(1));
    expect(再).toEqual({ ok: false, error: "上级已经打了分，你的自评已锁定，不能再改" });
    expect((await 看("甲", "甲"))!.自评?.分).toEqual(全5(3)); // 库里没被改
  });
  it("先交自评、上级后打：上级打完那一刻起自评锁定；上级打之前自评可以改", async () => {
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 });
    expect((await 打("甲", "甲", "自评", 全5(2))).ok).toBe(true);
    expect((await 打("甲", "甲", "自评", 全5(3))).ok).toBe(true); // 上级还没打：能改
    expect((await 打("组长", "甲", "上级", 全5(5))).ok).toBe(true);
    expect((await 打("甲", "甲", "自评", 全5(1))).ok).toBe(false);
    expect((await 看("甲", "甲"))!.上级?.分).toEqual(全5(5));
  });
  it("参与方中途改：自评 开→关 马上看得到；关→开且没交自评又要先交；关→开已交自评的看得到；只开自评时没有「待自评」提示", async () => {
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 });
    await 打("组长", "甲", "上级", 全5(5));
    expect((await 看("甲", "甲"))!.上级).toBeNull();
    await 设参与({ 上级评: true, 自评: false, 上级比例: 50 }); // 开→关，即时
    expect((await 看("甲", "甲"))!.上级?.分).toEqual(全5(5));
    expect((await 看("甲", "甲"))!.上级分待自评).toBe(false);
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 }); // 关→开，没交自评
    expect((await 看("甲", "甲"))!).toMatchObject({ 上级: null, 上级分待自评: true });
    expect((await 打("甲", "甲", "自评", 全5(4))).ok).toBe(true); // 首次交不拦
    expect((await 看("甲", "甲"))!.上级?.分).toEqual(全5(5));
    await 设参与({ 上级评: false, 自评: true, 上级比例: 50 }); // 只开自评：没有上级评可等
    expect((await 看("甲", "甲"))!.上级分待自评).toBe(false);
  });
  it("过了月一律看得到（当时没交自评也看得到）；过了月不能补、不能改", async () => {
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 });
    await 打("组长", "甲", "上级", 全5(5));
    expect((await 看("甲", "甲"))!.上级).toBeNull();
    const 隔月 = await 看("甲", "甲", 下月钟, 本月);
    expect(隔月!.上级?.分).toEqual(全5(5));
    expect(隔月!.上级分待自评).toBe(false);
    expect(隔月!.能).toEqual({ 上级: false, 自评: false });
    // 守卫：页面开在上个月、点交时已是下个月 = 拒；直接交上个月的月份也拒（现在的月 ≠ 页面月）
    expect(await 打("组长", "甲", "上级", 全5(1), 下月钟, 本月)).toEqual({ ok: false, error: "月份已经变了（现在是新的一个月），请刷新页面后再打分" });
    expect((await 打("甲", "甲", "自评", 全5(1), 下月钟, 本月)).ok).toBe(false);
    const n = await raw.entSkillScore.count();
    expect(n).toBe(1);
    expect((await raw.entSkillScore.findFirst())!.cognition).toBe(5);
  });
  it("操作日志：上级给我打的分（含分数）不进我看到的日志；打分人自己看得到", async () => {
    await 打("组长", "甲", "上级", 全5(5));
    const 条 = (await 读操作日志({ 全部: true }, 人.甲)).filter((r) => r.entity === "EntSkillScore");
    expect(条).toHaveLength(0);
    expect((await 读操作日志({ 全部: true }, 人.组长)).filter((r) => r.entity === "EntSkillScore")).toHaveLength(1);
  });
});

describe("3 权重从次月生效", () => {
  const 新套 = { cognition: 40, expertise: 15, relationship: 15, negotiation: 15, execution: 15 };
  const 再套 = { cognition: 10, expertise: 10, relationship: 10, negotiation: 10, execution: 60 };
  beforeEach(async () => { await 开(); });
  it("改公司默认：当月所有人（打过的、没打的）仍用改前那套；次月起用新的；同一个月改几次以最后一次为准；改回原来的 = 没有待生效", async () => {
    await 打("组长", "甲", "上级", 全5(5));
    expect((await 设公司(现在, 新套)).ok).toBe(true);
    expect((await 设公司(现在, 再套)).ok).toBe(true);
    const 概 = (await 读打分设置(当("老板"), 现在))!;
    expect(概.存档.公司.cognition).toBe(20);
    expect(概.待权重).toMatchObject({ 起: 次月, 公司: 再套 });
    for (const 被 of ["甲", "兼销", "乙"] as 谁[]) expect((await 看("老板", 被))!.套.权重.cognition).toBe(20);
    expect((await 看("老板", "兼销", 下月钟))!.套.权重).toEqual(再套);
    expect((await 看("老板", "甲", 下月钟, 本月))!.套.权重.cognition).toBe(20); // 打过的旧月仍是当时锁定的
    expect((await 设公司(现在, 全5(20))).ok).toBe(true);
    expect((await 读打分设置(当("老板"), 现在))!.待权重).toBeNull();
  });
  it("按人单独一套、撤掉单独一套都从次月起；撤掉时当月仍用单独那套", async () => {
    expect((await 设个人(现在, 人.乙, 新套)).ok).toBe(true);
    expect((await 看("老板", "乙"))!.套).toMatchObject({ 来源: "公司默认" });
    expect((await 看("老板", "乙", 下月钟))!.套).toMatchObject({ 来源: "单独一套", 权重: 新套 });
    // 次月钟下把它固化，再撤掉：撤掉也从再下个月起
    expect((await 设个人(下月钟, 人.乙, null)).ok).toBe(true);
    expect((await 看("老板", "乙", 下月钟))!.套).toMatchObject({ 来源: "单独一套" });
    expect((await 读打分设置(当("老板"), 下月钟))!.待权重?.按人[人.乙]).toBeUndefined();
  });
  it("上级占比从次月起，两个开关即时生效；已打的按原快照", async () => {
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 });
    await 打("组长", "甲", "上级", 全5(5));
    expect((await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 80 }, 现在)).ok).toBe(true);
    const 概 = (await 读打分设置(当("老板"), 现在))!;
    expect(概.比例.上级).toBe(50);
    expect(概.待比例).toEqual({ 起: 次月, 上级比例: 80 });
    expect((await 看("老板", "兼销"))!.本月按).toBe("上级评 50% + 自评 50%");
    expect((await 看("老板", "兼销", 下月钟))!.本月按).toBe("上级评 80% + 自评 20%");
    await 设参与方(当("老板"), { 上级评: false, 自评: true, 上级比例: 80 }, 现在); // 开关即时
    expect((await 打("组长", "兼销", "上级")).ok).toBe(false);
  });
  it("从没打开过功能之前设的：打开当月就用；打开过一次以后再改就是次月起", async () => {
    await raw.setting.deleteMany({ where: { key: 能力键前缀 + 开关键 } });
    清能力缓存();
    expect((await 设公司(现在, 新套)).ok).toBe(true); // 还没打开过：直接生效
    expect((await 读打分设置(当("老板"), 现在))!).toMatchObject({ 待权重: null, 开过: false });
    expect((await 设打分开关(当("老板"), true, 现在)).ok).toBe(true);
    expect((await 读打分设置(当("老板"), 现在))!.存档.公司).toEqual(新套); // 打开当月就用新的
    expect((await 看("老板", "甲"))!.套.权重).toEqual(新套);
    expect((await 设公司(现在, 再套)).ok).toBe(true); // 打开过了：次月起
    expect((await 读打分设置(当("老板"), 现在))!).toMatchObject({ 开过: true, 待权重: { 起: 次月 } });
    expect((await 设打分开关(当("老板"), false, 现在)).ok).toBe(true);
    expect((await 设公司(现在, 新套)).ok).toBe(false); // 打开过再关着：不能改（和以前一样）
  });
  it("旧格式存档（没有待生效）照读；坏的待生效丢掉、公司默认不受影响", () => {
    const 旧 = 解读权重存档({ 版本: 3, 公司: 新套, 按人: {} });
    expect(旧.存档).toEqual({ 版本: 3, 公司: 新套, 按人: {} });
    expect(生效存档({ ...旧.存档, 待: { 起: "2096-11", 公司: 再套, 按人: {} } }, "2096-10").公司).toEqual(新套);
    expect(生效存档({ ...旧.存档, 待: { 起: "2096-11", 公司: 再套, 按人: {} } }, "2096-11").公司).toEqual(再套);
    const 坏 = 解读权重存档({ 版本: 1, 公司: 新套, 按人: {}, 待: { 起: "x", 公司: 再套, 按人: {} } });
    expect(坏.存档.待).toBeUndefined();
    expect(坏.坏).toContain("待生效的权重");
  });
});

describe("6 审后修（占比留痕 / 开过键 / 版本号 / 我打过的人 / 旧月照看 / 无人能打）", () => {
  const 新套 = { cognition: 40, expertise: 15, relationship: 15, negotiation: 15, execution: 15 };
  beforeEach(async () => { await 开(); });
  const 改参 = (p: { 上级评: boolean; 自评: boolean; 上级比例: number }, 钟 = 现在) => 设参与方(当("老板"), p, 钟);
  const 概 = async (钟 = 现在) => (await 读打分设置(当("老板"), 钟))!;

  it("占比：50 → 改 70 → 关自评 → 同月再开自评：当月仍 50、次月 70（只开一方时现行占比和未到期的待改原样留着）；留痕写清", async () => {
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 });
    expect((await 改参({ 上级评: true, 自评: true, 上级比例: 70 })).ok).toBe(true);
    expect((await 改参({ 上级评: true, 自评: false, 上级比例: 70 })).ok).toBe(true);
    const 单 = await 概();
    expect(单.参与方.上级比例).toBe(50);
    expect(单.待比例).toEqual({ 起: 次月, 上级比例: 70 });
    expect((await 改参({ 上级评: true, 自评: true, 上级比例: 70 })).ok).toBe(true);
    const 双 = await 概();
    expect(双.比例.上级).toBe(50);
    expect(双.待比例).toEqual({ 起: 次月, 上级比例: 70 });
    expect((await 看("老板", "兼销"))!.本月按).toBe("上级评 50% + 自评 50%");
    expect((await 看("老板", "兼销", 下月钟))!.本月按).toBe("上级评 70% + 自评 30%");
    const 日志 = await raw.auditLog.findMany({ where: { entityId: "coach.skill.parties.v1" } });
    const 单日志 = 日志.find((r) => r.summary.includes("自评关、上级比例") && r.summary.includes("占比保持 50%"));
    expect(单日志?.summary).toContain(`${次月} 起改为 70%`);
  });
  it("同一次保存里先改占比再关自评：当月 50，再开自评后次月 70", async () => {
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 });
    expect((await 改参({ 上级评: true, 自评: false, 上级比例: 70 })).ok).toBe(true);
    const 单 = await 概();
    expect(单.参与方.上级比例).toBe(50);
    expect(单.待比例).toEqual({ 起: 次月, 上级比例: 70 });
    expect((await 改参({ 上级评: true, 自评: true, 上级比例: 70 })).ok).toBe(true);
    expect((await 看("老板", "兼销", 下月钟))!.本月按).toBe("上级评 70% + 自评 30%");
    expect((await 看("老板", "兼销"))!.本月按).toBe("上级评 50% + 自评 50%");
  });
  it("从没开过功能时只开一方照旧直接存", async () => {
    await raw.setting.deleteMany({ where: { key: 能力键前缀 + 开关键 } });
    清能力缓存();
    expect((await 改参({ 上级评: false, 自评: true, 上级比例: 70 })).ok).toBe(true);
    expect((await 概()).参与方.上级比例).toBe(70);
  });
  it("「开过」键：升级前就开着、没打过分，升级后先关：算开过，再改权重要从次月起", async () => {
    expect(await raw.setting.findUnique({ where: { key: "coach.skill.opened.v1" } })).toBeNull();
    expect((await 设打分开关(当("老板"), false, 现在)).ok).toBe(true);
    expect(await raw.setting.findUnique({ where: { key: "coach.skill.opened.v1" } })).not.toBeNull();
    expect((await 概()).开过).toBe(true);
  });
  it("权重版本号跟生效走：改了次月起的，当月仍标旧版本，次月才换；当月新打的分快照也是旧版本", async () => {
    const 旧版本 = await 版本();
    expect((await 设公司(现在, 新套)).ok).toBe(true);
    const 新版本 = await 版本();
    expect(新版本).toBe(旧版本 + 1);
    expect((await 看("老板", "甲"))!.套.版本).toBe(旧版本);
    expect((await 看("老板", "甲", 下月钟))!.套.版本).toBe(新版本);
    expect((await 打("组长", "甲", "上级")).ok).toBe(true);
    expect((await raw.entSkillScore.findFirst())!.weightVersion).toBe(旧版本);
    expect((await 看("老板", "乙"))!.套.版本).toBe(旧版本);
    // 再改一次（待生效上接着改）：当月仍是旧版本，次月是最后一版
    expect((await 设公司(现在, 全5(20))).ok).toBe(true);
    expect((await 看("老板", "乙"))!.套.版本).toBe(旧版本);
  });
  it("矩阵补「我打过的人」：月中换直属（旧直属看不到）", async () => {
    expect((await 打("组长", "甲", "上级")).ok).toBe(true);
    expect((await 看("组长", "甲"))).toBeTruthy();
    await raw.entMember.update({ where: { userId: 人.甲 }, data: { managerId: 人.老板 } });
    忘掉企业版范围();
    expect(await 看("组长", "甲")).toBeUndefined();
    expect(await 看("组长", "甲", 下月钟, 本月)).toBeUndefined();
    expect(await 看("老板", "甲")).toBeTruthy(); // 新直属看得到
  });
  it("矩阵补「我打过的人」：打分人降为只任销售（只看得到自己）", async () => {
    expect((await 打("组长", "甲", "上级")).ok).toBe(true);
    await raw.entMember.update({ where: { userId: 人.组长 }, data: { bizRole: "sales" } });
    忘掉企业版范围();
    const 数据 = (await 读能力矩阵(当("组长"), 现在))!;
    expect(数据.行们.map((r) => r.id)).not.toContain(人.甲);
    expect(数据.只看自己).toBe(true);
  });
  it("矩阵补「我打过的人」：他后来不是销售了、仍在我下级里：照列、不能再打", async () => {
    expect((await 打("组长", "甲", "上级", 全5(5))).ok).toBe(true);
    await raw.entMember.update({ where: { userId: 人.甲 }, data: { bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    const 行 = await 看("组长", "甲");
    expect(行?.合计).toBe(100);
    expect(行?.能.上级).toBe(false);
  });
  it("当月被去掉「销售」、上级已打而本人没交自评：本人直接看得到上级分，不再提示先交；旧月本人照看不 404", async () => {
    await 设参与({ 上级评: true, 自评: true, 上级比例: 50 });
    expect((await 打("组长", "甲", "上级", 全5(5))).ok).toBe(true);
    await raw.entMember.update({ where: { userId: 人.甲 }, data: { bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    const 数据 = await 读能力矩阵(当("甲"), 现在);
    expect(数据).not.toBeNull();
    const 行 = 数据!.行们.find((r) => r.id === 人.甲)!;
    expect(行.上级分待自评).toBe(false);
    expect(行.上级?.分).toEqual(全5(5));
    expect(行.能).toEqual({ 上级: false, 自评: false });
    const 旧 = await 读能力矩阵(当("甲"), 下月钟, 本月);
    expect(旧!.行们.map((r) => r.id)).toEqual([人.甲]);
    expect(旧!.行们[0].上级?.分).toEqual(全5(5));
    // 没有任何自己的分的人，仍然不给看
    await raw.entMember.update({ where: { userId: 人.乙 }, data: { bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    expect(await 读能力矩阵(当("乙"), 现在)).toBeNull();
  });
  it("旧月照看给谁：其余按现在的组织范围；换走的直属看不到旧月", async () => {
    expect((await 打("组长", "甲", "上级")).ok).toBe(true);
    expect((await 看("组长", "甲", 下月钟, 本月))).toBeTruthy();
    await raw.entMember.update({ where: { userId: 人.甲 }, data: { managerId: 人.丙 } });
    忘掉企业版范围();
    expect(await 看("组长", "甲", 下月钟, 本月)).toBeUndefined();
  });
  it("「直属上级不能打分」：只在当月且没有上级分时显示；上级打完后停用 / 撤掉，有分就不标，旧月不按今天的组织判", async () => {
    expect((await 看("老板", "甲"))!.无人能打).toBe(false);
    expect((await 打("组长", "甲", "上级")).ok).toBe(true);
    await raw.user.update({ where: { id: 人.组长 }, data: { active: false } });
    忘掉企业版范围();
    expect((await 看("老板", "甲"))!.无人能打).toBe(false); // 已有上级分
    expect((await 看("老板", "甲", 下月钟, 本月))!.无人能打).toBe(false);
    expect((await 看("老板", "丙", 下月钟, 本月))?.无人能打 ?? false).toBe(false); // 旧月没分也不判
    // 当月没有上级分、直属停用：照常标
    await raw.entSkillScore.deleteMany({});
    expect((await 看("老板", "甲"))!.无人能打).toBe(true);
  });
  it("自评弹窗文案：上级打分后就不能再改", () => {
    const 源 = fs.readFileSync(path.resolve(__dirname, "../src/packs/coach/ui/skill-score/ScoreEditor.tsx"), "utf8");
    expect(源).toContain("上级打分后就不能再改");
  });
});

describe("1213A 参与方保存防互相覆盖（带打开时的基准比对）", () => {
  beforeEach(async () => { await 开(); });
  const 存参 = async (p: { 上级评: boolean; 自评: boolean; 上级比例: number }, 基准: unknown, 钟 = 上月钟) => 设参与方原(当("老板"), p, 基准, 钟);
  const 两边50 = { 上级评: true, 自评: true, 上级比例: 50 };
  const 审计参 = () => raw.auditLog.findMany({ where: { entity: "Setting", entityId: "coach.skill.parties.v1" }, orderBy: { at: "asc" } });

  it("乙改 70 次月起 -> 甲旧页面关自评：被拒，70 还在、自评仍开、不多留痕", async () => {
    await 设参与(两边50);
    const 旧页 = await 读参与基准(); // 甲和乙都打开了页面
    expect((await 存参({ 上级评: true, 自评: true, 上级比例: 70 }, 旧页)).ok).toBe(true); // 乙先存
    const 条数 = (await 审计参()).length;
    const r = await 存参({ 上级评: true, 自评: false, 上级比例: 50 }, 旧页); // 甲用旧页面
    expect(r).toEqual({ ok: false, error: "别人刚改过，请刷新页面再改" });
    const 后 = await 读参与基准();
    expect(后.参与方).toEqual(两边50);
    expect(后.比例待).toEqual({ 起: 本月, 上级比例: 70 });
    expect((await 审计参()).length).toBe(条数);
  });
  it("甲关自评 -> 乙旧页面改占比：被拒，自评仍关", async () => {
    await 设参与(两边50);
    const 旧页 = await 读参与基准();
    expect((await 存参({ 上级评: true, 自评: false, 上级比例: 50 }, 旧页)).ok).toBe(true);
    const r = await 存参({ 上级评: true, 自评: true, 上级比例: 70 }, 旧页);
    expect(r).toEqual({ ok: false, error: "别人刚改过，请刷新页面再改" });
    const 后 = await 读参与基准();
    expect(后.参与方.自评).toBe(false);
    expect(后.比例待).toBeNull();
  });
  it("同一人刷新后再存成功；留痕「前」带原来的待改、「后」带新的待改", async () => {
    await 设参与(两边50);
    expect((await 存参({ 上级评: true, 自评: true, 上级比例: 70 }, await 读参与基准())).ok).toBe(true);
    const 旧页 = await 读参与基准();
    expect((await 存参({ 上级评: true, 自评: true, 上级比例: 60 }, { ...旧页, 比例待: null })).ok).toBe(false); // 不是库里现在的样子
    expect((await 存参({ 上级评: true, 自评: true, 上级比例: 60 }, await 读参与基准())).ok).toBe(true); // 刷新后
    const 记 = await 审计参();
    const 末 = JSON.parse(记[记.length - 1].detail ?? "{}");
    expect(末.前待改).toEqual({ 起: 本月, 上级比例: 70 });
    expect(末.后待改).toEqual({ 起: 本月, 上级比例: 60 });
  });
  it("基准缺 / 格式不对一律按旧页面拒", async () => {
    for (const 坏 of [undefined, null, "x", { 参与方: 两边50 }, { 参与方: { 上级评: true }, 比例待: null }]) {
      expect(await 存参({ 上级评: true, 自评: true, 上级比例: 70 }, 坏), JSON.stringify(坏)).toMatchObject({ ok: false });
    }
  });
  it("没有任何存档：第一次保存成功；两人同时第一次保存只成一个", async () => {
    expect(await raw.setting.count({ where: { key: "coach.skill.parties.v1" } })).toBe(0);
    const 页 = await 读参与基准();
    expect((await 读打分设置(当("老板"), 上月钟))!.参与基准).toEqual(页); // 页面拿到的就是这份
    const [a, b] = await Promise.all([
      存参({ 上级评: true, 自评: true, 上级比例: 70 }, 页),
      存参({ 上级评: false, 自评: true, 上级比例: 50 }, 页),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const 败 = a.ok ? b : a;
    expect(败).toEqual({ ok: false, error: "别人刚改过，请刷新页面再改" });
    await raw.setting.deleteMany({ where: { key: "coach.skill.parties.v1" } });
    invalidateSettingsCache();
    expect((await 存参({ 上级评: true, 自评: true, 上级比例: 70 }, await 读参与基准())).ok).toBe(true);
  });
  it("总开关写的是另一格：开关切一下不会让参与方的基准失效", async () => {
    await 设参与(两边50);
    const 页 = await 读参与基准();
    expect((await 设打分开关(当("老板"), false, 上月钟)).ok).toBe(true);
    expect(await 读参与基准()).toEqual(页);
  });
});

describe("1213A 左栏「能力矩阵」入口：被去掉销售的人旧月还能进", () => {
  beforeEach(async () => { await 开(); });
  const 去掉销售 = async (id: string) => { await raw.entMember.update({ where: { userId: id }, data: { bizRole: "marketing_mgr" } }); 忘掉企业版范围(); };
  it("原判定没有、但本人有任何一个月的分：出入口；没带月份且当月没分落到最近有分的月", async () => {
    expect((await 打("组长", "甲", "上级", 全5(5))).ok).toBe(true);
    await 去掉销售(人.甲);
    expect(await 能力矩阵入口of(当("甲"), 现在)).toBe(true);
    expect(await 能力矩阵入口of(当("甲"), 下月钟)).toBe(true); // 隔月还在
    const 数据 = (await 读能力矩阵(当("甲"), 下月钟))!; // 没带月份、次月没有他的分
    expect(数据.月).toBe(本月);
    expect(数据.当月).toBe(false);
    expect(数据.本人无分).toBe(false);
    expect(数据.行们.map((r) => r.id)).toEqual([人.甲]);
  });
  it("有过分的人切到没分的月：空表不 404，页面写「这个月没有你的分」；比当月晚的月当当月", async () => {
    expect((await 打("组长", "甲", "上级")).ok).toBe(true);
    await 去掉销售(人.甲);
    const 前月 = 挪月(本月, -1);
    const 空 = await 读能力矩阵(当("甲"), 现在, 前月);
    expect(空).not.toBeNull();
    expect(空!.月).toBe(前月);
    expect(空!.行们).toEqual([]);
    expect(空!.本人无分).toBe(true);
    const 页 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/skill-score/page.tsx"), "utf8");
    expect(页).toContain("这个月没有你的分");
    const 晚 = await 读能力矩阵(当("甲"), 现在, 次月);
    expect(晚!.月).toBe(本月);
  });
  it("从没有过分又没资格：入口没有、页面 404；有资格的人（销售本人）不受影响", async () => {
    await 去掉销售(人.乙);
    expect(await 能力矩阵入口of(当("乙"), 现在)).toBe(false);
    expect(await 读能力矩阵(当("乙"), 现在)).toBeNull();
    expect(await 读能力矩阵(当("乙"), 现在, 挪月(本月, -1))).toBeNull();
    expect(await 能力矩阵入口of(当("丙"), 现在)).toBe(true);
    expect((await 读能力矩阵(当("丙"), 现在))!.月).toBe(本月);
  });
  it("别人的分不算：甲有分、乙没有，乙仍无入口；开关关着谁都没有入口", async () => {
    expect((await 打("组长", "甲", "上级")).ok).toBe(true);
    await 去掉销售(人.乙);
    expect(await 能力矩阵入口of(当("乙"), 现在)).toBe(false);
    await 去掉销售(人.甲);
    await raw.setting.deleteMany({ where: { key: 能力键前缀 + 开关键 } });
    清能力缓存();
    expect(await 能力矩阵入口of(当("甲"), 现在)).toBe(false);
    expect(await 读能力矩阵(当("甲"), 现在)).toBeNull();
  });
});
