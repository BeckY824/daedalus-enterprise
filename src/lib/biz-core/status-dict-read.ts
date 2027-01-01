/**
 * 合同状态、备货状态字典的读法（1213A-4.1）：页面渲染、校验提交、AI 查询共用。纯规矩在 status-dict.ts。
 * 调用方自己保证是企业版（这两类选项只在企业版出现；企业版() 调用数有基线守卫，这里不再数）。读不到字典行时（切换视图只读预览）企业字典 自己兜成内存里的默认项。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 企业字典, 页面字典 } from "@/lib/biz-core/dict";
import { 状态选项们, 认状态输入, type 状态类, type 状态选项 } from "@/lib/biz-core/status-dict";
import { 读旧名表 } from "@/lib/biz-core/status-dict-write";

/** 现读（校验提交用，可传事务） */
export async function 读状态选项(kind: 状态类, db: Prisma.TransactionClient = prisma): Promise<状态选项[]> {
  return 状态选项们(kind, await 企业字典(kind, db));
}

/** 页面渲染用（同一次请求只读一次） */
export async function 页面状态选项(kind: 状态类): Promise<状态选项[]> {
  return 状态选项们(kind, await 页面字典(kind));
}

/** 外面交进来的写法 → 值（导入、AI）：值、现名、旧名都认 */
export async function 认状态写法(kind: 状态类, 输入: unknown): Promise<string | null> {
  return 认状态输入(await 读状态选项(kind), 输入, await 读旧名表(kind));
}
