/**
 * 企业版统一公海（2026-10-29，P7）：lib/enterprise/unified-pool.ts（规矩）+ unified-pool-db.ts（取数）+ app/(app)/pool/actions.ts。
 *   - 公海属性（M-公海-08）：先给客户定状态——有没结束的项目取阶段最高的，都结束了取结局所在阶段最高的；
 *     线索（含线索流失）→ 线索池，商机（含丢单）→ 商机池，订单（含交付结清 / 异常）→ 订单池，没项目 → 客户池（11-11 四池，暂定归法，都在 归池）；
 *     全部 = 四池之和
 *   - 当前进程（U-公海-04）：节点 · 状态；其他类前面带阶段
 *   - 入池方式（筛选）：超时回收 / 首次～多次退回 / 无效，一行最多落一个；离职交接不算入池方式（A-14 / P-转-14）；入池原因（列，M-公海-09）= 退回原因，没选「—」
 *   - 退回次数：放进公海 +1、放回项目公海 +1、撤销放进 −1（不到 0）；超时回收不算
 *   - 无效：老板、主管能标；标了领不了、分不了；只有老板能恢复；都留审计
 *   - 筛排：属性 → 关键词 → 快捷 → 排序；按钮上的数不受快捷本身影响
 */
import { 客户显名 } from "@/lib/enterprise/customer-title";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 无主入池理由 } from "@/lib/enterprise-import/project-target";
import { 放回公海, 领取公海项目 } from "@/lib/project/db";
import { 放进公海, 领取, 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 标无效客户, 恢复有效客户 } from "@/app/(app)/pool/actions";
import { 读公海页, 项目公海数 } from "@/lib/enterprise/unified-pool-db";
import {
  客户公海属性, 规整公海属性, 公海属性们, 客户入池类, 项目入池类, 入池原因文字, 归到快捷, 筛排, 多次退回起, 规整排序,
  客户定状态, 进程格, 拆退回原因, 归池, 进程显示项目, 项目行属性, 没项目进程, 并客户池, 要选退回原因提示, 快捷们, type 公海行,
} from "@/lib/enterprise/unified-pool";

// ---------- 纯规矩 ----------
describe("公海属性（按阶段定状态）", () => {
  const 未 = (phase: string) => ({ phase, result: null });
  const 结 = (phase: string, result: string) => ({ phase, result });
  // [说明, 名下项目, 应属, 定状态用的是第几个]
  const 表: [string, { phase: string; result: string | null }[], string, number | null][] = [
    ["没有项目 → 线索池（进程格写 线索-潜客培育，见库里那条）", [], "线索池", null],
    ["一个线索、没结束", [未("线索")], "线索池", 0],
    ["一个商机、没结束", [未("商机")], "商机池", 0],
    ["一个订单、没结束", [未("订单")], "订单池", 0],
    ["线索流失", [结("线索", "线索流失")], "线索池", 0],
    ["丢单", [结("商机", "丢单")], "商机池", 0],
    ["订单结束（交付）", [结("订单", "成功交付")], "订单池", 0],
    ["交付结清", [结("订单", "交付结清")], "订单池", 0],
    ["异常状态按订单结局算", [结("商机", "异常状态")], "订单池", 0],
    ["从低往高：没结束的线索 + 订单 + 商机 → 线索池", [未("订单"), 未("商机"), 未("线索")], "线索池", 2],
    ["从低往高：没结束的线索 + 订单 → 线索池", [未("订单"), 未("线索")], "线索池", 1],
    ["从低往高：没结束的只有商机 + 订单 → 商机池", [未("订单"), 未("商机")], "商机池", 1],
    ["从低往高：没结束的只有订单，另有一个线索流失 → 订单池（先看没结束的）", [结("线索", "线索流失"), 未("订单")], "订单池", 1],
    ["多项目：两个线索，同阶段取前面那个", [未("线索"), 未("线索")], "线索池", 0],
    ["没结束的优先于结束的：商机进行中 + 线索流失 → 商机", [结("线索", "线索流失"), 未("商机")], "商机池", 1],
    ["全部结束从低往高看结局：线索流失 + 丢单 → 线索池", [结("商机", "丢单"), 结("线索", "线索流失")], "线索池", 1],
    ["全部结束从低往高看结局：丢单 + 交付 → 商机池", [结("订单", "成功交付"), 结("商机", "丢单")], "商机池", 1],
    ["全部结束：两个线索流失 → 线索", [结("线索", "线索流失"), 结("线索", "线索流失")], "线索池", 0],
  ];
  for (const [说明, 项目们, 应属, 第几] of 表) {
    it(说明, () => {
      const r = 客户定状态(项目们);
      expect(r.属性).toBe(应属);
      expect(客户公海属性(项目们)).toBe(应属);
      expect(归池({ 种: "客户", 项目们 })).toBe(应属);
      expect(r.项目).toBe(第几 === null ? null : 项目们[第几]);
    });
  }
  it("进程格显示的项目（11-11 跟进）：名下最新创建的那个，不分结没结束；同一刻取 id 大的；和归池用的项目故意不同", () => {
    const 项 = (id: string, t: string, phase: string, result: string | null = null) => ({ id, createdAt: new Date(t), phase, result });
    const 旧线索新订单 = [项("a", "2026-10-01", "线索"), 项("b", "2026-10-02", "订单")];
    expect([归池({ 种: "客户", 项目们: 旧线索新订单 }), 进程显示项目(旧线索新订单)?.id, 客户定状态(旧线索新订单).项目?.id]).toEqual(["线索池", "b", "a"]);
    const 旧订单新线索 = [项("a", "2026-10-01", "订单"), 项("b", "2026-10-02", "线索")];
    expect([归池({ 种: "客户", 项目们: 旧订单新线索 }), 进程显示项目(旧订单新线索)?.id]).toEqual(["线索池", "b"]);
    const 都结束 = [项("a", "2026-10-03", "线索", "线索流失"), 项("b", "2026-10-01", "订单", "交付结清")];
    expect([归池({ 种: "客户", 项目们: 都结束 }), 进程显示项目(都结束)?.id]).toEqual(["线索池", "a"]);
    expect(进程显示项目([项("a", "2026-10-01", "线索"), 项("c", "2026-10-01", "商机"), 项("b", "2026-10-01", "订单")])?.id).toBe("c");
    expect(进程显示项目([])).toBeNull();
  });
  it("项目行（客户有负责人、项目在项目公海）一律客户池，不按阶段分", () => {
    for (const p of [未("线索"), 未("商机"), 结("线索", "线索流失"), 结("商机", "丢单")]) expect(归池({ 种: "项目", 项目们: [p] })).toBe("客户池");
    expect(项目行属性).toBe("客户池");
  });
  it("每行恰好落一个池（四池之一），不会落到别的", () => {
    for (const 项目们 of [[], [未("线索")], [未("商机")], [未("订单")], [结("订单", "交付结清")], [结("商机", "异常状态")], [{ phase: "乱写", result: null }]]) {
      for (const 种 of ["客户", "项目"] as const) {
        if (种 === "项目" && !项目们.length) continue;
        expect(公海属性们).toContain(归池({ 种, 项目们 }));
      }
    }
  });
  it("筛选顺序 线索池 / 商机池 / 订单池 / 客户池；老链接的 attr（公海线索 / 公海商机、线索 / 商机）认回来；老的「其他」「公海客户」拆进订单池和线索池，认回全部", () => {
    expect(公海属性们).toEqual(["线索池", "商机池", "订单池", "客户池"]);
    expect(规整公海属性("其他")).toBe("");
    expect(规整公海属性("公海客户")).toBe("");
    expect(规整公海属性("订单池")).toBe("订单池");
    expect(规整公海属性("客户池")).toBe("客户池");
    expect(规整公海属性("公海线索")).toBe("线索池");
    expect(规整公海属性("公海商机")).toBe("商机池");
    expect(规整公海属性("线索")).toBe("线索池");
    expect(规整公海属性("商机")).toBe("商机池");
    expect(规整公海属性("乱写")).toBe("");
    expect(规整公海属性(undefined)).toBe("");
  });
});

