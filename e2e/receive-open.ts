/**
 * E2E 造数：把这些人的「周末假日接收」开成开。
 * 本人接收开关现在默认「周末、节假日也接收」（receive-self.ts），但本人可以关；E2E 服务器用真实时钟，造数不靠默认值，显式存开（防周末 / 假日跑时被拦、弹窗收不起来的时间炸弹）。
 * 造数时给参与分配的人显式开上，用例就不看跑的是哪天；要测休息日拦截的在单测里注入时钟，不走 E2E。不写任何日期。
 */
type 设置库 = { setting: { findUnique(a: { where: { key: string } }): Promise<{ value: string } | null>; upsert(a: { where: { key: string }; update: { value: string }; create: { key: string; value: string } }): Promise<unknown> } };

export async function 开周末假日接收(db: 设置库, 人们: string[]): Promise<void> {
  const key = "enterprise.receive_self";
  const 行 = await db.setting.findUnique({ where: { key } });
  let 表: Record<string, unknown> = {};
  try { const v = 行 ? JSON.parse(行.value) : {}; if (v && typeof v === "object" && !Array.isArray(v)) 表 = v; } catch { /* 坏了当空 */ }
  for (const id of 人们) 表[id] = { 接收: true, 周末假日接收: true };
  const value = JSON.stringify(表);
  await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}
