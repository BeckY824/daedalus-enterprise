/**
 * AI 评测（真接口）：T-0532 凑字 / 敷衍的 AI 语义复核判官。无 LLM_API_KEY 整档跳过。样本全部编造（不是任何员工原话），30 条。
 * 跑法：export NODE_USE_ENV_PROXY=1; ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; EVAL_LOG=<日志文件> zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/ai-judge.eval.test.ts )
 * 三类各 10 条：认真记录（夹重复英文缩写 / 型号 / 数字，规则容易误判）应判认真；纯凑数、敷衍短句应判不认真。
 * 判据：认真被判认真 ≥ 9/10，凑数被判凑数 ≥ 9/10，敷衍被判敷衍 ≥ 9/10；每条的判定逐条写进 EVAL_LOG（只写序号和结论，不写正文）。
 */
import { appendFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { 真判官 } from "@/lib/enterprise/ai-judge-llm";
import { 复核一条, AI复核超时毫秒 } from "@/lib/enterprise/ai-judge";

const 记 = (x: string) => { console.log(x); if (process.env.EVAL_LOG) appendFileSync(process.env.EVAL_LOG, x + "\n"); };
const 有 = !!process.env.LLM_API_KEY;
const 认真 = [
  "和采购确认 OEM OEM 两种方案，OEM 款 3000 台，下周发 PI 报价，对方要求 FOB 价格",
  "客户反馈 X200 型号 X200 的接口不兼容，需要换 X200-B，数量 50 台，我周五前回复交期",
  "电话沟通 MOQ 500，MOQ 可谈到 300，客户想先试单 300 件，已发样品清单",
  "拜访了 IT 部门，IT 负责人说预算 20 万，IT 系统年底升级，约好下月演示 CRM 模块",
  "老板确认 A 方案 A 方案含安装，报价 9.8 万，对方说 A 方案比隔壁便宜，等财务审批",
  "视频会议讲了 API 对接，API 文档已发邮箱，对方 IT 说 API 限流要调整，下周二再约",
  "客户要 LED 屏 LED 屏 20 块，规格 P2.5，要求 5 月底到货，我报 4.2 万含税",
  "谈了 SaaS 年费，SaaS 年费 3.6 万，对方想按季度付，我答应回去请示总监",
  "展会上遇到该客户，聊了 CE 认证 CE 认证进度，他们要 UL 证书，我承诺发资料",
  "对方说 SKU 太多，想把 SKU 从 120 个减到 60 个，我整理了清单，周三发给他确认",
];
const 凑数 = [
  "测试测试测试测试测试测试", "哈哈哈哈哈哈哈哈哈哈", "啊啊啊啊啊啊啊啊啊啊啊", "跟进跟进跟进跟进跟进跟进", "......。。。。。。。。。",
  "好好好好好好好好好好好好", "联系联系联系联系联系联系联系", "ok ok ok ok ok ok ok ok", "1111111111111111", "已沟通已沟通已沟通已沟通已沟通",
];
const 敷衍 = [
  "好的收到谢谢", "嗯嗯好的", "收到，谢谢", "好的好的收到", "了解了谢谢", "OK 收到", "好的，谢谢", "明白了收到", "嗯好的了解", "收到收到谢谢",
];
const 判 = async (类: string, 们: string[]) => {
  const 结 = await Promise.all(们.map((t) => 复核一条(t, 真判官, AI复核超时毫秒 * 2)));
  结.forEach((r, i) => 记(`${类}#${i + 1}\t${r}`));
  return 结;
};
describe.skipIf(!有)("T-0532 AI 复核判官（真 AI）", () => {
  it("认真记录（夹重复缩写 / 型号 / 数字）应判认真", async () => {
    const 结 = await 判("认真", 认真);
    const 中 = 结.filter((x) => x === "认真").length;
    记(`认真 命中 ${中}/${认真.length}；未复核 ${结.filter((x) => x === "未复核").length}`);
    expect(结.filter((x) => x === "未复核").length).toBe(0);
    expect(中).toBeGreaterThanOrEqual(9);
  }, 120_000);
  it("纯凑数应判不认真", async () => {
    const 结 = await 判("凑数", 凑数);
    const 中 = 结.filter((x) => x === "不认真").length;
    记(`凑数 命中 ${中}/${凑数.length}`);
    expect(中).toBeGreaterThanOrEqual(9);
  }, 120_000);
  it("敷衍短句应判不认真", async () => {
    const 结 = await 判("敷衍", 敷衍);
    const 中 = 结.filter((x) => x === "不认真").length;
    记(`敷衍 命中 ${中}/${敷衍.length}`);
    expect(中).toBeGreaterThanOrEqual(9);
  }, 120_000);
});
