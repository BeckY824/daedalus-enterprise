/** 成员「能用教练」（T-1816）：明确关了才不能用；没动过的、组织里没有的都照旧能用 */
import { 读组织 } from "@/lib/enterprise/org";

export const 能用教练 = async (用户id: string): Promise<boolean> => !(await 读组织()).成员.get(用户id)?.教练关了;
