/**
 * 188 空跑：从订单阶段项目的备注里认「签订日期」，只出笔数，不写库、不打印客户名和备注原文。
 * 用法（本机，代码副本根目录）：npx tsx scripts/sign-date-dry-run.ts <crm.db 副本路径>
 *   只读打开；只数「订单阶段、还没填签约日期」的项目：认得出几笔、认不出几笔（备注空 / 没写 / 日期写不全）。
 *   输出只有数字。不连 c2、不写任何库；正式报数由总控对正式库副本跑。
 */
import { DatabaseSync } from "node:sqlite";
import { 备注签订日期 } from "../src/lib/report-query";

export function 数一数(备注们: readonly (string | null)[], 现在: Date = new Date()): { 订单未填: number; 认得出: number; 认不出: number } {
  const 认得出 = 备注们.filter((r) => 备注签订日期(r, 现在) !== null).length;
  return { 订单未填: 备注们.length, 认得出, 认不出: 备注们.length - 认得出 };
}

if (process.argv[1]?.endsWith("sign-date-dry-run.ts")) {
  const path = process.argv[2];
  if (!path) { console.error("用法：npx tsx scripts/sign-date-dry-run.ts <crm.db 副本路径>"); process.exit(2); }
  const db = new DatabaseSync(path, { readOnly: true });
  const 行 = db.prepare(`SELECT remark FROM "Project" WHERE phase = '订单' AND signDate IS NULL AND deletedAt IS NULL`).all() as { remark: string | null }[];
  const r = 数一数(行.map((x) => x.remark));
  console.log(`订单阶段还没填签约日期：${r.订单未填} 笔；备注里认得出签订日期：${r.认得出} 笔；认不出：${r.认不出} 笔（只出笔数，不写库）`);
}
