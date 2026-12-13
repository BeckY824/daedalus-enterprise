/**
 * 客户「分配方式」从项目推（1213A-B3，Even E-1229 / E-1230 / E-1236）：推导函数 + 事务里可调的取数封装。
 * 口径：只看有值的项目取最早（createdAt 最小、并列 id 小）；项目全空 / 没项目 = 保持原值；
 * 锁定三类（现值公海捞取、现值个人自持、人工锁定标记）不动；现值是「暂不分配」等照样跟着项目变（E-1236 三）。
 * 时间一律用固定的毫秒数，不依赖真实今天。
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 推导客户分配, 推导们, 最早有值的项目, 读并推导, 读锁定名表, 锁定名表认法, 锁定类, 锁定项id, 人工锁定, type 锁定名表 } from "@/lib/enterprise/assign-derive";
import { 分配方式id } from "@/lib/enterprise/assign-use";

const 起 = 1_000_000_000_000; // 固定基准毫秒，只比先后
const 项 = (id: string, customerId: string, assignMode: string | null, 第几 = 0) => ({ id, customerId, assignMode, createdAt: 起 + 第几 * 1000 });

describe("推导客户分配（纯函数）", () => {
  it("只有一个项目：客户跟这个项目", () => {
    expect(推导客户分配({ id: "c", assignWay: "指定分配" }, [项("p1", "c", "自动分配")])).toEqual({ 动作: "改", 新: "自动分配", 旧: "指定分配" });
  });

  it("两个及以上：取最早建的那个，和数组顺序无关", () => {
    const 们 = [项("p2", "c", "指定分配", 5), 项("p1", "c", "自动分配", 1), 项("p3", "c", "暂不分配", 9)];
    expect(推导客户分配({ id: "c", assignWay: null }, 们)).toEqual({ 动作: "改", 新: "自动分配", 旧: null });
    expect(推导客户分配({ id: "c", assignWay: null }, [...们].reverse())).toEqual({ 动作: "改", 新: "自动分配", 旧: null });
  });

  it("最早那个项目是空的：只看有值的，取有值里最早的（算法 2）", () => {
    const 们 = [项("p1", "c", null, 1), 项("p2", "c", "  ", 2), 项("p3", "c", "指定分配", 3), 项("p4", "c", "自动分配", 4)];
    expect(最早有值的项目(们)).toEqual({ id: "p3", 值: "指定分配" });
    expect(推导客户分配({ id: "c", assignWay: "自动分配" }, 们)).toEqual({ 动作: "改", 新: "指定分配", 旧: "自动分配" });
  });

  it("项目全空 / 没有项目：保持原值，不动", () => {
    expect(推导客户分配({ id: "c", assignWay: "指定分配" }, [项("p1", "c", null), 项("p2", "c", "")])).toEqual({ 动作: "项目全空" });
    expect(推导客户分配({ id: "c", assignWay: null }, [])).toEqual({ 动作: "项目全空" });
  });

  it("创建时间并列：id 小的算最早", () => {
    expect(最早有值的项目([项("pb", "c", "自动分配", 1), 项("pa", "c", "指定分配", 1)])).toEqual({ id: "pa", 值: "指定分配" });
  });

  it("算出来和现值一样：已是，不改（前后空白不算不同）", () => {
    expect(推导客户分配({ id: "c", assignWay: " 自动分配 " }, [项("p1", "c", "自动分配")])).toEqual({ 动作: "已是", 值: "自动分配" });
  });

  it("锁定三类不动：公海捞取、个人自持、人工锁定标记（锁定先于一切，不看项目）", () => {
    const 们 = [项("p1", "c", "自动分配")];
    expect(推导客户分配({ id: "c", assignWay: "公海捞取" }, 们)).toEqual({ 动作: "锁定", 原因: "公海捞取" });
    expect(推导客户分配({ id: "c", assignWay: "个人自持" }, 们)).toEqual({ 动作: "锁定", 原因: "个人自持" });
    expect(推导客户分配({ id: "c", assignWay: "指定分配", assignLock: 人工锁定 }, 们)).toEqual({ 动作: "锁定", 原因: "人工锁定" });
    expect(推导客户分配({ id: "c", assignWay: null, assignLock: 人工锁定 }, [])).toEqual({ 动作: "锁定", 原因: "人工锁定" });
  });

  it("现值是暂不分配：项目分出去以后客户这格跟着变（E-1236 三），反过来也一样", () => {
    expect(推导客户分配({ id: "c", assignWay: "暂不分配" }, [项("p1", "c", "指定分配")])).toEqual({ 动作: "改", 新: "指定分配", 旧: "暂不分配" });
    expect(推导客户分配({ id: "c", assignWay: "指定分配" }, [项("p1", "c", "暂不分配")])).toEqual({ 动作: "改", 新: "暂不分配", 旧: "指定分配" });
  });

  it("推导们：按客户分组、按客户 id 排序，计数分类对得上总数", () => {
    const 客户们 = [
      { id: "c3", assignWay: "指定分配" }, { id: "c1", assignWay: null }, { id: "c2", assignWay: "公海捞取" },
      { id: "c4", assignWay: "自动分配" }, { id: "c5", assignWay: "个人自持" }, { id: "c6", assignWay: "指定分配", assignLock: 人工锁定 }, { id: "c7", assignWay: "指定分配" },
    ];
    const 项目们 = [项("p1", "c1", "自动分配"), 项("p2", "c2", "自动分配"), 项("p3", "c3", "自动分配"), 项("p4", "c4", "自动分配"), 项("p5", "c5", "自动分配"), 项("p6", "c6", "自动分配"), 项("p7", "c7", null)];
    const r = 推导们(客户们, 项目们);
    expect(r.变).toEqual([{ id: "c1", 旧: null, 新: "自动分配" }, { id: "c3", 旧: "指定分配", 新: "自动分配" }]);
    expect(r.统计).toEqual({ 客户数: 7, 要改: 2, 已是: 1, 人工锁定: 1, 公海捞取: 1, 个人自持: 1, 项目全空: 1 });
    const 和 = Object.entries(r.统计).filter(([k]) => k !== "客户数").reduce((a, [, v]) => a + v, 0);
    expect(和).toBe(r.统计.客户数);
  });
});

describe("读并推导（事务里可调的取数封装）", () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

  const 造客户 = async (n: string, assignWay: string | null, assignLock: string | null = null, 删 = false) =>
    (await prisma.customer.create({ data: { name: n, phone: "", salesOwnerId: (await 人()).id, assignWay, assignLock, ...(删 ? { deletedAt: new Date(起) } : {}) } })).id;
  let 人缓: { id: string } | null = null;
  const 人 = async () => (人缓 ??= await prisma.user.create({ data: { email: `d${Math.random()}@x`, name: "某人", role: "SALES", password: "x" } }));
  const 造项目 = async (customerId: string, 第几: number, assignMode: string | null, 删 = false) =>
    prisma.project.create({ data: { name: `项${第几}`, customerId, ownerId: (await 人()).id, creatorId: (await 人()).id, assignMode, createdAt: new Date(起 + 第几 * 1000), ...(删 ? { deletedAt: new Date(起) } : {}) } });

  it("没删的项目才算、没删的客户才算；锁定的和人工锁定的不在「要改」里", async () => {
    人缓 = null;
    const a = await 造客户("甲", "指定分配");
    await 造项目(a, 1, "自动分配");
    const b = await 造客户("乙", "指定分配");
    await 造项目(b, 1, "自动分配", true); // 删了的项目不算
    await 造项目(b, 2, null);
    const c = await 造客户("丙", "指定分配", 人工锁定);
    await 造项目(c, 1, "自动分配");
    const d = await 造客户("丁", "个人自持");
    await 造项目(d, 1, "自动分配");
    const e = await 造客户("戊", null, null, true); // 删了的客户不读
    await 造项目(e, 1, "自动分配");
    const r = await 读并推导(prisma, [a, b, c, d, e, a]);
    expect(r.变).toEqual([{ id: a, 旧: "指定分配", 新: "自动分配" }]);
    expect(r.统计).toMatchObject({ 客户数: 4, 要改: 1, 项目全空: 1, 人工锁定: 1, 个人自持: 1 });
  });

  it("一次一千多位客户 id 不撞 SQL 参数上限（按 500 一段读）", async () => {
    人缓 = null;
    const a = await 造客户("甲", null);
    await 造项目(a, 1, "指定分配");
    const 假 = Array.from({ length: 1500 }, (_, i) => `nobody-${i}`);
    const r = await 读并推导(prisma, [...假, a]);
    expect(r.变).toEqual([{ id: a, 旧: null, 新: "指定分配" }]);
  });
});

/**
 * 和存量补写脚本（assign193 分支 scripts/ent-assign-mode-backfill.cjs 的「算」，E-1236 算法 2）同一口径：
 * 下面是它那段的原样抄录（只换了变量名），逐种组合比对。两边以后合成同一个函数时这条留着当防回退。
 */
