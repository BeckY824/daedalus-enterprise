/** 结局线索流失的细分，从 load.ts 搬出 */
import { 线索流失细分 } from "@/lib/enterprise/lost-split";
import { type 项目详情 } from "./ProjectDetail";

/** 结局线索流失的细分（P-界面-66）：归项目合并 / 重复线索的给，其他线索流失、别的结局不给 */
export async function 流失细分of(p: { id: string; result: string | null; closedAt: Date | null }): Promise<Pick<项目详情, "流失细分">> {
  const 类 = (await 线索流失细分([p])).get(p.id);
  return 类 === "项目合并" || 类 === "重复线索" ? { 流失细分: 类 } : {};
}
