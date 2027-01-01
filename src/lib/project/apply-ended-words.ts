import { 项目合并单们 } from "@/lib/enterprise/project-merge-guard";

/** 入组申请遇到已有结局的项目时的提示原因（P-教练-28 / P-沟通-08 提示原因）：被并掉的单独说「已并入」，其余仍是「已结束」 */
export async function 入组结束话(tx: Parameters<typeof 项目合并单们>[0], projectId: string, 默认话: string, 并入后缀: string): Promise<string> {
  const 单 = (await 项目合并单们(tx, [projectId])).get(projectId);
  return 单?.我是 === "被并" ? `这个项目已并入${单.留下名 ? `「${单.留下名}」` : "另一个项目"}，${并入后缀}` : 默认话;
}

export const 进程被改过话 = (现: { phase: string; node: string; result: string | null }): string => `项目进程已经被改过（现在在 ${现.phase}·${现.node}${现.result ? `（${现.result}）` : ""}），这一步没有做；要改请在进程上手动改`;
