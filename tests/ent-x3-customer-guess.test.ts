/**
 * T-1234：X³ 经「….客户」按客户的任何字段（姓名、公司、省份、类型……）筛，看不到那位客户名字的人不能靠有没有结果猜出公海项目背后是谁。样本全编造。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 开票列表财务 } from "@/lib/enterprise/permissions";

const 人: Record<string, { id: string; name: string }> = {};
const 时 = () => 北京时刻("2000-01-01 08:00");
const 看的人 = ["sales", "mkt", "chan", "gm"] as const;
const 表们 = ["项目", "跟进记录", "项目回款", "卡点"] as const;

async function 造(客: string, owner: string, pooled: boolean, 记的人: string[]) {
  const o = 人[owner].id;
  const c = await prisma.customer.create({ data: { name: 客, shortName: `${客}简`, remark: `${客}备`, school: `${客}司`, addrProvince: `${客}省`, customerType: `${客}类`, phone: "", salesOwnerId: o } });
  const p = await prisma.project.create({ data: { name: `线-${owner}`, customerId: c.id, ownerId: o, creatorId: o, phase: "订单", node: "生产备货", amount: 9000, currency: "CNY", ...(pooled ? { pooledAt: 时() } : {}) } as never });
  for (const k of new Set([owner, ...记的人])) {
    await prisma.followUp.create({ data: { customer: { connect: { id: c.id } }, projectNode: { create: { projectId: p.id, node: "生产备货" } }, owner: { connect: { id: 人[k].id } }, title: "编造沟通", content: "编造内容", type: "PHONE", occurredAt: 时() } as never });
  }
  await prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 100, currency: "CNY", paidAt: 时(), userId: o } as never });
  await prisma.entBlocker.create({ data: { code: `BLK-${p.id}`, projectId: p.id, customerId: c.id, phase: "订单", type: "轻度卡点", impact: "短期不影响", obstacle: "编造", description: "编造", dueDays: 1, dueAt: 时(), creatorId: o } as never });
}

async function 查(who: string, args: Record<string, unknown>) {
  invalidateSettingsCache(); 忘掉企业版范围();
  const u = 人[who];
  const r = await 以谁的身份(u.id, () => TOOLS.find((t) => t.name === "query_records")!.run(args, { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0 } as never));
  return { summary: r.summary, data: r.data as Record<string, unknown> };
}
const 按客 = (表: string, 字段: string, 值: string, 运算: string, 另: Record<string, unknown>) => ({ 表, 关联: { 路径: `${表}.客户`, 条件: [{ 字段, 运算, 值 }] }, ...另 });
/** 回答里把问的名字抹掉，只比别的部分 */
const 抹 = (x: unknown, 名: string) => JSON.stringify(x).split(名).join("某");

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  for (const [k, bizRole, role] of [["sales", "sales", "SALES"], ["other", "sales", "SALES"], ["mkt", "marketing_mgr", "SALES"], ["chan", "channel_ops", "SALES"], ["gm", "director", "ADMIN"], ["lead", "sales", "SALES"], ["fin", "admin", "SALES"]] as const) {
    const u = await prisma.user.create({ data: { email: k, name: `测试${k}`, title: "员", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    人[k] = { id: u.id, name: u.name };
  }
  // lead 是 other 的直属上级、fin 是财务：本来就看得到暗公司
  await prisma.entMember.update({ where: { userId: 人.other.id }, data: { managerId: 人.lead.id } });
  开票列表财务.add(人.fin.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  // 同事的客户、项目在公海；看的人各在上面记过一条沟通（这一行他看得到，客户名不该猜得出）
  await 造("编造暗公司", "other", true, ["sales", "mkt", "chan", "lead", "fin"]);
  for (const k of ["sales", "mkt", "chan"]) await 造(`编造明${k}公司`, k, false, []);
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 分组列: Record<string, string> = { 项目: "节点", 跟进记录: "类型", 项目回款: "币种", 卡点: "卡点类型" };
const 排序列: Record<string, string> = { 项目: "金额", 跟进记录: "发生时间", 项目回款: "回款金额", 卡点: "影响" };

describe("经客户关联按名字筛", () => {
  for (const who of 看的人) for (const 表 of 表们) {
    it(`${who} 查${表}：看得到的照给，看不到的和不存在的一样`, async () => {
      const 看得到 = who === "gm" ? "编造暗公司" : `编造明${who}公司`;
      for (const [叫, 另] of [["明细", {}], ["计数", { 只计数: true }], ["排序", { 排序: { 字段: 排序列[表] } }], ["分组", { 分组: 分组列[表] }]] as const) {
        const [有, 没] = [await 查(who, 按客(表, "姓名", 看得到, "包含", 另)), await 查(who, 按客(表, "姓名", "编造无此公司", "包含", 另))];
        expect(有.data.error, 叫).toBeUndefined();
        expect(抹(有, 看得到), `${叫} 看得到的`).not.toBe(抹(没, "编造无此公司"));
        if (who === "gm") continue;
        for (const [字段, 后缀, 运算] of [["姓名", "", "包含"], ["姓名", "", "等于"], ["简称", "简", "包含"], ["备注", "备", "包含"], ["公司", "司", "包含"], ["学校", "司", "等于"], ["省份", "省", "等于"], ["客户类型", "类", "等于"]]) {
          const 暗 = `编造暗公司${后缀}`, 无 = `编造无此公司${后缀}`;
          const [a, b] = [await 查(who, 按客(表, 字段, 暗, 运算, 另)), await 查(who, 按客(表, 字段, 无, 运算, 另))];
          expect(抹(a, 暗), `${叫} ${字段} ${运算}`).toBe(抹(b, 无));
        }
      }
    });
  }

  // 别的经「….客户」的表同一条规矩：本人名下挂在同事客户上的任务，不能靠客户的字段试出是谁的
  it("查任务：看不到名字的客户和不存在的一样", async () => {
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "编造暗公司" } });
    for (const who of ["sales", "mkt", "chan"]) await prisma.task.create({ data: { title: "编造任务", customerId: c.id, ownerId: 人[who].id } as never });
    for (const who of ["sales", "mkt", "chan"]) for (const [字段, 后缀] of [["姓名", ""], ["公司", "司"], ["省份", "省"], ["客户类型", "类"]]) for (const 另 of [{}, { 只计数: true }]) {
      const 暗 = `编造暗公司${后缀}`, 无 = `编造无此公司${后缀}`;
      const [a, b] = [await 查(who, 按客("任务", 字段, 暗, "包含", 另)), await 查(who, 按客("任务", 字段, 无, "包含", 另))];
      expect(抹(a, 暗), `${who} ${字段}`).toBe(抹(b, 无));
    }
  });

  it("财务、主管（看下属）本来看得到的客户，按公司、省份、类型照样查得到", async () => {
    for (const who of ["fin", "lead"]) for (const 表 of 表们) for (const [字段, 后缀] of [["姓名", ""], ["公司", "司"], ["省份", "省"], ["客户类型", "类"]]) {
      const r = await 查(who, 按客(表, 字段, `编造暗公司${后缀}`, "等于", { 只计数: true }));
      expect(Number(r.data.总数), `${who} ${表} ${字段} ${JSON.stringify(r.data)}`).toBeGreaterThan(0);
    }
  });
});
