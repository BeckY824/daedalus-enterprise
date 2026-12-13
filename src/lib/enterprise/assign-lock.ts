/**
 * 分配方式「人工锁定」标记的写入（1213A-B3；Even E-1230 三.3、E-1236 四）。
 * 规矩：有人在**页面上**把客户的「分配方式」改成了另一个值（含改成空）= 人工锁定，之后「从项目推」的重算跳过这位客户（assign-derive.ts）。
 * 只认页面上手动改：客户资料表单保存、客户详情行内改。系统自己写的（分配 / 领取 / 导入 / 脚本重算）不写这一列。
 * 值没变（点开又存回原值）不算改，不锁。新建客户时选的值不算「改」，不锁。
 * 返回要并进 update 的 data 里的片段（和分配方式同一条语句写，不另发一句、不多顶一次 updatedAt）。
 */
import { 人工锁定 } from "./assign-derive";

const 规整 = (v: unknown) => (v == null ? "" : String(v).trim());

/** 页面上把分配方式从 旧 改成 新：值变了要锁（回 { assignLock }），没变回 {} */
export function 人工改分配方式的锁(旧: unknown, 新: unknown): { assignLock?: string } {
  if (规整(旧) === 规整(新)) return {};
  return { assignLock: 人工锁定 };
}

/** 一整份要写的 data 里带了 assignWay（表单保存）：拿改前的值对一下 */
export function 带锁(改前分配: unknown, 改: Record<string, unknown>): Record<string, unknown> {
  if (!("assignWay" in 改)) return 改;
  return { ...改, ...人工改分配方式的锁(改前分配, 改.assignWay) };
}
