/**
 * 录音暂存的「开机清理」和「问服务端这条还在不在上传中」（F-071 补）。
 * 抽成独立文件：登录后的外壳（CoachRecStashSweep）和项目页草稿条（CoachRecUpload）共用同一份判断。
 */
import { 清到期暂存, 建浏览器片存储, type 片存储, type 服务端状态 } from "./chunk-store";

/** 问服务端这条录音还在不在上传中：只有明确答「不在」（已完成 / 已作废 / 找不到这条）才算不在，其余（断网、5xx、开关关着的 404）都是未知 */
export async function 查服务端状态(id: string, 取: typeof fetch = (...a) => fetch(...a)): Promise<服务端状态> {
  try {
    const r = await 取(`/api/coach-rec/${id}/status`, { credentials: "same-origin", cache: "no-store" });
    const 体 = (await r.json().catch(() => ({}))) as { error?: unknown; 录音?: { status?: string } };
    if (r.ok) {
      const st = 体.录音?.status;
      return st === "上传中" ? "上传中" : st ? "不在上传中" : "未知";
    }
    return r.status === 404 && 体.error === "找不到这条录音" ? "不在上传中" : "未知";
  } catch {
    return "未知";
  }
}

/** 一次打开页面只跑一次的开机清理：库、时钟、保留天数、查询、「面板在录」都由调用方给（测试注入） */
export async function 开机清暂存(opt: { 账号: string; 现在: number; 保留毫秒: number; 库?: 片存储 | null; 查?: (录音: string) => Promise<服务端状态>; 在录?: () => boolean; 留旧?: boolean }): Promise<number> {
  const 库 = opt.库 === undefined ? 建浏览器片存储() : opt.库;
  if (!库) return 0;
  const 清了 = await 清到期暂存({ 库, 账号: opt.账号, 现在: opt.现在, 保留毫秒: opt.保留毫秒, 查: opt.查 ?? ((id) => 查服务端状态(id)), 在录: opt.在录, 留旧: opt.留旧 });
  return 清了.length;
}
