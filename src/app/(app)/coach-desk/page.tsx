import "@/packs/coach/ui/coach-desk/coach-desk.css";
import NoAccessPage from "@/components/NoAccessPage";
import { requireUser } from "@/lib/auth";
import { 读教练台 } from "@/packs/coach/lib/coach-desk-db";
import { 教练台开着 } from "@/packs/coach/lib/coach-desk-config";
import CoachDeskView from "@/packs/coach/ui/coach-desk/CoachDeskView";
import { 名字打码页 } from "@/lib/enterprise/name-mask";

export const dynamic = "force-dynamic";

/** 销售管理工作台（6.3）：功能开关关着 / 不是企业版 = 说「还没打开」；开着但没资格看 = 说没权限（T-1107，不再回「没有找到这条记录」） */
async function CoachDeskPage() {
  const me = await requireUser();
  if (!(await 教练台开着())) return <NoAccessPage 类型="未打开" />;
  const 数据 = await 读教练台(me);
  if (!数据) return <NoAccessPage 类型="无权限" />;
  return <CoachDeskView 数据={数据} />;
}

/** 名字里的手机号按看的人打码（T-1099） */
export default 名字打码页(CoachDeskPage);
