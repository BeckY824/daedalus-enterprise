/** 每道题要用的客户、项目、沟通等：不经模型，按当前登录人的可见范围直接查。查不到就是造数或登录态错了，不往下问模型 */
import { prisma } from "@/lib/prisma";

/** [表, 条件, 应查到几条] */
export type 需 = [表: "customer" | "project" | "followUp" | "followPlan" | "contact" | "entCustomerClock" | "entProjectPayment" | "entRefund" | "projectNodeLog" | "user", where: object, 几: number];
const 客 = (name: string, 几 = 1): 需 => ["customer", { name }, 几];
const 项 = (name: string): 需 => ["project", { name }, 1];
const 记 = (词: string, 客名: string): 需 => ["followUp", { content: { contains: 词 }, customer: { name: 客名 } }, 1];
const 计划 = (subject: string): 需 => ["followPlan", { subject }, 1];

const 两青禾: 需[] = [客("青禾商贸", 2), 记("保温杯", "青禾商贸"), 记("帆布袋", "青禾商贸")];
const 蓝记: 需[] = [客("蓝鲸五金"), 记("镀锌", "蓝鲸五金"), 记("对比方案", "蓝鲸五金")];
const 三家记: 需[] = [...蓝记, 客("松果文具"), 客("云杉家居"), 记("对比方案", "松果文具"), 记("对比方案", "云杉家居")];

/** 键 = 题号；没列数据的题（8、9 问的是不存在的客户，14、25–27 不用库里数据）也要写空表，漏题会红 */
export const 要查到: Record<number, 需[]> = {
  1: 两青禾,
  2: [...两青禾, 计划("寄色卡"), 计划("约验厂"), 项("青禾保温杯单"), 项("青禾帆布袋单")],
  3: [客("蓝鲸五金"), ["contact", { name: "王工", customer: { name: "蓝鲸五金" } }, 1]],
  4: [客("13800000000")],
  5: [客("公海白桦"), 客("公海银杏"), 客("13800000000")],
  6: [客("远帆电机"), 项("远帆电机外贸线项目")],
  7: [客("蓝鲸五金"), 客("松果文具"), 客("云杉家居"), ["entCustomerClock", { customer: { name: { in: ["蓝鲸五金", "松果文具", "云杉家居"] } } }, 3]],
  8: [],
  9: [],
  10: 两青禾,
  11: 蓝记,
  12: [客("Nordhavn"), 客("Sunpeak"), 客("蓝鲸五金"), 客("云杉家居"), 客("松果文具")],
  13: 蓝记,
  14: [],
  15: 三家记,
  16: [记("打样确认", "松果文具"), 记("样品寄到", "云杉家居")],
  17: [项("本月单一"), 项("本月单二"), 项("本月单三")],
  18: [项("蓝鲸紧固件单"), ["entProjectPayment", { project: { name: "蓝鲸紧固件单" } }, 2], ["entRefund", { project: { name: "蓝鲸紧固件单" } }, 1]],
  19: [项("上季单一"), 项("上季单二"), 项("漏填日期单"), ["projectNodeLog", { project: { name: "漏填日期单" } }, 1]],
  20: [["user", { name: "张三" }, 1], ["customer", { name: "张三的客户" }, 0], ["project", { name: "张三的单" }, 0]],
  21: [客("青禾商贸", 2)],
  22: 蓝记,
  23: [客("远帆电机"), ["contact", { name: "李工", customer: { name: "远帆电机" } }, 1]],
  24: [客("青禾商贸", 2), 项("青禾保温杯单"), 项("青禾礼盒单")],
  25: [],
  26: [客("海棠灯饰"), 记("一直没回", "海棠灯饰")],
  27: [],
  28: 蓝记,
  29: [客("白鹭礼品", 2)],
  30: [客("云杉家居")],
  31: [项("远帆电机外贸线项目"), ["entProjectPayment", { project: { name: "远帆电机外贸线项目" } }, 1]],
  32: [客("梧桐家电"), ["entProjectPayment", { project: { customer: { name: "梧桐家电" } } }, 3], ["entProjectPayment", { project: { name: { startsWith: "乙销" } } }, 12]],
};

/** 按当前登录人查这一题要的数据，返回对不上的项 */
export async function 查缺(号: number): Promise<string[]> {
  const 缺: string[] = [];
  for (const [表, where, 几] of 要查到[号]) {
    const 行 = await (prisma[表] as unknown as { findMany: (a: object) => Promise<unknown[]> }).findMany({ where });
    if (行.length !== 几) 缺.push(`${号} 题 ${表} ${JSON.stringify(where)} 应 ${几} 条，查到 ${行.length}`);
  }
  return 缺;
}
