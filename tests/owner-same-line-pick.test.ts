/**
 * 1212A-70c：转让 / 分配 / 交接框的候选人只列同线的人（服务端算）；混线批量不悄悄漏；筛完没人写原因。
 * 数据全是编的，不依赖真实今天。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null }, 放回查挂: false }));
vi.mock("@/lib/enterprise/pool-just-released", async (原) => { const m = await 原<typeof import("@/lib/enterprise/pool-just-released")>(); return { 刚放回过: async (...a: Parameters<typeof m.刚放回过>) => { if (mocks.放回查挂) throw new Error("查库挂了"); return m.刚放回过(...a); } }; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 导入入池理由, 冷却设置键 } from "@/lib/enterprise/return-cooldown";
import { 标收回 } from "@/lib/enterprise/pool-back-say";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 取同线可选人 } from "@/app/(app)/customers/pick-actions";
import { 项目分配线 } from "@/app/(app)/leads/assign-actions";
import { 转让框料 } from "@/app/(app)/customers/[id]/transfer-box-data";
import { 规则 } from "@/lib/enterprise/rules";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 同线可选人 } from "@/lib/enterprise/owner-same-line-pick";
import { 没同线可选话, 分开转话 } from "@/lib/enterprise/owner-same-line-core";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 内甲: 人, 内乙: 人, 外甲: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  管 = await 造人("dir", "ADMIN", "director", null);
  内甲 = await 造人("n1", "SALES", "sales", "内贸");
  内乙 = await 造人("n2", "SALES", "sales", "内贸");
  外甲 = await 造人("w1", "SALES", "sales", "外贸");
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 建客户 = (name: string, line: string | null, owner: 人) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: owner.id, bizLine: line } });

describe("同线可选人（服务端）", () => {
  it("一条线的客户：只列这条线的人，没设线的、别线的都不在", async () => {
    const c = await 建客户("甲客户", "内贸", 内甲);
    const r = await 以(管, () => 取同线可选人({ 客户: [c.id] }));
    expect(r.话).toBeNull();
    expect([...(r.可选 ?? [])].sort()).toEqual([内甲.id, 内乙.id].sort());
    expect(r.可选).not.toContain(外甲.id);
    expect(r.可选).not.toContain(管.id);
  });
  it("客户页把手里那一行传进来，和去库里查的一个样：标了线、没标线负责人在组织里、负责人不在组织里要看公海历史", async () => {
    const 外人 = await prisma.user.create({ data: { email: "gone@x", name: "gone", title: "", role: "SALES", password: "x", active: false } });
    const 标了 = await 建客户("标了线", "外贸", 内甲), 没标 = await 建客户("没标线", null, 外甲);
    const 没人 = await prisma.customer.create({ data: { name: "负责人不在组织", phone: "", salesOwnerId: 外人.id, bizLine: null } });
    await prisma.customerOwnerLog.create({ data: { customerId: 没人.id, at: new Date(Date.now() - 1000), kind: "pool-release", userId: 外甲.id, fromOwnerId: 外甲.id, reason: "跟不动" } });
    for (const c of [标了, 没标, 没人]) {
      const 查的 = await 以(管, () => 同线可选人({ 客户: [c.id] }));
      expect(查的.可选, c.name).toEqual([外甲.id]);
      expect(await 以(管, () => 同线可选人({ 客户: [c.id] }, c)), c.name).toEqual(查的);
    }
  });
  it("两条线混选：一个人都不列，话里说清各几个、请分开转", async () => {
    const a = await 建客户("混内", "内贸", 内甲);
    const b = await 建客户("混外", "外贸", 外甲);
    const r = await 以(管, () => 取同线可选人({ 客户: [a.id, b.id] }));
    expect(r.可选).toEqual([]);
    expect(r.话).toBe(分开转话(1, 1));
    expect(r.各线数).toEqual({ 内贸: 1, 外贸: 1 });
  });
  it("暂不分配 / 空：不筛", async () => {
    const c = await 建客户("待定客户", "暂不分配", 内甲);
    expect((await 以(管, () => 取同线可选人({ 客户: [c.id] }))).可选).toBeNull();
    expect((await 以(管, () => 取同线可选人({}))).可选).toBeNull();
  });
  it("筛完没人：写「没有外贸线的可选同事」", async () => {
    await prisma.entMember.update({ where: { userId: 外甲.id }, data: { line: null } });
    invalidateSettingsCache(); 忘掉企业版范围();
    const c = await 建客户("外客户", "外贸", 内甲);
    const r = await 以(管, () => 取同线可选人({ 客户: [c.id] }));
    expect(r.可选).toEqual([]);
    expect(r.话).toBe(没同线可选话("外贸"));
    expect(没同线可选话("内贸")).toBe("没有内贸线的可选同事");
  });
});

describe("公海分配框：刚放回过（T-1269）", () => {
  it("放回过的人带上是哪几位客户；不在公海的、不要公海提示的、不能分配的人都不给名字", async () => {
    const 放 = async (name: string, 在公海: boolean) => {
      const c = await 建客户(name, "内贸", 内乙);
      await prisma.customerOwnerLog.create({ data: { customerId: c.id, at: new Date(Date.now() - 1000), kind: "pool-release", userId: 内甲.id, fromOwnerId: 内甲.id, reason: "回收原因：跟不动" } });
      if (在公海) await prisma.customerPool.create({ data: { customerId: c.id } });
      return c.id;
    };
    const 客户 = [await 放("放回客户一", true), await 放("放回客户二", true), await 放("不在公海客户", false)];
    const r = await 以(管, () => 取同线可选人({ 客户, 公海: true }));
    expect(Object.keys(r.放回过 ?? {})).toEqual([内甲.id]);
    expect(r.放回过![内甲.id].split("、").sort()).toEqual(["放回客户一", "放回客户二"].sort());
    expect(r.可选).toContain(内甲.id); // 只提示，名单不少人
    expect((await 以(管, () => 取同线可选人({ 客户 }))).放回过).toBeUndefined();
    expect((await 以(外甲, () => 取同线可选人({ 客户, 公海: true }))).放回过).toEqual({});
    // 提示查库出错只丢提示，同线筛选照给
    mocks.放回查挂 = true;
    try {
      const 挂 = await 以(管, () => 取同线可选人({ 客户, 公海: true }));
      expect(挂).toEqual({ ...r, 放回过: {} });
    } finally { mocks.放回查挂 = false; }
  });
});

describe("转让 / 指派名单上的收回标明（T-1330）", () => {
  const 收回 = async (name: string, 谁: string, 现任: typeof 管, 几天前 = 1, reason = "回收原因：跟不动") => {
    const c = await 建客户(name, "内贸", 现任);
    await prisma.customerOwnerLog.create({ data: { customerId: c.id, kind: "pool-release", userId: 谁, fromOwnerId: 谁, reason, at: new Date(Date.now() - 几天前 * 86_400_000) } });
    return c.id;
  };
  const 看 = async (u: typeof 管, id: string) => (await 以(u, () => 取同线可选人({ 客户: [id], 换人: true }))).放回过;

  it("分配的人看得到；原负责人本人看不到（自己是现任、别人也收回过时整位不给）", async () => {
    const id = await 收回("换人客户一", 内甲.id, 内乙);
    expect(await 看(管, id)).toEqual({ [内甲.id]: "换人客户一" });
    expect(await 看(内甲, id)).toEqual({});
    await prisma.customer.update({ where: { id }, data: { salesOwnerId: 内甲.id } });
    await prisma.customerOwnerLog.create({ data: { customerId: id, at: new Date(Date.now() - 1000), kind: "pool-release", userId: 内乙.id, fromOwnerId: 内乙.id, reason: "回收原因：跟不动" } });
    expect(await 看(内甲, id)).toEqual({});
  });
  it("项目名单也标；只分一个时选不了，一批只标不禁", async () => {
    const c = await 建客户("换人项目客户", "内贸", 内乙);
    const p = await prisma.project.create({ data: { name: "编的项目", customerId: c.id, ownerId: 内乙.id, creatorId: 内乙.id } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 内甲.id, fromOwnerId: 内甲.id, at: new Date(Date.now() - 1000), kind: "pool-release", toPhase: p.phase, toNode: p.node } });
    await setSetting(规则.线索分配.key, true); invalidateSettingsCache();
    const 放回过 = (await 以(管, () => 项目分配线(p.id)))?.放回过;
    expect(放回过).toEqual({ [内甲.id]: "换人项目客户" });
    const 项 = [{ value: 内甲.id, label: "n1" }, { value: 内乙.id, label: "n2" }];
    expect(标收回(项, 放回过, true)).toEqual([{ value: 内甲.id, label: "n1（刚从 TA 名下收回：换人项目客户）", disabled: true }, 项[1]]);
    expect(标收回(项, 放回过, false)[0]).not.toHaveProperty("disabled");
  });
  it("负责人本人转自己的客户：名单照样选不了，返回里不带放回的是哪位", async () => {
    const id = await 收回("换人客户五", 内甲.id, 内乙);
    const r = await 以(内乙, () => 取同线可选人({ 客户: [id], 换人: true }));
    expect(r.放回过).toEqual({ [内甲.id]: "" });
    expect(JSON.stringify(r)).not.toContain("换人客户五");
    expect(标收回([{ value: 内甲.id, label: "n1" }], r.放回过, true)).toEqual([{ value: 内甲.id, label: "n1（冷却期内，暂时不能接这位客户）", disabled: true }]);
    expect((await 以(内乙, () => 转让框料(内乙 as never, { id, salesOwnerId: 内乙.id, bizLine: "内贸", pool: null }, true))).转让同线?.放回过).toEqual({ [内甲.id]: "" });
  });
  it("转让框料取标明失败：详情页数据照出，只少标明", async () => {
    const id = await 收回("换人客户六", 内甲.id, 内乙);
    mocks.放回查挂 = true;
    try {
      const 料 = await 以(管, () => 转让框料(管 as never, { id, salesOwnerId: 内乙.id, bizLine: "内贸", pool: null }, true));
      expect(料.转让同线?.放回过).toEqual({});
      expect(料.转让同线?.可选).toContain(内乙.id);
    } finally { mocks.放回查挂 = false; }
  });
  it("换人传编号套不出名字：看不到的项目和客户、公海里的别线客户都回空", async () => {
    const 外管 = await 造人("wm", "SALES", "sales_mgr", "外贸");
    const 建 = async (name: string, 在公海: boolean) => {
      const id = await 收回(name, 内甲.id, 内乙);
      if (在公海) await prisma.customerPool.create({ data: { customerId: id } });
      const p = await prisma.project.create({ data: { name: `${name}项目`, customerId: id, ownerId: 内乙.id, creatorId: 内乙.id } });
      return { id, pid: p.id };
    };
    const 池 = await 建("套名公海客户", true);
    const 私 = await 建("套名私有客户", false);
    const 回空 = async (范围: { 客户?: string[]; 项目?: string[] }) => expect((await 以(外管, () => 取同线可选人({ ...范围, 换人: true }))).放回过).toEqual({});
    await 回空({ 客户: [池.id] });
    await 回空({ 项目: [池.pid] });
    await 回空({ 项目: [私.pid] });
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache(); 忘掉企业版范围();
    try {
      await 回空({ 客户: [私.id] });
      await 回空({ 项目: [私.pid] });
    } finally {
      await setSetting(规则.按组织看客户.key, false);
      invalidateSettingsCache(); 忘掉企业版范围();
    }
  });
  for (const 开 of [true, false]) {
    it(`公海里的内贸项目，外贸销售管理${开 ? "（公海按业务线开着）套不出" : "（公海按业务线关着）照旧看得到"}；内贸销售管理、总管理看得到`, async () => {
      const 外管 = await 造人(`wm-line-${开}`, "SALES", "sales_mgr", "外贸");
      const 内管 = await 造人(`nm-line-${开}`, "SALES", "sales_mgr", "内贸");
      await setSetting(规则.线索分配.key, true);
      await setSetting(公海按线开关key, 开);
      invalidateSettingsCache(); 忘掉企业版范围();
      try {
        // 项目没标业务线的按客户的判；标了的按项目的
        for (const [名, 项目线] of [["按客户判线客户", null], ["按项目判线客户", "内贸"]] as const) {
          const id = await 收回(`${名}${开}`, 内甲.id, 内乙);
          if (项目线) await prisma.customer.update({ where: { id }, data: { bizLine: "外贸" } });
          await prisma.customerPool.create({ data: { customerId: id } });
          const p = await prisma.project.create({ data: { name: `${名}项目`, customerId: id, ownerId: 内乙.id, creatorId: 内乙.id, pooledAt: new Date(), bizLine: 项目线 } });
          for (const [谁, 看得到] of [[外管, !开], [内管, true], [管, true]] as const) {
            const 应 = 看得到 ? { [内甲.id]: `${名}${开}` } : {};
            expect((await 以(谁, () => 项目分配线(p.id)))?.放回过 ?? {}).toEqual(应);
            // 「公海」参数本来就按项目业务线整批拦（不看开关），这次不动
            const 本来就拦 = 谁 === 外管 && !!项目线;
            expect((await 以(谁, () => 取同线可选人({ 项目: [p.id], 公海: true }))).放回过).toEqual(本来就拦 ? {} : 应);
          }
        }
      } finally {
        await setSetting(公海按线开关key, false);
        invalidateSettingsCache(); 忘掉企业版范围();
      }
    });
  }
  it("天数按后台设置", async () => {
    const id = await 收回("换人客户二", 内甲.id, 内乙, 40);
    expect(await 看(管, id)).toEqual({ [内甲.id]: "换人客户二" });
    await setSetting(冷却设置键, { 冷却天数: 30 });
    invalidateSettingsCache();
    expect(await 看(管, id)).toEqual({});
  });
  it("导入放进公海的、导入时改负责人的不标", async () => {
    const 入池 = await 收回("换人客户三", 内甲.id, 内乙, 1, 导入入池理由);
    expect(await 看(管, 入池)).toEqual({});
    const 改 = await 建客户("换人客户四", "内贸", 内乙);
    await prisma.customerOwnerLog.create({ data: { customerId: 改.id, kind: "transfer", userId: 管.id, fromOwnerId: 内甲.id, reason: "导入改负责人" } });
    expect(await 看(管, 改.id)).toEqual({});
  });
});
