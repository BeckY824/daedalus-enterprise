import { AI页签名 } from "@/lib/ai-tab-name";

/** 导入时选了要用 AI 的那条路、但没接模型：告诉去哪填、眼下还能走哪条 */
export function NoModelNote() {
  return (
    <>
      到「设置 → {AI页签名}」填上接口地址和 API Key 就能用。
      在那之前，<b>从「文件」那条路导 Excel 或 CSV 一样能用</b>，而且不花钱、不走网络。
    </>
  );
}
