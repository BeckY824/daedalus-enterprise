import Link from "next/link";

/** 话术库顶上的两个页签：话术 / 待确认录音（录音加精）。服务端组件，纯链接 */
export default function StarTabs({ 当前 }: { 当前: "library" | "pending" }) {
  return (
    <nav className="seg-pill slib-tabs" aria-label="话术库页签" data-testid="slib-tabs">
      <Link className="seg-pill-i" href="/script-library" aria-current={当前 === "library" ? "page" : undefined} data-testid="slib-tab-library">话术</Link>
      <Link className="seg-pill-i" href="/script-library?tab=pending" aria-current={当前 === "pending" ? "page" : undefined} data-testid="slib-tab-pending">待确认</Link>
    </nav>
  );
}
