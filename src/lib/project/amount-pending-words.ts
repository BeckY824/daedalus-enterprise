/** 项目「金额待核」的话术（不碰库，界面、服务端共用；规矩见 lib/project/amount-pending.ts） */
export const 待核话 = {
  不能切: "只有系统管理员（总管理）能标或取消金额待核",
} as const;

/** 合计旁注：待核 0 单不写；写「含待核 N 单」 */
export function 待核旁注(待核数: number): string {
  return 待核数 > 0 ? `含待核 ${待核数} 单` : "";
}

export const 待核角标字 = "待核";
export const 待核角标说明 = "金额待核：这单的金额还没核实，照旧计入合计，但不能当成已核数用在对外材料里";
