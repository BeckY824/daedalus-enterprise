/** X³ 读数里打码后撞名 / 本来同名的客户分得清；按线索名找得到自己的线索。素材全编造。 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-x3same-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 开能力 = vi.hoisted(() => new Set<string>());
const 业务 = vi.hoisted(() => ({ projectMode: true }));
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  return { ...m, 能力: (k: string) => 开能力.has(k) || m.能力(k as never), 新功能开着: (k: string) => 开能力.has(k) || m.新功能开着(k) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), ...业务 }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, 岗位登录人: async () => null, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 找实体 } from "@/lib/ai-entity-link";
import { 造打码器 } from "@/lib/enterprise/name-mask";
import { 收同名表, 出同名, 补序号, 空值归一组, 同名编号, 去序号 } from "@/lib/enterprise/same-name";
import { 历史成屏, 末个同名 } from "@/lib/thread-history";
import type { ToolContext } from "@/lib/agent/tool-context";


const 人 = { 老板: "xs_boss", 兼管: "xs_cm", 甲: "xs_a", 乙: "xs_b" } as const;
type 谁 = keyof typeof 人;
const 以 = <T,>(r: 谁, f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: "SALES" }; return 以谁的身份(人[r], f); };
/** 一轮回答 = 一个 ctx */
/** 上一轮 = 同一段对话：序号表照页面那样转一圈 JSON 带过来 */
const 新ctx = async (r: 谁, 上一轮?: ToolContext) => ({ userId: 人[r], userName: r, b: await getBusiness(), recordOffset: 0, proposals: [], 同名: 收同名表(上一轮 && JSON.parse(JSON.stringify(出同名(上一轮))).同名) }) as unknown as ToolContext;
const 调用 = (r: 谁, ctx: ToolContext) => (名: string, args: Record<string, unknown>) => 以(r, async () => TOOL_MAP.get(名)!.run(args, ctx));
const 一轮 = async (r: 谁) => 调用(r, await 新ctx(r));
const 全文 = (x: unknown) => JSON.stringify(x);
const 序 = (名: string, n: number) => `${名}（同名第 ${n} 位）`;
let 子: string, 丑: string, 双一: string, 双二: string;
const 子名 = "子13800007704", 丑名 = "子13811117704", 码名 = "子138****7704";

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [k, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: k, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 人.老板, bizRole: "director" },
    { userId: 人.兼管, bizRole: "coach,sales_mgr" },
    { userId: 人.甲, bizRole: "sales", managerId: 人.兼管 },
    { userId: 人.乙, bizRole: "sales" },
  ] });
  let 次 = 0;
  const 起 = 20_000 * 86_400_000; // 固定 epoch 毫秒；只要求建档有先后
  vi.useFakeTimers({ toFake: ["Date"], now: 起 + 400 * 86_400_000 });
  const 建 = async (name: string, owner: 谁, 项名: string, 额: number) => {
    const c = await raw.customer.create({ data: { name, phone: "", salesOwnerId: 人[owner], createdAt: new Date(起 + ++次 * 86_400_000) } });
    await raw.project.create({ data: { name: 项名, customerId: c.id, ownerId: 人[owner], creatorId: 人[owner], phase: "订单", node: "交付验收", signDate: new Date(起), contractAmount: 额, contractCurrency: "CNY" } });
    return c.id;
  };
  子 = await 建(子名, "乙", "项子", 260000);
  丑 = await 建(丑名, "乙", "项丑", 150000);
  双一 = await 建("双生户", "甲", "项双一", 1000);
  双二 = await 建("双生户", "甲", "项双二", 2000);
  await 建("独一户", "甲", "项独", 3000);
  await raw.project.create({ data: { name: "索寅线索项", customerId: 双一, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } });
  await raw.project.create({ data: { name: "索子线索项", customerId: 子, ownerId: 人.乙, creatorId: 人.乙, phase: "线索", node: "线索验证" } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 60_000);
afterAll(async () => { vi.useRealTimers(); delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("X³ 同名的两位客户不并成一位", () => {
  it("打码后撞名：组成明细带序号，项目记在各自名下，完整号码和序号外的字不给", async () => {
    const 调 = await 一轮("兼管");
    const r = await 调("query_metric", { metric: "contract_amount", listParts: true });
    const 组成 = (r.data as { 组成: { 项目: string; 客户: string }[] }).组成;
    const 客of = (项: string) => 组成.find((x) => x.项目 === 项)!.客户;
    expect(客of("项子")).toBe(序(码名, 1));
    expect(客of("项丑")).toBe(序(码名, 2));
    expect(客of("项双一")).toBe(序("双生户", 1));
    expect(客of("项双二")).toBe(序("双生户", 2));
    expect(客of("项独")).toBe("独一户");
    expect(全文(r.data)).not.toMatch(/13800007704|13811117704/);
    expect(全文(r.data)).not.toContain(子);
    expect(全文(r.data)).toContain("同名说明");
  });

  it("同一轮里序号不变；带序号的名字能链到对的那位、能当参数用", async () => {
    const 调 = await 一轮("老板");
    const 搜 = await 调("search_customers", { query: "双生户", scope: "team" });
    const 行 = (搜.data as { customers: { id: string; name: string }[] }).customers;
    const 名of = new Map(行.map((x) => [x.id, x.name]));
    expect(名of.get(双一)).toBe(序("双生户", 1));
    expect(名of.get(双二)).toBe(序("双生户", 2));
    const 读 = await 调("get_customer", { id: 双二 });
    expect((读.data as { name: string }).name).toBe(序("双生户", 2));
    const 按名 = await 调("get_customer", { name: 序("双生户", 2) });
    expect((按名.data as { id: string }).id).toBe(双二);
    const 答 = `${序("双生户", 1)}和${序("双生户", 2)}`;
    expect(找实体(答, 行).map((x) => x.id)).toEqual([双一, 双二]);
  });

  it("结果里有打码的字：写明看着一样不代表同一个人；看得到全名全号的人不加", async () => {
    const 问 = async (r: 谁) => 全文((await (await 一轮(r))("query_metric", { metric: "contract_amount", listParts: true })).data);
    expect(await 问("兼管")).toContain("打码说明");
    expect(await 问("老板")).not.toContain("打码说明");
  });

  it("不撞名一个字不加", async () => {
    const r = await (await 一轮("老板"))("search_customers", { query: "独一户", scope: "team" });
    expect(全文(r.data)).not.toContain("同名");
  });

  it("按客户名称分组：同名两位分两行", async () => {
    const r = await (await 一轮("老板"))("query_records", { 表: "客户", 分组: "姓名" });
    const 分组 = 全文((r.data as { 分组: unknown }).分组);
    expect(分组).toContain(序("双生户", 1));
    expect(分组).toContain(序("双生户", 2));
  });

  it("按线索名找：自己看得到的线索阶段项目答得出客户，看不到的仍说没找到", async () => {
    const r = await (await 一轮("甲"))("find_person", { name: "索寅" });
    expect(全文(r.data)).toContain("索寅线索项");
    expect(全文(r.data)).toContain("双生户");
    const 无 = await (await 一轮("甲"))("find_person", { name: "索子" });
    expect((无.data as { 找到: number }).找到).toBe(0);
    expect(全文(无.data)).not.toContain("索子线索项");
  });

  it("按简称分组：照原来按值分组，没填的合成一组", async () => {
    const r = await (await 一轮("老板"))("query_records", { 表: "客户", 分组: "简称" });
    expect((r.data as { 分组: unknown[] }).分组).toEqual([{ 简称: "(空)", 条数: 5 }]);
  });

  it("先单独读过第二位、后面才撞名：没带序号的名字不链到任何一位", async () => {
    const 调 = await 一轮("老板");
    const 读 = (await 调("get_customer", { id: 双二 })).data as { id: string; name: string };
    const 组成 = ((await 调("query_metric", { metric: "contract_amount", listParts: true })).data as { 组成: { 项目: string; 客户: string }[] }).组成;
    const 一名 = 组成.find((x) => x.项目 === "项双一")!.客户;
    const 链 = 找实体(`${一名}签了项双一`, [{ id: 读.id, name: 读.name }]);
    expect(链.filter((x) => x.id === 双二)).toEqual([]);
  });

  it("上一轮的第 1 位，下一轮再问还是同一位", async () => {
    const 前ctx = await 新ctx("老板");
    const 前 = 调用("老板", 前ctx);
    await 前("get_customer", { id: 双二 });
    const 行 = ((await 前("search_customers", { query: "双生户", scope: "team" })).data as { customers: { id: string; name: string }[] }).customers;
    const 上 = 行.find((x) => x.name === 序("双生户", 1))!.id;
    const 后ctx = await 新ctx("老板", 前ctx);
    const 后 = (await 调用("老板", 后ctx)("get_customer", { name: 序("双生户", 1) })).data as { id?: string };
    expect(后.id).toBe(上);
  });

  it("收尾补序号：先单独读到的那位补成第几位，撞名的名字不带序号不链", async () => {
    const ctx = await 新ctx("老板");
    const 调 = 调用("老板", ctx);
    const 读 = (await 调("get_customer", { id: 双二 })).data as { id: string; name: string };
    expect(读.name).toBe("双生户");
    await 调("search_customers", { query: "双生户", scope: "team" });
    const 名单 = [{ id: 读.id, name: 读.name }];
    await 补序号(名单, ctx);
    expect(名单[0].name).toBe(序("双生户", 1)); // 先见到的就是第 1 位
    expect(找实体("双生户这边该跟进了", 名单)).toEqual([]);
    expect(找实体(`${序("双生户", 1)}该跟进了`, 名单).map((x) => x.id)).toEqual([双二]);
    // 序号表不带库里编号；存进对话、重开后原样带得回来
    const 表 = 出同名(ctx).同名!;
    expect(全文(表)).not.toContain(双一);
    expect(全文(表)).not.toContain(双二);
    const { jobs } = 历史成屏([
      { id: "u", role: "user", text: "问", model: null, ms: null, steps: null, refs: null, createdAt: "" },
      { id: "a", role: "assistant", text: "答", model: null, ms: null, steps: null, refs: JSON.parse(JSON.stringify({ 同名: 表 })), createdAt: "" },
    ]);
    expect(末个同名([jobs[0].value.answer, undefined])).toEqual(表);
  });

  it("序号表不存任何客户名（撞名的、不撞名的都一样）", async () => {
    const ctx = await 新ctx("老板");
    const 调 = 调用("老板", ctx);
    await 调("search_customers", { query: "双生户", scope: "team" });
    await 调("search_customers", { query: "独一户", scope: "team" });
    const 表 = 出同名(ctx).同名!;
    expect(表.length).toBe(2);
    expect(全文(表)).not.toMatch(/双生户|独一户/);
  });

  it("重开后整份打码：全号和打码名两个条目不并成一个、第 1 位不换人", async () => {
    const ctx = await 新ctx("老板");
    const 行 = (甲名: string, 乙名: string) => ({ data: [{ id: 子, name: 甲名 }, { id: 丑, name: 乙名 }] });
    await 同名编号(行(子名, 丑名), 行(子名, 码名), ctx);
    const 原表 = 出同名(ctx);
    const 打 = 造打码器((id) => id !== 人.甲);
    const 回 = 收同名表(JSON.parse(全文(打.深({ refs: 原表 }).refs)).同名);
    expect(回.size).toBe(2);
    expect([...回]).toEqual(原表.同名);
  });

  it("同一问里认回几次，客户编号只扫一次", async () => {
    const 前ctx = await 新ctx("老板");
    await 调用("老板", 前ctx)("search_customers", { query: "双生户", scope: "team" });
    const ctx = await 新ctx("老板", 前ctx);
    const 扫 = vi.spyOn(raw.customer, "findMany");
    const 认 = async (n: number) => (await 去序号("get_customer", { name: 序("双生户", n) }, ctx)).args.id;
    expect([await 认(1), await 认(2), await 认(1)]).toEqual([双一, 双二, 双一]);
    expect(扫).toHaveBeenCalledTimes(1);
    扫.mockRestore();
  });

  it("同一显示名超过上限：整条记成认不出，下一问不截一半、不认旧序号", async () => {
    const 前ctx = await 新ctx("老板");
    await 调用("老板", 前ctx)("search_customers", { query: "双生户", scope: "team" });
    const [键, 列] = 出同名(前ctx).同名![0];
    const 假 = Array.from({ length: 49 }, (_, i) => "a".repeat(14) + String.fromCharCode(97 + Math.floor(i / 16), 97 + (i % 16)));
    前ctx.同名!.set(键, [...列, ...假]);
    expect(出同名(前ctx).同名).toEqual([[键, []]]);
    const 后ctx = await 新ctx("老板", 前ctx);
    const 后 = 调用("老板", 后ctx);
    expect(全文(await 后("get_customer", { name: 序("双生户", 1) }))).toContain("重新挑");
    await 后("search_customers", { query: "双生户", scope: "team" });
    expect(全文(await 后("get_customer", { name: 序("双生户", 1) }))).toContain("重新挑");
    expect(出同名(后ctx).同名).toEqual([[键, []]]);
  });

  it("序号认不回来：不列候选另编号，让它重新挑", async () => {
    const r = await (await 一轮("老板"))("get_customer", { name: 序("双生户", 1) });
    expect(全文(r.data)).toContain("重新挑");
    expect(全文(r.data)).not.toContain("需要挑一位");
  });

  it("按姓名分组时空名字归一组", () => {
    const g = [{ name: "", id: "a", _count: { _all: 2 } }, { name: "甲", id: "b", _count: { _all: 1 } }, { name: null, id: "c", _count: { _all: 3 } }];
    expect(空值归一组(g, "name").map((x) => [x.name, x._count._all])).toEqual([["甲", 1], [null, 5]]);
  });
});
