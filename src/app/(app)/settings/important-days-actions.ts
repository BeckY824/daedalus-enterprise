"use server";
/** 设置 →「重要日子提醒」（T-0754）。读：企业版登录成员；写：能改后台设置的人（服务端判）。改了清当天水位，并记操作日志 */
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { getSetting, setSetting } from "@/lib/settings";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 节假日表, 北京日 } from "@/lib/enterprise/cn-workday";
import { 规整设置, 重要日子key, 重要日子水位key } from "@/lib/enterprise/important-days-core";
import { 自定义上限, type 重要日子设置 } from "@/lib/enterprise/important-days-words";

type 拒 = { ok: false; error: string };

export type 重要日子现状 = { ok: true; 能改: boolean; 设置: 重要日子设置; 明年: number; 明年已公布: boolean };

export async function 读重要日子(): Promise<重要日子现状 | 拒> {
  const me = await requireUser();
  if (!企业版()) return { ok: false, error: "重要日子提醒是企业版的设置" };
  const 明年 = +北京日(new Date()).slice(0, 4) + 1;
  return { ok: true, 能改: 能改后台设置(me, await 权限组织()), 设置: 规整设置(await getSetting<unknown>(重要日子key)), 明年, 明年已公布: !!节假日表[明年] };
}

export async function 存重要日子(交来: unknown): Promise<{ ok: true } | 拒> {
  const me = await requireUser();
  if (!企业版()) return { ok: false, error: "重要日子提醒是企业版的设置" };
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有系统管理员能改重要日子提醒" };
  const 自定义 = (交来 as { 自定义?: unknown } | null)?.自定义;
  if (!Array.isArray(自定义) || 自定义.length > 自定义上限) return { ok: false, error: `自定义日期最多 ${自定义上限} 个` };
  const 新 = 规整设置(交来);
  if (新.自定义.length !== 自定义.length) return { ok: false, error: "自定义日期要填名称和日期" };
  const 旧 = 规整设置(await getSetting<unknown>(重要日子key));
  if (JSON.stringify(旧) === JSON.stringify(新)) return { ok: true };
  await setSetting(重要日子key, 新);
  await setSetting(重要日子水位key, "");
  await recordAudit({ user: me, action: "update", entity: "EntImportantDays", entityId: null, summary: `重要日子提醒：${新.开 ? "开着" : "关着"}，自定义日期 ${新.自定义.length} 个`, detail: { 前: 旧, 后: 新 } });
  return { ok: true };
}
