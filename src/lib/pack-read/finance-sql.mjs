/**
 * 财务待办那几条原始语句（T-1056 / T-1441 / T-1442）：直接查底座表，所以放在底座，财务包经 ./finance.ts 跑。
 * 纯 JS、不带依赖：统计脚本经财务包的两个 rule.mjs 直接用 node 跑。类别 id 同 lib/project/db.ts 默认异常类别id。
 */

/** 签过合同或有过钱（p = "Project"） */
export const 签过或有钱SQL = `(p."contractAmount" > 0
    OR EXISTS (SELECT 1 FROM "EntProjectContract" c WHERE c."projectId" = p."id")
    OR EXISTS (SELECT 1 FROM "EntProjectPayment" m WHERE m."projectId" = p."id")
    OR EXISTS (SELECT 1 FROM "EntProjectInvoice" i WHERE i."projectId" = p."id"))`;

/** 回收站里的也查出来（deletedAt 非空），要不要算由调用方定。查单个项目在后面接 AND p."id" = ? */
export const 待核取消SQL = `SELECT p."id" AS id, p."deletedAt" AS deletedAt, p."closedAt" AS closedAt,
  (SELECT l."at" FROM "ProjectNodeLog" l WHERE l."projectId" = p."id" AND l."toResult" = p."result" ORDER BY l."at" DESC LIMIT 1) AS loggedAt,
  CASE WHEN p."result" = '丢单' THEN (SELECT MIN(l."at") FROM "ProjectNodeLog" l WHERE l."projectId" = p."id" AND l."kind" = 'node' AND l."toResult" = '丢单'
    AND NOT EXISTS (SELECT 1 FROM "ProjectNodeLog" b WHERE b."projectId" = p."id" AND b."kind" = 'node' AND b."at" > l."at" AND b."toResult" IS NOT '丢单'))
  ELSE (SELECT MIN(l."at") FROM "ProjectNodeLog" l WHERE l."projectId" = p."id" AND l."kind" = 'node' AND l."toResult" = '异常状态' AND l."categoryId" IN ('dispute-cancel', 'void')
    AND NOT EXISTS (SELECT 1 FROM "ProjectNodeLog" b WHERE b."projectId" = p."id" AND b."kind" = 'node' AND b."at" > l."at"
      AND (b."toResult" IS NOT '异常状态' OR b."categoryId" IS NULL OR b."categoryId" NOT IN ('dispute-cancel', 'void')))) END AS cancelledAt
  FROM "Project" p
  WHERE ((p."result" = '异常状态' AND p."exceptionCategoryId" IN ('dispute-cancel', 'void') AND ${签过或有钱SQL})
    OR (p."result" = '丢单' AND EXISTS (SELECT 1 FROM "EntProjectPayment" m WHERE m."projectId" = p."id")))
  AND NOT EXISTS (SELECT 1 FROM "EntProjectFinance" f WHERE f."projectId" = p."id" AND (f."platformOrder" = 1 OR f."cancelStatus" = '已核'))`;

/** 等财务确认取消的平台单。类别 id 同 lib/project/db.ts 默认异常类别id。回收站里的不算 */
export const 平台待核取消SQL = `SELECT p."id" AS id FROM "Project" p JOIN "EntProjectFinance" f ON f."projectId" = p."id"
  WHERE f."platformOrder" = 1 AND f."cancelStatus" IS NOT '已核' AND p."deletedAt" IS NULL
    AND p."result" = '异常状态' AND p."exceptionCategoryId" IN ('dispute-cancel', 'void')`;

/** 填了退货还没确认、批次没作废的结算明细。回收站里的项目不算 */
export const 平台待确认退货SQL = `SELECT i."id" AS id FROM "EntPlatformSettleItem" i
  JOIN "EntPlatformSettle" s ON s."id" = i."settleId" JOIN "Project" p ON p."id" = i."projectId"
  WHERE i."returnAmount" IS NOT NULL AND i."returnConfirmedAt" IS NULL AND s."status" <> '已作废' AND p."deletedAt" IS NULL`;
