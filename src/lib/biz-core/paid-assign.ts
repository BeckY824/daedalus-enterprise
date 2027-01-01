import type { Prisma } from "@/generated/prisma";
import { 能力, 能力有效 } from "@/lib/capability";
import { 能力表, type 能力key } from "@/lib/capability-data";
import { 能力键前缀, 解析能力值 } from "@/lib/capability-store";
import { 有规矩 } from "@/lib/house-rules";

/**
 * 批量转让、每人每月限额两个付费开关（T-0813，E-1412）。两个键分开，都是二阶段前已有：没设 = 开，显式 false 才关；有授权文件但没含 = 关。
 * 不是企业版没有付费开关这回事，一律照旧能用。
 */
const 能用 = (key: 能力key, 判: () => boolean = () => 能力(key)): boolean => !有规矩("线索分配") || 判();

/** 页面摆不摆「批量转让」入口 */
export const 批量转让能用 = (): boolean => 能用(能力表.批量转让);
/** 动作里判：直接读库，别的进程刚关掉也拦得住（进程缓存最多滞后 3 秒） */
export async function 批量转让写时能用(db: Pick<Prisma.TransactionClient, "setting">): Promise<boolean> {
  const 行 = await db.setting.findUnique({ where: { key: 能力键前缀 + 能力表.批量转让 }, select: { value: true } });
  return 能用(能力表.批量转让, () => 能力有效(能力表.批量转让, 行 ? 解析能力值(行.value) : undefined));
}
export const 没开通批量转让话 = "公司没有开通批量转让（付费功能），请一位一位转：打开客户，用「转让」";

/**
 * 每人每月限额能不能用。关着 = 不设上限（assign-eta 不设配额开着 一律当开着），配额不显示也设不了；
 * 设过的数、「不设配额」选过什么都不动，重新打开照旧生效。关着期间分出去的照记本月已分，打开后算在里面，已分的不收回。
 */
export const 每人限额能用 = (): boolean => 能用(能力表.每人限额);
export const 没开通限额话 = "公司没有开通每人每月限额（付费功能），现在分配不设上限";
/** 关着时给界面的标记：带着它的行不出现「配额」字样 */
export const 不显配额标 = (): { 不显配额?: true } => (每人限额能用() ? {} : { 不显配额: true });
/** 关着时挑人理由里去掉配额那几个字；开着原样 */
export const 挑人理由话 = (话: string): string => (每人限额能用() ? 话 : 话.replace("；不设配额，不限额", "").replace("占额度、不占日常轮次", "不占日常轮次"));
