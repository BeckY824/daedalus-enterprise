import BackToList from "@/components/BackToList";
import NavGone from "@/components/NavGone";
import { 不在负责范围话 } from "@/lib/enterprise/coach-scope";

/**
 * 教练范围收窄（E-1220）：点进范围外的项目 / 客户时的提示页。不带客户名、项目名、负责人，只说「不在你负责的范围」
 */
export default function OutOfCoachScope() {
  return (
    <NavGone><div className="rec-page ui-v2" data-testid="coach-out-of-scope">
      <div className="back-to-list-row"><BackToList /></div>
      <div className="rec-head">
        <div className="rec-head-id">
          <div className="rec-head-line">
            <h1 className="rec-head-name rcd-name">{不在负责范围话}</h1>
          </div>
        </div>
      </div>
    </div></NavGone>
  );
}
