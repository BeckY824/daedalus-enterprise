/**
 * 6.3 第四块「能力打分」第一段（权重配置 + 参与方 + 空矩阵）：skill-score-rules.ts / skill-score-db.ts
 *   - 权重合计校验；按人覆盖；开关两态（默认关 = 矩阵 null / 入口无 / 写动作拒）；可见范围同主管工作台；设置只有系统管理员、写审计
 * 用拷出来的一份库、显式单连接；时钟用注入的固定值，不依赖今天。
 */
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
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { 现在, 上月钟, 下月初 } from "./helpers/score-clock";
import { defaultClient as raw } from "@/lib/prisma";
import { 能力键前缀, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读能力矩阵, 能力矩阵入口of, 能力打分开着, 读权重存档, 读参与方, 读打分设置, 设打分开关 as 设打分开关原, 设公司权重 as 设公司权重原, 设个人权重 as 设个人权重原, 设参与方 as 设参与方原, 读参与基准, 读权重原文, 写权重存档CAS } from "@/packs/coach/lib/skill-score-db";
import { 开关键, 权重键, 参与键, 能力们, 能力键们, 校验权重, 校验参与方, 生效比例, 月份标签, 做月快照, 选用权重, 默认权重存档 } from "@/packs/coach/lib/skill-score-rules";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";

const 人 = {
  老板: "cd_boss", 线总: "cd_line", 大组长: "cd_big", 组长: "cd_mgr", 虚管: "cd_dot", 甲: "cd_a", 乙: "cd_b", 丙: "cd_c",
  市场: "cd_mkt", 管理员: "cd_adm", 教练: "cd_coach", 组员: "cd_ops", 没角色: "cd_none", 不管: "cd_nos",
} as const;
type 谁 = keyof typeof 人;
const 我 = (r: 谁) => ({ id: 人[r], name: r, role: r === "教练" || r === "没角色" ? "ADMIN" : "SALES" });
const 当 = (r: 谁) => { 登录.user = { ...登录.user, ...我(r) }; return 登录.user; };

// 页面带上「打开时的版本号」：普通用例默认拿库里当前版本（等于刚打开页面），旧页面用例自己传旧版本
const 设公司权重 = async (me: ReturnType<typeof 当>, 交来: unknown, 版本?: number) => 设公司权重原(me, 交来, 版本 ?? (await 读权重存档()).版本, 上月钟);
const 设个人权重 = async (me: ReturnType<typeof 当>, userId: unknown, 交来: unknown, 版本?: number) => 设个人权重原(me, userId, 交来, 版本 ?? (await 读权重存档()).版本, 上月钟);
const 设打分开关 = (me: Parameters<typeof 设打分开关原>[0], 开: unknown) => 设打分开关原(me, 开, 上月钟);
// 页面带上「打开时的参与方基准」：普通用例默认拿库里当前的（等于刚打开页面），旧页面用例自己传旧基准
const 设参与方 = async (me: Parameters<typeof 设参与方原>[0], 交来: unknown, 基准?: unknown) => 设参与方原(me, 交来, 基准 ?? (await 读参与基准()), 上月钟);

// 时钟统一从 helpers/score-clock 来（可用 SCORE_TEST_NOW 换月份扫一遍）

const 存 = async (key: string, v: unknown) => { await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); invalidateSettingsCache(); };

async function 建() {
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 我(名 as 谁).role, active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 人.老板, bizRole: "director" },
      { userId: 人.线总, bizRole: "director", line: "外贸" },
      { userId: 人.不管, bizRole: "director", noSettings: true },
      { userId: 人.大组长, bizRole: "sales_mgr" },
      { userId: 人.组长, bizRole: "sales_mgr", managerId: 人.大组长 },
      { userId: 人.虚管, bizRole: "sales_mgr" },
      { userId: 人.甲, bizRole: "sales", line: "外贸", managerId: 人.组长, dottedManagerId: 人.虚管 },
      { userId: 人.乙, bizRole: "sales", line: "内贸" },
      { userId: 人.丙, bizRole: "sales", line: "外贸" },
      { userId: 人.市场, bizRole: "marketing_mgr", managerId: 人.乙 },
      { userId: 人.管理员, bizRole: "admin" },
      { userId: 人.教练, bizRole: "coach" },
      { userId: 人.组员, bizRole: "project_ops" },
    ],
  });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}

