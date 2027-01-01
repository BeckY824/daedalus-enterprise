/**
 * 公海页分段计时（T-0747 第一步，只量不改行为）：设 CRM_POOL_CACHE_STATS=1 时，每打开一次公海页，等行和计数都到齐后打一行
 *   [公海计时] {"进程":…,"段":{"骨架":[起,止],…},"命中":…,"未命中":…,"作废":…,"先出":0/1,…}
 * 起止是相对这次请求开始的毫秒（各段并行，不能相加，要看谁最后结束）。行总 = 页面主体返回，数总 = 计数到齐（渠道名单的数和行一起到，等于行总）。
 * 命中 / 未命中 / 作废只算这次请求问 pool-count-cache 的次数；那边每 30 秒一行的是全进程累计，还混着客户页等别处的。
 *
 * 记录器放在异步上下文里，只有 计公海时 会建；没有记录器（开关没开、不是打开公海页）时 公海段 直接执行原函数。
 * 日志只许有段名、毫秒、次数和 0 / 1：不写 id、名字、搜索词、SQL、缓存键、错误原文。
 */
import { 全进程上下文 } from "@/lib/process-als";

type 段名 = "权限组织" | "回收掉公海" | "回收超时" | "项目候选" | "骨架" | "分线" | "属性名单" | "回避名单" | "历史隐藏" | "项目名对上" | "取段" | "拼页" | "计数"
  | "分配候选" | "持有数" | "渠道选项" | "无效原因" | "别线" | "项目链接" | "认领评级";
type 标名 = "先出" | "有词" | "有名单" | "能分配" | "限线" | "有回避" | "数失败";
type 缓存类 = "命中" | "未命中" | "作废";
type 记录器 = { 过: () => number; 段: Record<string, [number, number]>; 标: Record<标名, 0 | 1>; 缓存: Record<缓存类, number>; 在跑: number; 完: () => void };

const 上下文 = 全进程上下文<记录器>("公海计时");

/** 包住公海页主体。口 给测试注入时钟和出口 */
export async function 计公海时<T>(跑: () => Promise<T>, 口: { 钟?: () => number; 出?: (行: string) => void } = {}): Promise<T> {
  if (process.env.CRM_POOL_CACHE_STATS !== "1") return 跑();
  const 钟 = 口.钟 ?? (() => performance.now());
  const 出 = 口.出 ?? ((行: string) => console.log(行));
  const 起 = 钟();
  let 整页失败 = false;
  let 已了结 = false;
  const 记: 记录器 = {
    过: () => Math.round(钟() - 起),
    段: {},
    标: { 先出: 0, 有词: 0, 有名单: 0, 能分配: 0, 限线: 0, 有回避: 0, 数失败: 0 },
    缓存: { 命中: 0, 未命中: 0, 作废: 0 },
    在跑: 1, // 页面主体自己算一个，返回时减掉
    完: () => {
      if (--记.在跑 > 0 || 已了结) return;
      // 在跑数归零只认第一次：整页先失败时别的路还会接着起新的段，再归零也不补打、不多打
      已了结 = true;
      // 整页没出来的（跳走、报错）不算一次打开；计数失败的照打，标 数失败
      if (整页失败 && !记.标.数失败) return;
      const 行总 = 记.段.行总;
      const 数总: [number, number] = 记.段.计数 ? [0, 记.段.计数[1]] : 行总;
      try {
        出(`[公海计时] ${JSON.stringify({ 进程: process.pid, 段: { ...记.段, 数总 }, ...记.缓存, ...记.标 })}`);
      } catch { /* 日志写不出去不挡页面 */ }
    },
  };
  try {
    return await 上下文.run(记, 跑);
  } catch (e) {
    整页失败 = true;
    throw e;
  } finally {
    记.段.行总 = [0, 记.过()];
    记.完();
  }
}

/** 量一段。原样返回结果、原样抛错；同一段跑第二遍记成「名#2」 */
export function 公海段<T>(名: 段名, 跑: () => Promise<T>): Promise<T> {
  const 记 = 上下文.getStore();
  if (!记) return 跑();
  const 起 = 记.过();
  记.在跑++;
  const 止 = () => {
    let 键: string = 名;
    for (let i = 2; 记.段[键]; i++) 键 = `${名}#${i}`;
    记.段[键] = [起, 记.过()];
    记.完();
  };
  const 败 = () => { if (名 === "计数") 记.标.数失败 = 1; 止(); };
  let p: Promise<T>;
  try {
    // Prisma 的查询是惰性的，then 一次才发：先收成真 Promise，下面挂的 then 和调用方的 await 共用这一次
    p = Promise.resolve(跑());
  } catch (e) {
    败();
    throw e;
  }
  p.then(止, 败);
  return p;
}

export function 记公海标(名: 标名, 是: boolean) {
  const 记 = 上下文.getStore();
  if (记) 记.标[名] = 是 ? 1 : 0;
}

/** pool-count-cache 每次判完命中没命中时叫 */
export function 记公海缓存(类: 缓存类) {
  const 记 = 上下文.getStore();
  if (记) 记.缓存[类]++;
}
