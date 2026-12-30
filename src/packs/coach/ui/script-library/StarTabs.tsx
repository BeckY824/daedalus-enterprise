import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";

type 页签 = "library" | "pending" | "playbook";

/** 话术库顶上的页签：话术 / 待确认录音（录音加精）/ 打法。进不去的那个不出。服务端组件，纯链接 */
export default function StarTabs({ 当前, 库 = true, 待确认 = true, 打法 = false }: { 当前: 页签; 库?: boolean; 待确认?: boolean; 打法?: boolean }) {
  const 项 = (键: 页签, href: string, 名: string) => <Link className="seg-pill-i" href={href} aria-current={当前 === 键 ? "page" : undefined} data-testid={`slib-tab-${键}`}>{名}<LinkPending /></Link>;
  return (
    <nav className="seg-pill slib-tabs" aria-label="话术库页签" data-testid="slib-tabs">
      {库 && 项("library", "/script-library", "话术")}
      {待确认 && 项("pending", "/script-library?tab=pending", "待确认")}
      {打法 && 项("playbook", "/script-library?tab=playbook", "打法")}
    </nav>
  );
}
