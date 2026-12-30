/** 装配层：外壳上财务的壳（解耦，T-1707）。岗位账号的壳是财务包的，没装时什么都不出 */
import { 装着 } from "./installed";
import 岗位壳 from "@/packs/finance/ui/shipping/PostShell";

export function PostShell(props: Parameters<typeof 岗位壳>[0]) {
  return 装着("财务") ? <岗位壳 {...props} /> : null;
}
