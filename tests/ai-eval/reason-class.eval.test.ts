/**
 * AI 评测（真接口）：T-1041 手填原因归类。无 LLM_API_KEY 整档跳过。样本全部编造。判据：12 条里归对 ≥ 10 条，且没有名单外的答案。
 */
import { describe, expect, it } from "vitest";
import { 字典定义 } from "@/lib/enterprise/dict-kinds";
import { 默认丢单类别 } from "@/lib/enterprise/reason-class";
import { 归类超时毫秒, 真归类判官 } from "@/lib/enterprise/reason-class-run";

const 无效 = 字典定义.invalid.默认.filter((x) => !字典定义.invalid.默认停用?.includes(x));
const 样: [readonly string[], string, string][] = [
  [无效, "对方说只是随便问问，根本没有要做的项目", "需求不存在"],
  [无效, "电话打过去是空号，微信也搜不到这个人", "联系方式无效"],
  [无效, "和[客户]是同一家，[同事]之前已经在跟了", "重复线索"],
  [无效, "客户主动说项目不做了，让我们别再联系", "客户终止"],
  [无效, "这个人之前登记过一次，是同一个项目又录了一遍", "重复线索"],
  [无效, "留的号码打了五次都是别人接的，查无此人", "联系方式无效"],
  [默认丢单类别, "我们的报价比对方预算高了四成，谈不下来", "价格超预算"],
  [默认丢单类别, "客户最后和另一家供应商签了合同", "选了别家"],
  [默认丢单类别, "场地没批下来，项目推到后年再说", "项目取消或延期"],
  [默认丢单类别, "他们要的是软件平台，我们只做硬件", "需求不匹配"],
  [默认丢单类别, "打了两个月电话都不接，微信也不回", "联系不上"],
  [默认丢单类别, "the client chose another vendor last week", "选了别家"],
];
describe.skipIf(!process.env.LLM_API_KEY)("真接口 · 原因归类", () => {
  it("归对 ≥ 10 / 12，不出名单外的", async () => {
    let 对 = 0;
    for (const [i, [名们, 文, 应]] of 样.entries()) {
      const 答 = await 真归类判官(文, 名们, 归类超时毫秒);
      console.log(`${i + 1}. 应 ${应}，答 ${答}`);
      expect(答 === null || 名们.includes(答)).toBe(true);
      if (答 === 应) 对++;
    }
    expect(对).toBeGreaterThanOrEqual(10);
  }, 200_000);
});
