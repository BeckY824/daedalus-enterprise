"use client";

import { useMemo, useState, type ReactNode } from "react";
import { 计数题 } from "@/components/project/ProjectFold";
import { useRouter } from "next/navigation";
import { Button, Card, Select } from "antd";
import AttachmentsPanel from "@/components/AttachmentsPanel";
import FollowAttachments from "@/components/FollowAttachments";
import { 附件上限字节, 读大小, type 附件 } from "@/lib/attachment-rules";
import { 未选占位, 不填项, 去不填, 去多选不填, type 项目画像键 } from "@/lib/biz-core/dict-kinds";
import { 金额 } from "@/lib/currency";
import { dayjs, fmtMonthDayTime } from "@/lib/utils";
import type { 回款 } from "@/packs/project-cards";
import { 撤回补画像Action } from "@/actions/project-actions"; import { 改项目画像Action } from "@/actions/project-profile-actions";
import ProfileUndoList from "@/components/ProfileUndoList";
import type { 项去向 } from "@/lib/project/profile-receipts";
import type { 撤销指引 } from "@/lib/project-core/profile-undo-hint";
import ProjectInlineField from "@/components/project/ProjectInlineField";
import AiLevelPick from "./AiLevelPick";
import type { 放权选项 } from "@/lib/project/ai-level-pick";
import { 回款凭证按钮, type 凭证卡数据 } from "@/lib/biz-core/proof-card";
import { 可选类型 } from "@/lib/project/attach-kind-rules";
import { ProjectAttachUpload } from "./ProjectAttachUpload";
import { AttachKindChange } from "./AttachKindChange";
import { 动作出错话 } from "@/lib/stale-deploy";

/** 项目画像（企业版 P11）：各项字典（10-31 起十二项，见 项目画像项）（所在地、级别在编辑项目框里改）。选项 = 启用着的 + 这个项目已经存着、后来停用的（不然下拉里显示不出来） */
export type 项目画像 = {
  /** T-0662 放权档：企业版且麦麦开着才有 */
  放权?: 放权选项;
  项们: { 键: 项目画像键; 名: string; 多选: boolean; 选项: string[] }[];
  值: Partial<Record<Exclude<项目画像键, "productNeeds">, string | null>> & { productNeeds: string[] };
  /** AI 补画像记录（D2，新到旧，最多 50 条）：没补过 = 没有这一格。本人 = 确认写入的是我（才有退回 / 撤销） */
  补记录们?: { 号: string; at: string; 谁名: string; 本人: boolean; 可撤: boolean; 画像项: { 键: string; 名: string; 旧文: string; 新文: string }[]; 项态: Record<string, 项去向>; 指引: 撤销指引; 客户: string }[];
};

type 单选画像键 = Exclude<项目画像键, "productNeeds">;
/** 行内样式只减不增（tests/inline-style-cap.test.ts）：新加的写在组件外 */
const 满宽样: React.CSSProperties = { width: "100%" };
/** 画像填了几项（卡头「已填 N / 12」，D5 · M11-a）：多选的有一个就算，单选的有值算 */
export function 画像已填(画像: 项目画像, 值: 项目画像["值"] = 画像.值): number {
  return 画像.项们.filter((项) => (项.多选 ? (值.productNeeds ?? []).length > 0 : !!值[项.键 as 单选画像键])).length;
}

/** 没选的项写灰字「—」（10-31 是「暂未确认」，11-04 用户统一改「—」；和输入框占位同色），只是显示：库里还是空，统计、筛选照旧按空算 */
const 空 = <span className="unconfirmed" style={{ color: "var(--empty-fg)" }}>{未选占位}</span>;

/**
 * 「项目画像」卡：能改的人改一项存一项（下拉选了就存），不能改的只看。
 * 存失败（选项刚被停用、没权限了）提示原因并回到存之前的样子
 */
