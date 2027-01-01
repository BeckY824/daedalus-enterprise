/**
 * 1213A-B4：写入入口改用「从项目推」（Even E-1229 / E-1230 / E-1236 回信，最后以 E-1236 为准）。
 * 每个入口一条：先红（没接之前客户这格还是旧值 / 一律记指定分配）后绿（项目写好以后客户这格 = 最早有值项目的分配方式）。
 * 批量（500 位）不许逐位查库：用计数包装数发出去几句。时间用固定毫秒数，不依赖真实今天。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 重算客户分配, 项目变了, 收集后重算, 编码还原, 还原客户分配, 合并后客户分配 } from "@/lib/biz-core/assign-write";
import { 人工锁定 } from "@/lib/biz-core/assign-derive";
import { 写公海捞取 } from "@/lib/biz-core/customer-assign-way";
import { 补潜客培育 } from "@/lib/biz-core/nurture";
import { 线索建项目 } from "@/lib/project/from-lead";
import { 查重领取建线索项目 } from "@/lib/enterprise/dedupe-claim";
import { 源文件们, 找写处 } from "./helpers/source-scan";

const 起 = 1_000_000_000_000;
let 人: { id: string };
let 序 = 0;

beforeEach(async () => {
  await resetDb();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人 = await prisma.user.create({ data: { email: `w${Math.random()}@x`, name: "某人", role: "SALES", password: "x" } });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 客户 = async (assignWay: string | null, assignLock: string | null = null) =>
  (await prisma.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: 人.id, assignWay, assignLock } })).id;
const 项目 = async (customerId: string, 第几: number, assignMode: string | null) =>
  (await prisma.project.create({ data: { name: `项${++序}`, customerId, ownerId: 人.id, creatorId: 人.id, assignMode, createdAt: new Date(起 + 第几 * 1000) } })).id;
const 现值 = async (id: string) => (await prisma.customer.findUnique({ where: { id }, select: { assignWay: true } }))!.assignWay;

describe("重算客户分配：写入口共用的函数", () => {
  it("取最早有值的项目；锁定三类和项目全空不动；现值是暂不分配照样跟着变", async () => {
    const 甲 = await 客户("指定分配"); await 项目(甲, 2, "指定分配"); await 项目(甲, 1, "自动分配");
    const 乙 = await 客户("暂不分配"); await 项目(乙, 1, "指定分配");
    const 丙 = await 客户("个人自持"); await 项目(丙, 1, "自动分配");
    const 丁 = await 客户("公海捞取"); await 项目(丁, 1, "自动分配");
    const 戊 = await 客户("指定分配", 人工锁定); await 项目(戊, 1, "自动分配");
    const 己 = await 客户("指定分配"); await 项目(己, 1, null);
    const 变 = await prisma.$transaction((tx) => 重算客户分配(tx, [甲, 乙, 丙, 丁, 戊, 己]));
    expect(变.map((x) => x.id).sort()).toEqual([甲, 乙].sort());
    expect(await 现值(甲)).toBe("自动分配");
    expect(await 现值(乙)).toBe("指定分配");
    for (const [c, v] of [[丙, "个人自持"], [丁, "公海捞取"], [戊, "指定分配"], [己, "指定分配"]] as const) expect(await 现值(c)).toBe(v);
  });

  it("不是企业版什么都不做", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    忘掉企业版范围();
    const 甲 = await 客户(null); await 项目(甲, 1, "自动分配");
    expect(await prisma.$transaction((tx) => 重算客户分配(tx, [甲]))).toEqual([]);
    expect(await 现值(甲)).toBeNull();
  });
});

describe("批量：500 位只发几句，不逐位查库", () => {
  it("500 位客户各一个项目：读 2 句、写按 (旧, 新) 分组各一句", async () => {
    const ids: string[] = [];
    await prisma.customer.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ id: `bulk-c${i}`, name: `批量${i}`, phone: "", salesOwnerId: 人.id, assignWay: i % 2 ? "指定分配" : null })) });
    await prisma.project.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ id: `bulk-p${i}`, name: `批量项${i}`, customerId: `bulk-c${i}`, ownerId: 人.id, creatorId: 人.id, assignMode: "自动分配", createdAt: new Date(起 + i) })) });
    for (let i = 0; i < 500; i++) ids.push(`bulk-c${i}`);
    const 数: Record<string, number> = {};
    const 计 = (名: string, 表: object) => new Proxy(表, { get: (t, m) => (typeof (t as never)[m] === "function" ? (...a: never[]) => { 数[`${名}.${String(m)}`] = (数[`${名}.${String(m)}`] ?? 0) + 1; return ((t as never)[m] as (...x: never[]) => unknown)(...a); } : (t as never)[m]) });
    const 变 = await prisma.$transaction(async (tx) => 重算客户分配({ customer: 计("customer", tx.customer), project: 计("project", tx.project), entDictItem: 计("entDictItem", tx.entDictItem) } as unknown as typeof tx, ids));
    expect(变).toHaveLength(500);
    expect(数["customer.findMany"]).toBe(1);
    expect(数["project.findMany"]).toBe(1);
    expect(数["customer.updateMany"]).toBe(2); // (空 → 自动分配)、(指定分配 → 自动分配) 两组，各 250 位 < 500 一段
    expect(数["entDictItem.findMany"]).toBe(1); // 有「现值有内容」且没标记的客户：整批读一句字典认锁定名（改名后仍锁、原名被占不认），不逐位查
    expect(Object.values(数).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(5);
    expect(await prisma.customer.count({ where: { assignWay: "自动分配" } })).toBe(500);
  });

  it("500 位客户现值全是空或已标记：不读字典，仍只发 4 句", async () => {
    await prisma.customer.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ id: `orig-c${i}`, name: `原名${i}`, phone: "", salesOwnerId: 人.id, assignWay: i % 3 === 0 ? "公海捞取" : i % 3 === 1 ? "个人自持" : null, assignLock: i % 3 === 2 ? null : i % 3 === 0 ? "公海捞取" : "个人自持" })) });
    await prisma.project.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ id: `orig-p${i}`, name: `原名项${i}`, customerId: `orig-c${i}`, ownerId: 人.id, creatorId: 人.id, assignMode: "自动分配", createdAt: new Date(起 + i) })) });
    const ids = Array.from({ length: 500 }, (_, i) => `orig-c${i}`);
    const 数: Record<string, number> = {};
    const 计 = (名: string, 表: object) => new Proxy(表, { get: (t, m) => (typeof (t as never)[m] === "function" ? (...a: never[]) => { 数[`${名}.${String(m)}`] = (数[`${名}.${String(m)}`] ?? 0) + 1; return ((t as never)[m] as (...x: never[]) => unknown)(...a); } : (t as never)[m]) });
    const 变 = await prisma.$transaction(async (tx) => 重算客户分配({ customer: 计("customer", tx.customer), project: 计("project", tx.project), entDictItem: 计("entDictItem", tx.entDictItem) } as unknown as typeof tx, ids));
    expect(变).toHaveLength(166); // 只有空值那 166 位（i % 3 === 2）跟项目，已标记的不动
    expect(数["entDictItem.findMany"] ?? 0).toBe(0);
    expect(Object.values(数).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(4);
  });

  it("500 位客户现值是原名、没标记：整批读一句字典（原名可能已被别的项占了），共 5 句；原名被别的项占了时不再算锁定", async () => {
    await prisma.customer.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ id: `occ-c${i}`, name: `占${i}`, phone: "", salesOwnerId: 人.id, assignWay: i % 2 ? "公海捞取" : "个人自持" })) });
    await prisma.project.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ id: `occ-p${i}`, name: `占项${i}`, customerId: `occ-c${i}`, ownerId: 人.id, creatorId: 人.id, assignMode: "自动分配", createdAt: new Date(起 + i) })) });
    const ids = Array.from({ length: 500 }, (_, i) => `occ-c${i}`);
    const 数: Record<string, number> = {};
    const 计 = (名: string, 表: object) => new Proxy(表, { get: (t, m) => (typeof (t as never)[m] === "function" ? (...a: never[]) => { 数[`${名}.${String(m)}`] = (数[`${名}.${String(m)}`] ?? 0) + 1; return ((t as never)[m] as (...x: never[]) => unknown)(...a); } : (t as never)[m]) });
    expect(await prisma.$transaction(async (tx) => 重算客户分配({ customer: 计("customer", tx.customer), project: 计("project", tx.project), entDictItem: 计("entDictItem", tx.entDictItem) } as unknown as typeof tx, ids))).toHaveLength(0);
    expect(数["entDictItem.findMany"]).toBe(1);
    expect(Object.values(数).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(5);
    // 2 号项改名、设置里又新加一项叫「公海捞取」：原名不再认，现值「公海捞取」的客户跟项目走（个人自持那半不动）
    await prisma.entDictItem.upsert({ where: { id: "dict-assign-2" }, create: { id: "dict-assign-2", kind: "assign", name: "展会项目", sort: 2, active: true }, update: { name: "展会项目" } });
    await prisma.entDictItem.create({ data: { id: "occ-item", kind: "assign", name: "公海捞取", sort: 9, active: true } });
    const 变 = await prisma.$transaction((tx) => 重算客户分配(tx, ids));
    expect(变).toHaveLength(250);
    expect(await 现值("occ-c1")).toBe("自动分配");
    expect(await 现值("occ-c0")).toBe("个人自持");
  });

  it("设置里把「公海捞取」改名后：系统写入用现名，重算仍锁；改回原名后现名客户不再算锁、原名照锁；合并后分配同样认", async () => {
    const 改名 = (name: string) => prisma.entDictItem.upsert({ where: { id: "dict-assign-2" }, create: { id: "dict-assign-2", kind: "assign", name, sort: 2, active: true }, update: { name } });
    await 改名("展会项目");
    const 甲 = await 客户("指定分配"); await 项目(甲, 1, "自动分配");
    const 乙 = await 客户("公海捞取"); await 项目(乙, 1, "自动分配"); // 改名前存着原名的
    await prisma.$transaction((tx) => 写公海捞取(tx, 甲)); // 系统领公海：写字典现名
    expect(await 现值(甲)).toBe("展会项目");
    const 变 = await prisma.$transaction((tx) => 重算客户分配(tx, [甲, 乙]));
    expect(变).toEqual([]);
    expect(await 现值(甲)).toBe("展会项目");
    expect(await 现值(乙)).toBe("公海捞取");
    expect(await 合并后客户分配(prisma, { id: 甲, assignWay: "展会项目" })).toBeUndefined();
    await 改名("公海捞取"); // 改回
    expect(await prisma.$transaction((tx) => 重算客户分配(tx, [乙]))).toEqual([]);
    // 1213A-small4：系统写公海捞取时同时写了锁定标记（assignLock），判断认标记，所以甲改回原名后仍锁（不漏锁）
    expect(await prisma.$transaction((tx) => 重算客户分配(tx, [甲]))).toEqual([]);
    // 没有标记、只有字典现名的客户（老数据 / 改名前后手工存的）：改回原名后现名不再是锁定名，照项目重算
    const 丙 = await 客户("展会项目"); await 项目(丙, 1, "自动分配");
    expect((await prisma.$transaction((tx) => 重算客户分配(tx, [丙]))).map((x) => x.新)).toEqual(["自动分配"]);
  });

  it("1213A-small9：现值已是「公海捞取」但没标记的，系统写公海捞取顺手补标记（不回原值）；已有别的标记不盖；写过的再来一次什么都不动", async () => {
    const 读锁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id }, select: { assignLock: true } })).assignLock;
    const 甲 = await 客户("公海捞取"); // 老数据：值对、没标记
    expect(await 读锁(甲)).toBeNull();
    expect(await prisma.$transaction((tx) => 写公海捞取(tx, 甲))).toBeUndefined(); // 没改分配方式，没有「原值」可还
    expect(await 现值(甲)).toBe("公海捞取");
    expect(await 读锁(甲)).toBe("公海捞取");
    const 乙 = await 客户("公海捞取", 人工锁定);
    await prisma.$transaction((tx) => 写公海捞取(tx, 乙));
    expect(await 读锁(乙)).toBe(人工锁定);
    await prisma.$transaction((tx) => 写公海捞取(tx, 甲));
    expect(await 读锁(甲)).toBe("公海捞取");
  });

  it("导入一趟里碰过的客户先登记、一趟写完统一重算一次（中途不算）", async () => {
    const 甲 = await 客户(null); const 乙 = await 客户(null);
    await prisma.$transaction(async (tx) => {
      await 收集后重算(tx, async () => {
        await tx.project.create({ data: { name: "收集甲", customerId: 甲, ownerId: 人.id, creatorId: 人.id, assignMode: "自动分配", createdAt: new Date(起) } });
        await 项目变了(tx, [甲]);
        expect((await tx.customer.findUnique({ where: { id: 甲 }, select: { assignWay: true } }))!.assignWay).toBeNull(); // 登记时没当场算
        await tx.project.create({ data: { name: "收集乙", customerId: 乙, ownerId: 人.id, creatorId: 人.id, assignMode: "指定分配", createdAt: new Date(起) } });
        await 项目变了(tx, [乙, 甲]);
      });
    }, { timeout: 20_000 });
    expect(await 现值(甲)).toBe("自动分配");
    expect(await 现值(乙)).toBe("指定分配");
  });
});

describe("两人同时操作：同一客户同时建两个项目，按库里最后状态算，不丢", () => {
  it("两个事务同时各建一个项目 + 重算：最后客户 = 最早有值那个项目的值", async () => {
    const 甲 = await 客户(null);
    const 建 = (第几: number, 方式: string) => prisma.$transaction(async (tx) => {
      await tx.project.create({ data: { name: `并发${第几}`, customerId: 甲, ownerId: 人.id, creatorId: 人.id, assignMode: 方式, createdAt: new Date(起 + 第几 * 1000) } });
      await 重算客户分配(tx, [甲]);
    }, { timeout: 20_000 });
    await Promise.all([建(2, "指定分配"), 建(1, "自动分配")]);
    expect(await prisma.project.count({ where: { customerId: 甲 } })).toBe(2);
    expect(await 现值(甲)).toBe("自动分配"); // 先后到达都一样：库里最早那个项目是自动分配
    await 重算客户分配(prisma, [甲]); // 再算一遍结果不变
    expect(await 现值(甲)).toBe("自动分配");
  });
});

describe("各入口：项目写好以后客户这格跟项目（先红后绿）", () => {
  it("新建线索 / 线索转化（线索建项目）", async () => {
    const c = await 客户("指定分配");
    const lead = await prisma.lead.create({ data: { name: "线索甲", ownerId: 人.id } });
    await prisma.$transaction((tx) => 线索建项目(tx, { 线索名: "线索甲", leadId: lead.id, customerId: c, ownerId: 人.id, creatorId: 人.id, 分配方式: "自动分配" }));
    expect(await 现值(c)).toBe("自动分配"); // 接之前仍是「指定分配」
  });

  it("补潜客培育（新建客户带的培育项目 / 公海领取补的）", async () => {
    const c = await 客户(null);
    await prisma.$transaction((tx) => 补潜客培育(tx, { customerId: c, 客户名: "培育客户", ownerId: 人.id, creatorId: 人.id, 分配方式: "自动分配" }));
    expect(await 现值(c)).toBe("自动分配");
  });

  it("个人自持是锁定类：销售自己建的客户再挂项目也不被盖", async () => {
    const c = await 客户("个人自持");
    await prisma.$transaction((tx) => 补潜客培育(tx, { customerId: c, 客户名: "自持客户", ownerId: 人.id, creatorId: 人.id, 分配方式: "自动分配" }));
    expect(await 现值(c)).toBe("个人自持");
  });

  it("查重领取 / 重复咨询建线索项目", async () => {
    const c = await 客户(null);
    await prisma.$transaction((tx) => 查重领取建线索项目(tx, { customerId: c, 项目名: "重复咨询线索", 接手人: 人.id, 创建人: 人.id, 渠道: "", 对接人: null, 线: "内贸", 分配方式: "指定分配" } as never));
    expect(await 现值(c)).toBe("指定分配");
  });

  it("项目后来改分配方式（暂不分配 → 指定分配）：客户跟着变", async () => {
    const c = await 客户("暂不分配"); const p = await 项目(c, 1, "暂不分配");
    await prisma.$transaction(async (tx) => {
      await tx.project.update({ where: { id: p }, data: { assignMode: "指定分配" } });
      await 项目变了(tx, [c]);
    });
    expect(await 现值(c)).toBe("指定分配");
  });

  it("合并：按合并后名下项目重算；项目全空留空，不取较早那位的值；锁定类不动", async () => {
    const A = await 客户("指定分配"); await 项目(A, 1, null);
    expect(await 合并后客户分配(prisma, { id: A, assignWay: "指定分配" })).toBeNull(); // 算不出 = 留空
    const A2 = await 客户("个人自持"); await 项目(A2, 1, null);
    expect(await 合并后客户分配(prisma, { id: A2, assignWay: "个人自持" })).toBeUndefined();
    const A3 = await 客户("指定分配"); await 项目(A3, 1, "自动分配");
    expect(await 合并后客户分配(prisma, { id: A3, assignWay: "指定分配" })).toBe("自动分配");
    const A5 = await 客户("指定分配"); // 合并后一个项目都没有：保持原值
    expect(await 合并后客户分配(prisma, { id: A5, assignWay: "指定分配" })).toBeUndefined();
    const A4 = await 客户(null); await 项目(A4, 1, null);
    expect(await 合并后客户分配(prisma, { id: A4, assignWay: null })).toBeUndefined(); // 本来就空：不动
  });

  it("撤销还原（市场转销售撤销）：按记下的旧 → 新还；之后被人改过的不动；老记录的单个 id 照老办法还成空", async () => {
    const 甲 = await 客户("暂不分配"); const 乙 = await 客户("暂不分配"); const 丙 = await 客户("指定分配");
    await 项目(甲, 1, "自动分配"); await 项目(乙, 1, "自动分配");
    const 变 = await prisma.$transaction((tx) => 重算客户分配(tx, [甲, 乙]));
    expect(await 现值(甲)).toBe("自动分配");
    await prisma.customer.update({ where: { id: 乙 }, data: { assignWay: "指定分配" } }); // 乙之后被人改过
    await prisma.$transaction((tx) => 还原客户分配(tx, [...变.map(编码还原), 丙], [甲, 乙, 丙]));
    expect(await 现值(甲)).toBe("暂不分配");
    expect(await 现值(乙)).toBe("指定分配");
    expect(await 现值(丙)).toBeNull(); // 老写法：单个 id = 补的指定分配还成空
  });

  it("浏览器带回来的旧值不在字典里：不还", async () => {
    const 甲 = await 客户("自动分配");
    await prisma.$transaction((tx) => 还原客户分配(tx, [`${甲}\u0001乱写的值\u0001自动分配`], [甲]));
    expect(await 现值(甲)).toBe("自动分配");
  });
});

/* ───────── 守门：每个建项目 / 改项目分配方式的入口都接了 ───────── */
describe("守门：入口都调了 项目变了 / 重算客户分配", () => {
  const 文件们 = 源文件们();
  const 读 = (后缀: string) => fs.readFileSync(文件们.find((f) => f.endsWith(后缀))!, "utf8");

  it("建档向导（lib/project/wizard.ts 前端也引，不能直接 import 服务端）由调用方在 向导 之后调", () => {
    expect(读("actions/project-create-actions.ts")).toMatch(/await 向导\(tx, customerId\);\s*\n\s*await 记卡记号\(tx, [^\n]*\n\s*await 项目变了\(tx, \[customerId\]\)/);
  });

  it("每一处 Project create 所在文件都调了 项目变了（导入撤回恢复的建回项目除外）", () => {
    const 写处 = 找写处(文件们, /\.project\.(create|createMany|upsert)\(/g).filter((w) => !(w.文件 === "lib/enterprise-import/project-target.ts" && w.函数 === "建回项目") && w.文件 !== "lib/project/wizard.ts");
    const 坏 = 写处.filter((w) => !/项目变了\(/.test(fs.readFileSync(文件们.find((f) => f.endsWith(w.文件))!, "utf8"))).map((w) => `${w.位置}（${w.函数}）`);
    expect(坏).toEqual([]);
  });

  it("改项目分配方式的几处都接了（分配线索 / 公海领旧项目 / 撤销自动分配 / 落新客户分配）", () => {
    expect(读("actions/lead-assign-actions.ts")).toMatch(/改方式\) await 项目变了\(/);
    expect(fs.readFileSync("src/actions/dedupe-claim-actions.ts", "utf8")).toMatch(/改项目分配方式\(tx, a\.me, id, a\.way, "领取"\);[^\n]*\n\s*await 项目变了\(/);
    expect(读("enterprise/auto-assign-undo.ts")).toMatch(/还了\.count\) await 项目变了\(/);
    expect(读("flows/new-cust-assign.ts")).toMatch(/await 项目变了\(tx, \[x\.customerId\]\)/);
  });

  it("市场转销售不再一律补指定分配；撤销用 还原客户分配；导入一趟用 收集后重算；合并不取较早值", () => {
    const m = 读("enterprise/market-transfer.ts");
    expect(m).not.toMatch(/补客户分配\(/);
    expect(m).toMatch(/重算客户分配\(tx, \[customerId\]\)/);
    expect(m).toMatch(/还原客户分配\(tx, 带过来\.补分配/);
    expect(读("enterprise-import/apply.ts")).toMatch(/收集后重算\(tx, async \(\) => \{ for \(const w of 段\)/);
    const g = 读("enterprise/customer-merge.ts");
    expect(g).toMatch(/delete 要改\.客户分配/);
    expect(g).toMatch(/合并后客户分配\(tx, A\)/);
  });

  it("不改的入口还是原样：销售自己建档记个人自持（E-1230 六.4）、公海捞取照写、页面人工改照锁", () => {
    expect(读("actions/customer-actions.ts")).toMatch(/if \(记自持\) await 补客户分配\(tx, created\.id, 客户分配序号\.个人自持\)/);
    expect(fs.readFileSync("src/lib/flows/pool-claim-core.ts", "utf8")).toMatch(/await 写公海捞取\(tx, id, \{/);
    expect(读("actions/customer-actions.ts")).toMatch(/人工改分配方式的锁\(/);
  });

  it("读客户分配方式的地方只有这些文件（都读 Customer.assignWay 这一格）；新增读处要先过这里", () => {
    const 读处 = 文件们.filter((f) => /\bassignWay\b/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(path.join(__dirname, "..", "src"), f).split(path.sep).join("/")).sort();
    expect(读处).toEqual([
      "app/(app)/customers/CustomerForm.tsx", "app/(app)/customers/CustomersView.tsx", "app/(app)/customers/[id]/RecordView.tsx", "app/(app)/customers/[id]/page.tsx", "actions/customer-actions.ts",
      "lib/enterprise/customer-extra-filters.ts", "lib/enterprise/customer-list-query.ts", "app/(app)/projects/new/ProjectWizard.tsx", "lib/agent/query.ts", "lib/biz-core/assign-derive.ts",
      "lib/biz-core/assign-write.ts", "lib/biz-core/customer-assign-way.ts", "lib/biz-core/dict-kinds.ts", "lib/biz-core/dict.ts", "lib/biz-core/required.ts",
      "lib/concurrency.ts", "lib/enterprise-import/apply.ts", "lib/enterprise-import/clean.ts", "lib/enterprise-import/mapping.ts", "lib/enterprise-import/revert-followup-back.ts",
      "lib/enterprise-import/revert.ts", "lib/enterprise-import/types.ts", "lib/enterprise/assign-lock.ts", "lib/enterprise/customer-merge.ts", "lib/enterprise/list-cols-table.ts",
      "lib/flows/new-cust-assign.ts", "lib/project/db.ts", "lib/project/required-fill.ts",
      "lib/team-scope.ts", // 兼教练建项目那笔事务放行「按项目重算」这一格，只认字段名、不读值
    ].sort());
  });
});
