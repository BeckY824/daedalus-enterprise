/** 合并客户、联系人、项目时按表名取表（三处共用）。改归属的 updateMany 都走 搬归属：停付费的包的行也要跟着合并走（T-1813） */
import { 搬归属 } from "@/lib/packs-paused";

export type 通用表 = {
  findMany(a: { where: object; select?: object }): Promise<Record<string, unknown>[]>;
  updateMany(a: { where: object; data: object }): Promise<{ count: number }>;
  deleteMany(a: { where: object }): Promise<{ count: number }>;
  create(a: { data: object }): Promise<unknown>;
};

export function 表(tx: unknown, t: string): 通用表 {
  const 原 = (tx as Record<string, 通用表>)[t];
  return {
    findMany: (a) => 原.findMany(a),
    updateMany: (a) => 搬归属(() => 原.updateMany(a)),
    deleteMany: (a) => 原.deleteMany(a),
    create: (a) => 原.create(a),
  };
}