export function ProjectProfileCard({ projectId, 画像, 能改 }: { projectId: string; 画像: 项目画像; 能改: boolean }) {
  const router = useRouter();
  const [值, set值] = useState(画像.值);
  // 存的结果写在卡底下（原型 g.notice：不弹顶部提示）：没存上的原因（alert）、或这次存完自动推进到哪（status）
  const [话, set话] = useState<{ 错: boolean; 字: string } | null>(null);
  // AI 补画像记录默认只露最近 1 条，其余点「展开更多」
  const [展开记录, set展开记录] = useState(false);
  // 服务端刷新后（别人改了、自己存完 router.refresh）跟着新值走；渲染时比上一次的，不用 effect
  const [上次, set上次] = useState(画像);
  if (画像 !== 上次) {
    set上次(画像);
    set值(画像.值);
  }

  /*
    设计语言 D5 · M11（用户 11-21 按推荐定）：画像和项目资料一样「看 → 点了改」——平时一行字（没填「—」），
    点一行（或行尾铅笔）就地展开下拉（defaultOpen，点的次数和原来常开下拉一样），单选选了就存、多选点别处存、Esc 还原；
    卡头写「已填 N / 12」
  */
  const 存一项 = async (patch: Parameters<typeof 改项目画像Action>[1]): Promise<string | null> => {
    set话(null);
    try {
      const r = await 改项目画像Action(projectId, patch);
      if (!r.ok) return r.error;
      if ("自动推到" in r && r.自动推到?.length) set话({ 错: false, 字: `必填齐了，自动推进到 ${r.自动推到.join(" → ")}` });
      router.refresh();
      return null;
    } catch (出错) {
      return 动作出错话(出错, "没存上，请稍后再试");
    }
  };
  const 字 = (v: string): ReactNode => <span className="proj-one" title={v}>{v}</span>;
  return (
    <Card title={<span className="card-t-count">项目画像<span className="card-count" data-testid="profile-count">已填 {画像已填(画像, 值)} / {画像.项们.length}</span></span>}>
      <div className="proj-profile is-look">
        {画像.项们.map((项) => (
          <div key={项.键} className="proj-profile-row">
            <span className="proj-profile-key">{项.名}</span>
            {项.多选 ? (
              <ProjectInlineField<string[]>
                名={项.名}
                值={值.productNeeds ?? []}
                能改={能改}
                显示={(v) => (v.length ? 字(v.join("、")) : 空)}
                存={async (v) => {
                  const 话 = await 存一项({ productNeeds: v });
                  if (!话) set值((s) => ({ ...s, productNeeds: v }));
                  return 话;
                }}
                编辑器={({ 草稿, set草稿, 忙: 存着 }) => (
                  <Select
                    mode="multiple"
                    aria-label={项.名}
                    autoFocus
                    defaultOpen
                    style={满宽样}
                    placeholder={未选占位}
                    allowClear
                    disabled={存着}
                    value={草稿}
                    // 第一项「—」：勾了就全清空，回到没填（11-04）
                    options={[不填项, ...项.选项.map((x) => ({ value: x, label: x }))]}
                    onChange={(选: string[]) => set草稿(去多选不填(选))}
                  />
                )}
              />
            ) : (
              <ProjectInlineField<string | null>
                名={项.名}
                值={值[项.键 as 单选画像键] ?? null}
                能改={能改}
                显示={(v) => (v ? 字(v) : 空)}
                存={async (v) => {
                  const k = 项.键 as 单选画像键;
                  const 话 = await 存一项({ [k]: v });
                  if (!话) set值((s) => ({ ...s, [k]: v }));
                  return 话;
                }}
                编辑器={({ 草稿, 提交, 忙: 存着 }) => (
                  <Select
                    aria-label={项.名}
                    autoFocus
                    defaultOpen
                    style={满宽样}
                    placeholder={未选占位}
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    disabled={存着}
                    value={草稿 ?? undefined}
                    // 第一项「—」：选了就清空，回到没填
                    options={[不填项, ...项.选项.map((x) => ({ value: x, label: x }))]}
                    onChange={(选?: string) => 提交(去不填(选))}
                  />
                )}
              />
            )}
          </div>
        ))}
      </div>
      {画像.放权 && <AiLevelPick projectId={projectId} 放权={画像.放权} />}
      {!!画像.补记录们?.length && (
        <div className="proj-profile-ai" data-testid="profile-last-ai">
          {(展开记录 ? 画像.补记录们 : 画像.补记录们.slice(0, 1)).map((r) => (
            <div key={r.号} className="proj-profile-ai-rec" data-testid="profile-ai-rec">
              <span className="muted">
                AI 补画像 · {fmtMonthDayTime(r.at)}{r.本人 ? "" : ` · ${r.谁名}确认`} · {r.画像项.map((x) => x.名).join("、")}
              </span>
              <ProfileUndoList key={`${r.号}:${JSON.stringify(r.项态)}`} 号={r.号} projectId={projectId} 画像项={r.画像项} 项态={r.项态} 能撤={r.本人 && r.可撤 && 能改} 撤回={撤回补画像Action} 指引={r.指引} 客户={r.客户} />
            </div>
          ))}
          {画像.补记录们.length > 1 && (
            <button type="button" className="cli-link proj-profile-ai-more" data-testid="profile-ai-more" aria-expanded={展开记录} onClick={() => set展开记录((v) => !v)}>
              {展开记录 ? "收起" : `展开更多（${画像.补记录们.length - 1}）`}
            </button>
          )}
        </div>
      )}
      {话 && (话.错 ? <div role="alert" className="cd-task-err">{话.字}</div> : <div role="status" className="cd-transfer-sent">{话.字}</div>)}
    </Card>
  );
}

