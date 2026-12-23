/**
 * T-0768：query_records 对数据库必填列问「为空 / 非空」、对必填的「人」列问「不等于」，Prisma 直接拒收、整次查询抛错。
 *
 * 钉的是：
 * - 穷举：全部表 × 字段 × 适用运算，加全部关联，企业版和非企业版一种都不许抛（以后加字段自动覆盖）
 * - 三种角色经真工具按项目金额、负责人筛跟进记录不抛，且各自看得见的范围不变
 * - 负责人不等于某人条数对；可空的人列（渠道负责人）仍含没填的
 * - 必填数字列（项目金额）问为空 / 非空：回一句怎么改写，不答 0 条
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 关联们, 查询表, 校验规格, 编译, 表们, 运算符, type 名映射, type 字段, type 表名, type 运算 } from "@/lib/agent/query";

const b = DEFAULT_BUSINESS;
const 列定义 = (模型: string, 列: string) =>
  Prisma.dmmf.datamodel.models.find((m) => m.name.toLowerCase() === 模型.toLowerCase())?.fields.find((f) => f.name === 列);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("穷举：表和关联 × 适用运算", () => {
  const 映射: 名映射 = { 人: new Map([["某人", ["u1"]]]), 部门: new Map([["某部", ["d1"]]]) };
  const 给值 = (f: 字段, op: 运算): unknown => {
    if (op === "为空" || op === "非空") return undefined;
    if (op === "最近天数") return 30;
    const 单 = f.型 === "数字" ? 1 : f.型 === "真假" ? true : f.型 === "日期" ? "2000-01-01"
      : f.型 === "人" ? "某人" : f.型 === "部门" ? "某部"
      : f.名 === "待谁处理" ? "负责人确认" : f.取值?.[0] ?? "字"; // 待谁处理只认那几步的叫法，别的词回提示（T-0965，下面单独钉）
    return op === "属于" ? [单] : 单;
  };
  const 组合 = (表: 表名) => Object.entries(查询表(表, b).字段).flatMap(([键, f]) =>
    (Object.keys(运算符) as 运算[]).filter((op) => (运算符[op].适用 as readonly string[]).includes(f.型))
      .map((op) => ({ f, op, 条件: { 字段: 键, 运算: op, 值: 给值(f, op) } })));
  const 要提示 = (表: 表名, f: 字段, op: 运算) =>
    f.型 === "数字" && (op === "为空" || op === "非空") && !!列定义(表们[表].模型, f.列)?.isRequired;

  it.each([["企业版", "1"], ["非企业版", ""]])("%s：一种都不抛", async (_名, 开) => {
    vi.stubEnv("CRM_ENTERPRISE", 开);
    忘掉企业版范围();
    const 坏: string[] = [];
    let 查了 = 0, 提示了 = 0;
    const 试 = async (名: string, 从: 表名, 该提示: boolean, 规格: Record<string, unknown>) => {
      let s;
      try { s = 校验规格({ 表: 从, ...规格 }, b); } catch (e) {
        if (该提示 && /这一格必有值/.test((e as Error).message)) 提示了++;
        else 坏.push(`${名}：${(e as Error).message.slice(0, 80)}`);
        return;
      }
      if (该提示) { 坏.push(`${名}：该回提示没回`); return; }
      查了++;
      try {
        const 表 = (prisma as unknown as Record<string, { count(a: unknown): Promise<number> }>)[表们[从].模型];
        await 表.count({ where: 编译(s, b, 映射).where });
      } catch (e) { 坏.push(`${名}：${(e as Error).name}`); }
    };
    for (const 表 of Object.keys(表们) as 表名[])
      for (const { f, op, 条件 } of 组合(表)) await 试(`${表}.${f.名} ${op}`, 表, 要提示(表, f, op), { 条件: [条件] });
    for (const [路径, 定] of Object.entries(关联们))
      for (const { f, op, 条件 } of 组合(定.到)) await 试(`${路径}.${f.名} ${op}`, 定.从, 要提示(定.到, f, op), { 条件: [], 关联: { 路径, 条件: [条件] } });
    expect(坏).toEqual([]);
    // 防空转：真的查了几千种，提示那一支也走到了
    expect(查了).toBeGreaterThan(3000);
    expect(提示了).toBeGreaterThan(10);
  }, 60000);

  it("待谁处理填了没有的步：回提示、说清只能是哪几步", () => {
    expect(() => 校验规格({ 表: "线索验证", 条件: [{ 字段: "待谁处理", 运算: "等于", 值: "字" }] }, b)).toThrow(/没有「字」这一步。只能是：.*负责人确认/);
  });

  it("白名单里的列在表结构里都找得到（找不到会被当成可空列）", () => {
    const 缺 = (Object.keys(表们) as 表名[]).flatMap((t) => Object.values(表们[t].字段 as Record<string, 字段>)
      .filter((f) => !列定义(表们[t].模型, f.列)).map((f) => `${t}.${f.列}`));
    expect(缺).toEqual([]);
  });
});

describe("编译：只动这一个条件", () => {
  const where = (表: string, 条件: unknown[]) => (编译(校验规格({ 表, 条件 }, b)).where as { AND: unknown[] }).AND;
  it("可空列照旧比 null；必填文本比空串；其余必填恒 0 条 / 不加限制，同伴条件都还在", () => {
    expect(where("客户", [{ 字段: "备注", 运算: "为空" }, { 字段: "预计签约", 运算: "非空" }])).toEqual([{ remark: null }, { expectedSignAt: { not: null } }]);
    expect(where("跟进记录", [{ 字段: "标题", 运算: "为空" }, { 字段: "内容", 运算: "非空" }])).toEqual([{ title: "" }, { content: { not: "" } }]);
    expect(where("任务", [{ 字段: "负责人", 运算: "为空" }, { 字段: "标题", 运算: "等于", 值: "甲" }])).toEqual([{ ownerId: { in: [] } }, { title: "甲" }]);
    expect(where("任务", [{ 字段: "建档时间", 运算: "非空" }, { 字段: "标题", 运算: "等于", 值: "甲" }])).toEqual([{}, { title: "甲" }]);
  });
  it("数字提示：默认 0 的说没填记 0，没有默认 0 的不这么说；可空数字列不提示", () => {
    expect(() => 校验规格({ 表: "项目", 条件: [{ 字段: "金额", 运算: "为空" }] }, b)).toThrow(/没填记 0.*「等于」0/);
    expect(() => 校验规格({ 表: "项目回款", 条件: [{ 字段: "金额", 运算: "为空" }] }, b)).toThrow(/^(?!.*没填记 0).*这一格必有值/);
    expect(where("项目", [{ 字段: "合同金额", 运算: "为空" }])).toContainEqual({ contractAmount: null });
  });
  it("「没填记 0」只说给金额列；次数、排序的 0 是真实值", () => {
    for (const 表 of ["项目", "商机"])
      expect(() => 校验规格({ 表, 条件: [{ 字段: "金额", 运算: "非空" }] }, b)).toThrow(/没填记 0/);
    for (const [表, 字段] of [["客户", "退回公海次数"], ["部门", "排序"]])
      expect(() => 校验规格({ 表, 条件: [{ 字段, 运算: "为空" }] }, b)).toThrow(/^(?!.*没填记 0).*这一格必有值（0 也是真实值）.*「等于」「大于」/);
  });
});

describe("真工具：三种角色按项目金额、负责人筛跟进记录", () => {
  type 人 = { id: string; name: string };
  type 读 = { summary: string; data: { 总数?: number; error?: string; 结果?: { 内容: string }[] } };
  let 管理员: 人, 经理: 人, 甲: 人, 乙: 人;
  const 造人 = async (name: string, role: string): Promise<人> => prisma.user.create({ data: { email: name, name, title: "", role, password: "x" } });
  const 跑 = (me: 人, args: Record<string, unknown>) => 以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === "query_records")!.run(args, { userId: me.id, userName: me.name, b: { ...b, projectMode: true }, recordOffset: 0, proposals: [] } as never)) as Promise<读>;
  const 按项目 = (me: 人, 条件: Record<string, unknown>) => 跑(me, { 表: "跟进记录", 条件: [], 关联: { 路径: "跟进记录.项目", 条件: [条件] } });
  const 内容 = (r: 读) => { expect(r.data.error).toBeUndefined(); return (r.data.结果 ?? []).map((x) => x.内容).sort(); };

  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    管理员 = await 造人("管理员", "ADMIN");
    经理 = await 造人("经理", "MANAGER");
    甲 = await 造人("甲", "SALES");
    乙 = await 造人("乙", "SALES");
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    await prisma.entMember.createMany({ data: [
      { userId: 管理员.id, bizRole: "admin" }, { userId: 经理.id, bizRole: "sales_mgr" },
      { userId: 甲.id, bizRole: "sales", managerId: 经理.id }, { userId: 乙.id, bizRole: "sales", managerId: 经理.id },
    ] });
    invalidateSettingsCache();
    忘掉企业版范围();
    const 渠道负责 = [甲.id, null];
    for (const [i, [主, 金额]] of ([[甲, 0], [乙, 500]] as const).entries()) {
      const c = await prisma.customer.create({ data: { name: `客户${主.name}`, phone: "", salesOwnerId: 主.id, channelOwnerId: 渠道负责[i] } });
      const p = await prisma.project.create({ data: { name: `项目${主.name}`, customerId: c.id, ownerId: 主.id, creatorId: 主.id, phase: "商机", node: "明确需求", amount: 金额 } });
      const f = await prisma.followUp.create({ data: { customerId: c.id, ownerId: 主.id, type: "PHONE", title: "", content: `${主.name}的沟通` } });
      await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "明确需求" } });
    }
  });

  it("金额为空 / 非空：三种角色都回提示、不答条数；照提示改成等于 0 查得到没填的", async () => {
    for (const me of [管理员, 经理, 甲]) {
      for (const 运算 of ["为空", "非空"]) {
        const r = await 按项目(me, { 字段: "金额", 运算 });
        expect(r.data.error).toMatch(/这一格必有值，没填记 0/);
        expect(r.data.总数).toBeUndefined();
      }
      expect(内容(await 按项目(me, { 字段: "金额", 运算: "等于", 值: 0 }))).toEqual(["甲的沟通"]);
    }
  });

  it("负责人不等于某人、非空、为空：条数对，销售仍只看得到自己的", async () => {
    for (const me of [管理员, 经理]) {
      expect(内容(await 按项目(me, { 字段: "负责人", 运算: "不等于", 值: "甲" }))).toEqual(["乙的沟通"]);
      expect(内容(await 按项目(me, { 字段: "负责人", 运算: "非空" }))).toEqual(["乙的沟通", "甲的沟通"].sort());
      expect(内容(await 按项目(me, { 字段: "负责人", 运算: "为空" }))).toEqual([]);
    }
    expect(内容(await 按项目(甲, { 字段: "负责人", 运算: "不等于", 值: "甲" }))).toEqual([]);
    expect(内容(await 按项目(甲, { 字段: "负责人", 运算: "不等于", 值: "乙" }))).toEqual(["甲的沟通"]);
    expect(内容(await 按项目(甲, { 字段: "负责人", 运算: "非空" }))).toEqual(["甲的沟通"]);
  });

  it("没挂项目的沟通：按项目负责人非空、不等于某人都不出来", async () => {
    const c = await prisma.customer.findFirstOrThrow({ where: { salesOwnerId: 甲.id } });
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 甲.id, type: "PHONE", title: "", content: "没挂项目的沟通" } });
    expect(内容(await 跑(管理员, { 表: "跟进记录", 条件: [] }))).toContain("没挂项目的沟通");
    expect(内容(await 按项目(管理员, { 字段: "负责人", 运算: "非空" }))).toEqual(["乙的沟通", "甲的沟通"].sort());
    expect(内容(await 按项目(管理员, { 字段: "负责人", 运算: "不等于", 值: "甲" }))).toEqual(["乙的沟通"]);
  });

  it("可空的人列（渠道负责人）不等于某人：没填的仍算在内", async () => {
    const r = await 跑(管理员, { 表: "客户", 条件: [{ 字段: "渠道负责人", 运算: "不等于", 值: "甲" }], 只计数: true });
    expect(r.data.总数).toBe(1);
  });
});
