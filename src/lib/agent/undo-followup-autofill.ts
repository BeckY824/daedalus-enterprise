/**
 * T-1422：撤掉一条沟通时，按它自动填进画像的几项一起退回。
 * 认哪次填入：自动填入的 ai_apply 留痕里记了 沟通号（老留痕没记，不连带退）。
 * 真退走现成的 撤回画像卡（本人、权限、只退现值没变的都在里面），这里只拼一句回给人看的话。
 */
import { 看全部 } from "@/lib/team-scope";
import { prisma } from "@/lib/prisma";
import { 撤回画像卡, 画像项名 } from "@/lib/agent/apply-project";

/** 退了哪条、哪几项：页面上那张补画像回执照着变（T-1884） */
export type 连带退回 = { 号: string; projectId: string; 全退: boolean; 退了: string[]; 没退: { 键: string; 说明?: string }[] };

export async function 退这条自动填的(me: Parameters<typeof 撤回画像卡>[0], followUpId: string, 记?: 连带退回[]): Promise<string | undefined> {
  try {
    const 行们 = await prisma.auditLog.findMany({
      where: { action: "ai_apply", entity: "Ai", entityId: "project_profile", detail: { contains: `"沟通":${JSON.stringify(followUpId)}` } },
      select: { detail: true, at: true },
      orderBy: { at: "desc" },
    });
    const 退了 = new Set<string>(), 改过 = new Set<string>(), 别的 = new Set<string>();
    for (const 行 of 行们) {
      const 画像 = (JSON.parse(行.detail ?? "null") as { 画像?: { 号?: string; 项目?: string; 可撤?: boolean; 推前?: unknown; 写入?: { 键: string }[] } } | null)?.画像;
      if (!画像) continue;
      if (画像.可撤 === false || 画像.推前) { 别的.add("项目节点已推进，自动填的没退，要改去项目画像里改"); continue; }
      // 填完之后动过的项，现值一样也是后来的人填的：不退。别人改的留痕要包 看全部 才读得到
      const 后改 = await 看全部(() => prisma.auditLog.findMany({ where: { action: "update", entity: "Project", entityId: 画像.项目 ?? "", at: { gt: 行.at }, summary: { contains: "：改了" } }, select: { summary: true } }));
      const 改了的名 = new Set(后改.flatMap((x) => x.summary.split("：改了").at(-1)?.split("、") ?? []));
      const 动过 = new Set((画像.写入 ?? []).map((w) => w.键).filter((k) => 改了的名.has(画像项名(k))));
      const r = await 撤回画像卡(me, { projectId: 画像.项目, 号: 画像.号 }, undefined, 动过);
      if (r.ok) r.退了.forEach((x) => 退了.add(x.名));
      else if (r.原因 === "已退") continue;
      else if (r.原因 !== "改过") 别的.add(`自动填进画像的没退：${r.error}`);
      r.没退?.forEach((x) => 改过.add(x.名));
      if (画像.号 && 画像.项目 && (r.ok || r.原因 === "改过")) 记?.push({ 号: 画像.号, projectId: 画像.项目, 全退: r.ok && r.全退, 退了: r.ok ? r.退了.map((x) => x.键) : [], 没退: (r.没退 ?? []).map((x) => ({ 键: x.键 })) });
    }
    const 话 = [
      ...(退了.size ? [`一起退回了自动填的：${[...退了].join("、")}`] : []),
      ...(改过.size ? [`${[...改过].join("、")}后来改过，没动`] : []),
      ...别的,
    ];
    return 话.length ? 话.join("；") : undefined;
  } catch (e) {
    console.warn("[退这条自动填的] 没退成：", e instanceof Error ? e.message : e);
    return "自动填进画像的没退成，请到项目画像里改";
  }
}