/** 挂在一条沟通上的附件（F-项目-18）：来源 = 「谁 · 什么时候 · 头几个字」（lib/project-core/detail-search.ts 沟通来源） */
export type 沟通附件组 = { followUpId: string; 来源: string; 附件: 附件[] };
type 项目附件格 = "合同" | "方案" | "验收报告" | "其它";
/**
 * 格的顺序和提示（F-042，P-界面-59）：项目方案、合同附件两格各写一句放什么，方案在上（合同格那句「放上面」指它）；
 * 11-23 用户：这两格不再单独框成卡里套卡，和下面验收报告、其它附件同一种写法（细线隔开），只多一行提示；
 * 判必填照旧各认各的格（M-必填-06 认「方案」、M-必填-09 认「合同」），这里只管摆法
 */
const 附件格们: [项目附件格, string, string?][] = [
  ["方案", "项目方案", "节点要求的方案放这里"],
  ["合同", "合同附件", "放合同、补充协议；方案放上一格"],
  ["验收报告", "验收报告"],
  ["其它", "其它附件"],
];

/**
 * 「项目附件」一块（企业版 P11；F-项目-18 起合成一块）：项目方案 / 合同附件 / 验收报告（M-必填-11）/ 其它附件各一格（分类 = Attachment.tag），
 * 方案、合同两格带一句提示（F-042；11-23 起不单独框，和别的格同一种写法）；每格挂 data-att-cell，黄框里点附件类必填滚到这一格亮一下（ProjectFillRequired.tsx 定位到附件格），
 * 看得到项目就能看、能改项目才能传和删（接口 api/attachments/access.ts 认项目）；
 * 最后一格「沟通附件」把各条沟通上的截图、录音收过来，每组写明来自哪条沟通（去看 = 跳到那条），这里只看、下载，传和删回那条沟通上
 */
