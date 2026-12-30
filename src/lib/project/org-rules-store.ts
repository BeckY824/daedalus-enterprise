/** 组织规则的读写（只在服务端用；规整和类型在 org-rules.ts，界面能引那份） */
import type { Prisma } from "@/generated/prisma";
import { getSetting, setSetting, invalidateSettingsCache } from "../settings";
import { 有规矩 } from "@/lib/house-rules";
import { 规整组织规则, type 组织规则 } from "./org-rules";
import { 字典of } from "./stage-dict";

/** 这套（企业版 / 通用版）的节点字典 */
const 本套 = () => 字典of(有规矩("设置"));

/** 存着的节点天数、必填按这套的节点名对上（企业版 10-31 改名：旧 key 读出来就是新名） */
export async function 读组织规则(): Promise<组织规则> {
  return 规整组织规则(await getSetting("orgRules"), 本套());
}

/**
 * 拦人、回收、必填时用的规则：不是企业版（CRM_ENTERPRISE 不设）就当每条都关，Setting 里存着什么都不算。
 * 设置页显示、改规则合并时用上面的 读组织规则
 */
export async function 生效组织规则(): Promise<组织规则> {
  return 有规矩("设置") ? 读组织规则() : 规整组织规则(null);
}

export async function 存组织规则(规则: 组织规则): Promise<void> {
  await setSetting("orgRules", 规整组织规则(规则, 本套()));
}

/** 事务里读库里最新的那份（不走设置缓存），规整口径同 读组织规则 */
export async function 事务里读组织规则(tx: Prisma.TransactionClient): Promise<组织规则> {
  const 行 = await tx.setting.findUnique({ where: { key: "orgRules" } });
  let 存的: unknown = null;
  try { 存的 = 行 ? JSON.parse(行.value) : null; } catch { 存的 = null; }
  return 规整组织规则(存的, 本套());
}

/**
 * 事务里「现值还是期望的那份才写」（改回上一版用，E-2b 补审第 5 条）：读现值、比较、写入在同一个事务里，
 * 中间别人保存了就不写（回 false）；可选「最近一行留痕的 id 还是它」一起核，核不上也不写。
 * 现值按 读组织规则 同口径规整后比；事务提交后清设置缓存
 */
export async function 条件存组织规则(tx: Prisma.TransactionClient, 期望现值: 组织规则, 新: 组织规则, 最近行id?: string): Promise<boolean> {
  if (最近行id !== undefined) {
    const 末 = await tx.auditLog.findFirst({ where: { entity: "Setting", entityId: "orgRules" }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true } });
    if (末?.id !== 最近行id) return false;
  }
  if (JSON.stringify(await 事务里读组织规则(tx)) !== JSON.stringify(期望现值)) return false;
  const raw = JSON.stringify(规整组织规则(新, 本套()));
  await tx.setting.upsert({ where: { key: "orgRules" }, update: { value: raw }, create: { key: "orgRules", value: raw } });
  // 缓存在事务提交前清一次不够（提交前别人读到旧值又缓存上）：事务回调返回后调用方再清一次
  invalidateSettingsCache();
  return true;
}