describe("入池原因与快捷", () => {
  it("客户：离职交接 / 没操作人或自动理由 = 超时回收 / 有人放的 = 主动退回", () => {
    expect(客户入池类({ reason: "成员停用，放进公海", userId: "u" })).toBe("离职交接");
    expect(客户入池类({ reason: "项目超时", userId: null })).toBe("超时回收");
    expect(客户入池类({ reason: "30 天没跟进，自动放进公海", userId: "u" })).toBe("超时回收");
    expect(客户入池类({ reason: "", userId: "u" })).toBe("主动退回");
  });
  it("项目：系统记的 = 超时回收；没留痕按主动退回", () => {
    expect(项目入池类({ userId: "system", reason: null })).toBe("超时回收");
    expect(项目入池类({ userId: "u", reason: "客户没需求" })).toBe("主动退回");
    expect(项目入池类(null)).toBe("主动退回");
  });
  it("入池原因列：主动退回写退回原因，没选「—」；超时回收、离职交接写自己", () => {
    expect(入池原因文字("主动退回", "回收原因：线索质量不达标")).toBe("线索质量不达标");
    expect(入池原因文字("主动退回", "名下唯一的项目进了项目公海，客户一起放进公海；回收原因：其他：预算砍了")).toBe("其他：预算砍了");
    expect(入池原因文字("主动退回", "手动")).toBe("—");
    expect(入池原因文字("主动退回", null)).toBe("—");
    expect(入池原因文字("超时回收", "回收原因：超时未跟进")).toBe("超时回收");
    expect(入池原因文字("离职交接", "成员停用，放进公海")).toBe("离职交接");
    expect(拆退回原因("回收原因：  ")).toBeNull();
    expect(拆退回原因(undefined)).toBeNull();
  });
  it("入池方式：一到三次各一档，多次从常量起；无效优先；离职交接不算入池方式、筛选里没有（A-14 / P-转-14）", () => {
    expect(归到快捷({ 类: "主动退回", 累计: 0 })).toBe("首次退回");
    expect(归到快捷({ 类: "主动退回", 累计: 1 })).toBe("首次退回");
    expect(归到快捷({ 类: "主动退回", 累计: 2 })).toBe("二次退回");
    expect(归到快捷({ 类: "主动退回", 累计: 3 })).toBe("三次退回");
    expect(归到快捷({ 类: "主动退回", 累计: 多次退回起 })).toBe("多次退回");
    expect(多次退回起).toBe(4);
    expect(归到快捷({ 类: "主动退回", 累计: 9 })).toBe("多次退回");
    expect(归到快捷({ 类: "无效", 累计: 2 })).toBe("无效客户");
    expect(归到快捷({ 类: "超时回收", 累计: 2 })).toBe("超时回收");
    expect(归到快捷({ 类: "离职交接", 累计: 0 })).toBeNull();
    expect(快捷们).toEqual(["超时回收", "首次退回", "二次退回", "三次退回", "多次退回", "无效客户"]);
  });
  it("当前进程：阶段-节点，有结局再带结局", () => {
    expect(进程格("线索池", { 阶段: "线索", 节点: "潜客培育", 结局: null })).toBe("线索-潜客培育");
    expect(进程格("线索池", { 阶段: "线索", 节点: "线索验证", 结局: "线索流失" })).toBe("线索-线索验证 · 线索流失");
    expect(进程格("商机池", { 阶段: "商机", 节点: "需求确认", 结局: "商机丢单" })).toBe("商机-需求确认 · 商机丢单");
    expect(进程格("订单池", { 阶段: "订单", 节点: "签约", 结局: null })).toBe("订单-签约");
    expect(进程格("订单池", { 阶段: "订单", 节点: "交付", 结局: "交付结清" })).toBe("订单-交付 · 交付结清");
  });
  it("排序只认三个值，别的回默认", () => {
    expect(规整排序("follow")).toBe("follow");
    expect(规整排序("x")).toBe("pooled");
  });
});

