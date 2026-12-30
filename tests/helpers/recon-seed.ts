/** 核对表导入用例的造数（T-0576）：编号写死，好让存成文件的旧版表（tests/fixtures/recon/v1.xlsx）认得回来。数据都是编的 */
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 读xlsx各表 } from "@/lib/import/xlsx";
import { 写xlsx, type 工作表 } from "@/lib/xlsx-write";
import { 改成, 编号头, 页名, type 数据页 } from "@/packs/finance/lib/recon-sheet";

export type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
export const 开关们 = ["finance-mgmt", "multi-contract", "payment-fx", "invoice-by-amount", "finance-proof"];
export const 拨 = async (...开: string[]) => { for (const k of 开关们) await 写能力开关(k, 开.includes(k)); invalidateSettingsCache(); 忘掉企业版范围(); };

const 月初前 = 46_841 * 86_400_000; // 某个 30 天的月份 1 号的前一天（UTC 零点），从纪元起算，不写日历日期
/** 那个月的北京某日某时 */
export const 北京 = (日: number, 时 = 0) => new Date(月初前 + 日 * 86_400_000 + (时 - 8) * 3_600_000);

export const 造人 = async (key: string, role: string, bizRole: string, line: string | null = null): Promise<人> => {
  const u = { id: `u-${key}`, name: `测试${key}`, email: `${key}@x`, role, title: "" };
  await prisma.user.create({ data: { ...u, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line, deptId: null } });
  return { ...u, avatar: null };
};
export const 造单 = (id: string, ownerId: string, data: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { id, name: `编造${id}`, customerId: "c-1", ownerId, creatorId: ownerId, amount: 10, phase: "订单", node: "合同签订", createdAt: 北京(1), ...data } as never });

/**
 * 甲：有合同、发票、回款、待确认的结算和财务补的底价；乙：什么都没填；丙：没有合同行、有居间费；丁：结算已确认、没底价。
 * 财务的名单（开票列表财务）由用例自己加
 */
export async function 造核对数据(): Promise<{ 管: 人; 销售: 人; 财务: 人 }> {
  const 管 = await 造人("dir", "ADMIN", "director"), 销售 = await 造人("s1", "SALES", "sales"), 财务 = await 造人("fin", "SALES", "admin");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await prisma.customer.create({ data: { id: "c-1", name: "=编造客户", phone: "13900000001", salesOwnerId: 销售.id } });
  await 造单("o-jia", 销售.id, { contractAmount: 1000, contractCurrency: "CNY", brokerFee: 10, settleAmount: 900.5, settleCurrency: "CNY", settleStatus: "待确认" });
  await 造单("o-yi", 销售.id, { result: "交付结清", node: "尾款结算" });
  await 造单("o-bing", 销售.id, { contractAmount: 500, contractCurrency: "CNY", brokerFee: 20 });
  await 造单("o-ding", 销售.id, { contractAmount: 600, contractCurrency: "CNY", settleAmount: 580, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: 北京(10), settleConfirmedById: 财务.id });
  await prisma.entCommission.create({ data: { projectId: "o-jia", basePrice: 700, basePriceCurrency: "CNY", updatedById: 财务.id } });
  await prisma.entProjectPayment.createMany({ data: [
    { id: "p-1", projectId: "o-jia", paidAt: 北京(1, 1), currency: "CNY", amount: 100.1, createdAt: 北京(1) },
    { id: "p-2", projectId: "o-jia", paidAt: 北京(2, 12), currency: "CNY", amount: 200.2, confirmedAt: 北京(3, 12), confirmedById: 财务.id, createdAt: 北京(2) },
    { id: "p-3", projectId: "o-jia", paidAt: 北京(4, 12), currency: "USD", amount: 5000, fxRate: 7.1234, createdAt: 北京(4) },
  ] });
  await prisma.entProjectContract.createMany({ data: [
    { id: "k-1", projectId: "o-jia", contractNo: "HT-1", kind: "主合同", amount: 1000, currency: "CNY", createdAt: 北京(1) },
    { id: "k-2", projectId: "o-jia", contractNo: null, kind: "补充协议", amount: -200, currency: "CNY", createdAt: 北京(2) },
    { id: "k-3", projectId: "o-jia", contractNo: "HT-4", kind: "主合同", amount: 9999, currency: "CNY", status: "作废", createdAt: 北京(4) },
  ] });
  await prisma.entProjectInvoice.createMany({ data: [
    { id: "i-1", projectId: "o-jia", amount: 400, currency: "CNY", invoiceNo: "12345678901234567890", invoiceDate: 北京(20), createdAt: 北京(5) },
    { id: "i-2", projectId: "o-jia", amount: 77, currency: "CNY", invoiceNo: "9", voidedAt: 北京(21), voidReason: "开错了", createdAt: 北京(6) },
  ] });
  await 拨(...开关们);
  return { 管, 销售, 财务 };
}

export type 填 = Partial<Record<数据页, Record<string, Record<string, string | number>>>>;
/** 打开一份表，按「页 → 系统编号 → 列」改几格再存。列名写白底的头 = 填它旁边的「改成」；前面带 ! = 直接改那一列 */
export function 填表(字节: Uint8Array, 改: 填 = {}, 再改: (表们: 工作表[]) => 工作表[] = (x) => x): Uint8Array {
  const 表们 = 读xlsx各表(字节).map(({ 名, rows }): 工作表 => {
    const [头, ...行] = rows;
    const 页 = (Object.keys(页名) as (keyof typeof 页名)[]).find((k) => 页名[k] === 名)!;
    const 要 = { ...(改[页 as 数据页] ?? {}) };
    const 出 = 行.map((r) => {
      const 格 = 头.map((_, i) => r[i] ?? "") as (string | number)[];
      const 号 = String(格[头.indexOf(编号头)]);
      for (const [列, v] of Object.entries(要[号] ?? {})) {
        const j = 头.indexOf(列.startsWith("!") ? 列.slice(1) : 改成(列));
        if (j < 0) throw new Error(`没有这一列：${列}`);
        格[j] = v;
      }
      delete 要[号];
      return 格;
    });
    if (Object.keys(要).length) throw new Error(`没有这一行：${Object.keys(要)}`);
    return { 名, 表头: 头, 行: 出 };
  });
  return 写xlsx(再改(表们));
}
