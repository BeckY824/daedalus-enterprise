/** 设置页「数据」栏列的一批导入（最近批次 回的、ImportsTab 用的） */
export type 批次 = {
  id: string;
  at: string;
  userName: string;
  fileName: string;
  created: number;
  updated: number;
  recordedRows: number;
  revertedAt: string | null;
  /** 我能不能撤这一批（企业版虚线下属导的只能看） */
  能撤: boolean;
  /** 撤得了但本人设了「只看某人」（T-0929）：撤销灰着写这句 */
  撤挡话?: string;
};
