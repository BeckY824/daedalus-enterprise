/**
 * 调模型的底层（llm.ts、card-scan/server/ai-call.ts）用到的企业版动作的开机登记口（T-1798）：切换视图拦截在 biz-core/view-as，
 * 余额不足提醒在 enterprise/ai-balance，登记实现在 flows-boot/ai-call-hooks.ts（instrumentation-node 引入）。
 * 没登记时：视图外部拦 抛错（判不出是不是在切换视图，不能放行）；另外四个原样回原错、不记恢复，同没有企业版规矩时。
 */
import { 全进程一份 } from "./process-als";

type 账户 = { baseUrl: string; apiKey: string };
export type AI调用口 = {
  视图外部拦: () => Promise<void>;
  换断供话: (c: 账户, 抛: unknown, 备用错?: unknown) => Promise<unknown>;
  认余额不足: (c: 账户, status: number, 正文: string, now?: number) => Promise<string | null>;
  记上游错: <E extends object>(e: E, status: number, 正文: string) => E;
  记AI恢复: (c: 账户, 发出: number) => Promise<void>;
};

const 表 = () => 全进程一份("AI调用口@ai-call-hooks", (): { 口?: AI调用口 } => ({}));

/** 传 null = 摘掉（仅测试用） */
export function 登记AI调用口(f: AI调用口 | null): void {
  表().口 = f ?? undefined;
}

export const 视图外部拦: AI调用口["视图外部拦"] = async () => {
  const 口 = 表().口;
  if (!口) throw new Error("[AI 调用口] 切换视图判断没接上，这次不调模型");
  await 口.视图外部拦();
};
export const 换断供话: AI调用口["换断供话"] = async (c, 抛, 备用错) => {
  const 口 = 表().口;
  return 口 ? 口.换断供话(c, 抛, 备用错) : 抛;
};
export const 认余额不足: AI调用口["认余额不足"] = async (...a) => (await 表().口?.认余额不足(...a)) ?? null;
export const 记上游错 = <E extends object>(e: E, status: number, 正文: string): E => 表().口?.记上游错(e, status, 正文) ?? e;
export const 记AI恢复: AI调用口["记AI恢复"] = async (...a) => {
  await 表().口?.记AI恢复(...a);
};
