/** 通知里的链接只给打得开的人（E-575 / T-1489）：打得开的带链接；打不开的照发、不带链接，话里写清楚该找谁 */
import { prisma } from "@/lib/prisma";
import { 照限定, 看全部 as 照看全部 } from "@/lib/team-scope";
import { 打得开项目的, 公海上一任 } from "@/lib/biz-core/project-links";
import { 仅项目客户们 } from "@/lib/biz-core/project-only-customers";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { notify } from "./notify";
import { 成立后的客户 } from "./share-confirm";
import { 项目在公海 } from "@/lib/project-core/pool-cond";

/** 这几个人里谁打得开这个链接。只判项目页、客户页，别的链接原样给；没判成当打不开 */
export async function 打得开链接的(人们: readonly string[], link: string): Promise<Set<string>> {
  const [, 类, 段] = /^\/(projects|customers)\/([^/?#]+)/.exec(link) ?? [];
  if (!类 || 段 === "attach") return new Set(人们);
  const id = decodeURIComponent(段);
  const 开 = new Set<string>();
  // 公海项目另过原负责人回避（打得开项目的 不判，项目页对上一任是 404）
  const 公海 = 类 === "projects" ? await 照看全部(() => prisma.project.findMany({ where: { id, ...项目在公海 }, select: { id: true, ownerId: true } })) : [];
  for (const u of new Set(人们)) {
    try {
      // 客户页：限定层看得到，或只负责项目的受限详情（项目模式）
      const 能 = 类 === "projects"
        // 打不开项目、但共享确认已成立的那几位，项目页会带去客户页（同项目页的顺序）
        ? ((await 打得开项目的([u], id)).has(u) && (await 公海上一任({ id: u }, 公海))?.get(id) !== u) || !!(await 照限定(() => 以谁的身份(u, () => 成立后的客户({ id: u, name: "" }, id))))
        : await 照限定(() => 以谁的身份(u, async () => !!(await prisma.customer.findFirst({ where: { id }, select: { id: true } })) || [...(await 仅项目客户们({ id: u, role: "" })).keys()].includes(id)));
      if (能) 开.add(u);
    } catch (e) {
      console.warn("[通知链接] 收件人可见没判成，不带链接：", e instanceof Error ? e.message : e);
    }
  }
  return 开;
}

/** 还没有负责人（待分配）时叫 TA 找谁 */
export const 没负责人找 = "系统管理员";

/** 打不开时叫 TA 找的人；待分配、公海没有负责人，传 没负责人找 */
export type 找的人 = { id: string; name: string | null | undefined } | typeof 没负责人找;

/** 分两批发；找谁只写给打不开的人，收件人就是 TA 本人时改写 没负责人找。无链正文 = 不带链接那批换用的正文（原正文叫人点开时给）。回新记的条数（同 notify） */
export async function 按能开发(收: readonly (string | null | undefined)[], n: Parameters<typeof notify>[1] & { 无链正文?: string }, 找谁?: 找的人 | null): Promise<number> {
  const 们 = [...new Set(收.filter((u): u is string => !!u))];
  if (!们.length) return 0;
  const { link, 无链正文, ...内容 } = n;
  const 开 = link ? await 打得开链接的(们, link) : new Set<string>();
  let 条 = await notify(们.filter((u) => 开.has(u)), { ...内容, link });
  // 只有打不开的那批才写找谁；停用了的人找不到，同没有负责人
  const 停了 = 找谁 && typeof 找谁 === "object" && link && 们.some((u) => !开.has(u)) && (await prisma.user.findUnique({ where: { id: 找谁.id }, select: { active: true } }))?.active !== true;
  const 找 = 停了 ? 没负责人找 : 找谁;
  const 本人 = 找 && typeof 找 === "object" ? 找.id : null;
  for (const 是本人 of [false, true]) {
    const 批 = 们.filter((u) => !开.has(u) && (u === 本人) === 是本人);
    if (!批.length) continue;
    const 话 = 是本人 || 找 === 没负责人找 ? 没负责人找 : 找?.name ? `负责人 ${找.name}` : "";
    const 补 = link && 话 ? `\n你打不开这条记录的话，请找${话}。` : "";
    条 += await notify(批, { ...内容, body: `${(link ? 无链正文 : undefined) ?? 内容.body ?? ""}${补}` });
  }
  return 条;
}
