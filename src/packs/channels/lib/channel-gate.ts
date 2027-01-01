/** 渠道写入口的几道把关（ui/actions.ts 用）：谁能管、谁能录投入、同名撞库 */
import { 包库 } from "@/lib/pack-db";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织 } from "@/lib/biz-core/org";
import { 能录投入, 不能录投入, 能管渠道, 不能管渠道 } from "@/packs/channels/lib/channel-stats";

const prisma = 包库("渠道");

/**
 * 企业版里谁能新建、编辑、停用、删除渠道（10-30 B1、11-19）：只有系统管理员、市场管理（channel-stats.ts 的 能管渠道）。
 * 界面上别人看不到按钮，这里再挡直调；排在校验前面，没权限的人先听到这一句。团队版照旧不挡
 */
export async function 挡管(me: { id: string; role: string }): Promise<string | null> {
  if (!有规矩("渠道")) return null;
  return 能管渠道(await 读组织(), me) ? null : 不能管渠道;
}

/** 增改停删主渠道：先过 挡管，再认是不是企业版（主渠道只有企业版有） */
export async function 挡管主渠道(me: { id: string; role: string }): Promise<string | null> {
  const 挡 = await 挡管(me);
  return 挡 ?? (有规矩("渠道") ? null : "主渠道只在企业版里用");
}

/** 企业版只认业务角色（11-01：账号管理员不再放行）；不是企业版只认老板。录投入、余额提醒线、撞单奖励设置同一个判断 */
export async function 能动投入(me: { id: string; role: string }): Promise<boolean> {
  return 有规矩("渠道") ? 能录投入(await 读组织(), me) : me.role === "ADMIN";
}

/**
 * 能不能给这个渠道录 / 删投入：只有系统管理员、市场管理（10-29 P16、11-19，channel-stats.ts 的 能录投入）。
 * 渠道负责人也不行了；按钮藏了，这里再挡直调。不是企业版（没有业务角色）只认老板
 */
export async function 挡投入(me: { id: string; role: string }, channelId: string): Promise<{ 名: string } | { error: string; 不在?: true }> {
  const c = await prisma.channel.findUnique({ where: { id: channelId }, select: { name: true } });
  if (!c) return { error: "这个渠道已经不在了（可能在别处删了），刷新看看", 不在: true };
  return (await 能动投入(me)) ? { 名: c.name } : { error: 不能录投入 };
}

/** P2002 的 meta.target 含 name（唯一键是名字）才算「同名已存在」；别的唯一键撞了照抛 */
export function 撞的是名字(e: unknown): boolean {
  const t = (e as { meta?: { target?: unknown } } | null)?.meta?.target;
  return Array.isArray(t) ? t.some((x) => String(x).includes("name")) : typeof t === "string" ? t.includes("name") : true;
}
