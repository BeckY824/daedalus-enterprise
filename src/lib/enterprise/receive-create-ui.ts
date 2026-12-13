/**
 * 界面提前拦（T-0222 余项）：一处取数。layout 调一次，把「本人接收是不是关着」交给 ReceiveOffProvider，
 * 各新建表单只看「负责人会不会是自己」就当场说清，不用等提交才被拒。判法就是 receive-create.ts 那一处（同一个 自建不接收问题），不另写。
 */
import { 自建不接收问题 } from "./receive-create";

/** 这位登录人自己建、负责人是自己时会不会被拦（= 接收关着）。团队版由 本人不接收原因 里的企业版判断挡掉，恒 false */
export async function 自建会被拦(userId: string): Promise<boolean> {
  return (await 自建不接收问题(userId, userId)) !== null;
}
