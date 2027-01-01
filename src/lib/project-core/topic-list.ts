/** 列表翻页和「主题」一档的取值、类型（从 review-tabs 挪出，T-1706）。纯的，底座的教练主题也要用 */

export const 复盘列表每页 = 20;

/** 页码超出最后一页时落到最后一页 */
export function 夹页(页: number, 总数: number, 每页 = 复盘列表每页): number {
  return Math.min(Math.max(1, 页), Math.max(1, Math.ceil(总数 / 每页)));
}

export const 主题范围们 = ["all", "mine", "wait"] as const;
export type 主题范围 = (typeof 主题范围们)[number];
export const 主题范围叫法: Record<主题范围, string> = { all: "全部", mine: "我发起的", wait: "待我回复" };
export const 读主题范围 = (v?: string): 主题范围 => ((主题范围们 as readonly string[]).includes(v ?? "") ? (v as 主题范围) : "all");
export const 主题状态们 = ["待回复", "已回复", "已关闭"] as const;
export type 主题状态筛 = (typeof 主题状态们)[number];
export const 读主题状态 = (v?: string): 主题状态筛 | "" => ((主题状态们 as readonly string[]).includes(v ?? "") ? (v as 主题状态筛) : "");

export type 复盘主题行 = {
  id: string;
  /** 发起时刻 */
  时间: string;
  projectId: string;
  项目: string;
  /** 发起时项目在哪个节点 */
  节点: string;
  状态: 主题状态筛;
  标题: string;
  发起人: string;
  身份: string;
  回复数: number;
  /** 点这一行去哪：项目页会跳去的最终地址（lib/project/customer-detail-direct.ts 项目链接们）；没给 = /projects/<id>，项目页自己判 */
  项目去?: string;
};
export type 复盘主题 = { 总数: number; 页: number; 行: 复盘主题行[] };
