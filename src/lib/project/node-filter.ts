import { 企业版 } from "@/lib/enterprise/switch";
import { 后售培育名, 本套名, 结局们of, 阶段们, type 阶段字典 } from "./stage-dict";

/**
 * 一个进程值认成哪种；认不出 = null。传旧名（老链接、老书签）先换成这套的新名再认。
 * 后售培育（P-界面-63，after-sale.ts）：不是节点、是潜客培育的显示名，筛它 = 停在潜客培育且判成后售；
 * 筛潜客培育就排掉后售的（两份加起来 = 停在潜客培育，不重不漏）。这套没有潜客培育这一格的当没筛；
 * 只在企业版拆（同 拼项目行 只在企业版判 后售）：别的版本后售培育当没筛、潜客培育照旧整格
 */
export function 认进程(v: string, 字典: 阶段字典): { 进程: string; 类: "结局" | "节点" | "后售" } | null {
  const 进程 = 本套名(v, 字典);
  if ((结局们of(字典) as readonly string[]).includes(进程)) return { 进程, 类: "结局" };
  if (企业版() && 进程 === 后售培育名 && 字典.节点们.线索.includes("潜客培育")) return { 进程, 类: "后售" };
  return 阶段们.some((s) => 字典.节点们[s].includes(进程)) ? { 进程, 类: "节点" } : null;
}
