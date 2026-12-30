import "../../customers/[id]/detail-1210.css";
import "./contract-card.css"; import "@/packs/finance/ui/projects/id/finance/contract-ocr.css"; import "@/packs/finance/ui/projects/id/finance/ShipSteps.css";
import "./timeline.css";
import "./proof-card.css";
import "./fee-card.css";
import "@/packs/finance/ui/projects/id/finance/finance.css";
import "@/packs/finance/ui/projects/id/finance/shipment.css";
import "@/packs/finance/ui/projects/id/finance/PlatformCard.css";
import "@/packs/finance/ui/projects/id/finance/RefundCard.css";
import "@/packs/finance/ui/projects/id/finance/StageCard.css";
import { notFound, redirect } from "next/navigation";
import { Result } from "antd";
import { 项目页口 } from "@/packs/project-page";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import ProjectDetail from "./ProjectDetail";
import SameNumberBanner from "./SameNumberBanner";
import PoolLineReadonly from "../../customers/[id]/PoolLineReadonly";
import MergeHost from "../../customers/[id]/MergeHost";
import MergedIntoLine from "./MergedIntoLine";
import { 读项目详情, 项目页去向 } from "./load";
import { 客户页项目地址, 带通知参数 } from "@/lib/project/customer-detail-href";
import { 放弃参数 } from "@/lib/enterprise/lead-giveup-core";
import { GiveUpGone } from "./GiveUpBanner";
import { AI卡钮of } from "./ai-card-slot";
import { 冷三选一卡口 } from "../cold-choice-slot";
import { 划转口 } from "../legacy-transfer-slot";
import ShareConfirmBar from "../ShareConfirmBar";
import { 项目待确认页, 成立后的客户 } from "@/lib/enterprise/share-confirm";
import { 代判去列表 } from "@/lib/project/lead-verify-proxy-list";
import { 代判列表链接 } from "@/lib/project/lead-verify-creator";
import OutOfCoachScope from "./OutOfCoachScope";
import { 项目在教练范围外 } from "@/lib/enterprise/coach-scope-notice";
import { 名字打码页 } from "@/lib/enterprise/name-mask";

export const dynamic = "force-dynamic";

/** 项目详情（团队版项目模式 1a）：改节点、勾尾款 / 验收、节点变更和挂在项目上的沟通。开关关着时不存在 */
async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireUser();
  if ((await getBusiness()).projectMode !== true) notFound();
  const [{ id }, sp = {}] = await Promise.all([params, searchParams]);
  // 从通知点「放弃（豁免）」来的（?giveup=1，11-21）：跳客户页时带过去；这条已经进不去了，说一句为什么，不落 404
  const 放弃来 = 有规矩("项目") && sp[放弃参数] === "1";
  // 跳客户页时只跟着带过去认得的几样（带通知参数）：giveup=1、录音通知编号、财务的 bj / askId / card；别的参数照丢
  const 带上 = (到: string) => 带通知参数(到, sp);
  // 先轻判断跳不跳（审查 #3）：跳去客户页的不读整份详情
  const 去 = await 项目页去向(me, id);
  // T-0899：打不开项目的代判人（含旧通知点进来的）去「待复核的线索」判；已判完、又没有别处可去的（无），收过代判通知也去那里，不落 404；转向的判完照旧转向
  if ((去.种 === "无" || 去.种 === "转向") && (await 代判去列表(me.id, id, 去.种))) redirect(代判列表链接);
  if (去.种 === "无") {
    // 共享确认（1213A-H10）：待确认 / 被拒绝 / 作废的项目藏在软删态，普通读不到；建的人、确认人、系统管理员在这里看到精简页（顶部一条 + 同意 / 拒绝）
    const 待 = await 项目待确认页({ id: me.id, name: me.name }, id);
    if (待) return <div className="share-confirm-page" data-testid="share-confirm-page"><ShareConfirmBar 行={待.行} 能处理={待.能处理} /></div>;
    // 已同意、项目成立了，但我（客户负责人 / 被抄送的上级）按项目权限进不了项目页：老链接（通知、提醒）带去客户详情的项目区，不落 404
    const 客户 = await 成立后的客户({ id: me.id, name: me.name }, id);
    if (客户) redirect(客户页项目地址(客户, id));
    // 以前误发过「提成待判定」提醒、现在打不开这个项目的人点进来：说一句由谁判（T-1486）
    const 判的人 = await 项目页口.待判定改由谁办(me.id, id);
    if (判的人) return <Result status="info" title={`这件由${判的人.map((n) => `「${n}」`).join("、")}判定，你不用处理`} />;
    // 收窄中的教练点进范围外的（记录在、不收窄时本来看得到）：提示「不在你负责的范围」，不带名字；真不存在 / 本来就看不到的仍 404
    return 放弃来 ? <GiveUpGone /> : (await 项目在教练范围外(me, id)) ? <OutOfCoachScope /> : notFound();
  }
  if (去.种 === "转向") redirect(去.到);
  if (去.种 === "客户页") redirect(带上(去.到));
  const r = await 读项目详情(me, id);
  // 进不了的照原样：找不到 / 回避 404，市场成员已分出去的那条转回项目页高亮那一行（P-界面-11）
  if (r.种 === "无") return 放弃来 ? <GiveUpGone /> : (await 项目在教练范围外(me, id)) ? <OutOfCoachScope /> : notFound();
  if (r.种 === "转向") redirect(r.到);
  if (r.种 === "只给名") return <PoolLineReadonly 名={r.项目名} 客户名={r.客户名} 沟通={r.沟通} />;
  // 客户详情合并（11-12 第 2 批）：企业版里看得到客户、进得了客户详情的，项目详情就在客户详情的项目区里，跳过去停在这个项目的页签上。
  // 客户看不到的（只读卡、只露名字、公海里没领的同事客户）留在这页，照原样；客户是别线公海客户的也留（T-0759，客户页那边只读、看不到项目）
  if (有规矩("项目") && r.露 && !r.别线客户 && r.客户入口 === "详情") redirect(带上(客户页项目地址(r.customerId, id)));
  const { p } = r.props;
  // 「并进另一个项目」（合并客户第二批 2a）：这页（客户看不到、留在项目详情的）也能并；框同客户页那只（MergeHost 里只开这一种，客户名用不上）
  const 合并口 = 有规矩("项目") && (p.并进 || p.跨并) ? <MergeHost customerId={r.customerId} 客户名="" /> : null;
  // 顶上「已并入 → 留下的项目」（第二批 2a）：企业版都摆一只（没并入时画空，撤回后结果写在原处）；留下的项目点过去由那边的 page 再决定跳不跳客户页
  const 已并入口 = 有规矩("项目") ? <MergedIntoLine 单={p.已并入 ?? null} 待确认={p.跨并待确认 ?? null} 项目名={p.name} 去={p.已并入 ? `/projects/${encodeURIComponent(p.已并入.到id)}` : null} /> : null;
  const 冷卡 = await 冷三选一卡口(me, p.id, p.原因选项, undefined, p.phase);
  const 划转卡 = await 划转口(me, p.id);
  return <>{有规矩("项目") && r.露 && !r.别线客户 ? <SameNumberBanner projectId={p.id} /> : null}<ProjectDetail key={p.id} {...r.props} 合并口={合并口} 已并入口={冷卡 || 划转卡 ? <>{已并入口}{划转卡}{冷卡}</> : 已并入口} AI卡钮={await AI卡钮of(r.props.AI卡入口, p)} /></>;
}

/** 名字里的手机号按看的人打码（T-1099） */
export default 名字打码页(ProjectPage);