export function ProjectAttachmentsCard({ projectId, 起始个数, 只读, 沟通们, 去看, 凭证, 回款们 }: {
  /** 凭证开着才有（财务管理 + 凭证开关）；回款们 = 这个项目的回款，选「回款凭证」时挑是哪一笔（T-0498） */ 凭证?: 凭证卡数据 | null; 回款们?: 回款[];
  projectId: string; 起始个数: Omit<Record<项目附件格, number>, "验收报告"> & { 验收报告?: number; 外贸?: boolean }; 只读: boolean; 沟通们: 沟通附件组[]; 去看?: (followUpId: string) => void;
}) {
  // 传完、删完刷新项目：节点必填（合同、方案、验收报告）和页上别处跟着变；这一格的列表自己已经更新了（AttachmentsPanel）
  const router = useRouter();
  const [个数, set个数] = useState<Record<项目附件格, number>>({ 合同: 起始个数.合同, 方案: 起始个数.方案, 验收报告: 起始个数.验收报告 ?? 0, 其它: 起始个数.其它 });
  // AttachmentsPanel 拿 on个数 当 effect 依赖：每格一个稳定的回调
  const 记个数 = useMemo(
    () => Object.fromEntries(附件格们.map(([k]) => [k, (n: number) => set个数((x) => (x[k] === n ? x : { ...x, [k]: n }))])) as Record<项目附件格, (n: number) => void>,
    [],
  );
  // 「上传附件」选类型（T-0498）：一块一个，传完各格重读（版本号换了就重挂）；回款凭证 / 发票两类按那边服务端算好的旗
  const [版本, set版本] = useState(0);
  const 可传回款们 = (回款们 ?? []).filter((x) => 凭证 && 回款凭证按钮(凭证.回款.各笔[x.id], 凭证.回款).传凭证).map((x) => ({ id: x.id, 字: `${dayjs(x.paidAt).format("YYYY-MM-DD")} · ${金额(x.amount, x.currency)}` }));
  // 只读的人（财务名单里的）只多「回款凭证」「发票」两类，没有合同 / 方案 / 验收 / 其它，也没有「改类型」；服务端权限不变
  const 类型们 = 可选类型({ 凭证开: !!凭证, 能传回款凭证: !!凭证?.回款.能传, 能录发票: !!凭证?.发票卡.能写 }, 只读);
  // 传完 / 改完类型：只让各格重读列表（信号变了才读），不整格重挂，正在传的进度不丢
  const 换格 = () => { set版本((v) => v + 1); router.refresh(); };
  const [推话, set推话] = useState<string | null>(null);
  const 改完 = (推到?: string[]) => { set推话(推到?.length ? `必填齐了，自动推进到 ${推到.join(" → ")}` : null); 换格(); };
  const 沟通个数 = 沟通们.reduce((n, g) => n + g.附件.length, 0);
  const 合计 = 个数.合同 + 个数.方案 + 个数.验收报告 + 个数.其它 + 沟通个数;
  // 设计语言 D5 · M11-b：「上传」挪到各格小标题右边、「单个最多 20 MB」整卡写一次、每格能拖进来
  return (
    <Card title={计数题("项目附件", 合计)} className="proj-att-card" data-testid="project-attachments">
      {类型们.length > 0 && <ProjectAttachUpload 说明={`选一个或多个文件，再给每个文件选类型；单个最多 ${读大小(附件上限字节)}；能拖进各格，也可以直接粘贴截图`} projectId={projectId} 类型们={类型们} 回款们={可传回款们} 完成={换格} />}
      {推话 && <div role="status" className="akind-said" data-testid="attach-kind-change-said">{推话}</div>}
      {附件格们.map(([k, 名, 提示]) => (
        <section key={k} className="proj-att-sec" aria-label={名} data-paste-scope="" data-att-cell={k}>
          <AttachmentsPanel 归属={{ projectId }} 分类={k} 只读={只读} on个数={记个数[k]} 紧凑 on变了={() => router.refresh()} 小标题={`${名}（${个数[k]}）`} 提示={k === "合同" && 起始个数.外贸 ? "放 PI、合同、补充协议" : 提示} 刷新信号={版本} 行尾={只读 ? undefined : (a) => <AttachKindChange id={a.id} 当前={k} projectId={projectId} 完成={改完} />} />
        </section>
      ))}
      <section className="proj-att-sec" aria-label="沟通附件">
        <div className="proj-att-h">沟通附件（{沟通个数}）</div>
        {沟通们.length === 0 ? (
          <div className="muted">沟通上还没有截图、录音</div>
        ) : (
          沟通们.map((g) => (
            <div key={`${g.followUpId}-${g.附件.map((a) => a.id).join(",")}`} className="proj-att-from" data-testid="follow-att-group">
              <div className="proj-att-src">
                来自沟通：
                {去看
                  ? <Button type="link" size="small" className="proj-att-link" title={g.来源} onClick={() => 去看(g.followUpId)}>{g.来源}</Button>
                  : <span title={g.来源}>{g.来源}</span>}
              </div>
              <FollowAttachments followUpId={g.followUpId} 附件={g.附件} 能传={false} />
            </div>
          ))
        )}
      </section>
    </Card>
  );
}
