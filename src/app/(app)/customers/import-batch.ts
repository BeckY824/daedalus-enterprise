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
  /** 分段导入断在半路、没写过完成日志（T-1596）。撤销过的不算 */
  没导完?: boolean;
  /** 我能不能撤这一批（企业版虚线下属导的只能看） */
  能撤: boolean;
  /** 撤得了但本人设了「只看某人」（T-0929）：撤销灰着写这句 */
  撤挡话?: string;
};

/** 只有最近这么多批能撤（T-1091 丙3-1）：界面灰键和服务端撤销入口认同一条。按看得到的整份清单、时间从新到旧数 */
export const 可撤批数 = 10;
export const 太早撤销话 = `只能撤销最近 ${可撤批数} 批，更早的不在这里撤`;
