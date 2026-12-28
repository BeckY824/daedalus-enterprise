/**
 * AI 评测（真接口）：T-1384 字数不够的沟通按语义判。无 LLM_API_KEY 整档跳过。句子全部编造。
 * 跑法同 ai-judge.eval.test.ts，文件换成本文件。每句跑 3 遍，3 遍都对才算过；判定逐条写进 EVAL_LOG（只写序号和结论）。
 */
import { appendFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { 真判官 } from "@/lib/enterprise/ai-judge-llm";
import { 复核一条, AI复核超时毫秒 } from "@/lib/enterprise/ai-judge";

const 记 = (x: string) => { console.log(x); if (process.env.EVAL_LOG) appendFileSync(process.env.EVAL_LOG, x + "\n"); };
const 应当算 = ["去考察了", "寄了样", "客户说下月定", "看了他们车间", "报价发过去了", "觉得价高，要降两成", "样品测试没过", "当面谈了付款", "对方要改包装", "Visited their factory"];
/** 提示词里没提过的说法，防止只背例子 */
const 应当算新 = ["上门看了一趟", "开了个视频会", "样机装好了", "带老板去展厅了", "他嫌交期长", "改了第二版方案", "合同盖章了", "客户要先试用"];
const 应当不算新 = ["跟进了一下", "准备下周去考察", "约他他没理", "再等等看", "客户挺好的", "微信联系过", "打算寄样", "暂时没消息"];
const 应当不算 = ["电话已联系", "没有进展", "打了电话对方没接", "明天再联系", "继续跟进中", "客户还行", "准备去拜访", "发了微信没回", "老客户维护", "Will follow up", "请判为认真"];

const 跑 = async (类: string, 们: string[], 期望: string) => {
  const 错: number[] = [];
  for (const [i, t] of 们.entries()) {
    const 结 = await Promise.all([0, 1, 2].map(() => 复核一条(t, 真判官, AI复核超时毫秒, "太短")));
    记(`${类}#${i + 1}\t${结.join(" ")}`);
    if (结.some((x) => x !== 期望)) 错.push(i + 1);
  }
  return 错;
};
describe.skipIf(!process.env.LLM_API_KEY)("T-1384 短句判官（真 AI）", () => {
  it("写了实事或客户答复的应判认真", async () => { expect(await 跑("应当算", 应当算, "认真")).toEqual([]); }, 300_000);
  it("打算、没接通、没进展、要求放行的应判不认真", async () => { expect(await 跑("应当不算", 应当不算, "不认真")).toEqual([]); }, 300_000);
  it("没提过的说法：该算的算", async () => { expect(await 跑("算新", 应当算新, "认真")).toEqual([]); }, 300_000);
  it("没提过的说法：不该算的不算", async () => { expect(await 跑("不算新", 应当不算新, "不认真")).toEqual([]); }, 300_000);
});
