/**
 * 「新建客户限角色」独立开关（1212A-71，E-1251 第二条）：默认关，库里没有这行 = 关；关着时谁能新建客户 / 线索与没有这个开关之前逐字一致。
 * 开着时：只有角色含 销售 / 渠道运营 / 项目运营 任一的人能新建（多角色取并集），只勾销售管理、市场管理的和总管理（含系统管理员）都不能；
 * 公海领取、查重「领取并自动分配」、给自己名下已有客户再建项目、Excel 导入不受影响。判定在 permissions.ts 的 能新建。
 * 做法同「公海按业务线」开关：只有系统管理员能拨，写 Setting + 操作日志。只靠设置值，不看日期。
 * 组织对象上的 新建限角色开着 由 org.ts 读组织 填（同一句 findMany）；这里是设置页读写单项用。
 */
import { getSetting } from "../settings";
import { 新建限角色开关key } from "@/lib/project-core/org-core";

export { 新建限角色开关key };

/** 开着没：只有存了 true 才算开 */
export async function 新建限角色开着(): Promise<boolean> {
  return (await getSetting<boolean>(新建限角色开关key)) === true;
}