function 脚本的算(现值: string | null, 人工: boolean, 项目们: { id: string; assignMode: string | null; createdAt: number }[]): "甲" | "乙" | null {
  const 空 = (v: unknown) => v == null || String(v).trim() === "";
  let 最: { id: string; t: number; 值: string } | null = null;
  for (const p of 项目们) {
    if (空(p.assignMode)) continue;
    if (!最 || p.createdAt < 最.t || (p.createdAt === 最.t && p.id < 最.id)) 最 = { id: p.id, t: p.createdAt, 值: String(p.assignMode).trim() };
  }
  if (!最 || 最.值 !== "自动分配") return null;
  const 现 = 空(现值) ? "" : String(现值).trim();
  if (现 === "自动分配" || 现 === "公海捞取" || 现 === "个人自持") return null;
  if (现 !== "" && 现 !== "指定分配") return null;
  if (人工) return null;
  return 现 === "指定分配" ? "甲" : "乙";
}

describe("和存量脚本的算法逐种组合一致", () => {
  const 现值们 = [null, "", "指定分配", "自动分配", "暂不分配", "公海捞取", "个人自持"];
  const 模式们 = [null, "指定分配", "自动分配", "暂不分配"];
  it("现值 × 人工锁 × 最多三个项目（值、先后组合）：脚本说改成自动分配的，推导函数一样改；脚本两笔范围内不动的，推导函数也不改成自动分配", () => {
    let 比了 = 0;
    for (const 现 of 现值们) for (const 锁 of [false, true]) for (const a of 模式们) for (const b of 模式们) for (const c of 模式们) for (const 并列 of [false, true]) {
      const 项目们 = [{ id: "p1", assignMode: a, createdAt: 1 }, { id: "p2", assignMode: b, createdAt: 并列 ? 1 : 2 }, { id: "p3", assignMode: c, createdAt: 3 }];
      const 脚本 = 脚本的算(现, 锁, 项目们);
      const r = 推导客户分配({ id: "c", assignWay: 现, assignLock: 锁 ? 人工锁定 : null }, 项目们.map((p) => ({ ...p, customerId: "c" })));
      if (脚本) expect(r, JSON.stringify({ 现, 锁, 项目们 })).toMatchObject({ 动作: "改", 新: "自动分配" });
      else if (!锁 && (现 === null || 现 === "" || 现 === "指定分配")) expect(r.动作 === "改" ? r.新 : "不动").not.toBe("自动分配"); // 脚本的两笔范围内，脚本不动的这边也不会改成自动分配
      比了++;
    }
    expect(比了).toBe(7 * 2 * 64 * 2);
  });
});


