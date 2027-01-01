/**
 * 重复咨询线索的验证时限（P-线索-05 30/60/90 节拍，lib/project/lead-verify-timeout.ts）：
 * 等市场复核 / 销售终验 / 总管理终判满 30 分钟提醒、60 分钟再提醒、90 分钟交创建人代判（E-1006）；E-850 起「重复咨询到期自动落定」作废：只提醒，不再自动落定，一直等人判。
 * 夜里、周末顺延到下一工作日 08:30 重新计时；只管重复咨询线索；销售认领不走。
 */
import { 北京日期 } from "./helpers/beijing-date";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";


import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 销售初判, 市场复核, 销售终验, 总管理终判 } from "@/lib/project/lead-verify";
import { 验证时限扫一遍, 验证时限通知种类, 起钟时刻 } from "@/lib/project/lead-verify-timeout";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 是工作日, 北京日 } from "@/lib/enterprise/cn-workday";
import { 补发生效key } from "@/lib/project/lead-verify-timeout";
import { 验证时限生效key, 初判计时生效key, 九十拍生效key } from "@/lib/project-core/lead-verify-timeout";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 月份 } from "@/lib/enterprise/lead-assign";
import { 通知键头 } from "@/lib/project/lead-verify-creator";

type 人 = { id: string; role: string };
// 每个时刻都按北京写；E-978 改的老用例按「周三 / 周四」（从当前时钟往后第一个、它和次日都是工作日的周三），E-1006 新写 / 改的按「基准周三」算，都不写死日历日期
const 京 = (s: string) => new Date(`${s}:00+08:00`);
const 加一天 = (日: string) => 北京日(new Date(new Date(`${日}T12:00:00+08:00`).getTime() + 86400000));
const 周三 = (() => {
  for (let d = 北京日(new Date()); ; d = 加一天(d)) {
    if (new Date(`${d}T00:00:00Z`).getUTCDay() === 3 && 是工作日(d) && 是工作日(加一天(d))) return d;
  }
})();
const 周四 = 加一天(周三);