const 开关库键 = 能力键前缀 + 开关键;
const 开 = async () => { await 存(开关库键, true); 清能力缓存(); };
const 人们 = async (r: 谁) => { const d = await 读能力矩阵(当(r), 现在); return d ? d.行们.map((x) => x.名).sort() : null; };
const 平 = (n = 20) => ({ cognition: n, expertise: n, relationship: n, negotiation: n, execution: n });
const 审计 = (id: string) => raw.auditLog.findMany({ where: { entity: "Setting", entityId: id } });

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; }, 60_000);
beforeEach(async () => { 清能力缓存(); await 建(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("权重合计校验（纯函数）", () => {
  it("合计 100 才过；差多少说多少；某项 0 可以；缺项 / 多项 / 小数 / 负数 / 超 100 拒", () => {
    expect(校验权重(平()).ok).toBe(true);
    expect(校验权重({ ...平(0), cognition: 100 }).ok).toBe(true);
    const 少 = 校验权重({ ...平(), cognition: 10 });
    expect(少).toEqual({ ok: false, error: expect.stringContaining("还差 10") });
    const 多 = 校验权重({ ...平(), cognition: 35 });
    expect(多).toEqual({ ok: false, error: expect.stringContaining("多了 15") });
    expect(校验权重(平(0)).ok).toBe(false);
    expect(校验权重({ ...平(), cognition: 20.5 }).ok).toBe(false);
    expect(校验权重({ ...平(), cognition: -1, expertise: 41 }).ok).toBe(false);
    expect(校验权重({ ...平(), cognition: 101 }).ok).toBe(false);
    const 缺: Record<string, number> = { ...平() };
    delete 缺.cognition;
    expect(校验权重(缺).ok).toBe(false);
    expect(校验权重({ ...平(), extra: 0 }).ok).toBe(false);
    expect(校验权重(null).ok).toBe(false);
  });
  it("五项名称照 Even 定名、不增不减", () => {
    expect(能力们.map((x) => x.名)).toEqual(["认知力", "专业力", "关系力", "谈判力", "执行力"]);
  });
  it("参与方：至少开一方；比例 0–100 整数；两边都开才按比例分，只开一方那方 100", () => {
    expect(校验参与方({ 上级评: false, 自评: false, 上级比例: 50 }).ok).toBe(false);
    expect(校验参与方({ 上级评: true, 自评: true, 上级比例: 101 }).ok).toBe(false);
    expect(校验参与方({ 上级评: true, 自评: true, 上级比例: 33.5 }).ok).toBe(false);
    expect(生效比例({ 上级评: true, 自评: true, 上级比例: 70 })).toEqual({ 上级: 70, 自评: 30 });
    expect(生效比例({ 上级评: true, 自评: false, 上级比例: 70 })).toEqual({ 上级: 100, 自评: 0 });
    expect(生效比例({ 上级评: false, 自评: true, 上级比例: 70 })).toEqual({ 上级: 0, 自评: 100 });
  });
  it("月份按北京时间切、时钟注入：北京月初前 1 秒是上个月、月初当刻是下个月；同月内不变", () => {
    const 月初 = 下月初.getTime(); // 注入时钟的次月北京月初 00:00:00
    const 前 = 月份标签(new Date(月初 - 1000));
    const 后 = 月份标签(new Date(月初));
    const [年, 月] = 前.split("-").map(Number);
    expect(后).toBe(月 === 12 ? `${年 + 1}-01` : `${年}-${String(月 + 1).padStart(2, "0")}`);
    expect(月份标签(new Date(月初 + 3 * 24 * 3600 * 1000))).toBe(后);
  });
});

describe("功能开关两态", () => {
  it("默认关：矩阵 null（页面 404）、左栏没有、写动作全拒；打开后都通", async () => {
    expect(await 能力打分开着()).toBe(false);
    expect(await 读能力矩阵(当("老板"), 现在)).toBeNull();
    expect(await 能力矩阵入口of(当("老板"))).toBe(false);
    await 设打分开关(当("老板"), true); await 设打分开关(当("老板"), false); // 打开过一次再关着：写动作拒（从没打开过的先设好、打开当月就用，见 1213a 用例）
    for (const r of [await 设公司权重(当("老板"), 平()), await 设个人权重(当("老板"), 人.甲, 平()), await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 60 })]) expect(r).toEqual({ ok: false, error: "能力打分没有打开" });
    expect(await raw.setting.count({ where: { key: { in: [权重键, 参与键] } } })).toBe(0);
    const 开了 = await 设打分开关(当("老板"), true);
    expect(开了.ok && 开了.概况.开).toBe(true);
    expect(await 读能力矩阵(当("老板"), 现在)).not.toBeNull();
    expect(await 能力矩阵入口of(当("老板"))).toBe(true);
    expect((await 设公司权重(当("老板"), 平())).ok).toBe(true);
  });
  it("左栏入口 开关两态 × 角色：关 = 谁都没有；开 = 系统管理员 / 销售管理 / 总管理 / 销售教练有；销售有（只看自己），市场管理 / 项目组员 / 没角色没有", async () => {
    const 该有: 谁[] = ["老板", "线总", "大组长", "组长", "教练"];
    for (const r of [...该有, "甲" as 谁, "乙" as 谁]) expect(await 能力矩阵入口of(当(r)), `关 ${r}`).toBe(false);
    await 开();
    for (const r of 该有) expect(await 能力矩阵入口of(当(r)), `开 ${r}`).toBe(true);
    for (const r of ["甲", "乙", "丙"] as 谁[]) expect(await 能力矩阵入口of(当(r)), `开 ${r}`).toBe(true);
    for (const r of ["市场", "组员", "没角色"] as 谁[]) expect(await 能力矩阵入口of(当(r)), `开 ${r}`).toBe(false);
  });
  it("不是企业版：开着也是 null；设置概况 null", async () => {
    await 开();
    delete process.env.CRM_ENTERPRISE;
    expect(await 读能力矩阵(当("老板"), 现在)).toBeNull();
    expect(await 能力矩阵入口of(当("老板"))).toBe(false);
    expect(await 读打分设置(当("老板"))).toBeNull();
    process.env.CRM_ENTERPRISE = "1";
  });
  it("读设置：只有系统管理员拿得到（全体销售名单和每人单独权重）；销售 / 市场管理 / 销售管理 / 教练 / 只读管理员 / 不管设置的 都是 null", async () => {
    await 开();
    await 设个人权重(当("老板"), 人.甲, 平(20), 0);
    for (const r of ["甲", "市场", "组长", "大组长", "虚管", "教练", "管理员", "线总", "不管", "组员", "没角色"] as 谁[]) expect(await 读打分设置(当(r)), r).toBeNull();
    const 概 = await 读打分设置(当("老板"));
    expect(概?.候选.length).toBeGreaterThan(0);
    expect(概?.能改).toBe(true);
  });
  it("设置概况关着也给（设置页要显示开关本身）", async () => {
    const 概 = await 读打分设置(当("老板"));
    expect(概?.开).toBe(false);
    expect(概?.能改).toBe(true);
  });
});

describe("可见范围 = 主管工作台「我带的人」（只调用同一个函数）", () => {
  beforeEach(async () => { await 开(); });
  it("系统管理员 / 教练 / 管理员：全公司能当负责人的销售类；条线总管理本线；销售管理直属 + 下级 + 虚线", async () => {
    const 全 = ["丙", "乙", "甲"].sort(); // 只任销售管理的（组长 / 虚管 / 大组长）不被打，不列（E-1273）
    expect(await 人们("老板")).toEqual(全);
    expect(await 人们("教练")).toEqual(全);
    expect(await 人们("管理员")).toEqual(全);
    const 线 = await 人们("线总");
    expect(线).toContain("甲");
    expect(线).not.toContain("乙");
    expect(await 人们("组长")).toEqual(["甲"]);
    expect(await 人们("大组长")).toEqual(["甲"]);
    expect(await 人们("虚管")).toEqual(["甲"]);
  });
  it("销售只看自己一行（权重也是自己那套）；别人的名字、别人的权重都不出现", async () => {
    await 存(权重键, { 版本: 3, 公司: 平(), 按人: { [人.乙]: { cognition: 40, expertise: 15, relationship: 15, negotiation: 15, execution: 15 }, [人.甲]: 平(20) } });
    for (const r of ["甲", "乙", "丙"] as 谁[]) {
      const d = (await 读能力矩阵(当(r), 现在))!;
      expect(d.行们.map((x) => x.id), r).toEqual([人[r]]);
      expect(d.行们[0].来源).toBe("本人");
      expect(d.只看自己).toBe(true);
      expect(Object.values(d.行们[0].格子).every((v) => v === null)).toBe(true);
    }
    expect((await 读能力矩阵(当("乙"), 现在))!.行们[0].套.权重.cognition).toBe(40);
    expect((await 读能力矩阵(当("丙"), 现在))!.行们[0].套.来源).toBe("公司默认");
    // 有资格看教练台的人不受影响、不标「只看自己」
    expect((await 读能力矩阵(当("老板"), 现在))!.只看自己).toBe(false);
  });
  it("市场管理、项目组员、没角色：看不到、左栏也没有", async () => {
    for (const r of ["市场", "组员", "没角色"] as 谁[]) {
      expect(await 读能力矩阵(当(r), 现在), r).toBeNull();
      expect(await 能力矩阵入口of(当(r)), r).toBe(false);
    }
  });
  it("空矩阵：每格 null（页面画「—」）、标本月用哪套权重和月份（注入时钟）", async () => {
    const d = (await 读能力矩阵(当("老板"), 现在))!;
    expect(d.月).toBe(月份标签(现在));
    for (const 行 of d.行们) {
      expect(Object.values(行.格子).every((v) => v === null)).toBe(true);
      expect(Object.keys(行.格子)).toEqual(能力键们);
      expect(行.套.来源).toBe("公司默认");
    }
  });
});

describe("权重：公司一套 + 按人覆盖", () => {
  beforeEach(async () => { await 开(); });
  it("没存过 = 公司各 20；改公司默认后没单独设的人都用新的，版本 +1", async () => {
    expect(await 读权重存档()).toMatchObject({ 版本: 0, 公司: 平(20), 按人: {} });
    const 新 = { cognition: 30, expertise: 20, relationship: 20, negotiation: 20, execution: 10 };
    expect((await 设公司权重(当("老板"), 新)).ok).toBe(true);
    const 行 = (await 读能力矩阵(当("老板"), 现在))!.行们;
    for (const r of 行) expect(r.套).toMatchObject({ 来源: "公司默认", 版本: 1, 权重: 新 });
  });
  it("按人另设一套：只那个人标「单独一套」，别人仍公司默认；撤掉回公司默认；改公司不影响单独的", async () => {
    const 乙套 = { cognition: 0, expertise: 0, relationship: 0, negotiation: 0, execution: 100 };
    expect((await 设个人权重(当("老板"), 人.乙, 乙套)).ok).toBe(true);
    await 设公司权重(当("老板"), { ...平(), cognition: 40, expertise: 0 });
    const 套 = async () => new Map((await 读能力矩阵(当("老板"), 现在))!.行们.map((r) => [r.名, r.套]));
    let m = await 套();
    expect(m.get("乙")).toMatchObject({ 来源: "单独一套", 权重: 乙套 });
    expect(m.get("甲")).toMatchObject({ 来源: "公司默认", 权重: { cognition: 40, expertise: 0 } });
    expect((await 设个人权重(当("老板"), 人.乙, null)).ok).toBe(true);
    m = await 套();
    expect(m.get("乙")?.来源).toBe("公司默认");
  });
  it("不合计 100 的整套拒（公司、个人都一样），库不动；对象不是销售类成员拒", async () => {
    const 坏 = { ...平(), cognition: 30 };
    const a = await 设公司权重(当("老板"), 坏);
    expect(a.ok).toBe(false);
    expect(!a.ok && a.error).toContain("多了 10");
    expect((await 设个人权重(当("老板"), 人.甲, 坏)).ok).toBe(false);
    expect((await 设个人权重(当("老板"), 人.市场, 平())).ok).toBe(false);
    expect((await 设个人权重(当("老板"), "不存在的人", 平())).ok).toBe(false);
    expect(await raw.setting.count({ where: { key: 权重键 } })).toBe(0);
  });
  it("存的值坏了：公司坏回默认、某个人坏只丢那一个人，不抛", async () => {
    await 存(权重键, { 版本: 2, 公司: { ...平(), cognition: 99 }, 按人: { [人.甲]: 平(20), [人.乙]: { ...平(), cognition: 99 } } });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const 档 = await 读权重存档();
    expect(档.公司).toEqual(平(20));
    expect(Object.keys(档.按人)).toEqual([人.甲]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe("月快照：连权重本身一起存", () => {
  it("快照含权重 / 版本 / 参与方 / 比例，改了原权重不影响已拷的快照；JSON 往返不丢", () => {
    const 存档 = { ...默认权重存档(), 版本: 4, 公司: 平(20), 按人: { u1: { cognition: 50, expertise: 10, relationship: 10, negotiation: 10, execution: 20 } } };
    const 参 = { 上级评: true, 自评: true, 上级比例: 70 };
    const 套 = 选用权重(存档, "u1");
    const 快 = 做月快照(月份标签(现在), 套, 参);
    expect(快).toEqual({ 月: 月份标签(现在), 来源: "单独一套", 版本: 4, 权重: { cognition: 50, expertise: 10, relationship: 10, negotiation: 10, execution: 20 }, 参与方: 参, 比例: { 上级: 70, 自评: 30 } });
    套.权重.cognition = 0; 参.上级比例 = 0; 存档.按人.u1.cognition = 1;
    expect(快.权重.cognition).toBe(50);
    expect(快.参与方.上级比例).toBe(70);
    expect(JSON.parse(JSON.stringify(快))).toEqual(快);
  });
  it("矩阵每行带本月快照：权重本身在里面，之后改公司权重不回改已取出的快照", async () => {
    await 开();
    const 前 = (await 读能力矩阵(当("老板"), 现在))!;
    const 乙行 = 前.行们.find((x) => x.id === 人.乙)!;
    expect(乙行.月快照).toMatchObject({ 月: 月份标签(现在), 来源: "公司默认", 版本: 0, 权重: 平(20) });
    expect((await 设公司权重(当("老板"), { cognition: 40, expertise: 15, relationship: 15, negotiation: 15, execution: 15 })).ok).toBe(true);
    expect(乙行.月快照.权重).toEqual(平(20));
    expect((await 读能力矩阵(当("老板"), 现在))!.行们.find((x) => x.id === 人.乙)!.月快照).toMatchObject({ 版本: 1, 权重: { cognition: 40, expertise: 15, relationship: 15, negotiation: 15, execution: 15 } });
  });
});

describe("并发：权重存档读改写要原子", () => {
  beforeEach(async () => { await 开(); });
  it("比对写：读到旧原文后别人先改了，再拿旧原文写必须失败、库里还是别人那份（没有这句比对时会覆盖丢更新）", async () => {
    const 旧文 = await 读权重原文(); // 还没存过 = null
    expect((await 设公司权重(当("老板"), { cognition: 40, expertise: 15, relationship: 15, negotiation: 15, execution: 15 })).ok).toBe(true);
    expect(await 写权重存档CAS(旧文, { ...默认权重存档(), 版本: 1, 公司: 平(20) })).toBe(false); // 旧文 null：库里已有，不能当没有而建
    const 第一版文 = await 读权重原文();
    expect((await 设公司权重(当("老板"), { cognition: 10, expertise: 10, relationship: 10, negotiation: 10, execution: 60 })).ok).toBe(true);
    expect(await 写权重存档CAS(第一版文, { ...默认权重存档(), 版本: 2, 公司: 平(20) })).toBe(false);
    const 现 = await 读权重存档();
    expect(现.版本).toBe(2);
    expect((现.待?.公司 ?? 现.公司).execution).toBe(60); // 改的权重放在「待生效」里（从次月起）
    expect(await 写权重存档CAS(await 读权重原文(), { ...现, 版本: 3, 公司: 平(20) })).toBe(true);
  });
  it("两人同时改：不管谁先读，成功几次版本就到几、审计就几条、各版本号不重复、库里是最后成功那份", async () => {
    const A = { cognition: 30, expertise: 20, relationship: 20, negotiation: 15, execution: 15 };
    const B = { cognition: 10, expertise: 10, relationship: 10, negotiation: 10, execution: 60 };
    const [a, b] = await Promise.all([设公司权重(当("老板"), A), 设公司权重(当("老板"), B)]);
    const 成 = [a, b].filter((x) => x.ok).length;
    expect(成).toBeGreaterThanOrEqual(1);
    for (const x of [a, b]) if (!x.ok) expect(x.error).toContain("别人刚改过");
    const 现 = await 读权重存档();
    expect(现.版本).toBe(成);
    const 行 = await 审计(权重键);
    expect(行).toHaveLength(成);
    const 版们 = 行.map((r) => (JSON.parse(r.detail as string) as { 版本: number }).版本).sort();
    expect(new Set(版们).size).toBe(成);
    expect(版们).toEqual(Array.from({ length: 成 }, (_, i) => i + 1));
    expect([A, B]).toContainEqual(现.待?.公司 ?? 现.公司);
  });
});

describe("旧页面覆盖：改权重要带打开时的版本号", () => {
  beforeEach(async () => { await 开(); });
  it("A、B 同时打开（都是第 0 版）：A 存成，B 存被拒、不写库、不写审计", async () => {
    const A = { cognition: 30, expertise: 20, relationship: 20, negotiation: 15, execution: 15 };
    const B = { cognition: 10, expertise: 10, relationship: 10, negotiation: 10, execution: 60 };
    const 打开时 = (await 读权重存档()).版本;
    expect((await 设公司权重原(当("老板"), A, 打开时, 上月钟)).ok).toBe(true);
    const 后 = await 读权重原文();
    const b = await 设公司权重原(当("老板"), B, 打开时, 上月钟);
    expect(b).toEqual({ ok: false, error: "别人刚改过，请刷新页面再改" });
    expect(await 读权重原文()).toBe(后);
    expect(await 审计(权重键)).toHaveLength(1);
  });
  it("个人权重同理；缺版本号 / 不是数字也拒", async () => {
    const 打开时 = (await 读权重存档()).版本;
    expect((await 设个人权重原(当("老板"), 人.甲, 平(20), 打开时, 上月钟)).ok).toBe(true);
    const 后 = await 读权重原文();
    expect(await 设个人权重原(当("老板"), 人.乙, 平(20), 打开时, 上月钟)).toEqual({ ok: false, error: "别人刚改过，请刷新页面再改" });
    expect(await 设个人权重原(当("老板"), 人.乙, null, 打开时, 上月钟)).toEqual({ ok: false, error: "别人刚改过，请刷新页面再改" });
    expect(await 设公司权重原(当("老板"), 平(20), undefined as unknown as number, 上月钟)).toEqual({ ok: false, error: "别人刚改过，请刷新页面再改" });
    expect(await 读权重原文()).toBe(后);
    expect(await 审计(权重键)).toHaveLength(1);
  });
});

describe("参与方设置", () => {
  beforeEach(async () => { await 开(); });
  it("默认上级评开、自评关；两边都开可配比例；两个都关拒", async () => {
    expect(await 读参与方()).toEqual({ 上级评: true, 自评: false, 上级比例: 50 });
    const r = await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 70 });
    expect(r.ok && r.概况.比例).toEqual({ 上级: 50, 自评: 50 }); // 占比从次月起：这个月仍用原来的
    expect(r.ok && r.概况.待比例?.上级比例).toBe(70);
    expect((await 设参与方(当("老板"), { 上级评: false, 自评: false, 上级比例: 70 })).ok).toBe(false);
    expect(await 读参与方()).toMatchObject({ 上级评: true, 自评: true }); // 开关即时生效
    const 页 = (await 读能力矩阵(当("老板"), 现在))!;
    expect(页.比例).toEqual({ 上级: 70, 自评: 30 });
  });
});

describe("设置：谁能改、审计", () => {
  it("只有系统管理员能改；其他角色一律拒、库不动、不留痕", async () => {
    await 开();
    for (const r of ["组长", "大组长", "教练", "管理员", "线总", "不管", "甲"] as 谁[]) {
      for (const x of [await 设打分开关(当(r), false), await 设公司权重(当(r), 平(0)), await 设个人权重(当(r), 人.甲, 平()), await 设参与方(当(r), { 上级评: true, 自评: true, 上级比例: 60 })]) expect(x.ok, r).toBe(false);
    }
    expect(await 能力打分开着()).toBe(true);
    expect(await raw.setting.count({ where: { key: { in: [权重键, 参与键] } } })).toBe(0);
    expect(await raw.auditLog.count({ where: { entity: "Setting" } })).toBe(0);
  });
  it("每次改写一条审计（前后值）；没变化不留痕、不涨版本", async () => {
    await 设打分开关(当("老板"), true);
    expect(await 审计(开关库键)).toHaveLength(1);
    await 设打分开关(当("老板"), true);
    expect(await 审计(开关库键)).toHaveLength(1);
    const 新 = { ...平(), cognition: 30, execution: 10 };
    await 设公司权重(当("老板"), 新);
    await 设公司权重(当("老板"), 新);
    const 记 = await 审计(权重键);
    expect(记).toHaveLength(1);
    expect(记[0].summary).toContain("认知力 20→30");
    expect((await 读权重存档()).版本).toBe(1);
    await 设个人权重(当("老板"), 人.丙, 平(20));
    await 设个人权重(当("老板"), 人.丙, 平(20));
    expect(await 审计(权重键)).toHaveLength(2);
    await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 60 });
    await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 60 });
    expect(await 审计(参与键)).toHaveLength(1);
    await 设打分开关(当("老板"), false);
    expect(await 能力打分开着()).toBe(false);
    expect(await 审计(开关库键)).toHaveLength(2);
  });
  it("开关不是布尔拒", async () => {
    expect((await 设打分开关(当("老板"), "开" as unknown as boolean)).ok).toBe(false);
  });
});
