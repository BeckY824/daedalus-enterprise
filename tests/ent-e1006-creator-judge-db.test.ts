/**
 * 总表 ID：P-线索-07（创建人代判及选项限制）、P-线索-08（兜底三支）、P-线索-05（30/60/90 节拍）。
 * E-1006 创建人代判，库级用例（lib/project/lead-verify-creator.ts 的 创建人代判 / 我能代判，加上 lead-verify-timeout.ts 的 30/60/90 扫描，全走真库）。
 * 时钟全部固定注入（2000 年周一，北京时间），期望值按输入的起点推算，不依赖真实日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";


import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 销售初判, 市场复核, 销售终验 } from "@/lib/project/lead-verify";
import { 必填叫法 } from "@/lib/biz-core/required";
import { 读组织 } from "@/lib/biz-core/org";
import { 等我复核的 } from "@/lib/biz-core/market-detail-db";
import { 创建人代判, 我能代判, 步起点, type 验证钟步 } from "@/lib/project/lead-verify-creator";
import { 验证时限扫一遍, 验证时限通知种类, 补发生效key } from "@/lib/flows/lead-verify-timeout";
import { 验证时限生效key, 初判计时生效key, 九十拍生效key } from "@/lib/project-core/lead-verify-timeout";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";

type 人 = { id: string; role: string };
const 京 = (s: string) => new Date(`${s}:00+08:00`);
const 周一 = "2000-03-06";
const 起 = 京(`${周一} 10:00`);
const 分 = 60_000;
const 后 = (n: number, 从: Date = 起) => new Date(从.getTime() + n * 分);

describe("P-线索-07 E-1006 创建人代判（库级）", () => {
  let 老板: 人, 总管: 人, 市管: 人, 市员: 人, 乙: 人, 销管: 人;
  let 客户: string;

  async function 建人(key: string, role: string, bizRole: string, 补: { managerId?: string | null; active?: boolean } = {}): Promise<人> {
    const u = await prisma.user.create({ data: { email: key, name: key, title: "", role, password: "x", active: 补.active ?? true } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: 补.managerId ?? null } });
    return { id: u.id, role };
  }
  let 序 = 0;
  /** 重复咨询线索：停在线索验证，负责人乙；创建人默认市员；起 = 建出来的时刻 */
  const 项目 = async (补: Record<string, unknown> = {}) =>
    (await prisma.project.create({ data: { name: `重复咨询项${++序}`, customerId: 客户, ownerId: 乙.id, creatorId: 市员.id, node: "线索验证", source: "repeat-inquiry", createdAt: 起, demandStatus: "有需求", ...补 } })).id;
  const 现 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
  const 状态 = (id: string) => prisma.entLeadVerify.findUniqueOrThrow({ where: { projectId: id } });
  const 痕们 = (id: string) => prisma.entLeadVerifyLog.findMany({ where: { projectId: id }, orderBy: { at: "asc" } });
  const 收到 = (userId: string, 标题头: string) => prisma.entNotice.count({ where: { userId, kind: 验证时限通知种类, title: { startsWith: 标题头 } } });
  const 代判通知 = (userId: string) => prisma.entNotice.count({ where: { userId, title: { startsWith: "线索验证已由" } } });

  // 通知的 createdAt 是真实时钟：每扫一遍把这一遍新记的通知改成模拟的那一刻（同 ent-lead-verify-timeout.test.ts）
  const 扫 = async (时: Date) => {
    const 旧 = new Set((await prisma.entNotice.findMany({ select: { id: true } })).map((n) => n.id));
    const r = await 验证时限扫一遍(时);
    const 新 = (await prisma.entNotice.findMany({ select: { id: true } })).map((n) => n.id).filter((i) => !旧.has(i));
    if (新.length) await prisma.entNotice.updateMany({ where: { id: { in: 新 } }, data: { createdAt: 时 } });
    return r;
  };
  /** 从 从 起扫 30 / 60 / 90 三拍，返回 90 拍发出的时刻 */
  const 扫到90 = async (从: Date) => { for (const n of [30, 60, 90]) await 扫(后(n, 从)); return 后(90, 从); };
  /** 市场复核 / 销售终验 用真实时钟写 reviewedAt / ackedAt，改回注入的时刻 */
  const 改起 = (id: string, data: { reviewedAt?: Date; ackedAt?: Date }) => prisma.entLeadVerify.update({ where: { projectId: id }, data });
  /** 乙判无效 → 等市场复核（起点 = 初判那一刻） */
  const 初判无效 = async (id: string, 时: Date = 起) => {
    expect((await 销售初判(乙, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }, 时)).ok).toBe(true);
  };
  const 错 = (r: { ok: boolean; error?: string }) => (r.ok ? "" : r.error ?? "");

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    await setSetting(超时转生效key, "2000-01-01T00:00:00.000Z");
    await setSetting(验证时限生效key, "2000-01-01T00:00:00.000Z");
    await setSetting(初判计时生效key, "2000-01-01T00:00:00.000Z");
    await setSetting(九十拍生效key, "2000-01-01T00:00:00.000Z");
    await setSetting(补发生效key, new Date(0).toISOString());
    vi.stubEnv("CRM_ENTERPRISE", "1");
    老板 = await 建人("boss", "ADMIN", "director");
    总管 = await 建人("director", "SALES", "director");
    市管 = await 建人("mkt-mgr", "SALES", "marketing_mgr");
    市员 = await 建人("mkt", "SALES", "channel_ops", { managerId: 市管.id });
    销管 = await 建人("sales-mgr", "MANAGER", "sales_mgr");
    乙 = await 建人("yi", "SALES", "sales", { managerId: 销管.id });
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id, contacts: { create: { name: "甲联系人", phone: "13900001234", isPrimary: true } } } })).id;
  });
  afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

  describe("P-线索-07 销售初判：创建人代判（创建人 = 市员）", () => {
    it("90 分钟前不能代判，到了才能；90 拍的通知只给代判人（创建人）", async () => {
      const id = await 项目();
      await 扫(后(30)); await 扫(后(60));
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: true }, 后(89)))).toContain("还没到 90 分钟");
      expect(await 我能代判(市员.id, id, 后(89))).toBeNull();
      expect(await 收到(市员.id, "线索验证请你代判")).toBe(0);
      const t90 = await 扫到90(起);
      expect(await 收到(市员.id, "线索验证请你代判")).toBe(1);
      expect(await 收到(乙.id, "线索验证请你代判")).toBe(0); // 被等的人不收「请你代判」
      expect(await 收到(乙.id, "线索验证待处理")).toBe(2); // 30 / 60 两拍
      expect(await 我能代判(市员.id, id, t90)).toEqual({ 步: "销售初判", 称: "创建人", 选项: ["有效", "无效"], 缺项: [] });
      expect((await 创建人代判(市员, id, "销售初判", { 有效: true }, t90)).ok).toBe(true);
    });

    it("非代判人被拒：被等的销售本人、市场管理、总管理、销售管理都不行", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      for (const 谁 of [乙, 市管, 总管, 老板, 销管]) {
        expect(错(await 创建人代判(谁, id, "销售初判", { 有效: true }, t90))).toContain("只有被指定的代判人");
        expect(await 我能代判(谁.id, id, t90)).toBeNull();
      }
      expect((await 现(id)).node).toBe("线索验证");
    });

    it("选项限制：只能有效 / 无效（不能还需培育）；无效要原因；有效推进程，无效交市场复核", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      expect(错(await 创建人代判(市员, id, "销售初判", {}, t90))).toContain("只能选有效或无效");
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: "还需培育" as unknown as boolean }, t90))).toContain("只能选有效或无效");
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: false }, t90))).toContain("无效原因");
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: false, invalidReason: "   " }, t90))).toContain("无效原因");
      expect(await 痕们(id)).toHaveLength(0); // 被拒的一次都没写
      expect((await 创建人代判(市员, id, "销售初判", { 有效: false, invalidReason: "联系方式无效", 说明: "电话停机" }, t90)).ok).toBe(true);
      const v = await 状态(id);
      expect(v.verdict).toBe("初验无效");
      expect(v.pending).toBe("市场复核");
      expect(v.verifiedById).toBe(市员.id);
      expect(v.invalidReason).toBe("联系方式无效");
      const 有效id = await 项目();
      const t = await 扫到90(起);
      expect((await 创建人代判(市员, 有效id, "销售初判", { 有效: true }, t)).ok).toBe(true);
      expect((await 现(有效id)).node).not.toBe("线索验证");
      expect((await 状态(有效id)).verdict).toBe("有效线索");
    });

    it("已判后不能再代判（也不能被等的销售再判）；代判记录写「创建人代判」，被等的人和他的上级收到通知", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      expect((await 创建人代判(市员, id, "销售初判", { 有效: true, 说明: "客户电话里确认了需求" }, t90)).ok).toBe(true);
      const 痕 = await 痕们(id);
      expect(痕).toHaveLength(1);
      expect(痕[0]).toMatchObject({ step: "销售初判", verdict: "有效", note: "创建人代判：客户电话里确认了需求", userId: 市员.id });
      expect((await 状态(id)).verifyNote).toBe("创建人代判：客户电话里确认了需求");
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: false, invalidReason: "联系方式无效" }, 后(100)))).toContain("已经不在「线索验证」");
      expect(await 我能代判(市员.id, id, 后(100))).toBeNull();
      expect(await 代判通知(乙.id)).toBe(1);
      expect(await 代判通知(销管.id)).toBe(1); // 乙的直属上级
      expect(await 代判通知(市员.id)).toBe(0); // 点按钮的人自己不收
      expect(await 痕们(id)).toHaveLength(1);
    });

    it("销售本人先判了，代判人再点被拒", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      expect((await 销售初判(乙, id, "有效", {}, 后(95))).ok).toBe(true);
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: true }, t90))).not.toBe("");
      expect(await 痕们(id)).toHaveLength(1);
      expect((await 痕们(id))[0].userId).toBe(乙.id);
    });
  });

  describe("P-线索-07 市场复核：创建人 / 兜底代判", () => {
    it("创建人和他的上级都是被等的复核人 → 兜底交总管理（称「总管理代判」）；初判人不能代判；无效要原因；有效回销售终验", async () => {
      const id = await 项目();
      await 初判无效(id);
      const t90 = await 扫到90(起);
      expect(await 收到(总管.id, "线索验证请你代判")).toBe(1);
      expect(await 收到(老板.id, "线索验证请你代判")).toBe(1);
      expect(await 收到(市员.id, "线索验证请你代判")).toBe(0);
      expect(await 收到(市管.id, "线索验证请你代判")).toBe(0);
      for (const 谁 of [市员, 市管, 乙, 销管]) expect(错(await 创建人代判(谁, id, "市场复核", { 有效: true }, t90))).toContain("只有被指定的代判人");
      expect(错(await 创建人代判(总管, id, "市场复核", { 有效: false }, t90))).toContain("无效原因");
      expect(错(await 创建人代判(总管, id, "市场复核", { 有效: undefined }, t90))).toContain("只能选有效或无效");
      expect((await 状态(id)).pending).toBe("市场复核");
      expect((await 创建人代判(总管, id, "市场复核", { 有效: true, 说明: "核过了" }, t90)).ok).toBe(true);
      const v = await 状态(id);
      expect(v.pending).toBe("销售终验");
      expect(v.reviewedById).toBe(总管.id);
      expect(v.reviewNote).toBe("总管理代判：核过了");
      expect((await 痕们(id)).at(-1)).toMatchObject({ step: "市场复核", verdict: "有效", note: "总管理代判：核过了", userId: 总管.id });
      // 被等的复核人（市员、市管）和他们的上级收到代判通知
      expect(await 代判通知(市员.id)).toBe(1);
      expect(await 代判通知(市管.id)).toBe(1);
      expect(await 代判通知(老板.id)).toBe(0); // 另一位总管理既不是被等的人、也不是其上级，不收
    });

    it("复核判无效：写原因后线索流失，记录写代判人称", async () => {
      const id = await 项目();
      await 初判无效(id);
      const t90 = await 扫到90(起);
      expect((await 创建人代判(老板, id, "市场复核", { 有效: false, invalidReason: "联系方式无效", 说明: "两次核对都空号" }, t90)).ok).toBe(true);
      expect((await 现(id)).result).toBe("线索流失");
      expect((await 状态(id)).verdict).toBe("无效线索");
      expect((await 痕们(id)).at(-1)).toMatchObject({ step: "市场复核", note: "总管理代判：两次核对都空号", userId: 老板.id });
      expect(错(await 创建人代判(老板, id, "市场复核", { 有效: true }, 后(120)))).not.toBe("");
    });

    it("创建人即被等者 → 交直属上级（上级不是复核人）：创建人的上级是总管（不是市场管理）", async () => {
      const 市员二 = await 建人("mkt2", "SALES", "channel_ops", { managerId: 总管.id });
      const id = await 项目({ creatorId: 市员二.id });
      await 初判无效(id);
      const t90 = await 扫到90(起);
      expect(await 收到(总管.id, "线索验证请你代判")).toBe(1);
      expect(await 收到(老板.id, "线索验证请你代判")).toBe(0);
      expect(错(await 创建人代判(市员二, id, "市场复核", { 有效: true }, t90))).toContain("只有被指定的代判人");
      expect(错(await 创建人代判(老板, id, "市场复核", { 有效: true }, t90))).toContain("只有被指定的代判人");
      expect((await 创建人代判(总管, id, "市场复核", { 有效: true }, t90)).ok).toBe(true);
      expect((await 痕们(id)).at(-1)?.note).toBe("直属上级代判");
    });
  });

  describe("P-线索-07 销售终验：只能接受复核", () => {
    it("创建人代判只能接受复核；选无效 / 异议都被拒；接受后推进程、记录写创建人代判", async () => {
      const id = await 项目();
      await 初判无效(id);
      expect((await 市场复核(市管, id, true)).ok).toBe(true);
      const 复核时 = 后(40);
      await 改起(id, { reviewedAt: 复核时 });
      const t90 = await 扫到90(复核时);
      expect(await 收到(市员.id, "线索验证请你代判")).toBe(1);
      expect(错(await 创建人代判(市员, id, "销售终验", { 有效: false }, t90))).toContain("只能接受复核");
      expect(错(await 创建人代判(市员, id, "销售终验", { 有效: true }, t90))).toContain("只能接受复核");
      expect(错(await 创建人代判(市员, id, "销售终验", { 接受: false, 说明: "我觉得无效" }, t90))).toContain("只能接受复核");
      expect(错(await 创建人代判(乙, id, "销售终验", { 接受: true }, t90))).toContain("只有被指定的代判人");
      expect(await 我能代判(市员.id, id, t90)).toEqual({ 步: "销售终验", 称: "创建人", 选项: ["接受复核"], 缺项: [] });
      expect((await 状态(id)).pending).toBe("销售终验");
      expect((await 创建人代判(市员, id, "销售终验", { 接受: true }, t90)).ok).toBe(true);
      expect((await 现(id)).node).not.toBe("线索验证");
      const v = await 状态(id);
      expect(v).toMatchObject({ salesAck: "接受复核", verdict: "有效线索", finalResult: "有效线索", pending: null });
      expect((await 痕们(id)).at(-1)).toMatchObject({ step: "销售终验", verdict: "接受复核", note: "创建人代判", userId: 市员.id });
      expect(错(await 创建人代判(市员, id, "销售终验", { 接受: true }, 后(200, 复核时)))).not.toBe("");
      expect(await 代判通知(乙.id)).toBe(1);
      expect(await 代判通知(销管.id)).toBe(1);
    });
  });

  describe("P-线索-07 总管理终判：只再提醒一次，不能代判（P-线索-05 的 90 拍）", () => {
    it("90 分钟只给总管理再提醒一次（不叫代判），之后不再发；任何人（含总管理、创建人）都不能代判", async () => {
      const id = await 项目();
      await 初判无效(id);
      expect((await 市场复核(市管, id, true)).ok).toBe(true);
      await 改起(id, { reviewedAt: 后(40) });
      expect((await 销售终验(乙, id, false, "坚持无效")).ok).toBe(true);
      const 异议时 = 后(80);
      await 改起(id, { ackedAt: 异议时 });
      expect((await 状态(id)).pending).toBe("总管理终判");
      const t90 = await 扫到90(异议时);
      for (const 谁 of [老板, 总管]) {
        expect(await 收到(谁.id, "线索验证待处理")).toBe(3); // 30 / 60 / 90 各一条
        expect(await 收到(谁.id, "线索验证请你代判")).toBe(0);
      }
      const 正文 = await prisma.entNotice.findMany({ where: { userId: 老板.id, dedupeKey: { endsWith: ":90" } }, select: { body: true } });
      expect(正文).toHaveLength(1);
      expect(正文[0].body).toContain("这一步创建人不能代判");
      // 之后不管多晚都不再发
      const 之前 = await prisma.entNotice.count();
      for (const t of [后(200, 异议时), 后(24 * 60, 异议时), 后(48 * 60, 异议时)]) expect((await 扫(t)).提醒).toBe(0);
      expect(await prisma.entNotice.count()).toBe(之前);
      for (const 谁 of [老板, 总管, 市员, 市管, 乙]) {
        expect(错(await 创建人代判(谁, id, "总管理终判", { 有效: true }, t90))).toContain("管理员最终确认这一步不能代判");
        expect(await 我能代判(谁.id, id, t90)).toBeNull();
      }
      expect((await 状态(id)).pending).toBe("总管理终判");
    });
  });

  describe("P-线索-08 兜底三支（走完整库）", () => {
    it("创建人停用（离职）→ 交离职前的直属上级（在职）：初判步，称「直属上级代判」，通知只给上级", async () => {
      const 离 = await 建人("mkt-gone", "SALES", "channel_ops", { managerId: 市管.id, active: false });
      const id = await 项目({ creatorId: 离.id });
      const t90 = await 扫到90(起);
      expect(await 收到(市管.id, "线索验证请你代判")).toBe(1);
      expect(await 收到(总管.id, "线索验证请你代判")).toBe(0);
      expect(await 我能代判(市管.id, id, t90)).toMatchObject({ 步: "销售初判", 称: "直属上级" });
      expect(错(await 创建人代判(总管, id, "销售初判", { 有效: true }, t90))).toContain("只有被指定的代判人");
      expect(错(await 创建人代判(离, id, "销售初判", { 有效: true }, t90))).not.toBe("");
      expect((await 创建人代判(市管, id, "销售初判", { 有效: true }, t90)).ok).toBe(true);
      expect((await 痕们(id))[0]).toMatchObject({ note: "直属上级代判", userId: 市管.id });
    });

    it("创建人离职、离职前的上级也离职 / 没有上级 → 交总管理（两位都收，任一位能代判，称「总管理代判」）", async () => {
      const 上也走 = await 建人("boss-gone", "SALES", "marketing_mgr", { active: false });
      const 离甲 = await 建人("gone-a", "SALES", "channel_ops", { managerId: 上也走.id, active: false });
      const 离乙 = await 建人("gone-b", "SALES", "channel_ops", { active: false });
      const a = await 项目({ creatorId: 离甲.id });
      const b = await 项目({ creatorId: 离乙.id });
      await 扫到90(起);
      for (const 谁 of [老板, 总管]) expect(await 收到(谁.id, "线索验证请你代判")).toBe(2);
      expect(await 收到(市管.id, "线索验证请你代判")).toBe(0);
      expect(await 我能代判(老板.id, a, 后(90))).toMatchObject({ 称: "总管理" });
      expect((await 创建人代判(老板, a, "销售初判", { 有效: true }, 后(90))).ok).toBe(true);
      expect((await 痕们(a))[0]).toMatchObject({ note: "总管理代判", userId: 老板.id });
      expect((await 创建人代判(总管, b, "销售初判", { 有效: true, 说明: "兜底" }, 后(90))).ok).toBe(true);
      expect((await 痕们(b))[0]).toMatchObject({ note: "总管理代判：兜底", userId: 总管.id });
    });

    it("创建人就是被等的销售本人 → 交他的直属上级；上级也没有 → 总管理", async () => {
      const 有上级 = await 项目({ creatorId: 乙.id });
      const 丙 = await 建人("bing", "SALES", "sales");
      const 丙客户 = (await prisma.customer.create({ data: { name: "客户丙", phone: "", salesOwnerId: 丙.id, contacts: { create: { name: "丙联系人", phone: "13900005678", isPrimary: true } } } })).id;
      const 无上级 = await 项目({ creatorId: 丙.id, ownerId: 丙.id, customerId: 丙客户 });
      await 扫到90(起);
      expect(await 收到(销管.id, "线索验证请你代判")).toBe(1);
      expect(await 收到(乙.id, "线索验证请你代判")).toBe(0);
      expect(await 收到(丙.id, "线索验证请你代判")).toBe(0);
      for (const 总 of [老板, 总管]) expect(await 收到(总.id, "线索验证请你代判")).toBe(1); // 只有「无上级」那条
      expect(错(await 创建人代判(乙, 有上级, "销售初判", { 有效: true }, 后(90)))).toContain("只有被指定的代判人");
      expect(错(await 创建人代判(老板, 有上级, "销售初判", { 有效: true }, 后(90)))).toContain("只有被指定的代判人");
      expect((await 创建人代判(销管, 有上级, "销售初判", { 有效: true }, 后(90))).ok).toBe(true);
      expect((await 痕们(有上级))[0]).toMatchObject({ note: "直属上级代判", userId: 销管.id });
      expect(错(await 创建人代判(丙, 无上级, "销售初判", { 有效: true }, 后(90)))).toContain("只有被指定的代判人");
      expect((await 创建人代判(老板, 无上级, "销售初判", { 有效: true }, 后(90))).ok).toBe(true);
      expect((await 痕们(无上级))[0]).toMatchObject({ note: "总管理代判", userId: 老板.id });
    });
  });

  describe("P-线索-07 其它守门", () => {
    it("不在验证 / 项目不存在 / 步对不上都被拒；非法的步被拒", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      expect(错(await 创建人代判(市员, "没这条", "销售初判", { 有效: true }, t90))).toContain("已经不在");
      expect(错(await 创建人代判(市员, id, "市场复核", { 有效: true }, t90))).not.toBe(""); // 线索在等初判，不是复核
      expect(错(await 创建人代判(市员, id, "销售终验", { 接受: true }, t90))).not.toBe("");
      expect(错(await 创建人代判(市员, id, "撤回验证" as unknown as 验证钟步, { 有效: true }, t90))).toContain("不能代判");
      expect((await 现(id)).node).toBe("线索验证");
    });

    it("90 拍的通知时刻在起点之前（旧一轮遗留）不算：撤回重判后重新计", async () => {
      const id = await 项目();
      await 扫到90(起);
      // 手造一条更晚的起点：验证行刷新（updatedAt 在 90 拍之后）= 新一轮，旧的 90 通知不能当这一轮的
      await prisma.entLeadVerify.create({ data: { projectId: id, verdict: "暂未判定" } });
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: true }, 后(91)))).not.toBe("");
    });
  });
  describe("P-线索-07 审后必改 A（12-07）", () => {
    it("P-线索-07 代判初判「有效」与负责人判「无效」撞车：负责人先抢到，代判返回已被别人判过，节点不动、不写日志", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      vi.stubEnv("CRM_READ_POOL", "0"); // 只读通道开着时 findFirst 走另外的连接、绕过 spyOn，注入点就不会触发（afterEach 里 unstubAllEnvs 还原）
      // 代判读完当前状态、核 90 通知的当口，负责人判了无效
      const 原 = prisma.entNotice.findFirst.bind(prisma.entNotice);
      const spy = vi.spyOn(prisma.entNotice, "findFirst").mockImplementationOnce(((...a: Parameters<typeof 原>) => (async () => {
        expect((await 销售初判(乙, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }, t90)).ok).toBe(true);
        return 原(...a);
      })()) as typeof 原);
      const r = await 创建人代判(市员, id, "销售初判", { 有效: true }, t90);
      spy.mockRestore();
      expect(错(r)).toContain("已被别人判过");
      expect((await 现(id)).node).toBe("线索验证"); // 节点没被推走
      const v = await 状态(id);
      expect(v.verdict).toBe("初验无效");
      expect(v.verifiedById).toBe(乙.id);
      const 痕 = await 痕们(id);
      expect(痕).toHaveLength(1);
      expect(痕[0].userId).toBe(乙.id);
    });

    it("P-线索-07 负责人已把节点推到线索推进但还没写判定时代判：返回已被别人判过，不发代判通知、不写日志", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      vi.stubEnv("CRM_READ_POOL", "0"); // 同上
      // 代判核 90 通知的当口，节点已被推到目标节点（改节点 遇到已在目标节点会直接回 ok、不跑同事务）
      const 原 = prisma.entNotice.findFirst.bind(prisma.entNotice);
      const spy = vi.spyOn(prisma.entNotice, "findFirst").mockImplementationOnce(((...a: Parameters<typeof 原>) => (async () => {
        await prisma.project.update({ where: { id }, data: { node: "线索推进" } });
        return 原(...a);
      })()) as typeof 原);
      const r = await 创建人代判(市员, id, "销售初判", { 有效: true }, t90);
      spy.mockRestore();
      expect(错(r)).toContain("已被别人判过");
      expect(await 代判通知(乙.id)).toBe(0);
      expect(await 代判通知(销管.id)).toBe(0);
      expect(await 痕们(id)).toHaveLength(0);
    });

    it("P-线索-07 并入重新起算后，旧一轮的 90 通知不能放行代判；新一轮的 90 通知发出后才能", async () => {
      const id = await 项目();
      await 扫到90(起); // 旧一轮：起点 = 起，90 拍已发
      const 重起 = 后(200);
      await prisma.entProjectMergeRequest.create({ data: {
        fromProjectId: id, fromOwnerId: 乙.id, intoProjectId: "别的项目", intoOwnerId: 乙.id, customerId: 客户, byUserId: 乙.id,
        confirmerRole: "系统管理员", status: "已撤回", snapshot: "{}", at: 后(100), expiresAt: 后(10000), endedAt: 重起,
      } });
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: true }, 后(210)))).toContain("还没到 90 分钟");
      expect(await 我能代判(市员.id, id, 后(210))).toBeNull();
      const t90 = await 扫到90(重起);
      expect(await 收到(市员.id, "线索验证请你代判")).toBe(2); // 旧一轮 1 条 + 新一轮 1 条
      expect(await 我能代判(市员.id, id, t90)).not.toBeNull();
      expect((await 创建人代判(市员, id, "销售初判", { 有效: true }, t90)).ok).toBe(true);
    });

    it("P-线索-07 系统推节点的留痕备注带「X 代判」，验证日志照记真人；代判通知链到「待复核的线索」、结果通知直达线索验证面板", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      expect((await prisma.entNotice.findFirst({ where: { dedupeKey: { endsWith: ":90" } } }))?.link).toBe("/projects#verify-inbox");
      expect((await 创建人代判(市员, id, "销售初判", { 有效: true }, t90)).ok).toBe(true);
      const 节点痕 = await prisma.projectNodeLog.findMany({ where: { projectId: id }, orderBy: { at: "desc" } });
      expect(节点痕[0].reason).toContain("mkt（创建人）代判");
      expect((await 痕们(id))[0].userId).toBe(市员.id);
      const 通 = await prisma.entNotice.findFirst({ where: { title: { startsWith: "线索验证已由" } } });
      expect(通?.link).toBe(`/projects/${id}?card=lead-verify#lead-verify`);
    });

    it("P-线索-07 创建人（市场）代判初判无效 → 复核名单排除他：他不能复核、不能再代判复核，复核交他的直属市场管理", async () => {
      const id = await 项目();
      const t90 = await 扫到90(起);
      expect((await 创建人代判(市员, id, "销售初判", { 有效: false, invalidReason: "联系方式无效" }, t90)).ok).toBe(true);
      const org = await 读组织();
      expect([...(await 等我复核的(市员.id, org, [id]))]).toEqual([]);
      expect([...(await 等我复核的(市管.id, org, [id]))]).toEqual([id]);
      expect(错(await 市场复核(市员, id, true, "自己复核自己"))).not.toBe("");
      expect((await 状态(id)).pending).toBe("市场复核");
      // 复核这一步再等满 90 分钟：创建人不是代判人（不自问自答），兜底给直属上级之外的人
      const t2 = await 扫到90(后(100, t90));
      expect(错(await 创建人代判(市员, id, "市场复核", { 有效: true }, t2))).toContain("只有被指定的代判人");
      expect(await 我能代判(市员.id, id, t2)).toBeNull();
    });
  });

  describe("P-线索-05 审后必改 B（12-07）：初判起钟取最晚换手", () => {
    // 线索建于「起」，到「后(120)」才换手（待分配后分到人 / 公海领取 / 转派新负责人）；新负责人刚接手不能被连发 30/60、被代判
    const 换手法: Record<string, (id: string, 时: Date) => Promise<unknown>> = {
      "待分配后才分到人（分配记录）": (id, 时) => prisma.entLeadAssign.create({ data: { projectId: id, toUserId: 乙.id, byUserId: 市员.id, month: "2000-03", createdAt: 时 } }),
      "从公海领取": (id, 时) => prisma.projectNodeLog.create({ data: { projectId: id, userId: 乙.id, at: 时, toPhase: "线索", toNode: "线索验证", kind: "pool-claim", fromOwnerId: null, toOwnerId: 乙.id } }),
      "转派新负责人": (id, 时) => prisma.projectNodeLog.create({ data: { projectId: id, userId: 销管.id, at: 时, toPhase: "线索", toNode: "线索验证", kind: "transfer", fromOwnerId: 销管.id, toOwnerId: 乙.id } }),
    };
    for (const [名, 换] of Object.entries(换手法)) {
      it(`P-线索-05 ${名}：起钟 = 换手那一刻，建线索那一刻的钟不再算；换手后才走 30 / 60 / 90，90 之前不能代判`, async () => {
        const id = await 项目();
        await 换(id, 后(120));
        expect(await 扫(后(130))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 }); // 按建的那一刻早该发 30 / 60 了
        expect(await 收到(乙.id, "线索验证待处理")).toBe(0);
        expect(await 我能代判(市员.id, id, 后(150))).toBeNull();
        expect((await 扫(后(149))).提醒).toBe(0);
        expect((await 扫(后(150))).提醒).toBe(1); // 换手 +30
        expect((await 扫(后(180))).提醒).toBe(1); // 60
        expect(错(await 创建人代判(市员, id, "销售初判", { 有效: true }, 后(200)))).toContain("还没到 90 分钟");
        const t90 = 后(210);
        expect((await 扫(t90)).提醒).toBe(1); // 90：通知代判人
        expect(await 我能代判(市员.id, id, t90)).not.toBeNull();
        expect((await 创建人代判(市员, id, "销售初判", { 有效: true }, t90)).ok).toBe(true);
      });
    }
    it("P-线索-05 步起点：初判取 建线索 / 换手 / 验证行更新 里最晚的；其它步不受换手影响", () => {
      const v = { verifiedAt: 后(5), reviewedAt: null, ackedAt: null, salesAck: null, updatedAt: 后(50) };
      expect(步起点("销售初判", null, 后(0), 后(120))).toEqual(后(120));
      expect(步起点("销售初判", v, 后(0), 后(20))).toEqual(后(50));
      expect(步起点("销售初判", v, 后(0), null)).toEqual(后(50));
      expect(步起点("销售初判", null, null, null)).toBeNull();
      expect(步起点("市场复核", v, 后(0), 后(120))).toEqual(后(5));
    });
  });
  describe("P-线索-07 E-1012 代判有效 / 接受复核先填齐有效沟通（和正常判有效同一道门）", () => {
    it("P-线索-07 初判：缺有效沟通时我能代判带缺项、代判有效被拒且不动；代判无效照过；补齐后代判有效过", async () => {
      const id = await 项目({ demandStatus: null });
      const t90 = await 扫到90(起);
      const 能 = await 我能代判(市员.id, id, t90);
      expect(能?.缺项).toEqual([必填叫法("需求")]);
      expect(能?.选项).toEqual(["有效", "无效"]);
      const 拒话 = 错(await 创建人代判(市员, id, "销售初判", { 有效: true }, t90));
      expect(拒话).toContain("还差需求状态");
      expect((await 现(id)).node).toBe("线索验证");
      expect(await prisma.entLeadVerify.findUnique({ where: { projectId: id } })).toBeNull();
      // 缺项时直接判无效不受限（交市场复核）
      expect((await 创建人代判(市员, id, "销售初判", { 有效: false, invalidReason: "联系方式无效" }, t90)).ok).toBe(true);
      expect((await 状态(id)).pending).toBe("市场复核");
    });

    it("P-线索-07 初判：销售补齐后（缺项空），代判有效照过、推进程", async () => {
      const id = await 项目({ demandStatus: null });
      const t90 = await 扫到90(起);
      expect((await 我能代判(市员.id, id, t90))?.缺项).toEqual([必填叫法("需求")]);
      expect(错(await 创建人代判(市员, id, "销售初判", { 有效: true }, t90))).toContain("还差");
      await prisma.project.update({ where: { id }, data: { demandStatus: "有需求" } });
      expect((await 我能代判(市员.id, id, t90))?.缺项).toEqual([]);
      expect((await 创建人代判(市员, id, "销售初判", { 有效: true }, t90)).ok).toBe(true);
      expect((await 现(id)).node).not.toBe("线索验证");
    });

    it("P-线索-07 终验：缺有效沟通时代判接受复核被拒（只能等销售补齐），补齐后过；30 / 60 拍照常发给销售", async () => {
      const id = await 项目();
      await 初判无效(id);
      expect((await 市场复核(市管, id, true)).ok).toBe(true);
      const 复核时 = 后(40);
      await 改起(id, { reviewedAt: 复核时 });
      await prisma.project.update({ where: { id }, data: { demandStatus: null } });
      const t90 = await 扫到90(复核时);
      expect(await 收到(乙.id, "线索验证待处理")).toBe(2); // 30 / 60 拍照常发给销售
      expect(await 收到(市员.id, "线索验证请你代判")).toBe(1);
      expect((await 我能代判(市员.id, id, t90))?.缺项).toEqual([必填叫法("需求")]);
      expect(错(await 创建人代判(市员, id, "销售终验", { 接受: true }, t90))).toContain("还差需求状态");
      expect((await 现(id)).node).toBe("线索验证");
      expect((await 状态(id)).pending).toBe("销售终验");
      await prisma.project.update({ where: { id }, data: { demandStatus: "有需求" } });
      expect((await 我能代判(市员.id, id, t90))?.缺项).toEqual([]);
      expect((await 创建人代判(市员, id, "销售终验", { 接受: true }, t90)).ok).toBe(true);
      expect((await 现(id)).node).not.toBe("线索验证");
    });

    it("P-线索-07 市场复核代判有效不受有效沟通卡（只回销售终验，不推进程）：缺项为空数组", async () => {
      const id = await 项目({ demandStatus: null });
      await 初判无效(id);
      const t90 = await 扫到90(起);
      const 能 = await 我能代判(总管.id, id, t90); // 创建人市员本人是复核人，兜底交总管理
      expect(能?.步).toBe("市场复核");
      expect(能?.缺项).toEqual([]);
    });
  });
});
