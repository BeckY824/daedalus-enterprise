/**
 * 导入动作的业务拒绝（要给人看的原话）：生产构建里 server action 抛的错到界面只剩「没成功，请重试」，
 * 所以业务提示要当返回值回去（{ ok: false, 原因 }），界面显示原话；库错等别的异常照旧抛，不把内部信息给用户。
 * 同 改同步 / 同步业务拒绝 的做法。不带 "use server"：server action 文件只能导出异步函数，类型和判断放这里。
 */
export class 导入业务拒绝 extends Error {}

export type 导入拒绝 = { ok: false; 原因: string };

export const 是导入拒绝 = (r: unknown): r is 导入拒绝 =>
  !!r && typeof r === "object" && (r as { ok?: unknown }).ok === false && typeof (r as { 原因?: unknown }).原因 === "string";

export const 拒了 = (原因: string): 导入拒绝 => ({ ok: false, 原因 });

/** 只把业务拒绝转成原因，别的异常照旧抛 */
export async function 业务拒绝转原因<T>(做: () => Promise<T>): Promise<T | 导入拒绝> {
  try {
    return await 做();
  } catch (e) {
    if (e instanceof 导入业务拒绝) return 拒了(e.message.trim().slice(0, 200));
    throw e;
  }
}
/** 核对表导入（T-0576）也记在同两张表里，但写和撤是另一套（packs/finance/lib/recon-batch.ts） */
export const 核对表批次话 = "这一批是核对表导入的，不能在这里续写或撤回";
