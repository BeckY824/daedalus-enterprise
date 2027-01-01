/**
 * 原负责人回避名单（公海回避）的类型。原在 biz-core/pool-avoid.ts，那里照旧转出（取名单的 公海回避of 仍在那边）
 */
export type 公海回避 = { 本人: string; /** E-978 原负责人 90 天冷却的起点：进公海时刻 >= 它的才回避，更早的（满 90 天）放行；名单过上限退回按列写的条件时用 */ 冷却起点?: Date; 客户: string[] | null; 项目: string[] | null; /** 名单过上限时另加的一段：所在客户还在他冷却里的公海项目（T-0975，条件由 return-cooldown-db.ts 给） */ 冷却客户项目?: Record<string, unknown>; /** 市场成员创建人：自己建的项目不被回避挡（E-855 / E-857） */ 创建人豁免?: boolean };
