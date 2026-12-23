/**
 * T-0929：设了「只看某人」的人（P-看-09）不能新建客户 / 项目 / 线索、不能指定给别人、不能导入，逐个入口跑真库。
 * 导出是看的事，原来能导出的照样能。没设的人一样的单子照旧建得成（对照）。
 * 策略表（policy-table）× 字段权限（field_perm）四种组合各跑一遍。不写死日期。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 策略表开关 } from "@/lib/enterprise/policy-table";
import { 能导入, 能导入导出 } from "@/lib/enterprise/import-perm";
import { 只看某人话 } from "@/lib/enterprise/permissions";
import { 企业版导入概况, 正式导入一段, 下载快照 } from "@/app/(app)/settings/enterprise-import-actions";
import { 不是市场成员出口C话 } from "@/lib/enterprise/repeat-inquiry";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 最近批次 } from "@/app/(app)/customers/import-actions";
import { 建档只建客户, 建档向导 } from "@/app/(app)/projects/actions";
import { 给客户建项目, 一键建培育项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 出口C建线索 } from "@/app/(app)/customers/repeat-inquiry-actions";

// 固定时钟，不读真实今天（只换 Date，定时器照旧）
vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
afterAll(() => { vi.useRealTimers(); });

type 门 = { __newFeatureGate?: (k: string) => boolean };
const g = globalThis as unknown as 门;
const 原门 = g.__newFeatureGate;
let 看: string, 目标: string, 别人: string, 渠: string, 号 = 0;

const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 设角色 = async (bizRole: string) => { await prisma.entMember.update({ where: { userId: 看 }, data: { bizRole } }); 重算(); };
const 设只看 = async (开: boolean) => { await setSetting(只看某人键, 开 ? { [看]: 目标 } : {}); 重算(); };
const 以看 = <T,>(fn: () => Promise<T>) => { mocks.user = { ...mocks.user, id: 看, name: "看" }; 忘掉企业版范围(); return 以谁的身份(看, fn); };
const 客户表 = (负责人: string, 加: object = {}) => {
  号++;
  return {
    name: `QA测试贸易公司${号}`, phone: `1370000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
    followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
    salesOwnerId: 负责人, channelId: 渠, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" }, ...加,
  };
};
const 跟进 = () => ({ type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: new Date(Date.now() - 36e5).toISOString() });
const 项目表 = (负责人: string, 加: object = {}) => ({ name: `QA项目${++号}`, amount: 0, currency: "CNY", ownerId: 负责人, 业务线: "内贸", ...加 });
const 联系人 = { name: "王经理", position: "采购", phone: "" };
const 建客户 = (负责人: string, 加?: object) => 以看(() => saveCustomer(客户表(负责人, 加) as never));
const 只建 = (负责人: string, 加?: object) => 以看(() => 建档只建客户({ 客户: 客户表(负责人, 加), 联系人, 跟进: 跟进() } as never));
const 向导 = (负责人: string, 加?: object) => 以看(() => 建档向导({ 客户: 客户表(负责人), 联系人, 项目: 项目表(负责人, 加), 跟进: { ...跟进(), 节点: "潜客培育", 明确回复: false } } as never));
const 已有 = async (负责人: string, phone = "") => {
  号++;
  return (await prisma.customer.create({ data: { name: `QA已有公司${号}`, phone: "", salesOwnerId: 负责人, bizLine: "内贸", channelId: 渠, contacts: { create: { name: "李经理", phone, isPrimary: true } } } })).id;
};
const 建项目 = (customerId: string, 负责人: string, 加?: object) => 以看(() => 给客户建项目({ customerId, 项目: 项目表(负责人, 加), 跟进: { ...跟进(), 节点: "潜客培育", 明确回复: false } } as never));
const 数 = async () => [await prisma.customer.count(), await prisma.project.count()];
const 话 = (r: unknown) => { const x = r as { ok: boolean; error?: string }; return x.ok ? "建成" : x.error; };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  号 = 0;
  const 人 = async (名: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email: `t0929-${名}@x.com`, name: 名, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line: "内贸" } });
    return id;
  };
  看 = await 人("看", "sales"); 目标 = await 人("目标", "sales"); 别人 = await 人("别人", "sales");
  渠 = (await prisma.channel.create({ data: { name: "QA渠道", channelOwnerId: 别人 } })).id;
  await 设只看(true);
});
afterEach(() => { g.__newFeatureGate = 原门; vi.unstubAllEnvs(); 重算(); });
afterAll(() => prisma.$disconnect());

const 角色们 = ["sales", "sales_mgr", "marketing_mgr", "channel_ops", "director", "marketing_mgr,sales"];

/** 重复咨询只给市场成员：市场管理、渠道运营说真正原因（只看某人）；本来就不是市场成员的（兼销售按销售算）照旧说只给市场成员 */
const 拒话 = (口: string, 角: string): string => (口 === "重复咨询建线索" && 角 !== "marketing_mgr" && 角 !== "channel_ops" ? 不是市场成员出口C话 : 只看某人话);
const 市场都能 = ["新建客户_选别人", "新建客户_指定分配别人", "只建客户_选别人", "只建客户_指定分配别人", "向导_选别人", "向导_选自己", "自己客户下建项目_选别人", "自己客户下建项目_选自己", "目标客户下建项目_选目标"];
const 管理都能 = ["新建客户_选别人", "只建客户_选别人", "向导_选别人", "向导_选自己", "自己客户下建项目_选别人", "自己客户下建项目_选自己", "目标客户下建项目_选目标", "一键建培育"];
/**
 * 没设只看某人时，逐角色建得成的入口（对照）。
 * 「指定分配」下拉只给市场成员；销售不能指定给别人（新建客户选了别人，服务端也落回本人）；市场管理不能在项目上记沟通，没有一键建培育；
 * 重复咨询只给不兼销售的市场成员
 */
