/**
 * 飞书卡记售后回访（T-1381）：客户只有交付结清的项目能记时，卡上照「多个项目」要人点（选.售后），
 * 点时按现在的项目重判，写卡时给这条打上 售后回访 标记。能不能记仍由 saveFollowUp 再核。
 */
import type { SessionUser } from "@/lib/auth";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";
import type { Proposal } from "@/lib/agent/proposals";
import type { 选联系人 } from "@/packs/feishu/lib/feishu-contact-pick";
import { 判项目, 认点的项目, 查项目在推, 不在推话, 项目已结束重选话, 暂时没取到话, type 项目判 } from "@/packs/feishu/lib/feishu-project-pick";

/** 现在一个能点的都没有了（进了公海、没权限）：后面接现判的原因，不叫人「再点一次」 */
const 售后没写话 = "这条没有写入";
export const 售后项目变了话 = "这位客户的项目有变化，请看清项目再点一次";

/** 点项目按钮时重核：null = 照写；败 = 只提示；换 = 换成按现在判出的卡，不写 */
export async function 重核点的项目(存: 项目判 & { 种: "多个" }, 我: SessionUser, 客户id: string, 项目id: string, 现在: number): Promise<null | { 败: string } | { 话: string; 换?: 项目判 }> {
  if (!存.选.售后) {
    const 在 = await 查项目在推(项目id, 客户id);
    if (在 === "没取到") return { 败: 暂时没取到话 };
    return 在 === "在推" ? null : { 话: 不在推话(在) };
  }
  // 交付结清的项目本来就不在推，不能用 查项目在推：重判一遍，还是售后这一组、清单里还有它才写
  const 现判 = await 判项目(我, 客户id, 现在).catch(() => null);
  if (!现判) return { 败: 暂时没取到话 };
  return 现判.种 === "多个" && 现判.选.售后 && 现判.选.项们.some((p) => p.id === 项目id) ? null : { 话: 现判.种 === "不能" ? 售后没写话 : 售后项目变了话, 换: 现判 };
}

/** 点了售后项目、再点联系人的那一下：同一条规矩再核一遍（过了有效期、项目变了都不写，换新卡）；不是售后的照旧不核 */
export async function 选人时重核售后(存: 项目判 | undefined, 我: SessionUser, 客户id: string, 项目id: string | undefined, 现在: number): ReturnType<typeof 重核点的项目> {
  if (存?.种 !== "多个" || !存.选.售后 || !项目id) return null;
  const 认 = 认点的项目(存.选, 存.选.项们.findIndex((p) => p.id === 项目id), 客户id, 现在);
  if ("错" in 认) return 认.过期 ? { 话: 认.错 } : { 败: 认.错 };
  return 重核点的项目(存, 我, 客户id, 项目id, 现在);
}

export const 售后旧卡话 = "这位客户只有已交付的项目，这条要记成售后回访，请点「记售后回访」按钮";

/** 写卡套标记：点的联系人、售后回访。换错：售后写不成时 挑客户写入 会说「项目已经结束」，换回写入链自己的原因 */
export function 套写卡(写卡: (c: Proposal) => Promise<ApplyResult>, 存: 项目判 | undefined, 项目id: string | undefined, 联系人id: string | undefined): { 写卡: (c: Proposal) => Promise<ApplyResult>; 换错: (错: string) => string; 问: <T extends { 联系人: 选联系人 }>(问: T | null) => T | null } {
  const 售后 = 存?.种 === "多个" && !!存.选.售后 && 存.选.项们.some((p) => p.id === 项目id);
  let 原错: string | undefined;
  return {
    写卡: async (c) => {
      const r = await 写卡({ ...c, ...(联系人id ? { contactId: 联系人id } : {}), ...(售后 ? { 售后回访: true } : {}) } as Proposal);
      if (售后 && !r.ok) 原错 = r.error;
      return r;
    },
    // 售后这条不给「记为项目进程」；一位联系人都没有的不拦下来问，让写入链说原因、项目钮留着
    问: (问) => (!售后 ? 问 : 问?.联系人.项们.length ? { ...问, 联系人: { ...问.联系人, 进程项目们: [] } } : null),
    换错: (错) => (原错 && 错 === 项目已结束重选话 ? 原错 : 错),
  };
}
