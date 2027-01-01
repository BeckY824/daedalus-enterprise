/**
 * 发货、财务的项目通知里「发给项目负责人」那一路（T-1215 丙-G2）：负责人账号停用了，改发 在职负责人或上级（停用前的直属上级；
 * 他也停用或没填 = 系统管理员），正文前面写明原负责人已停用。项目归属不动；收件里别的人照旧收原文。和 notify() 一样从不抛。
 */
import { 读人员 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { notify, type 通知 } from "@/lib/enterprise/notify";
import { 读组织 } from "@/lib/enterprise/org";
import { 在职负责人或上级 } from "@/lib/project-core/org-core";

const prisma = 包库("财务");

export async function 停用话(ownerId: string): Promise<string> {
  const u = await 读人员("财务").user.findUnique({ where: { id: ownerId }, select: { name: true, active: true } });
  return u && !u.active ? `原负责人${u.name}已停用。` : "";
}

export async function 发项目通知(p: { id: string; ownerId: string | null }, 收: readonly (string | null | undefined)[], n: 通知): Promise<number> {
  let 代: string[] = [], 话 = "";
  try {
    if (p.ownerId && 收.includes(p.ownerId)) {
      话 = await 停用话(p.ownerId);
      if (话) 代 = 在职负责人或上级(await 读组织(), p.ownerId);
    }
  } catch (e) {
    console.warn("[项目通知] 找代收人没成：", e instanceof Error ? e.message : e);
  }
  if (!话) return notify(收, n);
  const 余 = 收.filter((u) => u !== p.ownerId);
  const 带话 = { ...n, body: `${话}${n.body ?? ""}` };
  // 只因代收才收到的人，链接给项目页（发货待办页他未必进得去）
  const 数 = await notify(代.filter((u) => 余.includes(u)), 带话)
    + await notify(代.filter((u) => !余.includes(u)), { ...带话, link: n.link === "/shipping" ? `/projects/${p.id}` : n.link });
  return 数 + await notify(余.filter((u) => !代.includes(u!)), n);
}
