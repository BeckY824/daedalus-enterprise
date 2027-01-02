"use server";

import { requireUser } from "@/lib/auth";
import { 写核对批次, 撤核对批次, type 写结果, type 撤结果 } from "@/packs/finance/lib/recon-batch";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

/** 导入核对表的分段写和撤回（T-0611）：一次做几秒就回来，页面看 完了 再接着调。身份、只能一个人在写都在 packs/finance/lib/recon-batch.ts 判 */
const 一段毫秒 = 8_000;
const 没做完 = (e: unknown): { ok: false; error: string } => {
  // 停付费、切换视图只读：原话回给页面，不说成「中途停下」
  if ((e as { code?: string } | null)?.code === "CRM_READONLY") return { ok: false, error: (e as Error).message };
  console.error("开票页核对表分段写 / 撤出错", (e as { code?: string }).code ?? (e as Error).name);
  return { ok: false, error: "中途停下了，已经做的都记着，请稍后点「接着写」或「接着撤」" };
};

export async function 写核对表一段(批次Id: string): Promise<写结果> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  const me = await requireUser();
  try { return await 写核对批次(me, String(批次Id ?? ""), { 段长毫秒: 一段毫秒 }); } catch (e) { return 没做完(e); }
}

export async function 撤核对表一段(批次Id: string, 原因: string): Promise<撤结果> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  const me = await requireUser();
  try { return await 撤核对批次(me, String(批次Id ?? ""), String(原因 ?? ""), { 段长毫秒: 一段毫秒 }); } catch (e) { return 没做完(e); }
}