/* ───────── 设置里把「公海捞取」「个人自持」改名后仍锁（1213A-assignstock） ───────── */
describe("锁定名按字典现名 + 原名认", () => {
  const 改名后: 锁定名表 = { 公海捞取: ["公海捞取", "展会项目"], 个人自持: ["个人自持", "自拓"] };
  const 们 = [项("p1", "c", "自动分配")];

  it("固定 id 和 assign-use 的分配方式id 同一个", () => {
    expect(锁定项id).toEqual({ 公海捞取: 分配方式id.公海捞取, 个人自持: 分配方式id.个人自持 });
  });

  it("纯函数：给了名表，现名和原名都锁；不给名表只认原名（老调用不变）", () => {
    for (const [现, 因] of [["展会项目", "公海捞取"], ["公海捞取", "公海捞取"], ["自拓", "个人自持"], [" 个人自持 ", "个人自持"]] as const) {
      expect(推导客户分配({ id: "c", assignWay: 现 }, 们, 改名后), 现).toEqual({ 动作: "锁定", 原因: 因 });
    }
    expect(推导客户分配({ id: "c", assignWay: "展会项目" }, 们)).toEqual({ 动作: "改", 新: "自动分配", 旧: "展会项目" });
    expect(锁定类("展会项目", 改名后)).toBe("公海捞取");
    expect(锁定类("指定分配", 改名后)).toBeNull();
    expect(锁定类(null, 改名后)).toBeNull();
  });

  it("推导们：统计里按类归（现名算进公海捞取 / 个人自持）", () => {
    const r = 推导们([{ id: "a", assignWay: "展会项目" }, { id: "b", assignWay: "自拓" }, { id: "c", assignWay: "指定分配" }], [项("p1", "a", "自动分配"), 项("p2", "b", "自动分配"), 项("p3", "c", "自动分配")], 改名后);
    expect(r.变).toEqual([{ id: "c", 旧: "指定分配", 新: "自动分配" }]);
    expect(r.统计).toMatchObject({ 公海捞取: 1, 个人自持: 1, 要改: 1 });
  });
});

