import { defaultClient } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 后售项目们 } from "@/lib/project/after-sale";
import { 企业版字典 } from "@/lib/project/nodes";
import { 显示节点名 } from "@/lib/project/stage-dict";

/**
 * 客户负责人看到的、挂在他看不到的同事项目上的计划，标签写「项目名 · 当前节点名」（E-1011，Even 12-08：写实际项目名，看得出是哪家、哪一步）。
 * 只露名称和节点，不给项目链接、不露项目负责人（项目详情可见性 P-看-12 不变）。返回 项目 id → 标签；查不到的项目不在里面（调用方兜底「同事在推的项目」）
 */
export async function 同事项目标签们(customerId: string, 项目ids: readonly string[]): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!项目ids.length) return 出;
  const 们 = await 分段查([...项目ids], (段) => 看全部(() => defaultClient.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, phase: true, node: true, result: true, createdAt: true } })));
  const 后售们 = await 后售项目们(们.map((p) => ({ ...p, customerId })));
  for (const p of 们) 出.set(p.id, `${p.name} · ${显示节点名(p.node, 后售们.has(p.id), 企业版字典)}`);
  return 出;
}
