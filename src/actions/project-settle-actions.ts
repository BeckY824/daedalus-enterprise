"use server";
/** 项目结算、已开票金额、提成线下结清 / 待判定的页面入口（从 projects/actions.ts 搬出，T-1798） */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 项目模式没开提示 } from "@/lib/business-tab-name";
import { 不在了 } from "@/lib/not-there";
import { 项目动作口, type 结算填入, type 判定选择 } from "@/packs/project-actions";

const 没开 = { ok: false as const, error: 项目模式没开提示 };

async function 开着(): Promise<boolean> {
  return (await getBusiness()).projectMode === true;
}

function 刷新项目(projectId?: string, customerId?: string) {
  revalidatePath("/projects");
  if (projectId) revalidatePath(`/projects/${projectId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

/*
 * 结算的页面入口（金额第一刀·界面，1212A-67D）：只管登录、刷新；身份、开关、订单阶段、校验、留痕、提成固定 / 退回都在 packs/finance/lib/settle-write.ts（C 单）。
 * 财务是只读管理员，写库的拦已在 settle-write 里包好，这里不用再包。出错回服务端的原句（settle-words.ts），界面原样显示。
 */
/** 填结算（存待确认）：返回 变了 = false 时界面不弹成功 */
export async function 填项目结算(projectId: string, 填: 结算填入) {
  try {
    const me = await requireUser();
    // 页面必须带「打开时看到的」：没带 = 当对不上（防旧页面、脚本绕过去盖掉别人刚改的），由 填结算 回「填数对不上话」
    const r = await 项目动作口.填结算({ ...me, name: me.name }, String(projectId ?? ""), { ...填, 看到的: 填?.看到的 ?? ({ 结算金额: Number.NaN } as never) });
    if (r.ok && r.变了) { 刷新项目(projectId, r.customerId); revalidatePath("/invoicing"); }
    return r.ok ? { ok: true as const, 变了: r.变了, 状态: r.状态, ...(r.汇率话 ? { 汇率话: r.汇率话 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}

/** 确认之后改已开票金额（含清空；原因必填，进留痕；只动这一格，不动确认状态和提成）：看到的 = 页面此刻显示的已开票金额、结算金额，对不上就拒 */
export async function 改项目已开票金额(projectId: string, 新值: number | null, 看到的: { 已开票金额: number | null; 结算金额: number | null }, 原因: string) {
  try {
    const me = await requireUser();
    const r = await 项目动作口.改已开票金额({ ...me, name: me.name }, String(projectId ?? ""), typeof 新值 === "number" ? 新值 : 新值 === null ? null : Number.NaN, 看到的 ?? ({ 已开票金额: Number.NaN } as never), typeof 原因 === "string" ? 原因 : "");
    if (r.ok && r.变了) { 刷新项目(projectId, r.customerId); revalidatePath("/invoicing"); }
    return r.ok ? { ok: true as const, 变了: r.变了, 状态: r.状态 } : r;
  } catch (e) { return 不在了(e); }
}

/** 确认结算：并发第二次点回 变了 = false（不是错误），界面不弹成功。核对码 = 页面数据里 确认后提成.核对码 原样带回；没带（旧页面）按空串交，由 确认结算 判要不要拒 */
export async function 确认项目结算(projectId: string, 看到的: { 结算金额: number; 币种: string; 底价: number | null; 底价币种?: string | null; 核对码?: string }) {
  try {
    const me = await requireUser();
    // 页面上看到的结算金额和币种：入参来自客户端，服务端先校验类型和有限数；不合格按没传，由 确认结算 回「数对不上」
    const 看 = 项目动作口.清看到的(看到的);
    const r = await 项目动作口.确认结算({ ...me, name: me.name }, String(projectId ?? ""), 看 ?? ({} as { 结算金额: number; 币种: string; 底价: number | null }), undefined, { 核对码: typeof 看到的?.核对码 === "string" ? 看到的.核对码 : "" });
    if (r.ok && r.变了) { 刷新项目(projectId, r.customerId); revalidatePath("/invoicing"); }
    return r.ok ? { ok: true as const, 变了: r.变了, 状态: r.状态, 固定了提成: r.固定了提成, 没固定原因: r.没固定原因 } : r;
  } catch (e) { return 不在了(e); }
}

/** 撤销确认（只有系统管理员，原因必填）：因这次确认固定的提成一起退回。看到的确认时刻 = 页面上显示的确认时刻（毫秒），和库里不是同一次确认就拒（C 单 撤销确认结算 第四个参数） */
export async function 撤销项目结算确认(projectId: string, 原因: string, 看到的确认时刻: number) {
  try {
    const me = await requireUser();
    const r = await 项目动作口.撤销确认结算({ ...me, name: me.name }, String(projectId ?? ""), 原因, typeof 看到的确认时刻 === "number" ? 看到的确认时刻 : Number.NaN);
    if (r.ok && r.变了) { 刷新项目(projectId, r.customerId); revalidatePath("/invoicing"); }
    return r.ok ? { ok: true as const, 变了: r.变了, 状态: r.状态, 退回提成: r.退回提成, 付款阶段说明: r.付款阶段说明 } : r;
  } catch (e) { return 不在了(e); }
}

/**
 * 标 / 撤销项目「提成已线下结清」（E-564，packs/finance/lib/commission-offline.ts）：只有系统管理员；
 * 权限、已固定拦截、操作日志都在 标提成已线下结清 里，这里只管登录、开关、刷新
 */
export async function 标项目提成已线下结清(projectId: string, 标: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 项目动作口.标提成已线下结清(me, projectId, 标 === true);
    if (r.ok && r.变了) 刷新项目(projectId, r.customerId);
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 「提成待判定」的项目结清后，财务 / 系统管理员在提成卡上选「线下已结清」或「系统算」（E-566，packs/finance/lib/commission-offline.ts 判待判定提成）：
 * 权限、结局、操作日志、系统算时当场固定都在那里，这里只管登录、开关、刷新
 */
export async function 判项目提成待判定(projectId: string, 选: 判定选择) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 项目动作口.判待判定提成(me, projectId, 选 === "系统算" ? "系统算" : "线下");
    if (r.ok && r.变了) 刷新项目(projectId, r.customerId);
    return r;
  } catch (e) { return 不在了(e); }
}
