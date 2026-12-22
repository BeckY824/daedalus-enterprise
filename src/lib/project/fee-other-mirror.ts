/**
 * 「其他费用已迁出」的同步镜像（T-0499）：AI 查询的字段表（agent/query.ts 查询表）是同步函数、到处被调，读不了库里的迁移标记，
 * 所以由异步入口（AI 查询工具每次执行前，tools.ts）先 刷新其他费用迁出镜像() 再往下走，同步处读这里。
 * 不依赖库，不 import 任何东西（invoiced-state.ts 会被客户端包引到）。真值永远是库里的标记 feeOtherMigrated（fee-algo.ts 其他费用已迁出）。
 */
let 迁出 = false;
export const 其他费用已迁出镜像 = (): boolean => 迁出;
export const 设其他费用已迁出镜像 = (v: boolean): void => { 迁出 = v; };
