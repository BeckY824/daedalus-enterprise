/**
 * 6.3 第四块「能力打分」第二段（录入 + 存分）：skill-score-entry.ts / skill-score-who.ts / skill-score-db.ts 的矩阵取数
 *   - 谁能给谁打（复用主管工作台范围）：非下级 / 跨线 / 虚线 / 只读角色 / 停用的人 / 切换视图 / 关开关 都拒
 *   - 分数范围、改已交的分留痕、同一格同时交以后到为准、综合分按当月快照合成、改权重不回改旧月份、本人看不到上级的分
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
const 视图 = vi.hoisted(() => ({ 中: false }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => 视图.中 }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { 现在, 上月钟, 下月钟, 下月初 } from "./helpers/score-clock";
import { defaultClient as raw } from "@/lib/prisma";
import { 能力键前缀, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读能力矩阵, 设公司权重 as 设公司权重原, 设参与方 as 设参与方原, 读参与基准, 设个人权重 as 设个人权重原 } from "@/packs/coach/lib/skill-score-db";
import { 提交分数 } from "@/packs/coach/lib/skill-score-entry";
import { 能给他打 } from "@/packs/coach/lib/skill-score-who";
import { 开关键, 校验分数, 合成综合, 挪月, 月份标签, 分数范围 } from "@/packs/coach/lib/skill-score-rules";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";

const 人 = {
  老板: "cd_boss", 线总: "cd_line", 大组长: "cd_big", 组长: "cd_mgr", 虚管: "cd_dot", 甲: "cd_a", 乙: "cd_b", 丙: "cd_c",
  兼教: "cd_cm", 丁: "cd_d", 戊: "cd_e", 己: "cd_f", 市场: "cd_mkt", 管理员: "cd_adm", 教练: "cd_coach", 组员: "cd_ops", 没角色: "cd_none", 不管: "cd_nos",
} as const;
type 谁 = keyof typeof 人;
const 我 = (r: 谁) => ({ id: 人[r], name: r, role: r === "教练" || r === "没角色" ? "ADMIN" : "SALES" });
const 当 = (r: 谁) => { 登录.user = { ...登录.user, ...我(r) }; return 登录.user; };

// 时钟统一从 helpers/score-clock 来（可用 SCORE_TEST_NOW 换月份扫一遍）

const 存 = async (key: string, v: unknown) => { await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); invalidateSettingsCache(); };

async function 建() {
  for (const t of ["EntSkillScore", "EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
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
      { userId: 人.丙, bizRole: "sales", line: "外贸", dottedManagerId: 人.老板 }, // 系统管理员兼丙的虚线上级
      { userId: 人.兼教, bizRole: "sales_mgr,coach" }, // 兼教练的销售管理：并集，直属照打
      { userId: 人.丁, bizRole: "sales_mgr", managerId: 人.兼教 },
      { userId: 人.戊, bizRole: "sales", managerId: 人.丁 }, // 兼教 → 丁 → 戊：兼教是戊的隔级
      { userId: 人.己, bizRole: "sales", line: "外贸", dottedManagerId: 人.线总 }, // 条线总管理兼己的虚线上级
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

const 全5 = (n: number) => ({ cognition: n, expertise: n, relationship: n, negotiation: n, execution: n });
const 分A = { cognition: 5, expertise: 1, relationship: 1, negotiation: 1, execution: 1 };
const 下月 = 下月钟;
// 设置类调用一律用注入的「上个月最后一天」时钟：权重 / 占比从次月起，起始月正好 = 现在这个月，和读矩阵用的时钟是同一个
const 设公司权重 = (me: Parameters<typeof 设公司权重原>[0], 交来: unknown, 页面版本: unknown) => 设公司权重原(me, 交来, 页面版本, 上月钟);
const 设个人权重 = (me: Parameters<typeof 设个人权重原>[0], userId: unknown, 交来: unknown, 页面版本: unknown) => 设个人权重原(me, userId, 交来, 页面版本, 上月钟);
// 页面带上「打开时的参与方基准」：普通用例默认拿库里当前的（等于刚打开页面），旧页面用例自己传旧基准
const 设参与方 = async (me: Parameters<typeof 设参与方原>[0], 交来: unknown, 基准?: unknown) => 设参与方原(me, 交来, 基准 ?? (await 读参与基准()), 上月钟);
const 本月 = 月份标签(现在);
const 开自评 = async (比例 = 70) => { await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 比例 }); };
const 打 = (谁人: 谁, 被评人: keyof typeof 人, 方: "上级" | "自评", 分: unknown, 页面版本?: number, 时钟 = 现在, 页面月 = 月份标签(时钟)) => 提交分数(当(谁人), { 被评人: 人[被评人], 方, 分, 页面版本, 页面月 }, 时钟);
const 行数 = () => raw.entSkillScore.count();
const 审 = () => raw.auditLog.findMany({ where: { entity: "EntSkillScore" }, orderBy: [{ at: "asc" }, { id: "asc" }] });
const 看 = async (谁人: 谁, 被评人: keyof typeof 人, 时钟 = 现在, 月?: string) => (await 读能力矩阵(当(谁人), 时钟, 月))!.行们.find((x) => x.id === 人[被评人])!;

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; }, 60_000);
beforeEach(async () => { 清能力缓存(); 视图.中 = false; await 建(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("分数与合成（纯函数）", () => {
  it("分数 1–5 的整数、五项齐；0、6、小数、字符串、缺项、多项都拒", () => {
    expect(分数范围).toEqual({ 最小: 1, 最大: 5 });
    expect(校验分数(全5(1)).ok).toBe(true);
    expect(校验分数(全5(5)).ok).toBe(true);
    for (const 坏 of [全5(0), 全5(6), { ...全5(3), cognition: 3.5 }, { ...全5(3), cognition: "4" }, { ...全5(3), extra: 3 }, null, [], "x"]) expect(校验分数(坏).ok, JSON.stringify(坏)).toBe(false);
    const 缺: Record<string, number> = { ...全5(3) };
    delete 缺.execution;
    expect(校验分数(缺)).toEqual({ ok: false, error: expect.stringContaining("执行力") });
  });
  it("合成：两边按比例加权；只有一方打了按那一方并标出；比例为 0 的一方不参与；权重按传进来的快照", () => {
    const 平权 = 全5(20);
    const 两 = 合成综合(平权, { 上级: 70, 自评: 30 }, 全5(5), 全5(3));
    expect(两.单项.cognition).toBe(4.4);
    expect(两.综合).toBe(88);
    expect(两.仅).toBeNull();
    const 仅上 = 合成综合(平权, { 上级: 70, 自评: 30 }, 全5(5), null);
    expect(仅上).toMatchObject({ 综合: 100, 仅: "上级" });
    expect(合成综合(平权, { 上级: 100, 自评: 0 }, 全5(5), 全5(1)).综合).toBe(100);
    expect(合成综合(平权, { 上级: 100, 自评: 0 }, null, 全5(1))).toMatchObject({ 综合: null, 仅: null });
    expect(合成综合(平权, { 上级: 100, 自评: 0 }, 分A, null).综合).toBe(36);
    expect(合成综合({ cognition: 60, expertise: 10, relationship: 10, negotiation: 10, execution: 10 }, { 上级: 100, 自评: 0 }, 分A, null).综合).toBe(68);
    expect(合成综合(平权, { 上级: 50, 自评: 50 }, null, null).单项).toEqual({ cognition: null, expertise: null, relationship: null, negotiation: null, execution: null });
  });
  it("挪月：跨年、纯字符串算", () => {
    expect(挪月("2096-01", -1)).toBe("2095-12");
    expect(挪月("2095-12", 1)).toBe("2096-01");
    expect(挪月("2096-05", 1)).toBe("2096-06");
  });
});

describe("谁能给谁打（范围复用主管工作台）", () => {
  beforeEach(async () => { await 开(); });
  it("上级评（E-1269 回改）：只有实线直属能打（总管理本人是直属的照常）；条线总管理 / 系统管理员代打、隔级、虚线、自己给自己、只读角色、没资格的都拒，库里一行不落", async () => {
    expect((await 打("组长", "甲", "上级", 全5(4))).ok).toBe(true); // 直属
    await raw.entMember.update({ where: { userId: 人.乙 }, data: { managerId: 人.老板 } }); // 总管理本人就是直属上级
    忘掉企业版范围();
    expect((await 打("老板", "乙", "上级", 全5(4))).ok).toBe(true);
    const 数 = await 行数();
    const 拒: [谁, keyof typeof 人][] = [
      ["线总", "甲"], // 条线总管理不再代打本线
      ["老板", "甲"], ["老板", "丙"], // 系统管理员不再代打（丙：老板只是虚线）
      ["线总", "己"], // 虚线
      ["大组长", "甲"], // 隔级实线上级（能看不能打）
      ["兼教", "戊"], ["兼教", "甲"], // 兼教练的销售管理：隔级、不是自己的人都不行
      ["组长", "乙"], ["组长", "丙"], // 非下级、跨线
      ["线总", "乙"], // 跨线（内贸）
      ["虚管", "甲"], // 虚线只读
      ["甲", "乙"], ["乙", "甲"], ["丙", "甲"], // 销售不能给人打上级分
      ["组长", "组长"], ["大组长", "大组长"], // 自己
      ["教练", "甲"], ["管理员", "甲"], // 只读角色
      ["市场", "甲"], ["组员", "甲"], ["没角色", "甲"],
    ];
    for (const [谁人, 被评人] of 拒) expect((await 打(谁人, 被评人, "上级", 全5(4))).ok, `${谁人}→${被评人}`).toBe(false);
    expect(await 打("老板", "甲", "上级", 全5(4))).toEqual({ ok: false, error: "只有直属上级能打分" });
    expect(await 行数()).toBe(数);
    expect((能给他打({ id: 人.虚管 }, null, 人.甲, "上级", { 上级评: true, 自评: false, 上级比例: 50 })).ok).toBe(false);
  });
  it("系统管理员 / 条线总管理兼某人的虚线上级：也不能打（虚线只能看）", async () => {
    expect((await 读能力矩阵(当("老板"), 现在))!.行们.find((x) => x.id === 人.丙)!.来源).toBe("虚线"); // 前提：这条关系在矩阵里标的是虚线
    expect((await 打("老板", "丙", "上级", 全5(4))).ok).toBe(false);
    expect((await 打("线总", "己", "上级", 全5(4))).ok).toBe(false);
    expect((await 打("虚管", "甲", "上级", 全5(4))).ok).toBe(false); // 纯虚线
    expect(await 行数()).toBe(0);
  });
  it("条线总管理：本线的隔级 / 别线的都不能打；隔级的销售管理拒，话是「只有直属上级能打分」", async () => {
    expect((await 打("线总", "丙", "上级", 全5(4))).ok).toBe(false); // 本线、不是他的直属：不再代打
    expect((await 打("线总", "乙", "上级", 全5(4))).ok).toBe(false); // 内贸
    expect(await 打("大组长", "甲", "上级", 全5(4))).toEqual({ ok: false, error: "只有直属上级能打分" });
    expect(await 行数()).toBe(0);
  });
  it("条线总管理：自己直属的能打（不看线）；别线的虚线 / 实线隔级、本线的虚线都不能打", async () => {
    await raw.entMember.update({ where: { userId: 人.乙 }, data: { managerId: 人.线总 } }); // 内贸，线总的直属
    await raw.entMember.update({ where: { userId: 人.戊 }, data: { managerId: 人.乙, line: "内贸" } }); // 内贸，线总 → 乙 → 戊：隔级
    忘掉企业版范围();
    const 来源 = (await 读能力矩阵(当("线总"), 现在))!.行们.reduce<Record<string, string>>((a, r) => ({ ...a, [r.id]: r.来源 }), {});
    expect(来源[人.戊]).toBe("下级"); // 前提：它们都在线总的「看」范围里，不是因为不在范围而拒
    expect((await 打("线总", "戊", "上级", 全5(4))).ok).toBe(false); // 别线的实线隔级
    expect(await 行数()).toBe(0);
    expect((await 打("线总", "乙", "上级", 全5(4))).ok).toBe(true); // 直属照样能打（不看线）
    expect((await 打("线总", "己", "上级", 全5(4))).ok).toBe(false); // 本线的虚线下级：只能看
    expect((await 打("线总", "丙", "上级", 全5(4))).ok).toBe(false); // 本线、不是直属
    expect(await 行数()).toBe(1);
  });
  it("停用的人不能被打；停用后从打分人的矩阵里也消失", async () => {
    expect((await 读能力矩阵(当("组长"), 现在))!.行们.map((x) => x.id)).toContain(人.甲);
    await raw.user.update({ where: { id: 人.甲 }, data: { active: false } });
    忘掉企业版范围();
    expect(await 打("组长", "甲", "上级", 全5(4))).toEqual({ ok: false, error: expect.stringContaining("不在你的打分范围") });
    expect((await 读能力矩阵(当("组长"), 现在))!.行们.map((x) => x.id)).not.toContain(人.甲);
    expect(await 行数()).toBe(0);
  });
  it("自评：默认关；开了只能给自己打，销售和销售管理自己的一行有自评；其他角色拒", async () => {
    expect(await 打("甲", "甲", "自评", 全5(3))).toEqual({ ok: false, error: "自评没有打开" });
    await 开自评();
    expect((await 打("甲", "甲", "自评", 全5(3))).ok).toBe(true);
    expect((await 打("组长", "组长", "自评", 全5(3))).ok).toBe(false); // 只任销售管理的不自评（E-1273）
    for (const [谁人, 被评人] of [["甲", "乙"], ["组长", "甲"], ["老板", "老板"], ["教练", "教练"], ["管理员", "管理员"], ["市场", "市场"], ["组员", "组员"], ["线总", "线总"]] as [谁, keyof typeof 人][]) expect((await 打(谁人, 被评人, "自评", 全5(3))).ok, `${谁人}→${被评人}`).toBe(false);
    expect(await 看("组长", "组长")).toBeUndefined(); // 只任销售管理的矩阵里不列他自己
    expect((await 看("甲", "甲")).能).toEqual({ 上级: false, 自评: true });
    expect((await 看("组长", "甲")).能).toEqual({ 上级: true, 自评: false });
  });
  it("上级评关掉（只开自评）：上级打分拒", async () => {
    await 设参与方(当("老板"), { 上级评: false, 自评: true, 上级比例: 50 });
    expect(await 打("组长", "甲", "上级", 全5(4))).toEqual({ ok: false, error: "上级评没有打开" });
    expect((await 看("组长", "甲")).能.上级).toBe(false);
  });
  it("切换视图中：不能打，矩阵上按钮也不给", async () => {
    视图.中 = true;
    expect(await 打("老板", "甲", "上级", 全5(4))).toEqual({ ok: false, error: "切换视图中不能打分" });
    const d = (await 读能力矩阵(当("组长"), 现在))!;
    expect(d.视图中).toBe(true);
    expect(d.行们.every((x) => !x.能.上级 && !x.能.自评)).toBe(true);
    expect(await 行数()).toBe(0);
  });
  it("功能开关关着 / 不是企业版：不能打、矩阵 null；开着再放开", async () => {
    await 存(开关库键, false); 清能力缓存();
    expect(await 打("组长", "甲", "上级", 全5(4))).toEqual({ ok: false, error: "能力打分没有打开" });
    expect(await 读能力矩阵(当("组长"), 现在)).toBeNull();
    await 开();
    delete process.env.CRM_ENTERPRISE;
    expect((await 打("组长", "甲", "上级", 全5(4))).ok).toBe(false);
    process.env.CRM_ENTERPRISE = "1";
    expect((await 打("组长", "甲", "上级", 全5(4))).ok).toBe(true);
  });
  it("提交内容不对：缺被评人 / 打分方不对 / 分数越界都拒", async () => {
    const 我 = 当("组长");
    for (const 坏 of [null, {}, { 被评人: 人.甲, 方: "别的", 分: 全5(3) }, { 被评人: "", 方: "上级", 分: 全5(3) }, { 被评人: 人.甲, 方: "上级", 分: 全5(0) }, { 被评人: 人.甲, 方: "上级", 分: 全5(6) }, { 被评人: 人.甲, 方: "上级" }, { 被评人: 人.甲, 方: "上级", 分: 全5(3) }]) expect((await 提交分数(我, 坏, 现在)).ok, JSON.stringify(坏)).toBe(false);
    expect(await 行数()).toBe(0);
  });
});

describe("存分、改分留痕、同一格并发", () => {
  beforeEach(async () => { await 开(); });
  it("弹窗是上个月打开的、提交时已跨过北京月底：拒并提示刷新，0 行落库、0 条留痕；同月照常", async () => {
    const 旧月 = 月份标签(现在);
    const 月初 = new Date(Date.UTC(Number(挪月(旧月, 1).slice(0, 4)), Number(挪月(旧月, 1).slice(5)) - 1, 1) - 8 * 3600 * 1000); // 下个月北京 1 日 0 点
    const 月底前 = new Date(月初.getTime() - 1000);
    expect(月份标签(月底前)).toBe(旧月);
    expect(月份标签(月初)).toBe(挪月(旧月, 1));
    const r = await 打("组长", "甲", "上级", 分A, undefined, 月初, 旧月);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("刷新") });
    expect(await 行数()).toBe(0);
    expect(await 审()).toHaveLength(0);
    expect((await 打("组长", "甲", "上级", 分A, undefined, 月底前, 旧月)).ok).toBe(true);
    expect(await 行数()).toBe(1);
  });
  it("存分和留痕同一个事务：留痕写不进 = 分也不落", async () => {
    await raw.$executeRawUnsafe('CREATE TRIGGER ss_audit_fail BEFORE INSERT ON "AuditLog" WHEN NEW.entity = \'EntSkillScore\' BEGIN SELECT RAISE(ABORT, \'审计写不进\'); END');
    try {
      await expect(打("组长", "甲", "上级", 分A)).rejects.toThrow();
      expect(await 行数()).toBe(0);
    } finally {
      await raw.$executeRawUnsafe("DROP TRIGGER IF EXISTS ss_audit_fail");
    }
    expect((await 打("组长", "甲", "上级", 分A)).ok).toBe(true);
    expect(await 行数()).toBe(1);
    expect(await 审()).toHaveLength(1);
  });
  it("首次交：一行、月份按注入时钟、记打分人和时刻、一条 create 留痕；矩阵显示真分，没打的是 null", async () => {
    expect(await 打("组长", "甲", "上级", 分A)).toEqual({ ok: true, 覆盖了他人: false, 次: 1, 月: 本月 });
    const 行 = await raw.entSkillScore.findFirstOrThrow();
    expect(行).toMatchObject({ month: 本月, subjectId: 人.甲, party: "上级", raterId: 人.组长, cognition: 5, execution: 1, revision: 1, weightSource: "公司默认", weightVersion: 0 });
    expect(行.ratedAt.getTime()).toBe(现在.getTime());
    expect(JSON.parse(行.weights)).toEqual(全5(20));
    expect(JSON.parse(行.parties)).toEqual({ 上级评: true, 自评: false, 上级比例: 50 });
    const 记 = await 审();
    expect(记).toHaveLength(1);
    expect(记[0]).toMatchObject({ action: "create", entityId: 行.id, userId: 人.组长 });
    expect(记[0].summary).toContain("上级评打了");
    expect(fs.readFileSync("src/packs/coach/lib/skill-score-entry.ts", "utf8") + fs.readFileSync("src/app/(app)/skill-score/page.tsx", "utf8")).not.toMatch(/\$?\{(方|r\.仅)\}评/); // 方 = 自评 时会写成「自评评」
    const 甲 = await 看("组长", "甲");
    expect(甲.格子).toEqual({ cognition: 5, expertise: 1, relationship: 1, negotiation: 1, execution: 1 });
    expect(甲.合计).toBe(36);
    expect(甲.上级).toMatchObject({ 打分人: "组长", 次: 1 });
    const 丙 = await 看("老板", "丙");
    expect(Object.values(丙.格子).every((v) => v === null)).toBe(true);
    expect(丙.合计).toBeNull();
  });
  it("改已交的分：同一格再交 = 覆盖，次数 +1，前后值留痕；页面版本对不上或换了人 = 标「覆盖了别人」", async () => {
    await 打("组长", "甲", "上级", 分A);
    const r2 = await 打("组长", "甲", "上级", 全5(3), 1);
    expect(r2).toMatchObject({ ok: true, 覆盖了他人: false, 次: 2 });
    expect(await 行数()).toBe(1);
    const r3 = await 打("组长", "甲", "上级", 全5(4), 1); // 打开时是第 1 次、现在已是第 2 次（另一个窗口改过）
    expect(r3).toMatchObject({ ok: true, 覆盖了他人: true, 次: 3 });
    await raw.entMember.update({ where: { userId: 人.甲 }, data: { managerId: 人.线总 } }); // 直属上级换成线总
    忘掉企业版范围();
    const r4 = await 打("线总", "甲", "上级", 全5(2), 3); // 换了一位上级覆盖
    expect(r4).toMatchObject({ ok: true, 覆盖了他人: true, 次: 4 });
    const 记 = await 审();
    expect(记.map((x) => x.action)).toEqual(["create", "update", "update", "update"]);
    const 详 = 记.map((x) => JSON.parse(x.detail!));
    expect(详[1]).toMatchObject({ 前: 分A, 后: 全5(3), 前打分人: 人.组长, 前次: 1, 次: 2 });
    expect(详[3]).toMatchObject({ 前打分人: 人.组长, 覆盖了他人: true, 次: 4 });
    expect(记[3].summary).toContain("覆盖了别人");
    expect((await raw.entSkillScore.findFirstOrThrow()).raterId).toBe(人.线总);
    expect((await 看("老板", "甲")).上级).toMatchObject({ 打分人: "线总", 次: 4 });
  });
  it("同一格两人同时交：以后到的为准，只有一行，两条留痕前后衔接（一条 create 一条 update），谁都不丢", async () => {
    const [a, b] = await Promise.all([打("组长", "甲", "上级", 全5(2)), 打("组长", "甲", "上级", 全5(4))]);
    expect(a.ok && b.ok).toBe(true);
    expect(await 行数()).toBe(1);
    const 行 = await raw.entSkillScore.findFirstOrThrow();
    expect(行.revision).toBe(2);
    const 记 = await 审();
    expect(记).toHaveLength(2);
    expect(记.map((x) => x.action).sort()).toEqual(["create", "update"]);
    const 改 = JSON.parse(记.find((x) => x.action === "update")!.detail!);
    const 建 = JSON.parse(记.find((x) => x.action === "create")!.detail!);
    expect(改.前).toEqual(建.后); // 后到的那条的「前」正好是先到的那条的「后」
    expect(改.后.cognition).toBe(行.cognition); // 库里是后到的
    expect([2, 4]).toContain(行.cognition);
  });
  it("两方各一行：上级和自评互不覆盖，各存提交那一刻的现行设置（不拷第一行）；管理侧综合分仍按本月第一行", async () => {
    await 开自评();
    await 打("组长", "甲", "上级", 分A);
    await 设公司权重(当("老板"), { cognition: 60, expertise: 10, relationship: 10, negotiation: 10, execution: 10 }, 0);
    await 打("甲", "甲", "自评", 全5(3));
    const 行们 = await raw.entSkillScore.findMany({ where: { subjectId: 人.甲 }, orderBy: { party: "asc" } });
    expect(行们.map((x) => x.party)).toEqual(["上级", "自评"]);
    expect(JSON.parse(行们[0].weights)).toEqual(全5(20));
    expect(行们[0].weightVersion).toBe(0);
    expect(JSON.parse(行们[1].weights)).toEqual({ cognition: 60, expertise: 10, relationship: 10, negotiation: 10, execution: 10 }); // 自评那一刻的现行
    expect(行们[1].weightVersion).toBe(1);
    expect((await 看("组长", "甲")).套.版本).toBe(0); // 管理侧按第一行
  });
});

describe("月份、权重快照、本人看不到上级的分", () => {
  beforeEach(async () => { await 开(); });
  it("改权重不回改旧月份：这个月已有分的人沿用第一次打分时那套，下个月用新的；综合分按快照算", async () => {
    await 打("组长", "甲", "上级", 分A);
    expect((await 看("组长", "甲")).合计).toBe(36);
    expect((await 设公司权重(当("老板"), { cognition: 60, expertise: 10, relationship: 10, negotiation: 10, execution: 10 }, 0)).ok).toBe(true);
    const 甲 = await 看("组长", "甲");
    expect(甲.合计).toBe(36); // 没回改
    expect(甲.套).toMatchObject({ 来源: "公司默认", 版本: 0, 权重: 全5(20) });
    const 乙 = await 看("老板", "乙"); // 没分的人 = 现行
    expect(乙.套).toMatchObject({ 版本: 1 });
    // 下个月：没分，标现行那套；在下个月打，用新权重 → 68
    expect((await 看("组长", "甲", 下月)).套).toMatchObject({ 版本: 1 });
    expect((await 打("组长", "甲", "上级", 分A, undefined, 下月)).ok).toBe(true);
    expect((await 看("组长", "甲", 下月)).合计).toBe(68);
    expect((await 看("组长", "甲", 现在)).合计).toBe(36); // 上个月还是 36
  });
  it("按人单独一套：快照记「单独一套」和权重本身", async () => {
    const 个人 = { cognition: 40, expertise: 15, relationship: 15, negotiation: 15, execution: 15 };
    expect((await 设个人权重(当("老板"), 人.甲, 个人, 0)).ok).toBe(true);
    await 打("组长", "甲", "上级", 分A);
    const 行 = await raw.entSkillScore.findFirstOrThrow();
    expect(行.weightSource).toBe("单独一套");
    expect(JSON.parse(行.weights)).toEqual(个人);
    expect((await 看("组长", "甲")).套.来源).toBe("单独一套");
  });
  it("只能打当月；过了月只读：按月份看旧月、按钮不给，未来月份当当月", async () => {
    await 打("组长", "甲", "上级", 分A);
    expect(await 行数()).toBe(1);
    const 上 = (await 读能力矩阵(当("组长"), 下月, 本月))!;
    expect(上).toMatchObject({ 月: 本月, 当月: false });
    const 甲 = 上.行们.find((x) => x.id === 人.甲)!;
    expect(甲.合计).toBe(36);
    expect(甲.能).toEqual({ 上级: false, 自评: false });
    // 看旧月：没分的人不拿现行权重冒充（套可显示 = false），有分的人是当时锁的那套
    expect(甲.套可显示).toBe(true);
    const 丙旧 = (await 读能力矩阵(当("老板"), 下月, 本月))!.行们.find((x) => x.id === 人.丙)!;
    expect(丙旧.套可显示).toBe(false);
    expect((await 读能力矩阵(当("老板"), 下月))!.行们.find((x) => x.id === 人.丙)!.套可显示).toBe(true); // 当月没分 = 现行，照常显示
    const 未来 = (await 读能力矩阵(当("组长"), 现在, 挪月(本月, 1)))!;
    expect(未来.月).toBe(本月);
    expect((await 读能力矩阵(当("组长"), 现在, "乱写"))!.月).toBe(本月);
    const 新月 = await 打("组长", "甲", "上级", 全5(2), undefined, 下月);
    expect(新月.ok && 新月.月).toBe(月份标签(下月));
    expect(await 行数()).toBe(2);
  });
  it("本人看不到上级给的分：自己那行只有自评；综合分在上级评参与时不给（会泄露）；上级和总管理看得到全部", async () => {
    await 开自评(70);
    await 打("组长", "甲", "上级", 全5(5));
    await 打("甲", "甲", "自评", 全5(3));
    const 自己 = await 看("甲", "甲");
    expect(自己.上级).toMatchObject({ 打分人: "组长" }); // 交了自评、上级也打了：看得到（E-1269 回改）
    expect(自己.自评).toMatchObject({ 打分人: "甲" });
    expect(自己.格子.cognition).toBe(4.4);
    expect(自己.合计).toBe(88);
    expect(自己.仅).toBeNull();
    for (const 看的 of ["组长", "大组长", "老板", "线总"] as 谁[]) {
      const r = await 看(看的, "甲");
      expect(r.上级?.分.cognition, 看的).toBe(5);
      expect(r.自评?.分.cognition, 看的).toBe(3);
      expect(r.格子.cognition, 看的).toBe(4.4);
      expect(r.合计, 看的).toBe(88);
    }
  });
  it("只有自评参与时本人看得到综合分；两边都参与、只一方打了标「仅…评」；综合分按写分时的参与方快照算，设置改了在下次写之前不变", async () => {
    await 设参与方(当("老板"), { 上级评: false, 自评: true, 上级比例: 50 });
    await 打("甲", "甲", "自评", 全5(3));
    expect((await 看("甲", "甲")).合计).toBe(60);
    await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 50 });
    const 前 = await 看("组长", "甲");
    expect(前).toMatchObject({ 仅: null, 合计: 60 }); // 还是写分时那一刻的设置，没被回改
    await 打("组长", "甲", "上级", 全5(5));
    // 参与方设置和权重一起在当月第一次有分时锁定：甲这个月是按「只有自评」锁的，之后开上级评不回改，上级的分存了但不计入比例
    expect(await 看("组长", "甲")).toMatchObject({ 仅: null, 合计: 60 });
    expect(JSON.parse((await raw.entSkillScore.findFirstOrThrow({ where: { subjectId: 人.甲, party: "自评" } })).parties)).toEqual({ 上级评: false, 自评: true, 上级比例: 50 }); // 第一行锁的
    expect(JSON.parse((await raw.entSkillScore.findFirstOrThrow({ where: { subjectId: 人.甲, party: "上级" } })).parties)).toEqual({ 上级评: true, 自评: true, 上级比例: 50 }); // 上级行存提交时的现行，管理侧仍按第一行
    await raw.entMember.update({ where: { userId: 人.丙 }, data: { managerId: 人.老板 } }); // 总管理本人是直属上级才能打
    忘掉企业版范围();
    await 打("老板", "丙", "上级", 全5(5));
    expect(await 看("老板", "丙")).toMatchObject({ 仅: "上级", 合计: 100 });
  });
  const 去身份 = (r: Awaited<ReturnType<typeof 看>>) => { const { id: _i, 名: _n, ...余 } = r; return JSON.parse(JSON.stringify(余).replaceAll(r.名, "某人")); };
  const 改法: Record<string, () => Promise<unknown>> = {
    设置没变: async () => {},
    打分后改权重: () => 设公司权重(当("老板"), { cognition: 60, expertise: 10, relationship: 10, negotiation: 10, execution: 10 }, 0),
    打分后改参与方: () => 设参与方(当("老板"), { 上级评: false, 自评: true, 上级比例: 50 }),
    打分后改比例: () => 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 40 }),
    打分后现行不含自评: () => 设参与方(当("老板"), { 上级评: true, 自评: false, 上级比例: 70 }),
  };
  for (const [名, 改] of Object.entries(改法)) {
    for (const 上级先打 of [true, false]) {
      it(`本人视角无泄露：${名}、上级${上级先打 ? "先打了" : "没打"}，本人自评前后看自己那行（当月、旧月）与对照同事去掉姓名 id 后逐字相同`, async () => {
        await 开自评(70);
        if (上级先打) await 打("组长", "甲", "上级", 全5(5));
        await 改();
        const 拍 = async (标: string) => {
          for (const [时钟, 月] of (上级先打 ? [[现在, undefined]] : [[现在, undefined], [下月, 本月]]) as readonly (readonly [Date, string | undefined])[]) {
            expect(去身份(await 看("甲", "甲", 时钟, 月)), `${名} ${标} ${月 ?? "当月"}`).toEqual(去身份(await 看("乙", "乙", 时钟, 月)));
          }
        };
        // 自评关着（或交了自评）时本人就看得到上级的分，那几格和没打的对照同事本来就不同，只比还看不见的那几格
        const 自评关了 = 名 === "打分后改参与方" || 名 === "打分后现行不含自评";
        if (!(上级先打 && 自评关了)) await 拍("自评前");
        const 甲结果 = await 打("甲", "甲", "自评", 全5(3));
        const 乙结果 = await 打("乙", "乙", "自评", 全5(3));
        expect(甲结果, `${名} 自评结果`).toEqual(乙结果); // 允许与否、提示的话都和上级打没打无关
        if (!上级先打) await 拍("自评后");
        else if (!自评关了) expect((await 看("甲", "甲"))!.上级?.分).toEqual(全5(5)); // 交了自评：看得到
        if (!上级先打 || 自评关了 === false) { if (!上级先打) expect(JSON.stringify(await 读能力矩阵(当("甲"), 现在))).not.toContain(人.组长); }
      });
    }
  }
  it("本人自评存的是提交那一刻的现行设置：上级先打后改权重 / 参与方 / 比例，自评行用新的；旧月没有任何分的人「本月按」显示「—」", async () => {
    await 开自评(70);
    await 打("组长", "甲", "上级", 全5(5));
    await 设公司权重(当("老板"), { cognition: 60, expertise: 10, relationship: 10, negotiation: 10, execution: 10 }, 0);
    await 设参与方(当("老板"), { 上级评: false, 自评: true, 上级比例: 50 });
    expect((await 打("甲", "甲", "自评", 全5(3))).ok).toBe(true);
    const 自行 = await raw.entSkillScore.findFirstOrThrow({ where: { subjectId: 人.甲, party: "自评" } });
    expect(自行.weightVersion).toBe(1);
    expect(JSON.parse(自行.parties)).toEqual({ 上级评: false, 自评: true, 上级比例: 50 });
    const 上行 = await raw.entSkillScore.findFirstOrThrow({ where: { subjectId: 人.甲, party: "上级" } });
    expect(上行.weightVersion).toBe(0);
    expect(JSON.parse(上行.parties)).toEqual({ 上级评: true, 自评: true, 上级比例: 70 });
    // 管理侧仍按本月第一行（上级那行）
    const 组长看 = await 看("组长", "甲");
    expect(组长看.套.版本).toBe(0);
    expect(组长看.本月按).toBe("上级评 70% + 自评 30%");
    // 旧月没有任何分的人 = 「—」；本人旧月只有上级分也是「—」（和没人打过一样）
    expect((await 看("老板", "乙", 下月, 本月)).本月按).toBe("—");
    expect((await 看("乙", "乙", 下月, 本月)).本月按).toBe("—");
    expect((await 看("老板", "乙")).本月按).toBe("仅自评"); // 当月没分 = 现行设置
    expect((await 看("甲", "甲", 下月, 本月)).本月按).toBe("上级评 70% + 自评 30%"); // 过了月本人看得到整月（含上级打的那行锁的设置）
  });
  it("上级先按 70/30 打分、之后改成「仅自评」、本人再自评：两侧各按各的设置，综合分不同、文案各自说得通", async () => {
    await 开自评(70);
    await 打("组长", "甲", "上级", 全5(5));
    await 设参与方(当("老板"), { 上级评: false, 自评: true, 上级比例: 70 });
    expect((await 打("甲", "甲", "自评", 全5(3))).ok).toBe(true);
    // 上级侧（管理侧）按本月第一行：70/30 加权 = 0.7 x 100 + 0.3 x 60
    const 上侧 = await 看("组长", "甲");
    expect(上侧.本月按).toBe("上级评 70% + 自评 30%");
    expect(上侧.合计).toBe(88);
    // 本人侧只认自己的自评行：提交那一刻是「仅自评」，综合分 = 自评分，不露上级打过
    const 本人侧 = await 看("甲", "甲");
    // E-1269 回改：现在自评关着（只剩自评参与已不需要先交自评），本人交了自评又看得到上级的分：和上级侧一样按本月第一行
    expect(本人侧.本月按).toBe("上级评 70% + 自评 30%");
    expect(本人侧.合计).toBe(88);
  });
  it("参与方当月第一次有分就锁：矩阵每行写明本月按哪种算，后打但不计入的那一方标「不计入」；本人行不显示上级那份的有无", async () => {
    // 先自评、锁「仅自评」，之后开上级评：上级的分存着但不计入
    await 设参与方(当("老板"), { 上级评: false, 自评: true, 上级比例: 50 });
    await 打("甲", "甲", "自评", 全5(3));
    await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 70 });
    expect((await 看("老板", "乙")).本月按).toBe("上级评 70% + 自评 30%"); // 没分的人 = 现行设置
    await 打("组长", "甲", "上级", 全5(5));
    const 组长看 = await 看("组长", "甲");
    expect(组长看.本月按).toBe("仅自评");
    expect(组长看.上级).toMatchObject({ 不计入: true });
    expect(组长看.自评).toMatchObject({ 不计入: false });
    expect(组长看.合计).toBe(60);
    const 本人看 = await 看("甲", "甲");
    expect(本人看.本月按).toBe("仅自评");
    expect(本人看.自评).toMatchObject({ 不计入: false });
    expect(本人看.上级).toMatchObject({ 不计入: true }); // 交了自评、上级也打了：看得到，写明不计入
    expect(本人看.合计).toBe(60);
    // 反过来：先上级、锁「仅上级评」，之后甲自评：自评存着但不计入；上级看得到、本人自己那份写明不计入
    await raw.entMember.update({ where: { userId: 人.丙 }, data: { managerId: 人.老板 } }); // 总管理本人是直属上级才能打
    忘掉企业版范围();
    await 设参与方(当("老板"), { 上级评: true, 自评: false, 上级比例: 50 });
    await 打("老板", "丙", "上级", 全5(4)); // 丙这个月锁「仅上级评」
    await 设参与方(当("老板"), { 上级评: true, 自评: true, 上级比例: 70 });
    const 丙自评前 = await 看("丙", "丙");
    expect(丙自评前.本月按).toBe("上级评 70% + 自评 30%"); // 自评前看到的是现行设置，推不出上级已打
    await 打("丙", "丙", "自评", 全5(2));
    const 丙上 = await 看("老板", "丙");
    expect(丙上).toMatchObject({ 本月按: "仅上级评", 合计: 80 });
    expect(丙上.自评).toMatchObject({ 不计入: true });
    expect(丙上.上级).toMatchObject({ 不计入: false });
    // 本人自评行存的是提交那一刻的现行设置（上级评 70% + 自评 30%），和上级打没打无关：本人行不写「仅上级评」
    const 丙自己 = await 看("丙", "丙");
    // 交了自评、上级也打了：本人看得到整月，和上级侧一样按本月第一行（仅上级评），自评写明不计入
    expect(丙自己.本月按).toBe("仅上级评");
    expect(丙自己.自评).toMatchObject({ 不计入: true });
    expect(丙自己.合计).toBe(80);
    expect(丙自己.格子.cognition).toBe(4);
    expect(丙自己.上级).toMatchObject({ 不计入: false });
  });
  it("销售看矩阵只有自己一行，别人的分一个也不出现", async () => {
    await 打("组长", "甲", "上级", 全5(5));
    await 打("老板", "乙", "上级", 全5(2));
    const d = (await 读能力矩阵(当("乙"), 现在))!;
    expect(d.行们.map((x) => x.id)).toEqual([人.乙]);
    expect(d.行们[0].上级).toBeNull();
    expect(JSON.stringify(d)).not.toContain(人.组长);
  });
});

describe("入口清单（源码守）：AI / 导出不碰存分表；写入口只有一个", () => {
  const 读 = (p: string) => fs.readFileSync(path.resolve(__dirname, "..", p), "utf8");
  const 递归 = (dir: string): string[] => fs.readdirSync(path.resolve(__dirname, "..", dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? 递归(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  it("首页 AI（src/lib/agent）没有任何一处读 / 写能力分：关着开着都不出现", () => {
    for (const f of 递归("src/lib/agent")) expect(读(f), f).not.toMatch(/EntSkillScore|entSkillScore|skill-score|能力打分/);
  });
  it("个人资产导出白名单不含存分表；存分表不进团队同步", async () => {
    expect(读("src/lib/enterprise/personal-export-whitelist.ts")).not.toContain("EntSkillScore");
    const { 不同步表 } = await import("@/lib/sync/tables");
    expect(不同步表).toContain("EntSkillScore");
  });
  it("只有 skill-score-entry.ts 写存分表；动作文件只转调它；迁移只加表不建外键", () => {
    const 写的: string[] = [];
    for (const f of 递归("src")) if (!f.startsWith("src/generated") && /\.(ts|tsx)$/.test(f) && /entSkillScore\.(create|update|upsert|delete)/.test(读(f))) 写的.push(f.replace(/\\/g, "/"));
    expect(写的).toEqual(["src/packs/coach/lib/skill-score-entry.ts"]);
    expect(读("src/packs/coach/ui/skill-score/actions.ts")).toContain("提交分数(await requireUser()");
    const 迁 = 读("migrations/20261213100000-ent-skill-score.sql");
    expect(迁).toContain('CREATE TABLE IF NOT EXISTS "EntSkillScore"');
    expect(迁).not.toMatch(/FOREIGN KEY|REFERENCES|DROP|ALTER/i);
  });
  it("存分走仓库的「查完再写」（排队 10 秒、撞库忙重来），不再直接开事务（默认排队 2 秒会误报）；seed 脚本先写 undo 再改设置不在仓库里，由实操单查", () => {
    const 录入 = 读("src/packs/coach/lib/skill-score-entry.ts");
    expect(录入).toContain('import { 查完再写 } from "@/lib/check-then-write"');
    expect(录入).toContain("await 查完再写(async (tx) =>");
    expect(录入).not.toMatch(/\$transaction/);
  });
  it("文案：设置页说清权重怎么沿用；页头 / 权重列按旧月和本人两种情况写（源码断言，真页由脚本实操看）", () => {
    const 卡 = 读("src/packs/coach/ui/settings/SkillScoreCard.tsx");
    expect(卡).toContain("这个月所有人（打过的、没打的）仍用原来那一套");
    expect(卡).toContain("两边都开时的上级占比从下个月起生效");
    expect(卡).not.toContain("现在还不按月保存");
    expect(卡).not.toContain("打分录入随后上线");
    const 页 = 读("src/app/(app)/skill-score/page.tsx");
    expect(页).toContain("交了自评才能看到上级的分");
    expect(页).toContain("套可显示");
    expect(页).toContain("本月按：{r.本月按}");
    expect(页).toContain("本月不计入综合分");
    expect(页).toMatch(/数据\.当月 \? `\$\{谁评\} · ` : ""/); // 看旧月不写现行比例
  });
});
