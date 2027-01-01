import PackPausedBar from "@/components/PackPausedBar";
import PostPassword from "@/packs/finance/ui/shipping/PostPassword";

/** 岗位账号（T-1056）的壳：只有名字、改密码和退出，没有左栏、搜索、AI、铃铛 */
export default function PostShell({ 名, children }: { 名: string; children: React.ReactNode }) {
  return (
    <main data-testid="post-shell" className="app-content post-shell">
      <p className="muted">
        {名} · <a href="/api/auth/logout">退出登录</a>
      </p>
      <PostPassword />
      <PackPausedBar />
      {children}
    </main>
  );
}
