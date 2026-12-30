"use server";
/** 设置 →「重要日子提醒」（T-0754）。读：企业版登录成员；写：能改后台设置的人（服务端判）。改了清当天水位，并记操作日志 */
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { getSetting, setSetting } from "@/lib/settings";
import { 合着存设置 } from "@/lib/settings-merge-save";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 节假日表, 北京日 } from "@/lib/enterprise/cn-workday";
import { 规整设置, 重要日子key, 重要日子水位key } from "@/lib/enterprise/important-days-core";
import { 自定义上限, type 重要日子设置 } from "@/lib/enterprise/important-days-words";

type 拒 = { ok: false; error: string };

export type 重要日子现状 = { ok: true; 能改: boolean; 设置: 重要日子设置; 明年: number; 明年已公布: boolean };

export async function 读重要日子(): Promise<重要日子现状 | 拒> {
  const me = await requireUser();
  if (!有规矩("跟进")) return { ok: false, error: "重要日子提醒是企业版的设置" };
  const 明年 = +北京日(new Date()).slice(0, 4) + 1;
  return { ok: true, 能改: 能改后台设置(me, await 权限组织()), 设置: 规整设置(await getSetting<unknown>(重要日子key)), 明年, 明年已公布: !!节假日表[明年] };
}

/** 看到的 = 打开时那份：别人刚加、刚改的日期不盖掉（T-1594） */
export async function 存重要日子(交来: unknown, 看到的?: unknown): Promise<{ ok: true } | 拒> {
  const me = await requireUser();
  if (!有规矩("跟进")) return { ok: false, error: "重要日子提醒是企业版的设置" };
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有系统管理员能改重要日子提醒" };
  const 自定义 = (交来 as { 自定义?: unknown } | null)?.自定义;
  if (!Array.isArray(自定义) || 自定义.length > 自定义上限) return { ok: false, error: `自定义日期最多 ${自定义上限} 个` };
  const 我 = 规整设置(交来);
  if (我.自定义.length !== 自定义.length) return { ok: false, error: "自定义日期要填名称和日期" };
  const r = await 合着存设置<重要日子设置>(重要日子key, 我, 看到的 === undefined ? undefined : 规整设置(看到的), {
    读: 规整设置,
    摊: (v) => ({ ...v, 自定义: Object.fromEntries(v.自定义.map((c) => [c.id, c])) }),
    收: (合) => ({ ...(合 as unknown as 重要日子设置), 自定义: Object.values(合.自定义 as Record<string, 重要日子设置["自定义"][number]>) }),
    叫: ([格, 哪个]) => (格 === "开" ? "总开关" : 格 === "生日" ? "联系人生日" : 格 === "节假日" ? 哪个 : (我.自定义.find((c) => c.id === 哪个)?.名 ?? "自定义日期")),
    验: (v) => (v.自定义.length > 自定义上限 ? `自定义日期最多 ${自定义上限} 个` : null),
  });
  if ("error" in r) return { ok: false, error: r.error };
  const { 旧, 新 } = r;
  if (JSON.stringify(旧) === JSON.stringify(新)) return { ok: true };
  await setSetting(重要日子水位key, "");
  await recordAudit({ user: me, action: "update", entity: "EntImportantDays", entityId: null, summary: `重要日子提醒：${新.开 ? "开着" : "关着"}，自定义日期 ${新.自定义.length} 个`, detail: { 前: 旧, 后: 新 } });
  return { ok: true };
}
