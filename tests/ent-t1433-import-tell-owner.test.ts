/** 导入名单撞上同事的老客户：那几行照旧跳过，给负责人发一条站内通知（T-1433）。情况表一格一例；请假没有单独的账号状态，走「同事一条」那例 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 执行导入, 分段导入, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { 摊开 } from "@/lib/import/plan";
import { getBusiness } from "@/lib/business";
import { 清空暂存 } from "@/lib/import/staging";
import { 导入撞客户通知种类, 提醒撞上的负责人 } from "@/lib/enterprise-import/tell-owner";

let 老板: string, 甲: string, 乙停: string, 丙上级: string;
const 号 = (n: number) => `139000000${String(n).padStart(2, "0")}`;

async function 人(email: string, bizRole: string, 更多: { active?: boolean; managerId?: string } = {}) {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "MEMBER", password: "x", active: 更多.active ?? true } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, ...(更多.managerId ? { managerId: 更多.managerId } : {}) } });
  return id;
}
const 客 = (name: string, n: number | null, salesOwnerId: string, 删 = false, 公海 = false) =>
  prisma.customer.create({
    data: { name, phone: "", salesOwnerId, ...(删 ? { deletedAt: new Date() } : {}), ...(公海 ? { pool: { create: {} } } : {}), ...(n == null ? {} : { contacts: { create: { name: "联系人", phone: 号(n) } } }) },
  });

beforeEach(async () => {
  // 钟停在当天北京正午：「同一天」不受跑的钟点影响
  vi.useFakeTimers({ toFake: ["Date"], now: Math.floor(Date.now() / 86_400_000) * 86_400_000 + 4 * 3_600_000 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  清空暂存();
  invalidateSettingsCache();
  忘掉企业版范围();
  老板 = await 人("boss", "director");
  丙上级 = await 人("lead", "sales_domestic");
  甲 = await 人("jia", "sales_domestic");
  乙停 = await 人("yi", "sales_domestic", { active: false, managerId: 丙上级 });
  mocks.user = { ...mocks.user, id: 老板, role: "ADMIN" };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function 方案(数据: string[][]): Promise<导入方案> {
  const 表头 = ["客户名称", "手机号", "备注"];
  return { 表头, 数据, 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" };
}
async function 导(数据: string[][]) {
  const r = await 执行导入(await 方案(数据), "a.xlsx");
  if (!r.ok) throw new Error(r.error);
  return r;
}
const 通知 = () => prisma.entNotice.findMany({ where: { kind: 导入撞客户通知种类 } });

describe("导入撞上老客户提醒负责人（T-1433）", () => {
  it("撞同事的：发一条，链到客户页、只带这一行；三行算一位；清单写已提醒；老客户不动", async () => {
    const c = await 客("老客甲", 1, 甲);
    const r = await 导([["来人一", 号(1), "问报价"], ["来人二", 号(1), "第二行的话"], ["来人三", 号(1), ""], ["别的人", 号(50), "别人的备注"]]);
    const [n, ...余] = await 通知();
    expect(余).toEqual([]);
    expect(n).toMatchObject({ userId: 甲, title: "导入名单里又出现了你的客户「老客甲」", link: `/customers/${c.id}` });
    expect(n.body).toContain("号码一样");
    expect(n.body).toContain("名单里有 3 行");
    expect(n.body).toContain("问报价");
    expect(n.body).not.toMatch(/第二行的话|别人的备注/);
    expect(r.已提醒行).toEqual([2, 3, 4]);
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).toEqual(c);
    expect(await prisma.followUp.count({ where: { customerId: c.id } })).toBe(0);
  });

  it("按名字撞：写明名字一样；备注截到 300 字", async () => {
    await 客("老客乙", null, 甲);
    await 导([["老客乙", 号(2), "长".repeat(400)]]);
    const [n] = await 通知();
    expect(n.body).toContain("名字一样，请核对是不是同一家");
    expect(n.body!.match(/长/g)!.length).toBeLessThan(300);
  });

  it("自己名下、公海、回收站的不发", async () => {
    await 客("我的", 3, 老板);
    await 客("公海的", 4, 甲, false, true);
    await 客("删了的", 5, 甲, true);
    const r = await 导([["a", 号(3), ""], ["b", 号(4), ""], ["c", 号(5), ""]]);
    expect(await 通知()).toEqual([]);
    expect(r.已提醒行).toBeUndefined();
  });

  it("负责人停用：给直属上级", async () => {
    await 客("停用人的", 6, 乙停);
    await 导([["a", 号(6), ""]]);
    expect((await 通知()).map((n) => n.userId)).toEqual([丙上级]);
  });

  it("同一位同事 20 位：一条，共 20 位，列前 10", async () => {
    for (let i = 10; i < 30; i++) await 客(`批量${i}`, i, 甲);
    await 导(Array.from({ length: 20 }, (_, i) => [`x${i}`, 号(i + 10), "话".repeat(400)]));
    const [n, ...余] = await 通知();
    expect(余).toEqual([]);
    expect(n.title).toContain("共 20 位");
    expect(n.body!.split("\n")).toHaveLength(10);
  });

  it("同一份名单同一天再导不再发、不写已提醒；内容变了照发", async () => {
    await 客("老客甲", 1, 甲);
    await 导([["a", 号(1), "问报价"]]);
    expect((await 导([["a", 号(1), "问报价"]])).已提醒行).toBeUndefined();
    expect(await 通知()).toHaveLength(1);
    await 导([["a", 号(1), "改问交期"]]);
    expect(await 通知()).toHaveLength(2);
  });

  it("分段导入：整次只合成一条，最后一趟带回已提醒的行", async () => {
    await 客("老客甲", 1, 甲);
    await 客("老客丁", 7, 甲);
    vi.stubEnv("IMPORT_SEGMENT_MS", "-1");
    const 行 = [["a", 号(1), ""], ...Array.from({ length: 450 }, (_, i) => [`新${i}`, `1390001${String(i).padStart(4, "0")}`, ""]), ["b", 号(7), ""]];
    const p = await 方案(行);
    let 续: { batchId?: string; 起: number } = { 起: 0 };
    let 趟 = 0;
    for (;;) {
      const r = await 分段导入(p, "a.xlsx", 续);
      if (!r.ok) throw new Error(r.error);
      趟++;
      if (r.下一个 === null) {
        expect(r.已提醒行).toEqual([2, 453]);
        break;
      }
      expect(await 通知()).toEqual([]);
      续 = { batchId: r.batchId, 起: r.下一个 };
    }
    expect(趟).toBeGreaterThan(1);
    const [n, ...余] = await 通知();
    expect(余).toEqual([]);
    expect(n.title).toContain("共 2 位");
  });

  it("停用负责人的上级也停用：给系统管理员", async () => {
    const 管 = await 人("sys", "director");
    const 上停 = await 人("up", "sales_domestic", { active: false });
    const 主停 = await 人("er", "sales_domestic", { active: false, managerId: 上停 });
    await 客("两级停用的", 8, 主停);
    忘掉企业版范围();
    await 导([["a", 号(8), ""]]);
    expect((await 通知()).map((n) => n.userId)).toEqual([管]);
  });

  it("停用负责人的上级就是导入人：不发", async () => {
    const 主停 = await 人("er", "sales_domestic", { active: false, managerId: 老板 });
    await 客("导入人接手的", 9, 主停);
    忘掉企业版范围();
    const r = await 导([["a", 号(9), ""]]);
    expect(await 通知()).toEqual([]);
    expect(r.已提醒行).toBeUndefined();
  });

  it("一格两个号、第二个号撞上", async () => {
    await 客("老客甲", 1, 甲);
    const 表头 = ["客户名称", "手机号", "座机"];
    const r = await 执行导入({ 表头, 数据: [["a", 号(70), `${号(71)}/${号(1)}`]], 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" }, "a.xlsx");
    expect(r.ok && r.已提醒行).toEqual([2]);
    const [n] = await 通知();
    expect(n.userId).toBe(甲);
    expect(n.body).toContain("号码一样");
  });

  it("500 行没撞上、两万个号码：归档号一次都不遍历", async () => {
    let 次数 = 0;
    class 数遍历 extends Map<string, string[]> {
      [Symbol.iterator]() { 次数++; return super[Symbol.iterator](); }
      entries() { 次数++; return super.entries(); }
      keys() { 次数++; return super.keys(); }
      values() { 次数++; return super.values(); }
      forEach(...a: Parameters<Map<string, string[]>["forEach"]>) { 次数++; super.forEach(...a); }
    }
    const 归档号 = new 数遍历();
    for (let i = 0; i < 20_000; i++) 归档号.set(`1390002${String(i).padStart(4, "0")}`, [`c${i}`]);
    const 行 = Array.from({ length: 500 }, (_, i) => ({ 行号: i + 2, 值: { name: `新${i}`, phone: `1390003${String(i).padStart(4, "0")}` }, 问题: [] }));
    const r = await 提醒撞上的负责人({ 行, 查重: { 客户名: new Map(), 客户号: new Map(), 归档号 }, batchId: "无", 操作人: 老板 });
    expect(r).toEqual({});
    expect(次数).toBe(0);
  });

  it("通知没发成：导入照成，不写已提醒", async () => {
    await 客("老客甲", 1, 甲);
    vi.spyOn(prisma.entNotice, "upsert").mockRejectedValue(new Error("写不进"));
    const r = await 导([["a", 号(1), ""], ["新来的", 号(60), ""]]);
    expect(r.新建).toBe(1);
    expect(r.已提醒行).toBeUndefined();
  });
});

describe("一格两个手机号、第二个号是老客户（T-1448）", () => {
  it.each([
    ["/", "/"],
    ["、", "、"],
    ["全角逗号", "，"],
    ["空格", " "],
    ["换行", "\n"],
  ])("分隔用 %s：算撞、不新建、提醒负责人", async (_, 隔) => {
    await 客("老客甲", 1, 甲);
    const r = await 导([["来人", `${号(70)}${隔}${号(1)}`, ""]]);
    expect(await prisma.customer.count()).toBe(1);
    expect(r.已提醒行).toEqual([2]);
  });
});

describe("一格几个号的情况表（T-1448）", () => {
  const 单 = (格: string, 名 = "来人") => 导([[名, 格, ""]]);
  const 客数 = () => prisma.customer.count({ where: { deletedAt: null } });

  it("第二个号是自己的老客户：和只写那一个号一样跳过、不发提醒", async () => {
    await 客("自己的", 1, 老板);
    const r = await 单(`${号(70)}/${号(1)}`);
    expect(r).toMatchObject({ 新建: 0, 跳过: 1 });
    expect(await 通知()).toEqual([]);
  });

  it("两个号撞两位客户：原因里两个号都写、说 2 个，两位负责人都收到", async () => {
    await 客("老客甲", 1, 甲);
    await 客("老客丙", 2, 丙上级);
    const r = await 单(`${号(1)} ${号(2)}`);
    expect(r.新建).toBe(0);
    expect(r.撞已有?.[0].原因).toBe(`号码 ${号(1)}、${号(2)} 和我们这边已有的 2 个客户撞了`);
    expect((await 通知()).map((n) => n.userId).sort()).toEqual([甲, 丙上级].sort());
  });

  it("座机带分机、+86、带横线、国外号带空格：不拆成两个号", async () => {
    const 字段们 = 字段表(await getBusiness(), true);
    const 拆 = (v: string) => 摊开({ 表头: ["手机号"], 数据: [[v]], 映射: ["phone"], 字段表: 字段们, 名称选填: true })[0].同格号;
    for (const v of ["021-12345678转801", "021-12345678 ext 12", "021-12345678/801", "+86 139 0000 0001", "139-0000-0001", "139 0000 0001", "+1 415 555 0132", "+44 20 7946 0958"])
      expect(拆(v), v).toBeUndefined();
    expect(拆(`+86 ${号(70)}/${号(1)}`)).toEqual([号(1)]);
  });

  it("第二个号太短：不拿来撞", async () => {
    await prisma.customer.create({ data: { name: "短号客", phone: "12345678", salesOwnerId: 甲 } });
    const r = await 单(`${号(70)}/12345678`);
    expect(r.新建).toBe(1);
    expect(await 通知()).toEqual([]);
  });

  it("第二个号在公海：算撞、不新建", async () => {
    await 客("公海客", 1, 甲, false, true);
    expect((await 单(`${号(70)}、${号(1)}`)).新建).toBe(0);
  });

  it("第二个号在回收站：记回收站、不新建", async () => {
    await 客("删了的", 1, 甲, true);
    const r = await 单(`${号(70)}/${号(1)}`);
    expect(r).toMatchObject({ 新建: 0, 回收站里: 1 });
    expect(await 客数()).toBe(0);
  });

  it.each([
    ["后一行的第二个号是前一行的号", [号(1), `${号(70)}/${号(1)}`]],
    ["前一行的第二个号是后一行的号", [`${号(70)}/${号(1)}`, 号(1)]],
  ])("名单内重复：%s，只建一位", async (_, 格们) => {
    const r = await 导(格们.map((g, i) => [`来人${i}`, g, ""]));
    expect(r.新建).toBe(1);
    expect(await 客数()).toBe(1);
  });

  it("两行只是第二个号相同：照旧各建一位", async () => {
    expect((await 导([["a", `${号(70)}/${号(9)}`, ""], ["b", `${号(71)}/${号(9)}`, ""]])).新建).toBe(2);
  });

  it("分段导入：第二个号一样算撞", async () => {
    await 客("老客甲", 1, 甲);
    const r = await 分段导入(await 方案([["来人", `${号(70)}/${号(1)}`, ""]]), "a.xlsx", { 起: 0 });
    expect(r.ok && r.新建).toBe(0);
    expect(r.ok && r.已提醒行).toEqual([2]);
  });
});
