/**
 * 界面提前拦（T-0222 余项）：一处取数。layout 调一次，把「本人接收是不是关着」交给 ReceiveOffProvider，
 * 各新建表单只看「负责人会不会是自己」就当场说清，不用等提交才被拒。判法就是 receive-create.ts 那一处（同一个 自建不接收问题），不另写。
 */
import { 导入新建被拦话, 自建不接收问题, 自建不接收话 } from "./receive-create";

/** 这位登录人自己建、负责人是自己时会不会被拦（= 接收关着）。团队版由 本人不接收原因 里的企业版判断挡掉，恒 false */
export async function 自建会被拦(userId: string): Promise<boolean> {
  return (await 自建不接收问题(userId, userId)) !== null;
}

/** 导入预览：导入人（新行都落在 唯一负责人 ?? 导入人 名下）接收关着、且有要新建的行 → { 行, 话 }，否则没有这个字段 */
export async function 预览新建被拦(导入人: string, 唯一负责人id: string | null, 新建行: number): Promise<{ 新建被拦?: { 行: number; 话: string } }> {
  const 话 = (唯一负责人id ?? 导入人) === 导入人 ? await 导入新建被拦话(导入人) : null;
  return 话 && 新建行 > 0 ? { 新建被拦: { 行: 新建行, 话 } } : {};
}

/**
 * 表单提前提示用（1215A-06）：本人被管理员暂停（手动暂停 / 禁止 / 回收满）时给出那一句，本人自己关接收给 null 走原来的话和「去打开接收」链接
 * （管理员暂停本人解不开，不给去设置的链接）。和 自建不接收问题 同一判，只是这里把「谁拦的」分开给界面。
 */
export async function 自建提前话(userId: string): Promise<string | null> {
  const 话 = await 自建不接收问题(userId, userId);
  if (!话 || 话 === 自建不接收话) return null;
  return 话;
}
