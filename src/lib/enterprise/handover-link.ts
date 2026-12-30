/** 要接手人动手的交接消息点进来落在这里：客户页的交接条自动展开（T-1574）。告诉发起人结果的、不用再确认的仍是 /customers */
export const 待我接手链接 = "/customers?handover=1";
/** 「等你审核」的消息（T-1752）：和上面分开，点进来落空时才说得准是哪一种 */
export const 待我审核链接 = "/customers?handover=review";
