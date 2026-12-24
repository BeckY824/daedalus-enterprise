import { notFound } from "next/navigation";
import { requireUser, 岗位登录人 } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能看发货待办 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";

export const dynamic = "force-dynamic";

/** 发货待办（T-1056）：生产、发运名单里的人和系统管理员。先放空页，内容由发货那单做 */
export default async function ShippingPage() {
  if (!财务板块开着()) notFound();
  const 岗 = await 岗位登录人();
  const me = 岗 ?? (await requireUser());
  // 从名单里拿掉的岗位账号：立即看不到内容，也没有别的页可去
  if (!能看发货待办(me, await 权限组织())) {
    if (!岗) notFound();
    return <p data-testid="shipping-removed">你已经不在生产或发运名单里，请找系统管理员。</p>;
  }
  return (
    <div className="wmod-page">
      <h1>发货待办</h1>
      <p className="muted" data-testid="shipping-empty">还没有要办的</p>
    </div>
  );
}
