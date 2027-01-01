"use server";

/** 线索验证的动作（从 projects/actions.ts 整段搬出，T-1798） */
import { revalidatePath } from "next/cache";
import { 没开, 开着, 刷新项目 } from "@/actions/project-action-common";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 看全部 } from "@/lib/team-scope";
import { 要附件佐证, 凭证附件编号 } from "@/lib/biz-core/invalid-attach-gate";
import { 放回公海 } from "@/lib/flows/release-to-pool";
import { 有规矩 } from "@/lib/house-rules";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 验证待办通知 } from "@/lib/enterprise/notice-sources";
import { 判MQL, MQL合格去, MQL不合格去 } from "@/lib/project/mql";
import { 创建人代判, type 验证钟步, type 代判选 } from "@/lib/project/lead-verify-creator";
import { 销售初判, 市场复核, 销售终验, 总管理终判, 销售认领, 撤回验证, type 初判 } from "@/lib/project/lead-verify";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 认领办结 } from "@/lib/enterprise/notice-settle";

/** 企业版 MQL 人工判定：线索验证上判合格（推到线索推进）/ 不合格（退回潜客培育 + 培育跟进计划） */
export async function 判MQLAction(projectId: string, 合格: boolean, 下一步时间?: string | null, 计划内容?: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "MQL 判定只在企业版有" };
    const r = await 判MQL(me, projectId, 合格 === true, 下一步时间 ?? null, new Date(), 计划内容 ?? null);
    if (r.ok) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: 合格 ? `项目「${p?.name ?? ""}」MQL 判合格，推到 ${MQL合格去}` : `项目「${p?.name ?? ""}」MQL 判不合格，退回 ${MQL不合格去}，${下一步时间 ?? ""} 再跟进：${String(计划内容 ?? "").trim()}`,
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 线索验证（P12）五个入口共用：登录、项目模式、企业版，成了记审计（谁判了什么）、刷新列表和详情 */
async function 验证一步(projectId: string, 说法: (项目: string) => string, 做: (me: Awaited<ReturnType<typeof requireUser>>) => Promise<{ ok: true; 自动推到?: string[] } | { ok: false; error: string }>, 凭证?: unknown, 无效理由?: unknown) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "线索验证只在企业版有" };
    const r = await 做(me);
    if (r.ok) {
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } }));
      const 附 = await 凭证附件编号([凭证], { 用户: me.id, 项目: projectId });
      await recordAudit({ user: me, action: "update", entity: "EntLeadVerify", entityId: projectId, summary: 说法(p?.name ?? ""), ...(附.length || 无效理由 ? { detail: { ...(附.length ? { 凭证附件: 附 } : {}), ...(无效理由 ? { 原因: 通知文字打码(String(无效理由).trim()) } : {}) } } : {}) });
      await 验证待办通知(me, projectId);
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
      revalidatePath("/leads");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

const 短 = (v: unknown) => String(v ?? "").trim().slice(0, 100);

/** 1. 销售初判：有效 / 无效（要无效原因，交复核）/ 还需培育（同 MQL 不合格，要下一次培育日期和计划） */
export async function 线索初判Action(
  projectId: string, 判: 初判,
  附: { invalidReason?: string | null; 凭证?: string | null; verifyNote?: string | null; 下一步时间?: string | null; 计划内容?: string | null } = {},
) {
  return 验证一步(projectId, (名) => `项目「${名}」线索验证：负责人判${判}${判 === "无效" ? `，无效原因：${短(附.invalidReason)}` : ""}${附.verifyNote ? `；${短(附.verifyNote)}` : ""}`,
    (me) => 销售初判(me, projectId, 判, 附 ?? {}), 判 === "无效" && 要附件佐证(附?.invalidReason) ? 附?.凭证 : undefined);
}

/** 2. 市场复核：判有效（回销售终验）/ 判无效（线索流失） */
export async function 市场复核Action(projectId: string, 有效: boolean, reviewNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」市场复核：判${有效 ? "有效" : "无效"}${reviewNote ? `；${短(通知文字打码(String(reviewNote)))}` : ""}`,
    (me) => 市场复核(me, projectId, 有效 === true, reviewNote), undefined, 有效 === true ? undefined : reviewNote);
}

/** 3. 销售终验：接受复核（推到线索推进）/ 提交异议（要说明，交总管理终判） */
export async function 销售终验Action(projectId: string, 接受: boolean, disputeNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」销售终验：${接受 ? "接受复核" : `提交异议；${短(disputeNote)}`}`,
    (me) => 销售终验(me, projectId, 接受 === true, disputeNote));
}

/** 4. 总管理终判：判有效（回销售认领）/ 判无效（线索流失） */
export async function 总管理终判Action(projectId: string, 有效: boolean, finalNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」总管理终判：判${有效 ? "有效" : "无效"}${finalNote ? `；${短(通知文字打码(String(finalNote)))}` : ""}`,
    (me) => 总管理终判(me, projectId, 有效 === true, finalNote), undefined, 有效 === true ? undefined : finalNote);
}

/** E-1006 创建人（或兜底人）90 分钟后代判：初判 / 市场复核只给有效 / 无效，销售终验只给接受复核，总管理终判不能代判；资格全在服务端核 */
export async function 线索代判Action(projectId: string, 步: 验证钟步, 选: 代判选) {
  return 验证一步(projectId, (名) => `项目「${名}」线索验证（${步}）创建人代判：${步 === "销售终验" ? "接受复核" : 选?.有效 === true ? "有效" : "无效"}`,
    (me) => 创建人代判(me, projectId, 步, 选 ?? {}), 选?.凭证);
}

/** 总管理判有效后，销售认领继续推，或自己退回公海（算主动退回） */
export async function 销售认领Action(projectId: string, 继续: boolean, 原因?: string) {
  return 验证一步(projectId, (名) => `项目「${名}」终判有效后${继续 ? "认领继续推进" : "退回公海"}`,
    async (me) => {
      const r = await 销售认领(me, projectId, 继续 === true, typeof 原因 === "string" ? 原因 : undefined, { 放回公海 });
      if (r.ok) await 认领办结(projectId);
      return r;
    });
}

/** 撤回验证（X-77）：提交验证的人、系统管理员；线索回到提交验证前，之后能改派 */
export async function 撤回验证Action(projectId: string) {
  return 验证一步(projectId, (名) => `项目「${名}」撤回线索验证`, (me) => 撤回验证(me, projectId));
}
