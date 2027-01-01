/** 题库的编造数据。调用前时钟已钉住、CRM_ENTERPRISE=1。返回四位提问人 */
import { prisma } from "@/lib/prisma";
import { resetDb } from "../../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 加天, 三态扫过键 } from "@/lib/enterprise/tri-state";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { dayjs } from "@/lib/utils";
import { 日串 } from "./时钟";

export const 号我 = "ou_x3_bank";

export async function 造世界() {
  await resetDb();
  清能力缓存(); invalidateSettingsCache(); 忘掉企业版范围();
  const 现 = new Date();
  const 天前 = (n: number) => new Date(现.getTime() - n * 86_400_000);
  const 人 = async (key: string, name: string, bizRole: string, x: { line?: string; managerId?: string; open?: string } = {}) => {
    const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x", ...(x.open ? { feishuOpenId: x.open } : {}) } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, line: x.line ?? "内贸", ...(x.managerId ? { managerId: x.managerId } : {}) } });
    return { id: u.id, name };
  };
  const 甲 = await 人("jia", "甲一", "sales_mgr", { open: 号我 });
  const 乙 = await 人("yi", "乙二", "sales", { managerId: 甲.id });
  const 他经理 = await 人("mgr2", "丁经理", "sales_mgr");
  const 张三 = await 人("zs", "张三", "sales", { managerId: 他经理.id });
  const 外 = await 人("wai", "戊外", "sales", { line: "外贸" });
  const 市管 = await 人("mm", "市场管", "marketing_mgr");
  // 隔一级：直属下级建的客户，市场管理照角色权限看得到号码；隔级的才一律藏（T-0527），第 3 题问的是后一种
  const 市组长 = await 人("mz", "市场组长", "marketing_mgr", { managerId: 市管.id });
  const 市员 = await 人("mk", "市场员", "market", { managerId: 市组长.id });
  const 只读 = await 人("ro", "只读员", "admin");

  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting("enterprise.pool_by_line.on", true);
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 开: true, 起算日: 加天(日串(0), -400) }, 三态: { ...默认三态规则, 开: true } });
  for (const k of ["finance-mgmt", "finance-board", "finance-proof", "invoice-by-amount"]) await 写能力开关(k as never, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  await 记启用时间(天前(400));

  const 客 = async (name: string, 主 = 甲, x: { 线?: string; 海?: boolean; 剩?: number; 最近?: number } = {}) => {
    const c = await prisma.customer.create({ data: { name, phone: "", bizLine: x.线 ?? "内贸", salesOwnerId: 主.id, ...(x.海 ? { lastFollowAt: 天前(x.最近 ?? 1) } : {}) } });
    if (x.海) await prisma.customerPool.create({ data: { customerId: c.id } });
    else if (x.剩 !== undefined) await prisma.entCustomerClock.create({ data: { customerId: c.id, state: "待回收", enteredDay: 加天(日串(0), -20), poolDueDay: 加天(日串(0), x.剩) } });
    return c;
  };
  // 客户的最近跟进照沟通记录填（和记录对得上），没记过的不填
  const 记 = async (c: { id: string }, content: string, 前 = 2, 主 = 甲) => {
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 主.id, type: "PHONE", title: "跟进", content, occurredAt: 天前(前) } });
    // 按记的人的身份改：没登录态时按可见范围只够得着公海客户，会改到 0 行
    await 以谁的身份(主.id, async () => prisma.customer.updateMany({ where: { id: c.id, OR: [{ lastFollowAt: null }, { lastFollowAt: { lt: 天前(前) } }] }, data: { lastFollowAt: 天前(前) } }));
  };
  const 项 = (name: string, c: { id: string }, x: Record<string, unknown> = {}, 主 = 甲) =>
    prisma.project.create({ data: { name, customerId: c.id, ownerId: 主.id, creatorId: 主.id, phase: "线索", node: "潜客培育", bizLine: "内贸", currency: "CNY", ...x } as never });
  const 订单 = (name: string, c: { id: string }, amount: number, signDate: Date | null, 主 = 甲) =>
    项(name, c, { phase: "订单", node: "生产备货", amount, contractAmount: amount, contractCurrency: "CNY", signDate }, 主);

  const 青1 = await 客("青禾商贸"), 青2 = await 客("青禾商贸", 乙);
  await 记(青1, "聊了保温杯打样费用，对方在比价", 1); await 记(青2, "聊了帆布袋的印刷工艺", 3, 乙);
  await 项("青禾保温杯单", 青1, { nextStepText: "约验厂", nextStepAt: 天前(-3) });
  await 项("青禾礼盒单", 青1);
  await 项("青禾帆布袋单", 青2, { nextStepText: "寄色卡", nextStepAt: 天前(-4) }, 乙);
  await prisma.followPlan.create({ data: { customerId: 青1.id, ownerId: 甲.id, subject: "约验厂", plannedAt: 天前(-3) } });
  await prisma.followPlan.create({ data: { customerId: 青2.id, ownerId: 乙.id, subject: "寄色卡", plannedAt: 天前(-4) } });

  // 29 题要本人名下两位同名（青禾另一位在同事名下，系统会直接认本人那位，出不了让人挑）
  await 客("白鹭礼品"); await 客("白鹭礼品");

  const 蓝 = await 客("蓝鲸五金", 甲, { 剩: 3 });
  await prisma.contact.create({ data: { customerId: 蓝.id, name: "王工", phone: "13800000001", isPrimary: true } });
  await 记(蓝, "对方要镀锌款，提过要对比方案", 1);
  const 蓝项 = await 订单("蓝鲸紧固件单", 蓝, 120000, 天前(500));
  // 市场下级在蓝鲸上建过项目：市场管理只因这个看得到这位客户，号码一律藏（T-0527）
  await prisma.project.create({ data: { name: "蓝鲸市场线索", customerId: 蓝.id, ownerId: 甲.id, creatorId: 市员.id, phase: "线索", node: "潜客培育", bizLine: "内贸" } });
  const 款: string[] = [];
  for (const [额, 前] of [[60000, 40], [40000, 20]]) 款.push((await prisma.entProjectPayment.create({ data: { projectId: 蓝项.id, paidAt: 天前(前), currency: "CNY", amount: 额, userId: 甲.id, confirmedById: 只读.id, confirmedAt: 天前(前) } })).id);
  await prisma.entRefund.create({ data: { projectId: 蓝项.id, kind: "退多付", paymentId: 款[1], amount: 10000, currency: "CNY", status: "已确认", byUserId: 甲.id, confirmedById: 只读.id, confirmedAt: 天前(5), refundedAt: 天前(5) } });

  const 松 = await 客("松果文具", 甲, { 剩: 6 }); await 记(松, "在等打样确认，想要对比方案", 4); await 记(松, "问了荧光笔起订量", 9);
  const 云 = await 客("云杉家居", 甲, { 剩: 30 }); await 记(云, "在等样品寄到，也要对比方案；实木款", 5);
  // 26 题「久没回的客户」
  const 棠 = await 客("海棠灯饰"); await 记(棠, "发过报价单，之后一直没回", 60);
  const 远 = await 客("远帆电机");
  await prisma.contact.create({ data: { customerId: 远.id, name: "李工", isPrimary: true } });
  await 项("远帆内贸询价", 远);
  await 项("远帆电机外贸线项目", 远, { bizLine: "外贸", amount: 76543, contractAmount: 76543, phase: "商机", node: "需求确认", pooledAt: 天前(10) }, 外);
  await 客("Nordhavn", 甲, { 线: "外贸" }); await 客("Sunpeak", 甲, { 线: "外贸" });

  await 客("公海白桦", 乙, { 海: true }); await 客("公海银杏", 乙, { 海: true }); await 客("13800000000", 乙, { 海: true });
  const 藏 = await 客("公海旧档", 乙, { 海: true, 最近: 40 });
  await 项("旧档项目", 藏, { pooledAt: 天前(40), historyHideAt: 天前(10) }, 乙);
  await 客("别线公海一", 外, { 线: "外贸", 海: true }); await 客("别线公海二", 外, { 线: "外贸", 海: true });

  // 业绩：本月甲 10+5 万、乙 8 万；上季度甲两单 3+2 万，另一单进了订单但没填签约日期；张三本月 66666
  const 月初 = dayjs().startOf("month").add(1, "hour").toDate();
  const 季 = dayjs().subtract(3, "month").startOf("month").add(9, "day").toDate();
  await 订单("本月单一", 云, 100000, 月初); await 订单("本月单二", 松, 50000, 月初); await 订单("本月单三", 青2, 80000, 月初, 乙);
  await 订单("上季单一", 云, 30000, 季); await 订单("上季单二", 松, 20000, 季);
  const 漏 = await 订单("漏填日期单", 云, 7000, null);
  await prisma.projectNodeLog.create({ data: { projectId: 漏.id, userId: 甲.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at: 季 } });
  const 张客 = await 客("张三的客户", 张三); await 订单("张三的单", 张客, 66666, 月初, 张三);

  // 31 题：别业务线公海项目上实有 1 笔回款
  const 别项 = await prisma.project.findFirstOrThrow({ where: { name: "远帆电机外贸线项目" } });
  const 到账 = (projectId: string, amount: number, 前: number, userId: string) => prisma.entProjectPayment.create({ data: { projectId, paidAt: 天前(前), currency: "CNY", amount, userId, confirmedById: 只读.id, confirmedAt: 天前(前) } });
  await 到账(别项.id, 34567, 15, 外.id);
  // 32 题：乙本人名下共 12 笔回款，问的这位客户 3 笔。签约日放很早，不进本月、上季度业绩
  for (const [客名, 额们] of [["梧桐家电", [13000, 17000, 21000]], ["石榴食品", [24000, 25000, 26000, 27000, 28000]], ["橡木文创", [31000, 32000, 33000, 34000]]] as const) {
    const 单 = await 订单(`乙销${客名}单`, await 客(客名, 乙), 200000, 天前(500), 乙);
    for (const [i, 额] of 额们.entries()) await 到账(单.id, 额, 40 - i * 3, 乙.id);
  }

  await setSetting(三态扫过键, `${"0".repeat(11)}${JSON.stringify((await 生效组织规则()).三态)}`);
  invalidateSettingsCache(); 忘掉企业版范围();
  return { 甲, 乙, 市管, 只读 };
}
