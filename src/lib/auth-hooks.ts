/**
 * 登录认人（lib/auth.ts）要问上层的两件事的开机登记口（T-1921）：岗位账号在 biz-core/post-account，能不能以别人的视图看在
 * biz-core/org + view-as，登记实现在 flows-boot/auth-hooks.ts（instrumentation-node 引入）。
 * 没登记时取登记口直接抛错：判不出是不是岗位账号、能不能看，不能当成「不是」「没切换」往下走。
 */
import { 全进程一份 } from "./process-als";

export type 登录口 = {
  是岗位账号: (id: string) => Promise<boolean>;
  /** 真身现在还能切换视图、而且被看的人还能被看 */
  能以视图看: (真身Id: string, 被看Id: string) => Promise<boolean>;
};

const 表 = () => 全进程一份("登录口@auth-hooks", (): { 口?: 登录口 } => ({}));

/** 传 null = 摘掉（仅测试用） */
export function 登记登录口(f: 登录口 | null): void {
  表().口 = f ?? undefined;
}

export function 取登录口(): 登录口 {
  const 口 = 表().口;
  if (!口) throw new Error("[登录] 账号判断没接上，这次不认登录，请联系管理员重启系统");
  return 口;
}
