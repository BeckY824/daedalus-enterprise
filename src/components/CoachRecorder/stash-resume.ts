/**
 * 「保存已传的」之前，把这台设备上没传完的片续传完（T-0519）。队列、占录音锁、按片号重传都用点评录音那一套；
 * 这里只管一次续传怎么算完、怎么算不成，不碰界面、不结束录音。片在哪种结果下都不清，由调用方问过人再定。
 */
import { 按录音分组, type 片存储 } from "./chunk-store";
import { 建片队列 } from "./uploader";

/** 这条录音在本机还有哪些没传的片（按段、片号排好）；没有回 null，读失败抛错（不当成「没有」） */
export async function 读本机片(库: 片存储 | null, 账号: string, 录音: string) {
  if (!库) return null;
  return 按录音分组(await (库.列读 ?? 库.列)(账号)).find((x) => x.录音 === 录音) ?? null;
}
export type 本机片 = NonNullable<Awaited<ReturnType<typeof 读本机片>>>;

export type 续传结果 = { 成: true; 已传片: number } | { 成: false; 已传片: number; 为什么: string; 错码: number | null };

const 看一眼毫秒 = 5_000;
/** 连着几眼都在重试 / 等登录就不再干等，交回给人选 */
const 不通几眼 = 3;
const 总上限毫秒 = 10 * 60_000;

/** 按片号续传；调用方要先占住这条录音的锁 */
export async function 续传本机片(opt: { 库: 片存储 | null; 账号: string; 项目: string; 令牌?: string; 组: 本机片 }): Promise<续传结果> {
  const { 组 } = opt;
  const q = 建片队列({ 每秒字节: 3000, 账号: opt.账号, 项目: 组.项目 ?? opt.项目, 存储: opt.库, 令牌: opt.令牌, 待另存: 组.待另存 });
  q.给编号(组.录音);
  // 带上每片原来的项目和存入时刻：重新写进暂存时不冲掉，到期清理才按原来的时刻算
  for (const x of 组.片们) q.放(x.段, x.片, x.数据, { 项目: x.项目, 存入于: x.存入于 });
  const 止 = Date.now() + 总上限毫秒;
  let 不通 = 0;
  for (;;) {
    if (await q.等传完(看一眼毫秒)) return { 成: true, 已传片: q.状态().已传片 };
    const s = q.状态();
    if (s.错) return { 成: false, 已传片: s.已传片, 为什么: s.错, 错码: s.错码 ?? null };
    不通 = s.重试中 || s.待登录 ? 不通 + 1 : 0;
    if (不通 < 不通几眼 && Date.now() < 止) continue;
    q.停(true); // 不清暂存：片还在这台设备上，能再试
    return { 成: false, 已传片: s.已传片, 为什么: s.待登录 ? "登录过期了" : 不通 ? "网络断了或服务器忙" : "网络太慢，还没传完", 错码: null };
  }
}