describe("筛排", () => {
  const 行 = (id: string, 补: Partial<公海行>): 公海行 => ({
    id, 种: "客户", customerId: id, projectId: null, 客户名: id, 项目名: null, 进程: null, 进程明细: null, 属性: "客户池",
    最后跟进: null, 入池时间: "2026-10-01T00:00:00Z", 创建时间: "2026-09-01T00:00:00Z",
    类: "主动退回", 累计: 1, 入池原因: "", 快捷: "首次退回", 原负责人是我: false, ...补,
  });
  const 全部 = [
    行("甲", { 属性: "线索池", 快捷: "超时回收", 入池时间: "2026-10-03T00:00:00Z", 最后跟进: "2026-09-01T00:00:00Z" }),
    行("乙", { 属性: "线索池", 快捷: "首次退回", 入池时间: "2026-10-02T00:00:00Z", 最后跟进: "2026-09-20T00:00:00Z" }),
    行("丙", { 属性: "商机池", 快捷: "无效客户", 入池时间: "2026-10-01T00:00:00Z", 项目名: "大单" }),
  ];
  it("属性数按关键词数，快捷数按属性数，不受快捷本身影响", () => {
    const r = 筛排(全部, { 属性: "线索池", 快捷: "超时回收" });
    expect(r.属性数).toEqual({ 全部: 3, 线索池: 2, 商机池: 1, 订单池: 0, 客户池: 0 });
    expect(r.快捷数.超时回收).toBe(1);
    expect(r.快捷数.首次退回).toBe(1);
    expect(r.快捷数.无效客户).toBe(0);
    expect(r.行.map((x) => x.id)).toEqual(["甲"]);
  });
  it("筛订单池 / 客户池只出它；老链接 attr=其他 / 公海客户 认回全部；全部 = 四池之和", () => {
    const 带四池 = [...全部, 行("丁", { 属性: "订单池" }), 行("戊", { 属性: "客户池", 快捷: null }), 行("己", { 属性: "客户池", 种: "项目", projectId: "p己" })];
    expect(筛排(带四池, { 属性: "订单池" }).行.map((x) => x.id)).toEqual(["丁"]);
    expect(筛排(带四池, { 属性: "客户池" }).行.map((x) => x.id).sort()).toEqual(["己", "戊"].sort());
    for (const 老 of ["其他", "公海客户"]) expect(筛排(带四池, { 属性: 老 }).行).toHaveLength(带四池.length);
    const r = 筛排(带四池, {});
    expect(r.属性数).toEqual({ 全部: 6, 线索池: 2, 商机池: 1, 订单池: 1, 客户池: 2 });
    const 和 = (x: typeof r.属性数) => 公海属性们.reduce((s, k) => s + x[k], 0);
    expect(r.属性数.全部).toBe(和(r.属性数));
    // 带关键词、来源、快捷也一样相加
    for (const sp of [{ keyword: "丁" }, { keyword: "大单" }, { 来源: "c1" }, { 快捷: "首次退回" }, { 属性: "订单池" }]) {
      const x = 筛排(带四池, sp).属性数;
      expect([sp, x.全部]).toEqual([sp, 和(x)]);
    }
    expect(筛排(带四池, { keyword: "丁" }).属性数).toEqual({ 全部: 1, 线索池: 0, 商机池: 0, 订单池: 1, 客户池: 0 });
  });
  it("客户池同客户的项目行并一行：属性数、快捷数按并完的行数，四池之和 = 全部；快捷筛完只留对上的项目；按项目（渠道名单）不并", () => {
    const 项 = (id: string, c: string, 补: Partial<公海行>) => 行(id, { 种: "项目", customerId: c, projectId: id, 属性: "客户池", 项目名: id, 进程: `线索-${id}`, ...补 });
    const 们 = [
      ...全部,
      项("p1", "K", { 入池时间: "2026-10-05T00:00:00Z", 快捷: "超时回收" }),
      项("p2", "K", { 入池时间: "2026-10-07T00:00:00Z", 快捷: "超时回收" }),
      项("p3", "K", { 入池时间: "2026-10-06T00:00:00Z", 快捷: "首次退回" }),
      项("p4", "L", { 入池时间: "2026-09-01T00:00:00Z" }),
    ];
    const r = 筛排(们, {});
    expect(r.属性数).toEqual({ 全部: 5, 线索池: 2, 商机池: 1, 订单池: 0, 客户池: 2 });
    expect(r.属性数.全部).toBe(公海属性们.reduce((n, k) => n + r.属性数[k], 0));
    expect(r.快捷数.超时回收).toBe(2); // 甲 + K（K 下两个超时回收算一个）
    expect(r.快捷数.首次退回).toBe(3); // 乙 + K + L
    const K = r.行.find((x) => x.customerId === "K")!;
    expect(K).toMatchObject({ id: "k:K", projectId: null, 项目名: "p2", 进程: "线索-p2", 入池时间: "2026-10-07T00:00:00Z" });
    expect(K.子!.map((x) => x.id)).toEqual(["p2", "p3", "p1"]);
    expect(r.行.map((x) => x.id)).toEqual(["k:K", "甲", "乙", "丙", "p4"]);
    // 快捷筛：K 只留超时回收的两个
    expect(筛排(们, { 快捷: "超时回收" }).行.find((x) => x.customerId === "K")!.子!.map((x) => x.id)).toEqual(["p2", "p1"]);
    const 只一个 = 筛排(们, { 快捷: "首次退回" }).行.find((x) => x.customerId === "K")!;
    expect([只一个.id, 只一个.子]).toEqual(["p3", undefined]);
    // 关键词搜到一个项目名：只剩那一个，不并
    expect(筛排(们, { keyword: "p1" }).行.map((x) => x.id)).toEqual(["p1"]);
    const 名单 = 筛排(们, {}, { 按项目: true });
    expect(名单.属性数.客户池).toBe(4);
    expect(名单.行).toHaveLength(7);
  });
  it("关键词搜客户名和项目名", () => {
    expect(筛排(全部, { keyword: "大单" }).行.map((x) => x.id)).toEqual(["丙"]);
  });
  it("客户来源（11-06 自定义筛选）：只留这个来源的，属性数、快捷数跟着；没来源的不出；和关键词叠加", () => {
    const 带来源 = [
      行("甲", { 属性: "线索池", 快捷: "超时回收", 来源id: "c1" }),
      行("乙", { 属性: "线索池", 快捷: "首次退回", 来源id: "c2" }),
      行("丙", { 属性: "商机池", 快捷: "无效客户", 来源id: "c1", 项目名: "大单" }),
      行("丁", { 属性: "订单池", 来源id: null }),
    ];
    const r = 筛排(带来源, { 来源: "c1" });
    expect(r.行.map((x) => x.id).sort()).toEqual(["甲", "丙"].sort());
    expect(r.属性数).toEqual({ 全部: 2, 线索池: 1, 商机池: 1, 订单池: 0, 客户池: 0 });
    expect(r.快捷数.超时回收).toBe(1);
    expect(r.快捷数.首次退回).toBe(0);
    expect(筛排(带来源, { 来源: "c1", keyword: "大单" }).行.map((x) => x.id)).toEqual(["丙"]);
    expect(筛排(带来源, { 来源: "没有这个" }).行).toEqual([]);
    expect(筛排(带来源, {}).行).toHaveLength(4);
  });
  it("默认按入池时间新的在前；按跟进时间时没跟进过的排最后", () => {
    expect(筛排(全部, {}).行.map((x) => x.id)).toEqual(["甲", "乙", "丙"]);
    expect(筛排(全部, { 排序: "follow" }).行.map((x) => x.id)).toEqual(["乙", "甲", "丙"]);
  });
});