describe("读并推导：字典改名后新领 / 展会项目的客户仍锁，改回也行", () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await resetDb(); await prisma.$disconnect(); });
  const 改字典名 = (id: string, name: string, active = true) =>
    prisma.entDictItem.upsert({ where: { id }, create: { id, kind: "assign", name, sort: id === "dict-assign-2" ? 2 : 4, active }, update: { name, active } });
  const 造 = async (assignWay: string | null) => {
    const u = await prisma.user.create({ data: { email: `r${Math.random()}@x`, name: "某人", role: "SALES", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "客", phone: "", salesOwnerId: u.id, assignWay } });
    await prisma.project.create({ data: { name: "项", customerId: c.id, ownerId: u.id, creatorId: u.id, assignMode: "自动分配", createdAt: new Date(起) } });
    return c.id;
  };

  it("读锁定名表：原名 + 字典现名（停用的也算）", async () => {
    expect(await 读锁定名表(prisma)).toEqual({ 公海捞取: ["公海捞取"], 个人自持: ["个人自持"] });
    await 改字典名(锁定项id.公海捞取, "展会项目");
    await 改字典名(锁定项id.个人自持, "自拓", false);
    expect(await 读锁定名表(prisma)).toEqual({ 公海捞取: ["公海捞取", "展会项目"], 个人自持: ["个人自持", "自拓"] });
  });

  it("锁定名表认法（纯函数）：改名后又新加一项叫原名 = 另一项，原名不再认；没改名 / 那项不在 / 停用照旧", () => {
    const 行 = (id: string, name: string) => ({ id, name });
    expect(锁定名表认法([])).toEqual({ 公海捞取: ["公海捞取"], 个人自持: ["个人自持"] });
    expect(锁定名表认法([行("dict-assign-2", "公海捞取"), 行("dict-assign-4", "个人自持"), 行("dict-assign-1", "指定分配")])).toEqual({ 公海捞取: ["公海捞取"], 个人自持: ["个人自持"] });
    expect(锁定名表认法([行("dict-assign-2", "展会项目")])).toEqual({ 公海捞取: ["公海捞取", "展会项目"], 个人自持: ["个人自持"] });
    // 2 号项改名为展会项目，设置里又新加了一项叫「公海捞取」（别的 id）：原名不再认，只认现名
    expect(锁定名表认法([行("dict-assign-2", "展会项目"), 行("custom-x", "公海捞取")])).toEqual({ 公海捞取: ["展会项目"], 个人自持: ["个人自持"] });
    expect(锁定名表认法([行("dict-assign-4", "自拓"), 行("custom-y", " 个人自持 ")])).toEqual({ 公海捞取: ["公海捞取"], 个人自持: ["自拓"] });
  });

  it("读并推导：原名被别的项占了 = 那位现值「公海捞取」的客户不再算锁定（跟项目走）；占了又改回前仍锁现名客户", async () => {
    await 改字典名(锁定项id.公海捞取, "展会项目");
    await prisma.entDictItem.create({ data: { id: "custom-occupy", kind: "assign", name: "公海捞取", sort: 9, active: true } });
    expect(await 读锁定名表(prisma)).toEqual({ 公海捞取: ["展会项目"], 个人自持: ["个人自持"] });
    const 甲 = await 造("公海捞取"); const 乙 = await 造("展会项目");
    const r = await 读并推导(prisma, [甲, 乙]);
    expect(r.变.map((x) => x.id)).toEqual([甲]);
    expect(r.统计).toMatchObject({ 公海捞取: 1, 要改: 1 });
  });

  it("改名前没改名：新名客户不认（没有这一项）；改名后：现名客户不动、原名客户照锁；改回原名：现名那位不再认、原名照锁", async () => {
    const 甲 = await 造("展会项目"); const 乙 = await 造("公海捞取"); const 丙 = await 造("自拓"); const 丁 = await 造("指定分配");
    expect((await 读并推导(prisma, [甲, 乙, 丙, 丁])).变.map((x) => x.id).sort()).toEqual([甲, 丙, 丁].sort()); // 还没改名：现名不是锁定名
    await 改字典名(锁定项id.公海捞取, "展会项目");
    await 改字典名(锁定项id.个人自持, "自拓");
    const r = await 读并推导(prisma, [甲, 乙, 丙, 丁]);
    expect(r.变.map((x) => x.id)).toEqual([丁]);
    expect(r.统计).toMatchObject({ 公海捞取: 2, 个人自持: 1, 要改: 1 });
    await 改字典名(锁定项id.公海捞取, "公海捞取");
    await 改字典名(锁定项id.个人自持, "个人自持");
    const 回 = await 读并推导(prisma, [甲, 乙, 丙, 丁]);
    expect(回.变.map((x) => x.id).sort()).toEqual([甲, 丙, 丁].sort());
    expect(回.统计.公海捞取).toBe(1); // 原名那位
  });
});
