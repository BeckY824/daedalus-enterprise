/** 线索无效交给谁复核、现在实际待哪一步（原在 lib/project/lead-verify.ts，下沉供企业版直接引） */
import { 管理员类别们of, type 组织 } from "@/lib/biz-core/org";
import { 规则开着 } from "@/lib/biz-core/rules";
import { type 待哪步 } from "@/lib/project-core/lead-verify";

/** 组织里有没有在职的「市场管理」 */
export function 有市场管理(org: 组织): boolean {
  for (const id of org.成员.keys()) if (管理员类别们of(org, id).has("市场管理")) return true;
  return false;
}

/** 销售判无效交给谁：规则开着且组织里有市场管理 → 市场复核，不然 → 总管理终判 */
export async function 无效交给(org: 组织): Promise<"市场复核" | "总管理终判"> {
  return (await 规则开着("市场复核")) && 有市场管理(org) ? "市场复核" : "总管理终判";
}

/** 存着「市场复核」但规则后来关了、或市场管理都走了：按总管理终判算，不让它卡死 */
export function 实际待(存的: string | null, 交给: "市场复核" | "总管理终判"): 待哪步 | null {
  if (!存的) return null;
  return 存的 === "市场复核" && 交给 !== "市场复核" ? "总管理终判" : (存的 as 待哪步);
}
