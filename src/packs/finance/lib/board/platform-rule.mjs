/** 平台单等财务办的两样（T-1441 / T-1442）：待办和两个开关 / 存量脚本同一把尺，只在这里写条件 */

/** 等财务确认取消的平台单。类别 id 同 lib/project/db.ts 默认异常类别id。回收站里的不算 */
export const 平台待核取消SQL = `SELECT p."id" AS id FROM "Project" p JOIN "EntProjectFinance" f ON f."projectId" = p."id"
  WHERE f."platformOrder" = 1 AND f."cancelStatus" IS NOT '已核' AND p."deletedAt" IS NULL
    AND p."result" = '异常状态' AND p."exceptionCategoryId" IN ('dispute-cancel', 'void')`;

/** 填了退货还没确认、批次没作废的结算明细。回收站里的项目不算 */
export const 平台待确认退货SQL = `SELECT i."id" AS id FROM "EntPlatformSettleItem" i
  JOIN "EntPlatformSettle" s ON s."id" = i."settleId" JOIN "Project" p ON p."id" = i."projectId"
  WHERE i."returnAmount" IS NOT NULL AND i."returnConfirmedAt" IS NULL AND s."status" <> '已作废' AND p."deletedAt" IS NULL`;
