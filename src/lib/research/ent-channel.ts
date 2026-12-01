/**
 * 企业通道（2026-11-12）：企业版私有部署上的背调。模型调用和联网搜索都走「设置 → AI 接入」配的那个中转站，不另要密钥。
 *
 *   搜索   中转站自带搜索，GPT 那一支（/responses + web_search，providers.ts gpt搜索）；默认模型 = 设置 → AI 接入里配的模型（不支持联网搜索就跳过搜索、只读页），
 *          RESEARCH_SEARCH_MODEL 可换。**不用 Claude 那一支**，也不拿它当备用：卡住（超时）原样重搜一次 GPT，还不行就是不行
 *   分析   每一步挑工具、写摘要、最后打分写报告：通道不带 模型调用，编排用本机 llm.ts（同一个中转站），
 *          模型名照背调原来的选法（price.ts 背调模型们：RESEARCH_REPORT_MODEL / RESEARCH_SUMMARY_MODEL，默认 gpt-5.5）
 *   读页、核验  在这台服务器本机跑（read-page.ts 带防 SSRF、verify/check.ts）；连不上外网时读页失败照常进「没读成」、
 *          核验回 null → 真实性那几项写「没核成」，报告照出、不报错
 *   计次   不扣我们服务器的背调次数（这里没有我们的服务器）：每人每天的次数、同一客户的进行中锁在 ent-limits.ts，stream.ts 开跑前查
 *
 * 搜不了不静默：这次背调里一次都还没搜成、搜索就报错（中转站没有这个模型 / 不认联网搜索 / Key 不对 / 连不上），
 * 抛 背调停（带一句中文），编排那边整次停下、不拿没搜索的材料硬出一份报告（run.ts 搜 的 catch）
 */
import type { LlmConfig } from "../llm-config";
import type { 背调通道 } from "./channel";
import { gpt搜索, 卡了重搜一次, 默认搜索模型, 搜索出错, type 搜索服务 } from "./providers";
import { 背调模型们, 搜索上限, 搜索结果量 } from "./price";
import { 读网页 } from "./read-page";
import { 核验 } from "./verify/check";
import type { 核验请求, 核验回应 } from "./verify/types";
import type { 读页结果 } from "./types";

type Env = Record<string, string | undefined>;

/** 编排看到带这个记号的错就整次停下（run.ts），不当成「这一次搜索失败、换个说法再搜」 */
export class 背调停 extends Error {
  readonly 背调停 = true;
  constructor(message: string) {
    super(message);
    this.name = "背调停";
  }
}

export const 企业搜索话 = {
  没模型: (模型: string) => `中转站没有可联网搜索的模型（${模型}），请在设置 → AI 接入确认中转站支持这个模型的联网搜索；这次没出报告`,
  鉴权: "中转站拒绝了联网搜索（API Key 不对或没有权限），请在设置 → AI 接入检查；这次没出报告",
  连不上: "联网搜索调不通（中转站超时或连不上），请稍后再试，或在设置 → AI 接入确认；这次没出报告",
} as const;

/** 第一次搜就失败：按状态码说成一句人话 */
export function 搜索失败话(e: unknown, 模型: string): string {
  const status = e instanceof 搜索出错 ? e.status : (e as { status?: number })?.status;
  if (status === 401 || status === 403) return 企业搜索话.鉴权;
  if (status && status >= 400 && status < 500) return 企业搜索话.没模型(模型);
  if (e instanceof 搜索出错 && e.message.includes("没有联网搜索")) return 企业搜索话.没模型(模型);
  // 502（回的不是 JSON、搜索工具自己报错）多半也是这家中转站这个模型不支持联网搜索
  if (status === 502) return 企业搜索话.没模型(模型);
  return 企业搜索话.连不上;
}

export type 企业通道依赖 = {
  搜索服务?: 搜索服务;
  读页?: (url: string, opts: { signal?: AbortSignal }) => Promise<读页结果>;
  核验?: (请求: Omit<核验请求, "runId">, 依赖: { signal?: AbortSignal }) => Promise<核验回应>;
};

export function 企业通道(cfg: LlmConfig, env: Env = process.env, 依赖: 企业通道依赖 = {}): 背调通道 {
  const 模型们 = 背调模型们(env);
  // 默认跟随「设置 → AI 接入」里配的那一个模型（cfg.model）；环境变量 RESEARCH_SEARCH_MODEL 仍可覆盖（管理员明说的，不支持联网就整次停下说清）
  const 指定搜索模型 = env.RESEARCH_SEARCH_MODEL?.trim();
  const 搜索模型 = 指定搜索模型 || cfg.model?.trim() || 默认搜索模型.gpt;
  const 搜 = 依赖.搜索服务 ?? gpt搜索({ baseUrl: cfg.baseUrl.replace(/\/+$/, ""), apiKey: cfg.apiKey, models: [] }, 搜索模型, 搜索结果量(env), { 要搜过: true });
  const 读 = 依赖.读页 ?? ((url: string, opts: { signal?: AbortSignal }) => 读网页(url, opts));
  const 核 = 依赖.核验 ?? ((请求: Omit<核验请求, "runId">, opts: { signal?: AbortSignal }) => 核验(请求, opts));
  /** 这次背调里搜成过没有：搜成过以后再失败，就只是这一次没搜到（编排照常换个说法），不整次停 */
  let 搜成过 = false;
  /** 跟随设置里的模型、而它不支持联网搜索：这次背调跳过搜索步骤、只用读页（官网 / 线索页），不整次停 */
  let 搜不了 = false;
  return {
    名: "企业",
    扣次: 1,
    模型: 模型们.报告,
    摘要模型: 模型们.摘要,
    模型调用: undefined,
    async 价目() {
      // 每人每天还剩几次由 actions.ts 背调价目 按 ent-limits.ts 算，这里只说一次扣 1 次
      return { 扣次: 1, 还剩: null };
    },
    async 开始() {
      return { ok: true, 扣了: 1, 还剩: 0, 模型: 模型们.报告, 摘要模型: 模型们.摘要, 搜索上限: 搜索上限(env) };
    },
    async 搜索(_runId, query, signal) {
      if (搜不了) return [];
      try {
        const r = await 卡了重搜一次(搜, undefined, query, { signal });
        搜成过 = true;
        return r.results;
      } catch (e) {
        if (signal?.aborted || 搜成过) throw e;
        console.warn("[research/ent] 联网搜索失败：", e instanceof Error ? e.message : String(e));
        const 话 = 搜索失败话(e, 搜索模型);
        if (!指定搜索模型 && 话 === 企业搜索话.没模型(搜索模型)) {
          搜不了 = true;
          return [];
        }
        throw new 背调停(话);
      }
    },
    async 读页(_runId, url, signal) {
      return 读(url, { signal });
    },
    async 核验(请求, signal) {
      try {
        const { runId: _丢, ...其余 } = 请求;
        void _丢;
        return await 核(其余, { signal });
      } catch (e) {
        if (signal?.aborted) throw e;
        console.warn("[research/ent] 程序直查没核成：", e instanceof Error ? e.message : e);
        return null;
      }
    },
    async 收尾() {
      return { ok: true, 退了: 0, 还剩: 0 };
    },
  };
}