/**
 * 基准周三（不写死年月日，注入时钟）：从北京「今天」往后找第一个周三，要求它前 3 天到后 7 天里每一天 是工作日 都等于「周一到周五」（窗口里没有法定假日、调休）；
 * 本文件新写 / 改的用例，各时刻都按它的偏移算（周三 +0、周四 +1、周五 +2、下周二 +6），期望值跟着基准走。生效 key 这类只需「早于用例」的值用 基准周三 减偏移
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
const 早于用例 = new Date(Date.parse(`${基准周三}T00:00:00Z`) - 400 * 86400e3).toISOString();

describe("重复咨询线索的验证时限", () => {
  let 老板: 人, 总管: 人, 市场: 人, 乙: 人;
  let 客户: string;

  async function 建人(email: string, role: string) {
    const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
    return { id: u.id, role };
  }
  const 项目 = async (补: Record<string, unknown> = {}) =>
    (await prisma.project.create({ data: { name: "重复咨询项", customerId: 客户, ownerId: 乙.id, creatorId: 市场.id, node: "线索验证", source: "repeat-inquiry", ...补 } })).id;
  const 现 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
  const 状态 = (id: string) => prisma.entLeadVerify.findUniqueOrThrow({ where: { projectId: id } });
  const 提醒数 = (userId: string) => prisma.entNotice.count({ where: { userId, kind: 验证时限通知种类, title: { startsWith: "线索验证待处理" } } });
  const 初判无效于 = (id: string, 时: Date) => 销售初判(乙, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }, 时);

  // 通知的 createdAt 是真实时钟，钟上读它当「提醒发出的时刻」：每扫一遍把这一遍新记的通知改成模拟的那一刻
  const 扫 = async (时: Date, 上限?: number) => {
    const 旧 = new Set((await prisma.entNotice.findMany({ select: { id: true } })).map((n) => n.id));
    const r = await 验证时限扫一遍(时, 上限);
    const 新 = (await prisma.entNotice.findMany({ select: { id: true } })).map((n) => n.id).filter((i) => !旧.has(i));
    if (新.length) await prisma.entNotice.updateMany({ where: { id: { in: 新 } }, data: { createdAt: 时 } });
    return r;
  };

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    // 两个生效时刻都放到用例之前（只认生效后进入这一步的）；要测生效时刻的用例自己改
    await setSetting(超时转生效key, 早于用例);
    await setSetting(验证时限生效key, 早于用例);
    await setSetting(初判计时生效key, 早于用例);
    await setSetting(九十拍生效key, 早于用例);
    await setSetting(补发生效key, 早于用例);
    vi.stubEnv("CRM_ENTERPRISE", "1");
    老板 = await 建人("boss", "ADMIN");
    总管 = await 建人("director", "SALES");
    市场 = await 建人("mkt", "SALES");
    乙 = await 建人("yi", "SALES");
    await prisma.entMember.createMany({
      data: [
        { userId: 老板.id, bizRole: "director" },
        { userId: 总管.id, bizRole: "director" },
        { userId: 市场.id, bizRole: "marketing_mgr" },
        { userId: 乙.id, bizRole: "sales" },
      ],
    });
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id, contacts: { create: { name: "甲联系人", phone: "13900001234", isPrimary: true } } } })).id;
  });
  afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

  it("等市场复核：30 分钟提醒、60 分钟再提醒、90 分钟交代判人；之后到多晚都不自动落定、不发落定通知，一直等人判（E-850 / E-1006）", async () => {
    const id = await 项目();
    await prisma.entLeadAssign.create({ data: { projectId: id, toUserId: 乙.id, byUserId: 市场.id, month: 月份() } });
    await 初判无效于(id, 京(`${基准周三} 10:00`));
    expect(await 扫(京(`${基准周三} 10:29`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect((await 扫(京(`${基准周三} 10:30`))).提醒).toBe(1);
    expect(await 提醒数(市场.id)).toBe(1);
    expect((await 扫(京(`${基准周三} 10:30`))).提醒).toBe(0);
    expect((await 扫(京(`${基准周三} 10:59`))).提醒).toBe(0);
    expect((await 扫(京(`${基准周三} 11:00`))).提醒).toBe(1); // 60 分钟再提醒
    expect(await 提醒数(市场.id)).toBe(2);
    expect((await 扫(京(`${基准周三} 11:29`))).提醒).toBe(0);
    expect((await 扫(京(`${基准周三} 11:30`))).提醒).toBe(2); // 90 分钟：创建人就是被等的复核人 → 兜底总管理（两位）收「请你代判」，被等的人不再收
    expect(await 提醒数(市场.id)).toBe(2);
    for (const t of [`${基准周三} 12:00`, `${基准周三} 15:00`, `${距基准(1)} 10:00`]) { const r = await 扫(京(t)); expect(r.落定).toBe(0); expect(r.提醒).toBe(0); }
    expect((await 现(id)).result).toBeNull();
    expect((await 状态(id)).pending).toBe("市场复核");
    expect(await prisma.entNotice.count({ where: { title: { startsWith: "线索验证已自动落定" } } })).toBe(0);
  });

  it("夜里进入的顺延：22:30 进入，次日 08:30 起算，09:00 提醒（30）、09:30 再提醒（60）、10:00 交代判人（90），都不落定", async () => {
    const id = await 项目();
    await 初判无效于(id, 京(`${基准周三} 22:30`));
    expect(await 扫(京(`${基准周三} 23:45`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect(await 扫(京(`${距基准(1)} 08:59`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect((await 扫(京(`${距基准(1)} 09:00`))).提醒).toBe(1);
    expect((await 扫(京(`${距基准(1)} 09:29`))).提醒).toBe(0);
    expect((await 扫(京(`${距基准(1)} 09:30`))).提醒).toBe(1);
    expect((await 扫(京(`${距基准(1)} 10:00`))).提醒).toBe(2); // 90：交总管理两位
    expect((await 扫(京(`${距基准(1)} 12:00`))).落定).toBe(0);
    expect((await 现(id)).result).toBeNull();
  });

  it("周五晚进入的顺延到下周一 08:30", async () => {
    // 生效时刻先放到注入的钟之前
    await setSetting(超时转生效key, 早于用例);
    await setSetting(验证时限生效key, 早于用例);
    await setSetting(初判计时生效key, 早于用例);
    await setSetting(九十拍生效key, 早于用例);
    invalidateSettingsCache();
    const id = await 项目();
    const 进入 = 京(`${距基准(2)} 21:30`); // 基准周三后的周五 21:30（北京）
    const 下周一落点 = new Date(进入.getTime() + (2 * 24 * 60 + 11 * 60) * 60000); // 周五 21:30 + 2 天 11 小时 = 周一 08:30
    await 初判无效于(id, 进入);
    expect((await 扫(new Date(进入.getTime() + 13.5 * 3600e3))).提醒).toBe(0); // 周六 11:00 不执行
    expect((await 扫(new Date(下周一落点.getTime() - 60000))).提醒).toBe(0); // 08:29
    expect((await 扫(下周一落点)).提醒).toBe(1); // E-978 更正：顺延落点 08:30 直接提醒
  });

  it("非重复咨询的线索不走这个钟", async () => {
    const id = await 项目({ source: null });
    await 初判无效于(id, 京(`${周三} 10:00`));
    expect(await 扫(京(`${周三} 12:00`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect((await 现(id)).result).toBeNull();
    expect((await 状态(id)).pending).toBe("市场复核");
  });

  it("销售认领不走这个钟", async () => {
    const id = await 项目();
    await 初判无效于(id, 京(`${周三} 08:00`));
    await 市场复核(市场, id, true);
    await 销售终验(乙, id, false, "坚持无效");
    expect((await 总管理终判(总管, id, true)).ok).toBe(true);
    expect((await 状态(id)).pending).toBe("销售认领");
    expect(await 扫(京(`${周三} 15:00`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect((await 现(id)).result).toBeNull();
  });

  it("已经判了的不再落定：复核判了无效、复核判了有效后各自走自己的步", async () => {
    const a = await 项目({ name: "甲" });
    await 初判无效于(a, 京(`${周三} 10:00`));
    await 市场复核(市场, a, false, "信息不实");
    const b = await 项目({ name: "乙" });
    await 初判无效于(b, 京(`${周三} 10:00`));
    await 市场复核(市场, b, true);
    // b 已进入销售终验，起钟时刻是复核那一刻（现在），不是初判的 10:00，所以 2 小时后也不落定
    const 明细 = await 扫(京(`${周三} 12:00`));
    expect(明细.落定).toBe(0);
    expect((await 状态(a)).verdict).toBe("无效线索");
  });

  it("起钟时刻读哪一列", () => {
    const v = { pending: null, verifiedAt: new Date(1), reviewedAt: new Date(2), ackedAt: new Date(3), salesAck: null };
    expect(起钟时刻("市场复核", v)).toEqual(new Date(1));
    expect(起钟时刻("销售终验", v)).toEqual(new Date(2));
    expect(起钟时刻("总管理终判", v)).toEqual(new Date(1));
    expect(起钟时刻("总管理终判", { ...v, salesAck: "提交异议" })).toEqual(new Date(3));
  });

  it("夜里不执行：22:00 以后扫什么都不做", async () => {
    const id = await 项目();
    await 初判无效于(id, 京(`${周三} 19:00`));
    expect(await 扫(京(`${周三} 23:00`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
  });

  it("「再提醒」正文不说顺延、只说系统不会自动替他判（E-850）", async () => {
    const id = await 项目();
    await 初判无效于(id, 京(`${基准周三} 20:45`));
    expect((await 扫(京(`${基准周三} 21:45`))).提醒).toBe(1);
    await 扫(京(`${基准周三} 22:15`));
    expect((await 扫(京(`${距基准(1)} 09:30`))).提醒).toBe(1);
    const 正文 = await prisma.entNotice.findMany({ where: { kind: 验证时限通知种类, userId: 市场.id }, select: { body: true } });
    expect(正文.length).toBe(2);
    for (const n of 正文) { expect(n.body).not.toContain("顺延"); expect(n.body).toContain("系统不会自动替你判"); }
  });

  it("生效时刻：上线前就在等的不提醒，上线后（生效时刻之后）进入的照常提醒（30 / 60 / 90）", async () => {
    await setSetting(验证时限生效key, 京(`${基准周三} 10:30`).toISOString());
    const 老 = await 项目();
    await 初判无效于(老, 京(`${基准周三} 10:00`));
    const 新 = await 项目();
    await 初判无效于(新, 京(`${基准周三} 11:00`));
    expect(await 扫(京(`${基准周三} 10:50`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 }); // 老的 10:30 本该提醒，但起钟早于生效时刻
    expect(await 扫(京(`${基准周三} 11:20`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect((await 扫(京(`${基准周三} 11:30`))).提醒).toBe(1); // 新的 30
    expect((await 扫(京(`${基准周三} 12:00`))).提醒).toBe(1); // 新的 60
    expect((await 扫(京(`${基准周三} 12:30`))).落定).toBe(0);
    expect((await 现(新)).result).toBeNull();
    expect((await 现(老)).result).toBeNull();
    expect(await 提醒数(市场.id)).toBe(2); // 30、60 各一条给市场；老的一条都没有
    expect(await prisma.entNotice.count({ where: { kind: 验证时限通知种类, dedupeKey: { contains: 老 } } })).toBe(0);
  });

  it("本钟第一遍扫记生效时刻（上线时刻）：之前就在等的都不算", async () => {
    await prisma.setting.deleteMany({ where: { key: 验证时限生效key } });
    invalidateSettingsCache();
    const 老 = await 项目();
    await 初判无效于(老, 京(`${周三} 09:00`));
    expect(await 扫(京(`${周三} 10:00`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect(await 扫(京(`${周三} 11:00`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect(await 扫(京(`${周三} 12:00`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect((await prisma.setting.findUnique({ where: { key: 验证时限生效key } }))?.value).toContain(`${周三}T02:00:00.000Z`);
    expect((await 现(老)).result).toBeNull();
  });

  it("超时转开关从关拨开（生效时刻重记成那一刻）：老的不落定", async () => {
    const 老 = await 项目();
    await 初判无效于(老, 京(`${周三} 09:00`));
    await setSetting(超时转生效key, 京(`${周三} 10:00`).toISOString());
    expect(await 扫(京(`${周三} 10:10`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect(await 扫(京(`${周三} 11:30`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
    expect((await 现(老)).result).toBeNull();
  });

  it("Setting 坏值：本钟坏值警告只打一次，超时转生效时刻坏值有日志且只一次（单 4 建议 F）", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setSetting(验证时限生效key, "坏值-本钟-F");
    await setSetting(超时转生效key, "坏值-转-F");
    invalidateSettingsCache();
    for (const t of ["09:00", "09:01", "09:02"]) await 验证时限扫一遍(京(`${周三} ${t}`));
    const 日志 = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    expect(日志.filter((m) => m.includes(验证时限生效key))).toHaveLength(1);
    expect(日志.filter((m) => m.includes(超时转生效key))).toHaveLength(1);
  });

  it("待分配的线索不走到期落定（扫描查询带 awaitAssignAt: null）", async () => {
    const id = await 项目({ awaitAssignAt: 京(`${周三} 08:00`) });
    await 初判无效于(id, 京(`${周三} 09:00`)).catch(() => {});
    await prisma.entLeadVerify.upsert({ where: { projectId: id }, create: { projectId: id, verdict: "初验无效", pending: "市场复核", verifiedAt: 京(`${周三} 10:00`) }, update: { pending: "市场复核", verifiedAt: 京(`${周三} 10:00`) } });
    expect(await 扫(京(`${周三} 12:00`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
  });

  describe("P-线索-05 审后必改 B（12-07）：上线那一刻不群发（初判计时 / 90 拍各有独立生效记录）", () => {
    const 通知们 = (id: string) => prisma.entNotice.findMany({ where: { kind: 验证时限通知种类, dedupeKey: { contains: id } }, select: { dedupeKey: true } });

    it("P-线索-05 初判计时生效前就在等的老线索不进初判计时；生效后新建的照常 30 / 60 / 90", async () => {
      await setSetting(初判计时生效key, 京(`${基准周三} 10:30`).toISOString());
      invalidateSettingsCache();
      const 老 = await 项目({ createdAt: 京(`${基准周三} 09:00`) });
      const 新 = await 项目({ createdAt: 京(`${基准周三} 11:00`) });
      expect(await 扫(京(`${基准周三} 10:50`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
      expect((await 扫(京(`${基准周三} 11:30`))).提醒).toBe(1); // 新的 30，发给负责人
      expect((await 扫(京(`${基准周三} 12:00`))).提醒).toBe(1); // 60
      expect((await 扫(京(`${基准周三} 13:00`))).提醒).toBeGreaterThanOrEqual(1); // 新的 90 交代判人；老的一直没有
      expect(await 通知们(老)).toHaveLength(0);
      expect((await 通知们(新)).length).toBeGreaterThanOrEqual(3);
    });

    it("P-线索-05 90 拍生效前就在等的在途行：仍按原 60 分钟提醒、再 30 分钟再提醒，部署后不发 90；生效后新进入的照常 30 / 60 / 90", async () => {
      await setSetting(九十拍生效key, 京(`${基准周三} 10:20`).toISOString());
      invalidateSettingsCache();
      const 老 = await 项目({ name: "老在途" });
      await 初判无效于(老, 京(`${基准周三} 10:00`));
      const 新 = await 项目({ name: "新进入" });
      await 初判无效于(新, 京(`${基准周三} 11:00`));
      expect((await 扫(京(`${基准周三} 10:30`))).提醒).toBe(0); // 老的按新节拍本该此刻发 30
      expect((await 扫(京(`${基准周三} 11:00`))).提醒).toBe(1); // 老的原 60 分钟提醒
      expect((await 扫(京(`${基准周三} 11:30`))).提醒).toBe(2); // 老的再提醒 + 新的 30
      expect((await 扫(京(`${基准周三} 12:00`))).提醒).toBe(1); // 新的 60；老的没有 90
      expect((await 扫(京(`${基准周三} 12:30`))).提醒).toBeGreaterThanOrEqual(1); // 新的 90
      expect((await 通知们(老)).map((n) => n.dedupeKey?.split(":").pop()).sort()).toEqual(["30", "60"]);
      expect((await 通知们(新)).map((n) => n.dedupeKey?.split(":").pop())).toContain("90");
      expect((await 扫(京(`${距基准(1)} 15:00`))).提醒).toBe(0);
    });

    it("P-线索-05 已发过旧「再…」提醒的在途行：部署后第一遍扫描不发 90", async () => {
      await setSetting(九十拍生效key, 京(`${基准周三} 12:00`).toISOString());
      invalidateSettingsCache();
      const id = await 项目();
      await 初判无效于(id, 京(`${基准周三} 09:00`));
      const 头 = 通知键头(id, (await 状态(id)).verifiedAt!);
      await prisma.entNotice.createMany({ data: [
        { userId: 市场.id, kind: 验证时限通知种类, title: "线索验证待处理：重复咨询项", body: "旧", link: "/projects", dedupeKey: `${头}:提醒`, createdAt: 京(`${基准周三} 10:00`) },
        { userId: 市场.id, kind: 验证时限通知种类, title: "线索验证待处理：重复咨询项", body: "旧", link: "/projects", dedupeKey: `${头}:再提醒`, createdAt: 京(`${基准周三} 10:30`) },
      ] });
      expect(await 扫(京(`${基准周三} 12:30`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
      expect(await 扫(京(`${基准周三} 15:00`))).toEqual({ 提醒: 0, 落定: 0, 没落成: 0 });
      expect((await 通知们(id)).some((n) => n.dedupeKey?.endsWith(":90"))).toBe(false);
    });

    it("P-线索-05 两个生效记录第一次运行时各自写入当时时刻（不写日历日期），坏值不覆盖", async () => {
      await prisma.setting.deleteMany({ where: { key: { in: [初判计时生效key, 九十拍生效key] } } });
      invalidateSettingsCache();
      await 扫(京(`${基准周三} 10:00`));
      expect((await prisma.setting.findUnique({ where: { key: 初判计时生效key } }))?.value).toContain(京(`${基准周三} 10:00`).toISOString());
      expect((await prisma.setting.findUnique({ where: { key: 九十拍生效key } }))?.value).toContain(京(`${基准周三} 10:00`).toISOString());
      await 扫(京(`${基准周三} 11:00`)); // 第二遍不再改
      expect((await prisma.setting.findUnique({ where: { key: 九十拍生效key } }))?.value).toContain(京(`${基准周三} 10:00`).toISOString());
    });
  });
  describe("P-线索-05 E-1017 销售终验缺有效沟通：提醒销售和直属上级", () => {
    let 上: 人;
    const 键尾 = async (id: string) => (await prisma.entNotice.findMany({ where: { kind: 验证时限通知种类, dedupeKey: { contains: id } }, select: { userId: true, dedupeKey: true } })).map((n) => `${n.userId}|${n.dedupeKey?.split(":").pop()}`).sort();
    const 到终验 = async (补: Record<string, unknown> = {}, 有上级 = true, 上级是创建人 = false, 复核于 = "10:00") => {
      if (上级是创建人) {
        上 = 市场;
        await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 市场.id } });
      } else if (有上级) {
        上 = await 建人("boss-yi", "SALES");
        await prisma.entMember.create({ data: { userId: 上.id, bizRole: "sales_mgr" } });
        await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 上.id } });
      }
      const id = await 项目(补);
      await 初判无效于(id, 京(`${基准周三} 09:00`));
      await 市场复核(市场, id, true);
      await prisma.entLeadVerify.update({ where: { projectId: id }, data: { reviewedAt: 京(`${基准周三} ${复核于}`) } });
      expect((await 状态(id)).pending).toBe("销售终验");
      return id;
    };

    it("缺有效沟通：30 / 60 发销售 + 直属上级；90 发创建人；之后补发销售 + 上级一次、再不发", async () => {
      const id = await 到终验({ demandStatus: null });
      expect((await 扫(京(`${基准周三} 10:30`))).提醒).toBe(2);
      expect((await 扫(京(`${基准周三} 11:00`))).提醒).toBe(2);
      expect((await 键尾(id)).filter((x) => x.endsWith("|30") || x.endsWith("|60")).sort()).toEqual([`${乙.id}|30`, `${乙.id}|60`, `${上.id}|30`, `${上.id}|60`].sort());
      expect((await 扫(京(`${基准周三} 11:30`))).提醒).toBe(1); // 90：只通知创建人
      expect(await 提醒数(市场.id)).toBe(0); // 90 的标题是「请你代判」
      expect((await 键尾(id)).filter((x) => x.endsWith("|90"))).toEqual([`${市场.id}|90`]);
      expect((await 扫(京(`${基准周三} 11:31`))).提醒).toBe(2); // 创建人代判不了：补发销售 + 上级
      expect((await 键尾(id)).filter((x) => x.endsWith("|补"))).toEqual([`${乙.id}|补`, `${上.id}|补`].sort());
      for (const t of [`${基准周三} 11:32`, `${基准周三} 14:00`, `${距基准(1)} 10:00`]) expect((await 扫(京(t))).提醒).toBe(0);
    });

    it("有效沟通已填齐：30 / 60 照旧只发销售；90 后也没有补发", async () => {
      const id = await 到终验({ demandStatus: "有需求" });
      await 扫(京(`${基准周三} 10:30`)); await 扫(京(`${基准周三} 11:00`)); await 扫(京(`${基准周三} 11:30`));
      expect((await 键尾(id)).filter((x) => !x.endsWith("|90"))).toEqual([`${乙.id}|30`, `${乙.id}|60`].sort());
      expect((await 扫(京(`${基准周三} 12:00`))).提醒).toBe(0);
    });

    it("90 拍后销售补齐了：不再补发", async () => {
      const id = await 到终验({ demandStatus: null });
      await 扫(京(`${基准周三} 10:30`)); await 扫(京(`${基准周三} 11:00`)); await 扫(京(`${基准周三} 11:30`));
      await prisma.project.update({ where: { id }, data: { demandStatus: "有需求" } });
      expect((await 扫(京(`${基准周三} 11:31`))).提醒).toBe(0);
      expect((await 键尾(id)).some((x) => x.endsWith("|补"))).toBe(false);
    });

    it("没有直属上级：缺有效沟通的 30 / 60 / 补发都只发销售", async () => {
      const id = await 到终验({ demandStatus: null }, false);
      await 扫(京(`${基准周三} 10:30`)); await 扫(京(`${基准周三} 11:00`)); await 扫(京(`${基准周三} 11:30`)); await 扫(京(`${基准周三} 11:31`));
      expect((await 键尾(id)).sort()).toEqual([`${乙.id}|30`, `${乙.id}|60`, `${市场.id}|90`, `${乙.id}|补`].sort());
      // 无上级时正文不写「已同步提醒直属上级」（30 / 60 / 补发）；有上级的那条用例照旧有
      const 正文们 = (await prisma.entNotice.findMany({ where: { kind: 验证时限通知种类, dedupeKey: { contains: id } }, select: { body: true, dedupeKey: true } })).filter((n) => !n.dedupeKey?.endsWith(":90"));
      expect(正文们.length).toBe(3);
      expect(正文们.some((n) => n.body.includes("直属上级"))).toBe(false);
    });

    it("有上级时 30 / 60 正文写「已同步提醒直属上级」", async () => {
      const id = await 到终验({ demandStatus: null });
      await 扫(京(`${基准周三} 10:30`));
      const 文 = await prisma.entNotice.findMany({ where: { kind: 验证时限通知种类, dedupeKey: { endsWith: ":30" }, userId: 乙.id }, select: { body: true } });
      expect(文).toHaveLength(1);
      expect(文[0].body).toContain("已同步提醒直属上级");
      expect(id).toBeTruthy();
    });

    it("补发生效门槛：生效前已发过 90 的不补发；生效后发的 90 才补", async () => {
      const id = await 到终验({ demandStatus: null });
      await 扫(京(`${基准周三} 10:30`)); await 扫(京(`${基准周三} 11:00`)); await 扫(京(`${基准周三} 11:30`)); // 90 发于 11:30
      await setSetting(补发生效key, 京(`${基准周三} 11:31`).toISOString());
      invalidateSettingsCache();
      expect((await 扫(京(`${基准周三} 11:32`))).提醒).toBe(0);
      expect((await 键尾(id)).some((x) => x.endsWith("|补"))).toBe(false);
      await setSetting(补发生效key, 京(`${基准周三} 11:30`).toISOString()); // 90 的发出时刻 = 生效时刻：算生效后
      invalidateSettingsCache();
      expect((await 扫(京(`${基准周三} 11:33`))).提醒).toBe(2);
    });

    it("补发生效记录第一次运行时写入当时时刻（不写日历日期）", async () => {
      await prisma.setting.deleteMany({ where: { key: 补发生效key } });
      invalidateSettingsCache();
      await 扫(京(`${基准周三} 10:00`));
      expect((await prisma.setting.findUnique({ where: { key: 补发生效key } }))?.value).toContain(京(`${基准周三} 10:00`).toISOString());
    });

    it("90 发在不执行时段前：夜里不补发，顺延到下一执行时段（次日早上）才补", async () => {
      const id = await 到终验({ demandStatus: null }, true, false, "20:00");
      await 扫(京(`${基准周三} 20:30`)); await 扫(京(`${基准周三} 21:00`));
      expect((await 扫(京(`${基准周三} 21:30`))).提醒).toBe(1); // 90 交创建人
      expect((await 扫(京(`${基准周三} 22:30`))).提醒).toBe(0); // 夜里不执行
      expect((await 键尾(id)).some((x) => x.endsWith("|补"))).toBe(false);
      expect((await 扫(京(`${距基准(1)} 08:00`))).提醒).toBe(0); // 08:30 前仍不执行
      expect((await 扫(京(`${距基准(1)} 08:30`))).提醒).toBe(2); // 下一执行时段：补发销售 + 上级
      expect((await 键尾(id)).filter((x) => x.endsWith("|补"))).toEqual([`${乙.id}|补`, `${上.id}|补`].sort());
    });

    it("直属上级就是创建人：30 / 60 / 补发收件人 = 销售 + 创建人（去重），90 只发创建人一条", async () => {
      const id = await 到终验({ demandStatus: null }, true, true);
      await 扫(京(`${基准周三} 10:30`)); await 扫(京(`${基准周三} 11:00`)); await 扫(京(`${基准周三} 11:30`)); await 扫(京(`${基准周三} 11:31`));
      const ks = await 键尾(id);
      expect(ks.filter((x) => x.endsWith("|30"))).toEqual([`${乙.id}|30`, `${市场.id}|30`].sort());
      expect(ks.filter((x) => x.endsWith("|60"))).toEqual([`${乙.id}|60`, `${市场.id}|60`].sort());
      expect(ks.filter((x) => x.endsWith("|90"))).toEqual([`${市场.id}|90`]);
      expect(ks.filter((x) => x.endsWith("|补"))).toEqual([`${乙.id}|补`, `${市场.id}|补`].sort());
    });

    it("销售初判不受影响：缺有效沟通也只发被等的销售、没有补发", async () => {
      上 = await 建人("boss-yi2", "SALES");
      await prisma.entMember.create({ data: { userId: 上.id, bizRole: "sales_mgr" } });
      await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 上.id } });
      const id = await 项目({ demandStatus: null, createdAt: 京(`${基准周三} 09:00`) });
      await prisma.entLeadAssign.create({ data: { projectId: id, toUserId: 乙.id, byUserId: 市场.id, month: 月份(), createdAt: 京(`${基准周三} 09:00`) } });
      await 扫(京(`${基准周三} 09:30`)); await 扫(京(`${基准周三} 10:00`)); await 扫(京(`${基准周三} 10:30`)); await 扫(京(`${基准周三} 10:31`));
      const ks = (await 键尾(id));
      expect(ks.some((x) => x.startsWith(乙.id))).toBe(true);
      expect(ks.some((x) => x.startsWith(上.id))).toBe(false);
      expect(ks.some((x) => x.endsWith("|补"))).toBe(false);
    });
  });

  describe("T-0886：正文说清怎么处理，和页面同一套叫法", () => {
    const 正文 = async (userId: string) => (await prisma.entNotice.findMany({ where: { userId, kind: 验证时限通知种类 }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map((n) => n.body);
    const 建于 = 京(`${基准周三} 10:00`);
    const 刚分来 = (补: Record<string, unknown> = {}) => 项目({ createdAt: 建于, ...补 });
    const 等终验 = async (id: string) => {
      await 初判无效于(id, 建于);
      await prisma.entLeadVerify.update({ where: { projectId: id }, data: { pending: "销售终验", reviewResult: "有效", reviewedAt: 建于 } });
    };
    const 旧叫法 = /初判|终验|终判|市场复核|落定/;

    it("等负责人判定：点哪里、选什么、判「有效」还差哪几项；90 分钟发给创建人的说代判，不叫他按负责人的按钮", async () => {
      await 刚分来({ demandStatus: null });
      expect((await 扫(京(`${基准周三} 10:30`))).提醒).toBe(1);
      const [话] = await 正文(乙.id);
      expect(话).toContain("等你判定");
      expect(话).toContain("「打开线索验证」");
      expect(话).toContain("选「有效」「无效」或「还需培育」");
      expect(话).toContain("判「有效」还差 1 项：需求（需求状态）");
      expect(话).not.toMatch(旧叫法);
      expect((await 扫(京(`${基准周三} 11:00`))).提醒).toBe(1);
      expect((await 扫(京(`${基准周三} 11:30`))).提醒).toBe(1);
      expect(await 正文(乙.id)).toHaveLength(2);
      const [代] = await 正文(市场.id);
      expect(代).toContain("请你（创建人）代判");
      expect(代).toContain("「代判有效」或「代判无效」");
      expect(代).toContain("还差 1 项：需求（需求状态）");
      expect(代).not.toContain("打开线索验证");
      expect(代).not.toMatch(旧叫法);
    });

    it("必填齐了就不写还差；组织隐藏了潜客培育就不提「还需培育」", async () => {
      await setSetting("orgRules", { 阶段: { 隐藏潜客培育: true } });
      invalidateSettingsCache();
      await 刚分来({ demandStatus: "有需求" });
      await 扫(京(`${基准周三} 10:30`));
      const [话] = await 正文(乙.id);
      expect(话).toContain("选「有效」或「无效」");
      expect(话).not.toContain("还需培育");
      expect(话).not.toContain("还差");
    });

    it("等负责人确认、有缺项：本人那条说怎么确认，直属上级那条说请他提醒负责人、不叫他自己判；每人每拍仍各 1 条，最后一次也分开说", async () => {
      // 直属上级是销售管理：自己判不了，只能提醒（是系统管理员的那种自己也能判，见 ent-lead-verify-notice-page）
      const 销管 = await 建人("sm-yi", "SALES");
      await prisma.entMember.create({ data: { userId: 销管.id, bizRole: "sales_mgr" } });
      await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 销管.id } });
      await 等终验(await 刚分来({ demandStatus: null }));
      expect((await 扫(京(`${基准周三} 10:30`))).提醒).toBe(2);
      expect((await 扫(京(`${基准周三} 10:30`))).提醒).toBe(0);
      const [本] = await 正文(乙.id), [上] = await 正文(销管.id);
      expect(本).toContain("等你确认");
      expect(本).toContain("「接受复核」或「提交异议」");
      expect(本).toContain("还差 1 项：需求（需求状态）");
      expect(本).toContain("已同步提醒直属上级");
      expect(上).toContain("只有负责人本人能确认");
      expect(上).toContain("请提醒他");
      expect(上).not.toContain("等你确认");
      expect((await 扫(京(`${基准周三} 11:00`))).提醒).toBe(2);
      expect((await 扫(京(`${基准周三} 11:30`))).提醒).toBe(1); // 90：只给创建人
      expect((await 扫(京(`${基准周三} 11:31`))).提醒).toBe(2); // 补发一次：本人 + 直属上级
      expect((await 扫(京(`${基准周三} 11:32`))).提醒).toBe(0);
      const 本们 = await 正文(乙.id), 上们 = await 正文(销管.id);
      expect([本们.length, 上们.length]).toEqual([3, 3]);
      expect(本们[2]).toContain("最后一次提醒");
      expect(上们[2]).toContain("最后一次提醒");
      expect(上们[2]).toContain("请提醒他");
      const [代] = await 正文(市场.id);
      expect(代).toContain("「代判接受复核」");
      for (const 话 of [...本们, ...上们, 代]) expect(话).not.toMatch(旧叫法);
    });

    it("等管理员复核 / 最终确认：选「判有效」或「判无效」，不列缺项", async () => {
      const id = await 刚分来({ demandStatus: null });
      await 初判无效于(id, 建于);
      await 扫(京(`${基准周三} 10:30`));
      const [复] = await 正文(市场.id);
      expect(复).toContain("等你复核");
      expect(复).toContain("「判有效」或「判无效」");
      await prisma.entLeadVerify.update({ where: { projectId: id }, data: { pending: "总管理终判", salesAck: "提交异议", ackedAt: 建于 } });
      await prisma.entNotice.deleteMany({});
      await 扫(京(`${基准周三} 10:30`));
      const [终] = await 正文(总管.id);
      expect(终).toContain("等你最终确认");
      expect(终).toContain("「判有效」或「判无效」");
      for (const 话 of [复, 终]) { expect(话).not.toContain("还差"); expect(话).not.toMatch(旧叫法); }
    });
  });
});
