/** 一次「消息现况」里底座和包各要一份组织：按那次的 条们 记着，只读一遍 */
import { 读组织 } from "@/lib/biz-core/org";

const 记 = new WeakMap<object, ReturnType<typeof 读组织>>();
export function 本次读组织(本次: object): ReturnType<typeof 读组织> {
  let p = 记.get(本次);
  if (!p) 记.set(本次, (p = 读组织()));
  return p;
}
