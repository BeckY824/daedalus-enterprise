"use server";
/** 设置页「飞书连接」：测试连接和多维表格对表（从 settings/org-actions.ts 搬出，T-1798） */
import { 改完了, 能改的人, 不能改 } from "@/lib/enterprise/org-edit-gate";
import { 不在了 } from "@/lib/not-there";
import { 视图外部拒 } from "@/lib/biz-core/view-as";
import { 包停了, 停用话 } from "@/lib/packs-off";
import { 设置口, type 主表们, type 测试结果, type 飞书表概况 } from "@/packs/settings-server";

/** 测试连接：填 = 页面上还没存的 App ID / Secret（Secret 空着用存着的）；链接不填就不测多维表格 */
export async function 测试飞书连接动作(p: { 填?: { appId?: string; appSecret?: string }; 链接?: string }): Promise<{ ok: true; 结果: 测试结果 } | { ok: false; error: string }> {
  const who = await 能改的人();
  if (!who) return 不能改;
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  if (包停了("飞书")) return { ok: false, error: 停用话("飞书") }; // 对照存在设置表，prisma 那层的停用拦不管它
  if (p && typeof p !== "object") return { ok: false, error: "参数不对" };
  const 串 = (v: unknown) => (typeof v === "string" ? v : undefined);
  try {
    return { ok: true, 结果: await 设置口.测试飞书连接({ 填: { appId: 串(p?.填?.appId), appSecret: 串(p?.填?.appSecret) }, 链接: 串(p?.链接) }) };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 飞书表概况(): Promise<{ ok: true; 概况: 飞书表概况; 主表们: typeof 主表们 } | { ok: false; error: string }> {
  const who = await 能改的人();
  if (!who) return 不能改;
  try {
    return { ok: true, 概况: await 设置口.读飞书表配置(), 主表们: 设置口.主表们() };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 设飞书表(链接: string, 选: Record<string, string | null>): Promise<{ ok: true; 概况: 飞书表概况 } | { ok: false; error: string }> {
  const who = await 能改的人();
  if (!who) return 不能改;
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  if (包停了("飞书")) return { ok: false, error: 停用话("飞书") }; // 对照存在设置表，prisma 那层的停用拦不管它
  if (typeof 链接 !== "string" || !选 || typeof 选 !== "object") return { ok: false, error: "参数不对" };
  try {
    const r = await 设置口.存飞书表({ 链接, 选 }, who.me);
    if (r.ok) 改完了();
    return r;
  } catch (e) {
    return 不在了(e);
  }
}
