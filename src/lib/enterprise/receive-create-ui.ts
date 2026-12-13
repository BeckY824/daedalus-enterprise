/**
 * 界面提前拦（T-0222 余项）：一处取数。layout 调一次，把「本人接收是不是关着」交给 ReceiveOffProvider，
 * 各新建表单只看「负责人会不会是自己」就当场说清，不用等提交才被拒。判法就是 receive-create.ts 那一处（同一个 自建不接收问题），不另写。
 */
import { 导入新建被拦话, 自建不接收问题 } from "./receive-create";

/** 这位登录人自己建、负责人是自己时会不会被拦（= 接收关着）。团队版由 本人不接收原因 里的企业版判断挡掉，恒 false */
export async function 自建会被拦(userId: string): Promise<boolean> {
  return (await 自建不接收问题(userId, userId)) !== null;
}

/** 导入预览：导入人（新行都落在 唯一负责人 ?? 导入人 名下）接收关着、且有要新建的行 → { 行, 话 }，否则没有这个字段 */
export async function 预览新建被拦(导入人: string, 唯一负责人id: string | null, 新建行: number): Promise<{ 新建被拦?: { 行: number; 话: string } }> {
  const 话 = (唯一负责人id ?? 导入人) === 导入人 ? await 导入新建被拦话(导入人) : null;
  return 话 && 新建行 > 0 ? { 新建被拦: { 行: 新建行, 话 } } : {};
}

/** 建档向导：负责人会是自己的那个人 id（接收关着时提前提示用）；null = 过渡建（自动 / 公海捞取 / 暂不分配）或看不出，不提示。分配方式 0 指定、4 个人自持 */
export function 向导提前拦负责人(a: { 企业: boolean; 带项目: boolean; 要选负责人: boolean; 分配方式?: number; 项目负责人?: string; 只建方式?: number; 客户负责人?: string; 我?: string }): string | null | undefined {
  if (!a.企业) return a.项目负责人 || a.我;
  if (a.带项目) return a.要选负责人 ? a.项目负责人 : a.分配方式 === undefined || a.分配方式 === 4 ? a.我 : null;
  return a.只建方式 === undefined || a.只建方式 === 0 ? a.客户负责人 || a.我 : null;
}
