import { 记进度, 清进度 } from "./chunk-store";

/**
 * 网页录的「录到哪了」记号（1214A）：每秒一次心跳 + 已交出去的片对应的毫秒，写本机 localStorage（不碰服务端）。
 * 页面被强杀后草稿条用它说「最后约 N 秒没存上」（chunk-store 的 尾丢话）；正常结束写「完」，取消 / 丢掉清掉。
 * 钟可注入（毫秒）。
 */
export type 进度记号 = { 片交了: (i: number) => void; 开: () => 进度记号; 停: () => void; 记完: () => void; 清: () => void };
export function 建进度记号(opt: { 账号?: string; 段: number; 起: number; 每片毫秒: number; 编号: Promise<string | null>; 钟?: () => number }): 进度记号 {
  const 钟 = opt.钟 ?? (() => Date.now());
  let 号: string | null = null;
  void opt.编号.then((v) => { 号 = v; });
  let 已交片 = 0;
  const 写 = (完?: boolean) => { if (opt.账号 && 号) 记进度(opt.账号, 号, { 段: opt.段, 起: opt.起, 心跳: 钟(), 已存毫秒: 已交片 * opt.每片毫秒, ...(完 ? { 完: true } : {}) }); };
  let 钟号: ReturnType<typeof setInterval> | undefined;
  const 停 = () => { if (钟号) { clearInterval(钟号); 钟号 = undefined; } };
  const 它: 进度记号 = {
    /** 第 i 片交出去了 */
    片交了: (i: number) => { 已交片 = i + 1; 写(); },
    开: () => { 钟号 = setInterval(() => 写(), 1_000); return 它; },
    停,
    记完: () => { 停(); 写(true); },
    清: () => { 停(); if (opt.账号 && 号) 清进度(opt.账号, 号); },
  };
  return 它;
}