// ---------- 库里走一遍 ----------
type 人 = { id: string; name: string; role: string };
let 老板: 人;
let 经理: 人;
let 乙: 人;
let 丙: 人;
let 序 = 0;
/** 权限只认业务角色（11-01）：账号 ADMIN = 总管理、MANAGER = 销售管理、SALES = 销售成员 */
const 业务角色of: Record<string, string> = { ADMIN: "director", MANAGER: "sales_mgr", SALES: "sales" };
async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: 业务角色of[role] } });
  return { id: u.id, name: u.name, role };
}
async function 客户(ownerId: string) {
  序++;
  // 企业版客户没有电话（E-260）：号记在主要联系人上（放回公海查联系方式按联系人的号判）
  return (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `1391000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
}
async function 项目(ownerId: string, customerId: string, 补: Record<string, unknown> = {}) {
  return (await prisma.project.create({ data: { name: `项目${++序}`, customerId, ownerId, creatorId: ownerId, ...补 } })).id;
}
const 名字们 = async (ids: string[]) => (await Promise.all(ids.map(async (id) => 客户显名(await prisma.customer.findUniqueOrThrow({ where: { id } }))))).join("、");
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 退回数 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).poolReturns;
const 负责人 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  经理 = await 造人("mgr", "经理", "MANAGER");
  乙 = await 造人("yi", "乙", "SALES");
  丙 = await 造人("bing", "丙", "SALES");
  当(老板);
  await setSetting("business", { projectMode: true, poolDays: 0 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("退回次数", () => {
  it("放进公海 +1，撤销放进 −1，不到 0", async () => {
    const c = await 客户(乙.id);
    当(乙);
    expect(await 放进公海([c], "线索质量不达标")).toMatchObject({ ok: true, updated: 1 });
    expect(await 退回数(c)).toBe(1);
    expect(await 撤销公海("放进", [{ id: c, 值: "" }])).toMatchObject({ ok: true, updated: 1 });
    expect(await 退回数(c)).toBe(0);
    // 再撤一次没东西可撤，也不会扣成负数
    await 撤销公海("放进", [{ id: c, 值: "" }]);
    expect(await 退回数(c)).toBe(0);
  });

  it("放回线索公海 +1，入池原因列写退回原因（没选「—」），入池方式进首次 / 二次退回", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    expect(await 放回公海(乙, p, "线索质量不达标")).toEqual({ ok: true });
    expect(await 退回数(c)).toBe(1);
    当(丙);
    const 页 = await 读公海页(丙, {}, 1, 20);
    // 项目退回只进线索公海，客户不动（M-公海-02）：列一行项目行
    expect(页.行).toHaveLength(1);
    expect(页.行[0]).toMatchObject({ 种: "项目", customerId: c, projectId: p, 属性: "客户池", 入池原因: "线索质量不达标", 快捷: "首次退回" });
    expect(页.快捷数.首次退回).toBe(1);
    // 丙领了、又放回：第二次
    expect(await 领取公海项目(丙, p)).toEqual({ ok: true });
    expect(await 放回公海(丙, p)).toEqual({ ok: true });
    expect(await 退回数(c)).toBe(2);
    const 页2 = await 读公海页(老板, { 快捷: "二次退回" }, 1, 20);
    expect(页2.行.map((r) => r.customerId)).toEqual([c]);
    expect(页2.行[0].入池原因).toBe("—");
  });

  it("开关关着（非企业版）不记次数", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const c = await 客户(乙.id);
    当(乙);
    await 放进公海([c]);
    expect(await 退回数(c)).toBe(0);
  });
});

describe("客户放回公海选退回原因（M-公海-09）", () => {
  it("企业版不选不让放；选了存下来，入池原因列显示它；「其他」要写具体", async () => {
    const c = await 客户(乙.id);
    当(乙);
    expect(await 放进公海([c])).toEqual({ ok: false, error: 要选退回原因提示 });
    expect(await 放进公海([c], "其他")).toMatchObject({ ok: false });
    expect(await 放进公海([c], "瞎写的")).toMatchObject({ ok: false });
    expect(await prisma.customerPool.findUnique({ where: { customerId: c } })).toBeNull();
    expect(await 退回数(c)).toBe(0);
    expect(await 放进公海([c], "其他：预算砍了")).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.customerPool.findUniqueOrThrow({ where: { customerId: c } })).reason).toBe("回收原因：其他：预算砍了");
    当(丙);
    const 页 = await 读公海页(丙, {}, 1, 20);
    expect(页.行.map((r) => [r.customerId, r.入池原因, r.快捷])).toEqual([[c, "其他：预算砍了", "首次退回"]]);
  });

  it("没权限的那句照旧先说，不先要原因", async () => {
    const c = await 客户(乙.id);
    当(丙);
    expect(await 放进公海([c])).toMatchObject({ ok: false, error: expect.stringContaining("只有负责人、直属上级或总管理") });
  });

  it("不是企业版：不问原因，照旧记「手动」", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const c = await 客户(乙.id);
    当(乙);
    expect(await 放进公海([c])).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.customerPool.findUniqueOrThrow({ where: { customerId: c } })).reason).toBe("手动");
  });
});

describe("无效客户", () => {
  it("标无效带原因（P-界面-42）：字典「无效原因」里的才收、「其他」要写；原因记进审计，不覆盖入池原因", async () => {
    const c = await 客户(乙.id);
    当(乙);
    await 放进公海([c], "线索质量不达标");
    当(经理);
    expect(await 标无效客户([c], "不在字典里的原因")).toMatchObject({ ok: false });
    expect(await 标无效客户([c], "其他")).toMatchObject({ ok: false });
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: c } })).toMatchObject({ poolInvalidAt: null });
    expect(await 标无效客户([c], "联系方式无效")).toEqual({ ok: true, updated: 1, unchanged: 0 });
    const 审 = await prisma.auditLog.findFirstOrThrow({ where: { action: "pool-invalid", entityId: c } });
    expect(审.summary).toContain("原因：联系方式无效");
    expect(JSON.parse(审.detail!)).toEqual({ ids: [c], 原因: "联系方式无效" });
    expect((await prisma.customerPool.findUniqueOrThrow({ where: { customerId: c } })).reason).toContain("线索质量不达标");
  });

  it("业务员标不了、主管能标；标了谁都领不了、分不了；只有老板能恢复；都留审计", async () => {
    const c = await 客户(乙.id);
    当(乙);
    await 放进公海([c], "线索质量不达标");

    当(丙);
    expect(await 标无效客户([c])).toEqual({ ok: false, error: "只有总管理和销售管理能标无效客户" });
    当(经理);
    expect(await 标无效客户([c])).toEqual({ ok: true, updated: 1, unchanged: 0 });
    expect(await 标无效客户([c])).toEqual({ ok: true, updated: 0, unchanged: 1 });

    当(丙);
    const 领 = await 领取([c]);
    expect(领).toEqual({ ok: false, error: "标了无效的客户不能领取，要系统管理员先恢复" });
    expect(await 负责人(c)).toBe((await prisma.user.findUniqueOrThrow({ where: { email: 无负责人占位邮箱 } })).id); // 进公海负责人已清空（M-公海-03），被拦不动
    当(老板);
    expect(await 分配公海([c], 丙.id)).toMatchObject({ ok: false });
    const 页 = await 读公海页(老板, { 快捷: "无效客户" }, 1, 20);
    // 无效是入池方式（红标），入池原因列照旧写退回原因
    expect(页.行.map((r) => [r.customerId, r.类, r.入池原因])).toEqual([[c, "无效", "线索质量不达标"]]);

    当(经理);
    expect(await 恢复有效客户([c])).toEqual({ ok: false, error: "只有系统管理员或回收站副手能恢复无效客户" });
    当(老板);
    expect(await 恢复有效客户([c])).toEqual({ ok: true, updated: 1, unchanged: 0 });
    当(丙);
    expect(await 领取([c])).toMatchObject({ ok: true, updated: 1 });
    expect(await 负责人(c)).toBe(丙.id);

    const 审计 = await prisma.auditLog.findMany({ where: { action: { in: ["pool-invalid", "pool-restore"] } }, orderBy: { at: "asc" } });
    expect(审计.map((a) => a.action)).toEqual(["pool-invalid", "pool-restore"]);
  });

  it("一页里有效 3 个、无效 2 个：分配只分有效的，回执带「2 个标了无效，没分」；领取同样带「没领」；整页都有效不带", async () => {
    当(乙);
    const 有效 = [await 客户(乙.id), await 客户(乙.id), await 客户(乙.id)];
    const 无效们 = [await 客户(乙.id), await 客户(乙.id)];
    await 放进公海([...有效, ...无效们], "线索质量不达标");
    当(经理);
    expect(await 标无效客户(无效们)).toEqual({ ok: true, updated: 2, unchanged: 0 });

    当(老板);
    const 分 = await 分配公海([...有效, ...无效们], 丙.id);
    expect(分).toMatchObject({ ok: true, updated: 3, 无效: 2, 无效说明: `这几个是无效客户，没分：${await 名字们(无效们)}` });
    for (const c of 有效) expect(await 负责人(c)).toBe(丙.id);
    for (const c of 无效们) expect(await prisma.customerPool.count({ where: { customerId: c } })).toBe(1);

    // 领取：同一套（有效的领走、无效的跳过），回执写「没领」
    当(乙);
    const 新 = await 客户(乙.id);
    await 放进公海([新], "线索质量不达标");
    当(丙);
    const 领 = await 领取([新, ...无效们]);
    expect(领).toMatchObject({ ok: true, updated: 1, 无效: 2, 无效说明: `这几个是无效客户，没领：${await 名字们(无效们)}` });
    // 没有无效的：不带这两个字段
    当(乙);
    const 再 = await 客户(乙.id);
    await 放进公海([再], "线索质量不达标");
    当(老板);
    expect(await 分配公海([再], 丙.id)).not.toHaveProperty("无效");
  });

  it("无效超过 10 个：回执只列前 10 个名字、后面写「等 n 个」；整批都是无效的报错里也逐个列名", async () => {
    当(乙);
    const 无效们: string[] = [];
    for (let i = 0; i < 12; i++) 无效们.push(await 客户(乙.id));
    const 有效 = await 客户(乙.id);
    await 放进公海([有效, ...无效们], "线索质量不达标");
    当(经理);
    await 标无效客户(无效们);
    当(老板);
    const 分 = await 分配公海([有效, ...无效们], 丙.id);
    expect(分).toMatchObject({ ok: true, updated: 1, 无效: 12, 无效说明: `这 12 个是无效客户，没分：${await 名字们(无效们.slice(0, 10))}等 12 个` });
    const 全无效 = await 分配公海(无效们.slice(0, 3), 丙.id);
    expect(全无效).toEqual({ ok: false, error: `这几个是无效客户，没分：${await 名字们(无效们.slice(0, 3))}；要系统管理员先恢复` });
    当(丙);
    const 全领 = await 领取(无效们.slice(0, 3));
    expect(全领).toEqual({ ok: false, error: `这几个是无效客户，没领：${await 名字们(无效们.slice(0, 3))}；要系统管理员先恢复` });
  });

  it("客户标了无效：从线索公海领它的项目也被拦", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    当(乙);
    await 放进公海([c], "线索质量不达标");
    当(老板);
    await 标无效客户([c]);
    const r = await 领取公海项目(丙, p);
    expect(r).toEqual({ ok: false, error: "这位客户已标成无效客户，领不了，要系统管理员先恢复" });
  });

  it("不在公海的客户标不上", async () => {
    const c = await 客户(乙.id);
    expect(await 标无效客户([c])).toEqual({ ok: true, updated: 0, unchanged: 1 });
  });

  it("不是企业版（企业版项目模式锁死开着）：两个动作都不做", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 标无效客户(["x"])).toMatchObject({ ok: false });
    expect(await 恢复有效客户(["x"])).toMatchObject({ ok: false });
  });
});

describe("项目行", () => {
  it("客户不在客户公海、项目在项目公海：列成项目行，进客户池（不按阶段分）", async () => {
    const c = await 客户(乙.id);
    // 两个项目：一个订单阶段没结束（客户不跟着进），一个商机放回
    await 项目(乙.id, c, { phase: "订单", node: "签约" });
    const p = await 项目(乙.id, c, { phase: "商机", node: "需求确认" });
    expect(await 放回公海(乙, p)).toEqual({ ok: true });
    const 页 = await 读公海页(丙, {}, 1, 20);
    const 项目行 = 页.行.find((r) => r.种 === "项目");
    expect(项目行).toMatchObject({ projectId: p, 属性: "客户池", 入池原因: "—", 进程: "商机-需求确认", 进程明细: null });
    expect(项目行!.子).toBeUndefined();
    expect(页.属性数).toMatchObject({ 客户池: 1, 商机池: 0 });
  });

  it("项目公海数（#846 客户页「公海里有 N 位匹配」）：= 公海页项目行的条数，同客户多个项目并一行、原负责人回避的不算；客户行不算在内", async () => {
    // 客户公海里一位（页签数只数这个）+ 项目公海两位客户（一位两个项目）
    const 在公海 = await 客户(乙.id);
    expect(await 放进公海([在公海], "线索质量不达标")).toMatchObject({ ok: true, updated: 1 });
    const c1 = await 客户(乙.id);
    const c2 = await 客户(乙.id);
    for (const [c, n] of [[c1, 2], [c2, 1]] as const) {
      for (let i = 0; i < n; i++) {
        const p = await 项目(乙.id, c, { phase: "线索", node: "潜客培育" });
        expect(await 放回公海(乙, p)).toEqual({ ok: true });
      }
    }
    当(老板);
    const 页 = await 读公海页(老板, {}, 1, 50);
    const 项目行们 = 页.行.filter((r) => r.种 === "项目" || r.子);
    expect(项目行们).toHaveLength(2);
    expect(await 项目公海数(老板)).toBe(2);
    // 页面「全部」= 客户行 1 + 项目行 2
    expect(页.属性数.全部).toBe(3);
    // 放进来的乙本人看：回避照 读公海页 同一套（数和页对得上，不硬写数字）
    当(乙);
    const 乙页 = await 读公海页(乙, {}, 1, 50);
    expect(await 项目公海数(乙)).toBe(乙页.行.filter((r) => r.种 === "项目" || r.子).length);
  });

  it("客户池一位客户一行：同客户多个项目并成一行，进程写最近进公海的那个、标共 N 个；数按客户；分页按并完的行", async () => {
    const c = await 客户(乙.id);
    const 早 = await 项目(乙.id, c, { phase: "线索", node: "线索验证" });
    const 晚 = await 项目(乙.id, c, { phase: "商机", node: "需求确认" });
    const 中 = await 项目(乙.id, c, { phase: "线索", node: "潜客培育" });
    expect(await 放回公海(乙, 早)).toEqual({ ok: true });
    await prisma.project.update({ where: { id: 早 }, data: { pooledAt: new Date("2026-10-01T00:00:00Z") } });
    expect(await 放回公海(乙, 中)).toEqual({ ok: true });
    await prisma.project.update({ where: { id: 中 }, data: { pooledAt: new Date("2026-10-02T00:00:00Z") } });
    expect(await 放回公海(乙, 晚)).toEqual({ ok: true });
    await prisma.project.update({ where: { id: 晚 }, data: { pooledAt: new Date("2026-10-03T00:00:00Z") } });
    // 另一位客户池客户只有一个项目：不并，就是那行项目行
    const c2 = await 客户(乙.id);
    const 单 = await 项目(乙.id, c2, { phase: "线索", node: "潜客培育" });
    expect(await 放回公海(乙, 单)).toEqual({ ok: true });
    await prisma.project.update({ where: { id: 单 }, data: { pooledAt: new Date("2026-09-01T00:00:00Z") } });
    const 页 = await 读公海页(丙, {}, 1, 20);
    expect(页.总数).toBe(2);
    expect(页.属性数).toEqual({ 全部: 2, 线索池: 0, 商机池: 0, 订单池: 0, 客户池: 2 });
    const 并 = 页.行.find((r) => r.customerId === c)!;
    expect(并).toMatchObject({ id: `k:${c}`, 种: "项目", projectId: null, 属性: "客户池", 进程: "商机-需求确认", 入池时间: "2026-10-03T00:00:00.000Z" });
    expect(并.子!.map((x) => x.projectId)).toEqual([晚, 中, 早]);
    expect(并.进程明细!.split("；")).toHaveLength(3);
    expect(页.行.find((r) => r.customerId === c2)).toMatchObject({ id: `p:${单}`, projectId: 单 });
    // 分页按并完的行：一页一行，两页，第二页是那位单项目的
    const 一 = await 读公海页(丙, {}, 1, 1), 二 = await 读公海页(丙, {}, 2, 1);
    expect([一.总数, 一.行.map((r) => r.id), 二.行.map((r) => r.id)]).toEqual([2, [`k:${c}`], [`p:${单}`]]);
    // 并完的行里每个项目照样单独领
    expect(await 领取公海项目(丙, 中)).toEqual({ ok: true });
    const 领后 = (await 读公海页(丙, {}, 1, 20)).行.find((r) => r.customerId === c)!;
    expect(领后.子!.map((x) => x.projectId)).toEqual([晚, 早]);
    // 纯规矩：一个就原样返回
    expect(并客户池([页.行.find((r) => r.customerId === c2)!])).toBe(页.行.find((r) => r.customerId === c2));
  });
});

describe("关键词搜简称（11-17 客户抬头 PR-0）", () => {
  const 简称 = (id: string, shortName: string) => prisma.customer.update({ where: { id }, data: { shortName } });
  it("客户行：两个字（GLOB）、三个字以上（三字索引那条路）都搜得到；名字里没有这个词也中；原负责人回避的照样搜不到", async () => {
    const a = await 客户(乙.id), b = await 客户(乙.id), 不中 = await 客户(乙.id);
    await 简称(a, "恒信");
    await 简称(b, "恒信达贸易");
    当(乙);
    expect(await 放进公海([a, b, 不中], "线索质量不达标")).toMatchObject({ ok: true, updated: 3 });
    当(丙);
    // 读公海页按这个请求是谁认范围（回避）：搜之前切成这个人
    const 搜 = async (u: 人, keyword: string) => { 当(u); return 以谁的身份(u.id, async () => (await 读公海页(u, { keyword }, 1, 20)).行.map((r) => r.customerId).sort()); };
    expect(await 搜(丙, "恒信")).toEqual([a, b].sort());
    expect(await 搜(丙, "恒信达")).toEqual([b]);
    expect(await 搜(丙, "信达贸")).toEqual([b]);
    expect(await 搜(丙, "没有这个简称")).toEqual([]);
    // 名字照旧搜得到，简称不挤掉名字
    const 名 = (await prisma.customer.findUniqueOrThrow({ where: { id: 不中 } })).name;
    expect(await 搜(丙, 名)).toEqual([不中]);
    // 乙自己放进公海的（P-公海-04 回避）：简称搜也不出
    expect(await 搜(乙, "恒信")).toEqual([]);
    expect(await 搜(老板, "恒信达")).toEqual([b]);
    // 拆词（23D）：简称里的两段、词序反、全角空格都中；回避的照样搜不到
    expect(await 搜(丙, "贸易　恒信")).toEqual([b]);
    expect(await 搜(丙, `恒信 ${名}`)).toEqual([]);
    expect(await 搜(乙, "贸易 恒信")).toEqual([]);
  });

  it("项目行：看得到客户的人按简称搜得到；客户名对他不露的，简称也不露、搜不到", async () => {
    const c = await 客户(乙.id);
    await 简称(c, "远航科技");
    await 项目(乙.id, c, { phase: "订单", node: "签约" });
    const p = await 项目(乙.id, c, { phase: "商机", node: "需求确认" });
    expect(await 放回公海(乙, p)).toEqual({ ok: true });
    当(老板);
    const 老板看 = (await 以谁的身份(老板.id, () => 读公海页(老板, { keyword: "远航" }, 1, 20))).行;
    expect(老板看.map((r) => r.projectId)).toEqual([p]);
    expect(老板看[0].客户名).not.toBeNull();
    当(丙);
    const 丙全 = (await 以谁的身份(丙.id, () => 读公海页(丙, {}, 1, 20))).行.find((r) => r.projectId === p)!;
    const 丙搜 = (await 以谁的身份(丙.id, () => 读公海页(丙, { keyword: "远航科技" }, 1, 20))).行.map((r) => r.projectId);
    // 丙看不看得到这位客户，按公海项目的露客户规则；简称跟着客户名一起露
    expect(丙搜).toEqual(丙全.客户名 === null ? [] : [p]);
    // 拆词（23D）：简称的词 + 项目名的词，客户名不露的照样只靠项目名不够
    const 丙拆 = (await 以谁的身份(丙.id, () => 读公海页(丙, { keyword: `科技  ${丙全.项目名}` }, 1, 20))).行.map((r) => r.projectId);
    expect(丙拆).toEqual(丙全.客户名 === null ? [] : [p]);
    if (丙全.客户名 === null) expect(丙全.客户简称).toBeUndefined();
  });
});

describe("按阶段分池在库里走一遍", () => {
  it("线索流失进线索池、丢单进商机池；订单（进行中 / 交付 / 异常）进订单池、没项目进线索池（进程写线索-潜客培育）；项目行进客户池；多项目按定状态；全部 = 四池之和", async () => {
    const 放 = async (c: string) => prisma.customerPool.create({ data: { customerId: c, reason: "手动" } });
    const 线索们: string[] = [];
    const 商机们: string[] = [];
    const 订单们: string[] = [];
        const 线索客户 = await 客户(乙.id); await 项目(乙.id, 线索客户, { phase: "线索", node: "潜客培育" }); 线索们.push(线索客户);
    const 商机客户 = await 客户(乙.id); await 项目(乙.id, 商机客户, { phase: "商机", node: "需求确认" }); 商机们.push(商机客户);
    const 订单客户 = await 客户(乙.id); await 项目(乙.id, 订单客户, { phase: "订单", node: "签约" }); 订单们.push(订单客户);
    const 流失客户 = await 客户(乙.id); await 项目(乙.id, 流失客户, { phase: "线索", node: "线索验证", result: "线索流失", closedAt: new Date() }); 线索们.push(流失客户);
    const 丢单客户 = await 客户(乙.id); await 项目(乙.id, 丢单客户, { phase: "商机", node: "需求确认", result: "丢单", closedAt: new Date() }); 商机们.push(丢单客户);
    for (const [phase, result] of [["订单", "成功交付"], ["商机", "异常状态"]] as const) {
      const c = await 客户(乙.id); await 项目(乙.id, c, { phase, result, closedAt: new Date() }); 订单们.push(c);
    }
    const 没项目 = await 客户(乙.id); 线索们.push(没项目);
    // 多项目：线索进行中 + 订单已交付 → 没结束的优先 → 线索池；格子里写定状态那个，悬停有每个项目
    const 多项目 = await 客户(乙.id);
    await 项目(乙.id, 多项目, { phase: "订单", node: "签约", result: "成功交付", closedAt: new Date(), createdAt: new Date("2026-10-01T00:00:00Z") });
    await 项目(乙.id, 多项目, { phase: "线索", node: "潜客培育", createdAt: new Date("2026-10-02T00:00:00Z") });
    线索们.push(多项目);
    // 11-11 跟进：进程格写最新创建的项目，归池仍从低往高
    const 新订单 = await 客户(乙.id);
    await 项目(乙.id, 新订单, { phase: "线索", node: "线索验证", createdAt: new Date("2026-10-01T00:00:00Z") });
    await 项目(乙.id, 新订单, { phase: "订单", node: "生产备货", createdAt: new Date("2026-10-02T00:00:00Z") });
    线索们.push(新订单);
    const 都结束 = await 客户(乙.id);
    await 项目(乙.id, 都结束, { phase: "商机", node: "需求确认", result: "丢单", closedAt: new Date(), createdAt: new Date("2026-10-01T00:00:00Z") });
    await 项目(乙.id, 都结束, { phase: "线索", node: "线索验证", result: "线索流失", closedAt: new Date(), createdAt: new Date("2026-10-02T00:00:00Z") });
    线索们.push(都结束);
    // 从低往高：没结束的线索 + 订单 → 线索池（订单先建、线索后建，进程写线索那个）
    const 低高 = await 客户(乙.id);
    await 项目(乙.id, 低高, { phase: "订单", node: "签约", createdAt: new Date("2026-10-01T00:00:00Z") });
    await 项目(乙.id, 低高, { phase: "线索", node: "线索验证", createdAt: new Date("2026-10-02T00:00:00Z") });
    线索们.push(低高);
    for (const c of [...线索们, ...商机们, ...订单们]) await 放(c);
    // 项目行（客户有负责人、项目在项目公海）：按项目自己的阶段
    const 有主客户 = await 客户(乙.id);
    const 公海线索项目 = await 项目(乙.id, 有主客户, { phase: "线索", node: "线索验证" });
    expect(await 放回公海(乙, 公海线索项目)).toEqual({ ok: true });
    当(丙);
    const 全 = await 读公海页(丙, {}, 1, 50);
    expect(全.属性数).toEqual({ 全部: 13, 线索池: 7, 商机池: 2, 订单池: 3, 客户池: 1 });
    expect(全.属性数.全部).toBe(公海属性们.reduce((s, k) => s + 全.属性数[k], 0));
    const ids = async (属性: string) => (await 读公海页(丙, { 属性 }, 1, 50)).行.map((r) => r.customerId).sort();
    expect(await ids("线索池")).toEqual([...线索们].sort());
    expect(await ids("商机池")).toEqual([...商机们].sort());
    expect(await ids("订单池")).toEqual([...订单们].sort());
    expect(await ids("客户池")).toEqual([有主客户]);
    // 老链接 attr=其他 认回全部
    expect((await 读公海页(丙, { 属性: "其他" }, 1, 50)).总数).toBe(13);
    const 行of = (c: string) => 全.行.find((r) => r.customerId === c)!;
    expect(行of(有主客户)).toMatchObject({ 种: "项目", projectId: 公海线索项目, 属性: "客户池" });
    expect(行of(线索客户)).toMatchObject({ 进程: "线索-潜客培育", 进程明细: null });
    expect(行of(订单客户).进程).toBe("订单-签约");
    expect(行of(没项目)).toMatchObject({ 进程: 没项目进程, 属性: "线索池", 项目名: null });
    expect(没项目进程).toBe("线索-潜客培育");
    expect(await prisma.project.count({ where: { customerId: 没项目 } })).toBe(0); // 只是显示，不建项目
    // 同一位客户名下有成功交付（= 交付结清）：停在潜客培育的那个显示后售培育（P-界面-63），归池照旧线索池
    expect(行of(多项目).进程).toBe("线索-后售培育");
    expect(行of(多项目).进程明细).toContain("；");
    expect(行of(低高).进程).toBe("线索-线索验证"); // 订单旧、线索新：线索池，进程写最新的线索那个
    expect(行of(新订单).进程).toBe("订单-生产备货"); // 线索旧、订单新：仍在线索池，进程写最新的订单那个
    expect(行of(都结束).进程).toBe("线索-线索验证 · 线索流失");
    // 线索 / 商机池的格子不写阶段
    for (const c of [...线索们, ...商机们]) expect(行of(c).进程, c).not.toMatch(/^(线索|商机|订单) · /);
  });
});

describe("订单池的客户行：领取 / 分配（11-11 核实，不改判定）", () => {
  /** 导入的旧数据：客户挂占位账号进客户公海，名下订单阶段的项目没负责人进项目公海（enterprise-import/apply.ts 无主客户进公海、无主项目进公海） */
  async function 导入式订单客户(result: string | null = null) {
    const 占位 = await 无负责人占位Id(prisma);
    const c = await 客户(占位);
    await prisma.customerPool.create({ data: { customerId: c, userId: 占位, reason: 无主入池理由 } });
    const p = await 项目("", c, { phase: "订单", node: "生产备货", pooledAt: new Date(), creatorId: 老板.id, ...(result ? { result, closedAt: new Date() } : {}) });
    return { c, p };
  }
  it("领取：客户归我，名下在项目公海的订单项目（没结束的、已结束的）一起归我、出公海；持有上限不数订单阶段", async () => {
    const { c, p } = await 导入式订单客户();
    const 结束的 = await 项目("", c, { phase: "订单", node: "尾款结算", result: "交付结清", closedAt: new Date(), pooledAt: new Date(), creatorId: 老板.id });
    当(丙);
    expect((await 读公海页(丙, { 属性: "订单池" }, 1, 20)).行.map((r) => r.customerId)).toEqual([c]);
    const r = await 领取([c]);
    expect(r).toMatchObject({ ok: true, updated: 1 });
    expect(await 负责人(c)).toBe(丙.id);
    for (const id of [p, 结束的]) expect(await prisma.project.findUniqueOrThrow({ where: { id }, select: { ownerId: true, pooledAt: true } })).toEqual({ ownerId: 丙.id, pooledAt: null });
  });
  it("分配给…：同样整包给那位", async () => {
    const { c, p } = await 导入式订单客户();
    当(老板);
    expect(await 分配公海([c], 丙.id)).toMatchObject({ ok: true, updated: 1 });
    expect(await 负责人(c)).toBe(丙.id);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p }, select: { ownerId: true, pooledAt: true } })).toEqual({ ownerId: 丙.id, pooledAt: null });
  });
});

describe("公海客户过 999 个", () => {
  it("每个都带项目也能读：Prisma 把 IN 拆批再合，orderBy 字段没 select 会 panic（10-30 8702）", async () => {
    const 数 = 1005;
    const ids = Array.from({ length: 数 }, (_, i) => `big-${String(i).padStart(4, "0")}`);
    await prisma.customer.createMany({ data: ids.map((id, i) => ({ id, name: `大客户${i}`, phone: `1380000${String(i).padStart(4, "0")}`, salesOwnerId: 老板.id })) });
    await prisma.customerPool.createMany({ data: ids.map((customerId) => ({ customerId, reason: "手动" })) });
    await prisma.project.createMany({ data: ids.map((customerId, i) => ({ name: `大项目${i}`, customerId, ownerId: 老板.id, creatorId: 老板.id, phase: "线索", node: "潜客培育" })) });
    const 页 = await 读公海页(老板, {}, 1, 20);
    expect(页.行.length).toBe(20);
    expect(页.属性数.线索池).toBe(数);
  });
});
