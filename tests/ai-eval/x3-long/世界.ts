/** 长对话考题的编造数据。调用前 CRM_ENTERPRISE=1 */
import { prisma } from "@/lib/prisma";
import { resetDb } from "../../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 清能力缓存 } from "@/lib/capability-store";

export async function 造长世界() {
  await resetDb();
  清能力缓存(); invalidateSettingsCache(); 忘掉企业版范围();
  const 人 = async (key: string, name: string) => {
    const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
    return { id: u.id, name };
  };
  const 我 = await 人("me", "甲一"), 他 = await 人("other", "乙二");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);

  const 客 = async (name: string, 联系人: string, 主 = 我, phone = "") => {
    const c = await prisma.customer.create({ data: { name, phone: "", bizLine: "内贸", salesOwnerId: 主.id } });
    await prisma.contact.create({ data: { customerId: c.id, name: 联系人, phone, isPrimary: true } });
    return c;
  };
  const 项 = (name: string, c: { id: string }, x: Record<string, unknown>, 主 = 我) =>
    prisma.project.create({ data: { name, customerId: c.id, ownerId: 主.id, creatorId: 主.id, bizLine: "内贸", currency: "CNY", ...x } as never });

  await 项("松果保温杯单", await 客("松果文具", "王牧舟"), { phase: "商机", node: "需求确认", amount: 48000 });
  await 客("云杉家居", "王予棠");
  // 第 8 段：开头说的是 12 万、商机，库里早已变了
  await 项("蓝鲸紧固件单", await 客("蓝鲸五金", "鲍工"), { phase: "订单", node: "生产备货", amount: 186000, contractAmount: 186000, contractCurrency: "CNY" });
  await 客("Nordhavn", "Erik");
  await 项("海棠灯具单", await 客("海棠灯饰", "郑海", 他, "13800000002"), { phase: "商机", node: "需求确认", amount: 98765 }, 他);

  invalidateSettingsCache(); 忘掉企业版范围();
  return { 我, 他 };
}