const 对照建成: Record<string, string[]> = {
  sales: ["新建客户_选别人", "只建客户_选别人", "向导_选自己", "自己客户下建项目_选自己", "一键建培育"],
  sales_mgr: 管理都能,
  marketing_mgr: [...市场都能, "重复咨询建线索"],
  channel_ops: [...市场都能, "一键建培育", "重复咨询建线索"],
  director: 管理都能,
  "marketing_mgr,sales": [...市场都能, "一键建培育"],
};

for (const 策略 of [false, true]) for (const 字段 of [false, true]) {
  describe(`策略表 ${策略 ? "开" : "关"}、字段权限 ${字段 ? "开" : "关"}`, () => {
    beforeEach(async () => {
      g.__newFeatureGate = (k) => (k === 策略表开关 ? 策略 : false);
      await setSetting("enterprise.rule.field_perm", 字段);
      重算();
    });
    /** 每个角色 × 每个入口跑一遍，回「结果 [多了几条]」 */
    const 跑全表 = async () => {
      const 表: Record<string, Record<string, unknown>> = {};
      for (const 角 of 角色们) {
        await 设角色(角);
        const 跑 = async (做: () => Promise<unknown>) => { const 前 = await 数(); const r = await 做().then(话, (e: Error) => `抛错：${e.message}`); const 后 = await 数(); return `${r} [客户+${后[0] - 前[0]} 项目+${后[1] - 前[1]}]`; };
        const 自己客 = await 已有(看), 空客 = await 已有(看), 目标客 = await 已有(目标);
        号++;
        const 撞号 = `1390000${String(号).padStart(4, "0")}`;
        await 已有(别人, 撞号);
        表[角] = {
          新建客户_选别人: await 跑(() => 建客户(别人)),
          新建客户_指定分配别人: await 跑(() => 建客户(别人, { 项目分配: { 分配方式: 0 } })),
          只建客户_选别人: await 跑(() => 只建(别人)),
          只建客户_指定分配别人: await 跑(() => 只建(别人, { 项目分配: { 分配方式: 0 } })),
          向导_选别人: await 跑(() => 向导(别人, { 分配方式: 0 })),
          向导_选自己: await 跑(() => 向导(看)),
          自己客户下建项目_选别人: await 跑(() => 建项目(自己客, 别人)),
          自己客户下建项目_选自己: await 跑(() => 建项目(自己客, 看)),
          目标客户下建项目_选目标: await 跑(() => 建项目(目标客, 目标)),
          一键建培育: await 跑(() => 以看(() => 一键建培育项目(空客))),
          重复咨询建线索: await 跑(() => 以看(() => 出口C建线索("手机号", 撞号, 跟进() as never, { 渠道: 渠, 对接人: { 名字: "赵经理" } } as never))),
          能导入: await 以看(() => 能导入({ id: 看, role: "SALES" })),
        };
      }
      return 表;
    };
    const 建成的 = (表: Record<string, Record<string, unknown>>) =>
      Object.fromEntries(Object.entries(表).map(([角, 行]) => [角, Object.keys(行).filter((k) => 行[k] === true || String(行[k]).startsWith("建成"))]));

    it("设了只看某人：每个角色、每个入口都拒，一条不写，都是正常提示不是抛错", async () => {
      const 表 = await 跑全表();
      expect(建成的(表), JSON.stringify(表, null, 1)).toEqual(Object.fromEntries(角色们.map((角) => [角, []])));
      for (const 角 of 角色们) {
        for (const [口, v] of Object.entries(表[角])) if (typeof v === "string") {
          expect(v, `${角} ${口}`).toContain("[客户+0 项目+0]");
          expect(v, `${角} ${口}`).not.toContain("抛错");
        }
        // 拒的原话逐格对：别的原因拒掉的（单子没填对、没权限）混不进来
        for (const 口 of Object.keys(表[角]).filter((k) => k !== "能导入")) expect(表[角][口], `${角} ${口}`).toBe(`${拒话(口, 角)} [客户+0 项目+0]`);
      }
    }, 120_000);

    it("市场管理在自己名下的老客户上建项目指定给销售：拒，客户没被转走", async () => {
      await 设角色("marketing_mgr");
      const c = await 已有(看);
      expect(await 建项目(c, 别人)).toEqual({ ok: false, error: 只看某人话 });
      expect((await prisma.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId).toBe(看);
      expect(await prisma.project.count()).toBe(0);
    });

    it("存客户撞了号：先说只能看，不报撞号、不记撞号台账", async () => {
      await 设角色("sales");
      const 撞号 = "13900009999";
      await 已有(别人, 撞号);
      const 前 = await prisma.entDupeHit.count();
      expect(await 建客户(别人, { phone: 撞号 })).toEqual({ ok: false, error: 只看某人话 });
      expect(await prisma.entDupeHit.count()).toBe(前);
    });

    it("系统管理员设了只看某人：不能导入，看和导出照旧；没设的两样都能", async () => {
      await prisma.entMember.update({ where: { userId: 看 }, data: { bizRole: "director", line: null } });
      重算();
      const 我 = { id: 看, role: "SALES" };
      expect(await 以看(async () => [await 能导入(我), await 能导入导出(我)])).toEqual([false, true]);
      expect((await 以看(() => 企业版导入概况())).写挡话).toBe(只看某人话);
      await prisma.importBatch.create({ data: { userId: 看, userName: "看", fileName: "QA.xlsx", created: 1, updated: 0 } });
      expect((await 以看(() => 最近批次())).map((b) => b.撤挡话)).toEqual([只看某人话]);
      await expect(以看(() => 正式导入一段("没有这批"))).rejects.toThrow(只看某人话);
      expect(await 以看(() => 下载快照("没有这份"))).toBeNull();
      expect(await 以看(() => 企业版导入概况())).toBeTruthy();
      await 设只看(false);
      expect(await 以看(async () => [await 能导入(我), await 能导入导出(我)])).toEqual([true, true]);
      expect((await 以看(() => 企业版导入概况())).写挡话).toBeNull();
      expect((await 以看(() => 最近批次())).map((b) => b.撤挡话)).toEqual([undefined]);
    });

    it("对照：同样的单子，没设只看某人就建得成（拒不是因为单子没填对）", async () => {
      await 设只看(false);
      const 表 = await 跑全表();
      expect(建成的(表), JSON.stringify(表, null, 1)).toEqual(对照建成);
    }, 120_000);
  });
}
