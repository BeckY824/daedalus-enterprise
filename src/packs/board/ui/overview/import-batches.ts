import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 不进统计, 并条件 } from "@/lib/project-core/system-created";
import { 读批次, 批次参数, 批次下拉项, type 批次筛 } from "@/lib/project-core/import-batch";

const prisma = 包库("看板");

/**
 * 数据页「导入批次」下拉的候选（11-19）：库里有项目的那些批次号，新的在前（批次号带日期，按字串倒排）。
 * 历史分析回填的、还算仅记录用的（X-147）不列：它们哪个数都不算（system-created.ts 不进统计），选了全是 0。
 * 962 条补建那批（x147-）推进出去的项目照列（推进后照常算，只是不算新建）
 */
export async function 导入批次们(): Promise<string[]> {
  const gs = await 读项目("看板").project.groupBy({ by: ["importBatch"], where: 并条件({ importBatch: { not: null } }, 不进统计) });
  return gs.map((g) => g.importBatch).filter((b): b is string => !!b).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

/**
 * 数据页这一次按哪一批数、摆不摆「导入批次」下拉（11-19）。
 * 只有看得到全部的人（看板的人 的 全看：总管理、管理员）才认地址栏 batch=、才摆下拉；主管、业务员带了 batch= 也当「全部」，数和不带一样。
 * 地址栏的批次库里没有（写错、那批删了）也当「全部」；库里一批都没有就不摆下拉
 */
export async function 数据页批次(全看: boolean | undefined, 要的: unknown): Promise<{ 批: 批次筛 | null; 下拉?: { 选项: { value: string; label: string }[]; 当前: string } }> {
  if (!全看) return { 批: null };
  const 们 = await 导入批次们();
  const 要 = 读批次(要的);
  const 批 = 要 && 们.includes(要.批) ? 要 : null;
  return { 批, 下拉: 们.length ? { 选项: 批次下拉项(们), 当前: 批次参数(批) } : undefined };
}
