"use client";

import { 没同线可选话, 批分两次交话, type 线名 } from "@/lib/enterprise/owner-same-line-core";
import { 空值符 } from "@/lib/empty-value";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { useRouter } from "next/navigation";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { Button, Card, Checkbox, Collapse, Empty, Input, Modal, Pagination, Select, Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PageHead, UserCell } from "@/components/ui";
import InlineConfirm from "@/components/InlineConfirm";
import { useConsequence } from "@/components/ConsequenceDialog";
import { useBusiness } from "@/lib/business-client";
import type { 离职待交接, 交接客户, 交接项目, 等确认 } from "@/lib/enterprise/offboard-handover";
import { deactivateUser } from "../../settings/actions";
import { 撤回交接, 改接手人 } from "../../customers/handover-actions";
import { 交接客户 as 交客户, 交接项目 as 交项目, 交接全部, 交接平均, 交接前留别线, 交接人工指定 } from "./actions";
import { 平均分配带冷却 } from "@/lib/enterprise/handover-average";
import { 业务线中, 业务线取值, 筛中, 筛选了, type 业务线值, type 交接筛选, type 筛选键 } from "@/lib/enterprise/handover-filter";
import { 超了, 交接沉默筛选天数 } from "@/lib/enterprise/handover-silence-pure";
import { 企业客户级别 } from "@/lib/enterprise/customer-v2";
import FilterSelect from "@/components/FilterSelect";
import { 筛人们, 分页 } from "./people-filter";
import { 汇总待交接, 待交接说 } from "@/lib/enterprise/handover-count";

type 人 = { id: string; name: string; /** 被管理员暂停接收的原因：有 = 下拉置灰（服务端另有同一道拦） */ 暂停话?: string };
/** 人工指定（T-0384）：全公司找不到别的能接手的人、且我是系统管理员时服务端才给；候选 = 被暂停但能放行的在职成员 */
type 人工料 = { 候选: { id: string; name: string; 话: string }[] };
export type 同线料 = { 行线: Record<string, 线名 | null>; 线成员: Record<线名, string[]> };

/**
 * 离职交接看板（11-03 B7-2）：一位离职成员一张卡，卡里列他名下还没交走的客户（项目模式再列不跟着客户走的项目），
 * 每行选接手人点「交」，或卡顶「全部交给」一个人（线索、渠道一起走）。接手人候选同公海分配（B2-7）。
 * 11-13 起交了只是发起：接手人确认前这一行显示「等 X 确认」（满 7 天带「已等 N 天」），不能再交，发起人 / 总管理可改接手人、撤回。
 * 名字、客户名都可能很长：表格固定列宽、单元格省略号，1024 宽也不横向溢出
 */
export default function HandoverView({ 人们, 候选, 平均候选 = {}, 平均冷却 = {}, 同线, 项目模式, 系统管理员, 下属, 三态开 = false, 定位id, 人工 = null }: {
  人工?: 人工料 | null;
  /** 1212A-70c：服务端算好的对象线（键「c:客户id」「p:项目id」）和各线能接的人，下拉只列同线的人 */
  同线?: 同线料;
  /** 通知链接带来的 ?focus=<停用同事 id>：滚到那张卡并高亮（E-945 二） */
  定位id?: string;
  人们: 离职待交接[];
  候选: 人[];
  /** 平均移交的接手人范围（E-805）：离职成员 id → TA 直属上级名下具备承接资格的成员；服务端算好，页面默认全勾、只能去掉不能加 */
  平均候选?: Record<string, 人[]>;
  /** 平均移交预览用（E-926）：离职成员 id → 客户 id → 此刻还在冷却的接手人 id；服务端给，预览和真发起用同一个 平均分配带冷却 */
  平均冷却?: Record<string, Record<string, string[]>>;
  项目模式: boolean;
  系统管理员: boolean;
  下属: 人[];
  /** 客户三态开着：上面多一张「待交接」表（M-公海-52）；关着不出，页面和原来一样 */
  三态开?: boolean;
}) {
  const b = useBusiness();
  const [词, set词] = useState("");
  const [成员, set成员] = useState<string | undefined>();
  const [页, set页] = useState(() => Math.floor(Math.max(0, 人们.findIndex((p) => p.id === 定位id)) / 20) + 1);
  const 显示条 = 人们.length > 筛选条起;
  // 人数降到阈值以下（如交接成功后刷新）条会消失：旧搜索词 / 选中成员一起清掉，免得无处清除
  if (!显示条 && (词 || 成员)) { set词(""); set成员(undefined); }
  // 条不显示时按全部离职成员显示，筛选条件只在条显示时参与计算
  // 页面自己的待交接合计：和客户页横幅、页头角标同一个口径（handover-count.ts），不随搜索 / 成员筛选变
  const 合计 = 汇总待交接(人们.map((p) => p.客户.length));
  const 筛后 = 显示条 ? 筛人们(人们, 词, 成员) : 人们;
  const { 本页, 页: 当前页 } = 分页(筛后, 页);
  return (
    <div>
      <Link href="/projects" className="plans-back ho-back" data-testid="handover-back"><ArrowLeftOutlined />返回项目<LinkPending /></Link>
      <PageHead
        title="离职交接"
        subtitle={`已离职成员名下还没交走的${b.customer}${项目模式 ? "和项目" : ""}：${系统管理员 ? "系统管理员看全部" : "你是他们的直属上级"}，给每条选接手人，或一键全部交给一个人；接手人确认后才转过去`}
      />
      {下属.length > 0 && <OffboardReport 下属={下属} />}
      {合计.客户数 > 0 && <div className="ho-summary" data-testid="handover-summary">{待交接说(合计)}</div>}
      {三态开 && <TriPending 人们={人们} />}
      {显示条 && (
        <div className="ho-bar" data-testid="handover-bar">
          <Input.Search className="ho-q" allowClear placeholder="搜离职成员、客户或项目名" value={词} onChange={(e) => { set词(e.target.value); set页(1); }} aria-label="搜索待交接" />
          <Select
            className="ho-who"
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="全部离职成员"
            value={成员}
            onChange={(v) => { set成员(v); set页(1); }}
            options={人们.map((p) => ({ value: p.id, label: p.name }))}
            aria-label="按离职成员筛"
          />
          <span className="ho-count">{词.trim() || 成员 ? `${筛后.length} / ${人们.length} 位` : `${人们.length} 位`}</span>
        </div>
      )}
      {人们.length && !筛后.length ? (
        <Card><Empty description="没有符合条件的离职成员" /></Card>
      ) : 人们.length ? (
        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          {本页.map((p) => <PersonCard key={p.id} p={p} 人工={人工} 同线={同线} 定位={p.id === 定位id} 候选={候选} 平均候选={平均候选[p.id] ?? []} 冷却={平均冷却[p.id]} 项目模式={项目模式} />)}
        </Space>
      ) : (
        <Card><Empty description="没有待交接的离职成员" /></Card>
      )}
      {筛后.length > 20 && (
        <div className="ho-pager"><Pagination size="small" current={当前页} pageSize={20} total={筛后.length} showSizeChanger={false} onChange={set页} /></div>
      )}
    </div>
  );
}

/** 离职成员多到要找的程度（超过这个数）才摆搜索 / 成员筛选条；两三位一眼看完，不占版面 */
export const 筛选条起 = 5;

const 省略 = { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

/** 离职交接不作废（人已停用，作废了没人管）：等满这么多天在看板上标「已等 N 天」提醒发起人（同申请移交的 7 天） */
const 久等天数 = 7;

/** 「等 X 确认」那一句；满 7 天带「已等 N 天」。悬停看全：哪天发起、等了几天 */
function 等确认说(w: 等确认): { 字: string; 全: string; 久: boolean } {
  const 久 = w.挂起天数 >= 久等天数;
  const 字 = `等 ${w.接手人 ?? "接手人"} 确认${久 ? ` · 已等 ${w.挂起天数} 天` : ""}`;
  return { 字, 全: `${w.起日} 交给 ${w.接手人 ?? "接手人"}，${w.挂起天数 ? `已等 ${w.挂起天数} 天` : "今天发起"}；接手人确认后才转过去`, 久 };
}

function PickTaker({ 候选, 不要, value, onChange, placeholder = "选接手人", style, className, 无人话 }: {
  /** 1212A-70c：同线筛完没人时下拉里写的原因 */
  无人话?: string;
  候选: 人[]; 不要: string; value?: string; onChange: (v: string) => void; placeholder?: string; style?: React.CSSProperties; className?: string;
}) {
  return (
    <Select
      showSearch
      optionFilterProp="label"
      placeholder={placeholder}
      className={className}
      value={value || undefined}
      onChange={onChange}
      style={{ minWidth: 0, ...style }}
      popupMatchSelectWidth={false}
      notFoundContent={无人话}
      options={候选.filter((u) => u.id !== 不要).map((u) => (u.暂停话 ? { value: u.id, label: `${u.name}（${u.暂停话}）`, disabled: true } : { value: u.id, label: u.name }))}
    />
  );
}

function PersonCard({ p, 候选: 候选全, 同线, 平均候选, 冷却, 项目模式, 定位 = false, 人工 = null }: { 人工?: 人工料 | null; 同线?: 同线料; p: 离职待交接; 候选: 人[]; 平均候选: 人[]; 冷却?: Record<string, string[]>; 项目模式: boolean; 定位?: boolean }) {
  const b = useBusiness();
  const router = useRouter();
  // 1212A-70c：候选只列和这一行 / 这一包同线的人
  const 候选 = 候选全; // 整包（全部交给）用；每行见 行候选
  const 行候选 = (kind: "c" | "p", id: string): { 人们: 人[]; 话?: string } => {
    const 线 = 同线?.行线[`${kind}:${id}`];
    if (!同线 || !线) return { 人们: 候选全 };
    const 人们 = 候选全.filter((u) => 同线.线成员[线].includes(u.id));
    return { 人们, ...(人们.length ? {} : { 话: 没同线可选话(线) }) };
  };
  /** E-805 第二阶段：这一页上的筛选（国家 / 省 / 市 / 区 / 级别、业务线，每项可多选），只在本页、刷新就没，不存 */
  const [筛, set筛] = useState<交接筛选>({});
  const 筛着 = 筛选了(筛);
  /** 筛出的客户（没筛 = 全部）；业务线用服务端算好的对象线（说不清 = 未标） */
  const 筛出 = 筛着 ? p.客户.filter((c) => 筛中(c, 筛) && 业务线中(同线?.行线[`c:${c.id}`], 筛)) : p.客户;
  /** 1212A-70ui：筛着时「全部交给」只交筛出的客户（项目不动），候选人只按筛出的客户算；没筛按名下全部（客户 + 项目） */
  const 整包候选 = ((): { 人们: 人[]; 话?: string } => {
    if (!同线) return { 人们: 候选全 };
    const 客户线们 = (筛着 ? 筛出 : p.客户).map((c) => 同线.行线[`c:${c.id}`]);
    const 项目线们 = 筛着 ? [] : p.项目.map((x) => 同线.行线[`p:${x.id}`]);
    const 线们 = new Set([...客户线们, ...项目线们].filter((x): x is 线名 => !!x));
    if (线们.size > 1) {
      const 数 = (l: 线名) => 客户线们.filter((x) => x === l).length;
      const 项目数 = (l: 线名) => 项目线们.filter((x) => x === l).length;
      const 项目段 = 项目线们.length ? `（另有项目内贸 ${项目数("内贸")} 个、外贸 ${项目数("外贸")} 个）` : "";
      return { 人们: [], 话: `这批里内贸 ${数("内贸")} 位、外贸 ${数("外贸")} 位${项目段}，请先按业务线筛，再分两次交` };
    }
    const 线 = [...线们][0];
    if (!线) return { 人们: 候选全 };
    const 人们 = 候选全.filter((u) => 同线.线成员[线].includes(u.id));
    return { 人们, ...(人们.length ? {} : { 话: 没同线可选话(线) }) };
  })();
  const [问后果, 后果框] = useConsequence();
  /** 没交成 / 没撤回成的原因：写在卡顶就地（g.save：不弹顶部提示）；成了不提示，行里直接变「等 X 确认」 */
  const [错, set错] = useState<string | null>(null);
  const [选了, set选了] = useState<Record<string, string>>({});
  const [全部给, set全部给] = useState("");
  const [忙, set忙] = useState<string | null>(null);
  const [平均开, set平均开] = useState(false);
  /** 平均移交里被去掉勾的接手人（默认全勾 = 空） */
  const [去掉, set去掉] = useState<string[]>([]);
  /** 从通知点进来（?focus=<停用同事 id>）：滚到这张卡并高亮；没有这张卡（已交完）就停在看板顶 */
  const 卡Ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (定位) 卡Ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [定位]);
  /** 1212A-70g：发起成了、但有别线项目留在原负责人名下时，卡顶写这一句（回执的 留别线），下一笔开始就清掉 */
  const [回执, set回执] = useState<string | null>(null);
  const [改, set改] = useState<等确认 | null>(null);
  const [新, set新] = useState<string | undefined>();
  const 名 = (id: string) => 候选.find((u) => u.id === id)?.name ?? "";

  /** 人工指定（T-0384）：只在服务端判定全公司找不到别的能接手的人、我是系统管理员时才有 人工；原因必填 */
  const [人工给, set人工给] = useState<string | undefined>();
  const [人工因, set人工因] = useState("");
  const 人工交 = () => 做("manual", async () => {
    const r = await 交接人工指定(p.id, 人工给 ?? "", { 全部: true }, 人工因);
    if (r.ok) { set人工给(undefined); set人工因(""); }
    return r;
  });

  /** 成了回 { ok:true }（行里自己变「等 X 确认」/ 回到可交，不弹提示）；没成原因写在卡顶，也回给调用的确认组件 */
  async function 做(key: string, f: () => Promise<{ ok: true; message?: string; 留别线?: number } | { ok: false; error: string }>): Promise<{ ok: boolean; error?: string }> {
    if (忙) return { ok: false, error: "上一笔还在办，稍等" };
    set忙(key);
    set错(null);
    set回执(null);
    try {
      const r = await f();
      if (r.ok) { if (r.留别线 && r.message) set回执(r.message); router.refresh(); return { ok: true }; }
      set错(r.error);
      return r;
    } catch {
      set错("没交成，刷新再试");
      return { ok: false, error: "没交成，刷新再试" };
    } finally {
      set忙(null);
    }
  }

  /** ls.ho.one：选人框挑好人，按钮写明「交给 X」，点了就交；交后这一行变「等 X 确认」 */
  const 交这行 = async (kind: "c" | "p", id: string) => {
    const to = 选了[`${kind}:${id}`];
    if (!to) return;
    const 交 = () => 做(`${kind}:${id}`, () => (kind === "c" ? 交客户(p.id, id, to) : 交项目(p.id, id, to)));
    // 1212A-70g：发起前问服务端「有没有别线项目要留下」；有就先摆出来让人确认，没有（或问不到）= 和原来一样直接交
    const 留 = await 交接前留别线(p.id, to, kind === "c" ? { 客户: id } : { 项目: id }).catch(() => null);
    if (!留) return 交();
    void 问后果({ 题: `交给「${名(to)}」`, 后果: [{ 标: "留在原处", 级: "警", 话: 留.话 }, { 标: "之后", 话: `「${名(to)}」确认后才转过去，确认前还在「${p.name}」名下` }], 是: `交给 ${名(to)}`, 危: false, 做: 交 });
  };

  const 改成 = async () => {
    if (!改 || !新) return;
    const w = 改;
    const r = await 做(`w:${w.id}`, () => 改接手人(w.id, 新));
    if (r.ok) set改(null);
  };

  /** 等确认那一格：「等 X 确认」一行放不下省略号、悬停看全，后面改接手人、撤回（我能撤回的才有） */
  const 等着 = (w: 等确认) => {
    const t = 等确认说(w);
    return (
      <div className="ofb-wait">
        <Typography.Text type={t.久 ? "warning" : "secondary"} title={t.全} className="ofb-wait-t">{t.字}</Typography.Text>
        {w.我能撤回 && (
          <>
            <Button size="small" type="link" className="ofb-wait-btn" disabled={!!忙} onClick={() => { set新(undefined); set改(w); }}>改人</Button>
            {/* ls.ho.revoke：就地确认撤回，不弹框（P-界面-40 原地确认） */}
            <InlineConfirm 问="撤回这笔交接？" 是="撤回" 做={() => 做(`w:${w.id}`, () => 撤回交接(w.id))}>
              <Button size="small" type="link" className="ofb-wait-btn" disabled={!!忙}>撤回</Button>
            </InlineConfirm>
          </>
        )}
      </div>
    );
  };

  /** E-945 二：距最近一条有效沟通几天；没有有效沟通「—」；超 90 天标橙 */
  const 沉默列 = <T extends { 沉默天数?: number }>(): ColumnsType<T>[number] => ({
    title: "没沟通", dataIndex: "沉默天数", key: "silence", width: 84, responsive: ["md"],
    render: (v?: number) => (v === undefined ? 空值符 : <span title={`距最近一条有效沟通 ${v} 天`} className={超了(v) ? "ls-ho-silence-over" : undefined}>{v} 天</span>),
  });
  const 接手列 = <T extends { id: string; 交接中?: 等确认 }>(kind: "c" | "p"): ColumnsType<T>[number] => ({
    title: "接手人",
    key: "to",
    width: 280,
    render: (_: unknown, r: T) => r.交接中 ? 等着(r.交接中) : (
      <div style={{ display: "flex", gap: 8, minWidth: 0 }}>
        <PickTaker 候选={行候选(kind, r.id).人们} 无人话={行候选(kind, r.id).话} 不要={p.id} value={选了[`${kind}:${r.id}`]} onChange={(v) => set选了((m) => ({ ...m, [`${kind}:${r.id}`]: v }))} style={{ flex: 1 }} />
        <Button className="ls-ho-give" disabled={p.交接中 || !选了[`${kind}:${r.id}`]} loading={忙 === `${kind}:${r.id}`} onClick={() => 交这行(kind, r.id)}
          title={选了[`${kind}:${r.id}`] ? `交给 ${名(选了[`${kind}:${r.id}`])}` : undefined}>
          {选了[`${kind}:${r.id}`] ? `交给 ${名(选了[`${kind}:${r.id}`])}` : "交"}
        </Button>
      </div>
    ),
  });

  const 客户列: ColumnsType<交接客户> = [
    { title: b.customer, dataIndex: "name", ellipsis: true, render: (v: string, r) => (
      <div className="ls-ho-name">
        <Link href={`/customers/${r.id}`} title={v} style={省略}>{v}<LinkPending /></Link>
        {r.级别 && <span className="ls-ho-lv-tag" title={`级别 ${r.级别}`}>{r.级别}</span>}
      </div>
    ) },
    // E-805：客户级别（客户页那个，没填「—」）放在项目列左边；≤767 这一列不占位，改成客户名后面一个小标签（没填不显示）
    { title: "级别", dataIndex: "级别", key: "level", width: 64, responsive: ["md"], render: (v?: string) => v || 空值符 },
    ...(项目模式 ? [{ title: "项目", dataIndex: "项目数", width: 72, render: (n: number) => (n ? `${n} 个` : "—") }] : []),
    沉默列<交接客户>(),
    接手列<交接客户>("c"),
  ];
  const 项目列: ColumnsType<交接项目> = [
    { title: "项目", dataIndex: "name", ellipsis: true, render: (v: string, r) => <Link href={r.项目去 ?? `/projects/${r.id}`} title={v} style={省略}>{v}<LinkPending /></Link> },
    { title: b.customer, dataIndex: "客户", ellipsis: true, width: "28%", render: (v: string) => <span style={省略}>{v}</span> },
    沉默列<交接项目>(),
    接手列<交接项目>("p"),
  ];

  const 其余 = [
    p.其余.线索 && `${p.其余.线索} 条线索`,
    p.其余.渠道 && `${p.其余.渠道} 个渠道`,
    p.其余.主渠道 && `${p.其余.主渠道} 个主渠道`,
    p.其余.待办 && `${p.其余.待办} 条挂在别人${b.customer}上的待办`,
  ].filter(Boolean).join("、");

  /** E-805 第二阶段：筛出的客户（没筛 = 全部）；「全部交给」「平均移交」筛了只作用于这些，线索 / 渠道 / 挂在别人客户上的不跟着走 */
  const 筛出话 = 筛着 ? `（筛出 ${筛出.length} 位）` : "";
  const 筛出可交 = 筛出.filter((c) => !c.交接中).length;
  /** E-945 二：「只看超 90 天没有有效沟通」只管下面两张表摆哪些行，不进 筛 / 不传服务端：全部交给、平均移交照旧按上面的 筛出 算 */
  const [只看超, set只看超] = useState(false);
  const 看的客户 = 只看超 ? 筛出.filter((c) => 超了(c.沉默天数)) : 筛出;
  const 看的项目 = 只看超 ? p.项目.filter((x) => 超了(x.沉默天数)) : p.项目;
  const 不动数 = p.其余.线索 + p.其余.渠道 + p.其余.主渠道 + p.其余.待办 + p.项目.length;
  const 不动话 = 筛着 && 不动数 > 0 ? `线索 / 渠道 / 别人${b.customer}上的 ${不动数} 条这次不动，清空筛选后用「全部交给」一起交` : "";
  const 筛项 = (k: 筛选键): string[] => {
    const 值 = k === "级别" ? 企业客户级别.filter((l) => p.客户.some((c) => c.级别 === l)) : [...new Set(p.客户.map((c) => c[k]).filter((x): x is string => !!x))].sort((a, z) => a.localeCompare(z, "zh-Hans-CN"));
    return [...new Set([...值, ...(筛[k] ?? [])])];
  };

  /** E-805 平均移交：接手人 = TA 直属上级名下具备承接资格的成员（服务端算好的 平均候选），页面默认全勾、可去掉个别人；已单独选了接手人、已在等确认的客户不参与；筛了只在筛出的里面分 */
  const 单独指定 = 筛出.filter((c) => 选了[`c:${c.id}`]).length;
  const 参与 = 筛出.filter((c) => !c.交接中 && !选了[`c:${c.id}`]);
  // 1212A-70d：只按这次实际参与分配的这批判线：只有一条线 = 接手人只留这条线的；两条线 = 说清各几位、请按业务线分两次交（先筛一条线再交）
  const 参与线数 = { 内贸: 0, 外贸: 0 };
  if (同线) for (const c of 参与) { const l = 同线.行线[`c:${c.id}`]; if (l) 参与线数[l]++; }
  const 参与两线 = 参与线数.内贸 > 0 && 参与线数.外贸 > 0;
  const 参与单线: 线名 | null = 参与两线 ? null : 参与线数.内贸 ? "内贸" : 参与线数.外贸 ? "外贸" : null;
  const 接手们 = 平均候选.filter((u) => u.id !== p.id && !去掉.includes(u.id) && (!参与单线 || !同线 || 同线.线成员[参与单线].includes(u.id)));
  const 冷表 = new Map(Object.entries(冷却 ?? {}).map(([id, 人们]) => [id, new Set(人们)]));
  const { 分: 分到, 单列 } = 平均分配带冷却(参与.map((c) => ({ id: c.id, 级别: c.级别 })), 接手们.map((u) => u.id), 冷表);
  const 无法平均 = 参与两线 ? 批分两次交话(参与线数.内贸, 参与线数.外贸) : 参与单线 && 平均候选.length > 0 && 接手们.length === 0 && 去掉.length === 0 ? 没同线可选话(参与单线) : 平均候选.length === 0 ? "TA 的直属上级名下没有具备承接资格的成员，没法平均移交" : 参与.length === 0 ? (筛着 ? "筛出的客户里没有可以平均移交的（筛选后没有客户，或都已单独指定、在等确认）" : "没有可以平均移交的（都已单独指定或在等确认）") : "";
  const 平均交 = async () => {
    const r = await 做("avg", () => 交接平均(p.id, 接手们.map((u) => u.id), p.客户.filter((c) => 选了[`c:${c.id}`]).map((c) => c.id), ...(筛着 ? [筛] : [])));
    if (r.ok) set平均开(false);
  };

  /** ls.ho.all：后果框（P-界面-40「全部交给」），分条写清几位客户、几个项目跟着走、业绩还算谁 */
  const 一键 = async () => {
    if (!全部给) return;
    // 1212A-70g：发起前问一次别线项目留下的个数（按筛出的这批），有就写进后果；问不到不拦
    const 留 = await 交接前留别线(p.id, 全部给, 筛着 ? { 全部: true, 筛 } : { 全部: true }).catch(() => null);
    const 段 = 筛着 ? `筛出的 ${筛出可交} 位${b.customer}` : [
      p.客户.length && `${p.客户.length} 位${b.customer}`,
      p.项目.length && `${p.项目.length} 个项目`,
      其余,
    ].filter(Boolean).join("、");
    const 谁 = 名(全部给);
    void 问后果({
      题: 筛着 ? `把「${p.name}」名下筛出的 ${筛出可交} 位${b.customer}交给「${谁}」` : `把「${p.name}」名下的全部交给「${谁}」`,
      后果: [
        { 标: "一起走", 级: "警", 话: `${段 || "名下剩下的"}，连同进行中的商机、没做完的计划和待办` },
        ...(不动话 ? [{ 标: "这次不动", 话: 不动话 }] : []),
        { 标: "之后", 话: `「${谁}」确认后才转过去，确认前还在「${p.name}」名下` },
        { 标: "不动", 话: `已经签下的业绩、有结局的项目还算在「${p.name}」头上` },
        ...(留 ? [{ 标: "留在原处", 级: "警" as const, 话: 留.话 }] : []),
      ],
      是: "全部交给",
      危: false,
      做: () => 做("all", () => (筛着 ? 交接全部(p.id, 全部给, 筛) : 交接全部(p.id, 全部给))),
    });
  };

  return (
    <Card
      id={`ho-card-${p.id}`}
      ref={卡Ref}
      className={定位 ? "ls-ho-card-focus" : undefined}
      data-focus={定位 ? "1" : undefined}
      size="small"
      title={
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" }}>
          <div style={{ minWidth: 0, maxWidth: 260 }}><UserCell name={p.name} size={24} /></div>
          <Tag style={{ marginInlineEnd: 0 }}>已离职</Tag>
          {p.交接中 && <Tag color="orange" style={{ marginInlineEnd: 0 }}>交接中</Tag>}
          {错 && <Typography.Text type="danger" role="alert" className="ls-ho-err" title={错}>{错}</Typography.Text>}
          {回执 && <Typography.Text type="warning" role="status" className="ls-ho-err" data-testid="ho-left-line" title={回执}>{回执}</Typography.Text>}
          <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400, minWidth: 0, maxWidth: 240, ...省略 }} title={p.上级 ?? undefined}>
            直属上级：{p.上级 ?? 空值符}
          </Typography.Text>
        </div>
      }
    >
      {p.整包 ? (
        // 全部交给在等确认：整张卡不能再交，这里改接手人、撤回
        <div className="ofb-all-wait">
          <Typography.Text className="ofb-all-wait-l">已全部交给</Typography.Text>
          <div className="ofb-all-wait-c">{等着(p.整包)}</div>
        </div>
      ) : p.交接中 ? (
        <Typography.Paragraph type="warning" style={{ fontSize: 13 }}>
          TA 还有一笔离职交接在等接手人确认：先在{b.customer}页「交接中」里撤回，再在这里交。
        </Typography.Paragraph>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
          <Typography.Text style={{ fontSize: 13 }}>全部交给</Typography.Text>
          <PickTaker 候选={整包候选.人们} 无人话={整包候选.话} 不要={p.id} value={全部给} onChange={set全部给} style={{ width: 220 }} />
          <Button type="primary" disabled={p.单条等确认 > 0 || !全部给 || (筛着 && 筛出可交 === 0)} loading={忙 === "all"} onClick={一键}>{`全部交给${筛出话}`}</Button>
          <Button className="ls-ho-avg" disabled={!!无法平均} title={无法平均 || undefined} onClick={() => set平均开(true)}>{`平均移交${筛出话}`}</Button>
          {p.单条等确认 > 0
            ? <Typography.Text type="secondary" className="ofb-hint" title={`还有 ${p.单条等确认} 笔在等接手人确认，确认或撤回后才能全部交给`}>还有 {p.单条等确认} 笔在等接手人确认，确认或撤回后才能全部交给</Typography.Text>
            : 筛着
              ? (不动话 && <Typography.Text type="secondary" className="ls-ho-avg-p">{不动话}</Typography.Text>)
              : 其余 && <Typography.Text type="secondary" className="ls-ho-avg-p">另有 {其余}，「全部交给」时一起走</Typography.Text>}
        </div>
      )}
      {人工 && !p.整包 && !p.交接中 && (
        <div className="ofb-manual" data-testid={`ho-manual-${p.id}`} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>全公司现在找不到能接手的人（都被暂停接收）。系统管理员可人工指定一位，必须写明原因，会留记录；TA 仍要确认才生效。回避期内的人不能选</Typography.Text>
          <Select className="ofb-manual-pick" showSearch optionFilterProp="label" placeholder="选被暂停的接手人" value={人工给} onChange={set人工给} popupMatchSelectWidth={false} style={{ width: 240 }}
            options={人工.候选.filter((u) => u.id !== p.id).map((u) => ({ value: u.id, label: `${u.name}（${u.话}）` }))} />
          <Input className="ofb-manual-why" placeholder="原因（必填）" maxLength={200} value={人工因} onChange={(e) => set人工因(e.target.value)} style={{ width: 280 }} />
          <Button disabled={!人工给 || !人工因.trim() || p.单条等确认 > 0} loading={忙 === "manual"} onClick={人工交}>人工指定并全部交给</Button>
        </div>
      )}
      {p.客户.length > 0 && (
        <div className="ls-ho-filter" role="group" aria-label={`筛选${b.customer}`}>
          {(["国家", "省", "市", "区", "级别"] as const).map((k) => (
            <FilterSelect<string[]> key={k} mode="multiple" allowClear maxTagCount="responsive" className="ls-ho-filter-s" aria-label={k === "级别" ? `${b.customer}级别` : k}
              placeholder={k === "级别" ? "全部级别" : `全部${k === "国家" ? "国家" : k === "省" ? "省" : k === "市" ? "市" : "区"}`}
              value={筛[k] ?? []} onChange={(v) => set筛((m) => ({ ...m, [k]: v }))}
              options={筛项(k).map((x) => ({ value: x, label: x }))} />
          ))}
          {/* 1212A-70ui：业务线单选（内贸 / 外贸 / 未标）；按它筛后「全部交给」「平均移交」只动筛出的、接手人只列这条线的 */}
          {同线 && (
            <FilterSelect<业务线值 | undefined> allowClear className="ls-ho-filter-s" aria-label="业务线" placeholder="全部业务线"
              value={筛.业务线} onChange={(v) => set筛((m) => { const { 业务线: _旧, ...余 } = m; return v ? { ...余, 业务线: v } : 余; })}
              options={业务线取值.map((x) => ({ value: x, label: x }))} />
          )}
          <Button className="ls-ho-filter-clear" disabled={!筛着} onClick={() => set筛({})}>清空筛选</Button>
        </div>
      )}
      {(p.客户.length > 0 || p.项目.length > 0) && (
        <div className="ls-ho-silence" role="group" aria-label="按多久没有有效沟通查看">
          <Button className="ls-ho-silence-btn" type={只看超 ? "primary" : "default"} aria-pressed={只看超} onClick={() => set只看超((v) => !v)}>{`只看超 ${交接沉默筛选天数} 天没有有效沟通`}</Button>
          <Typography.Text type="secondary" className="ls-ho-avg-p">{只看超 ? "这只是查看：下面的「全部交给」「平均移交」仍按上面的筛选条件交全部，要交这几位请在表里逐位选接手人" : "「没沟通」= 距最近一条有效沟通的天数，「—」= 还没有有效沟通"}</Typography.Text>
        </div>
      )}
      {p.客户.length > 0 && (
        <Table<交接客户>
          size="small"
          rowKey="id"
          tableLayout="fixed"
          columns={客户列}
          dataSource={看的客户}
          pagination={看的客户.length > 20 ? { pageSize: 20, size: "small", showSizeChanger: false } : false}
          title={() => `${b.customer}（${只看超 ? `超 ${交接沉默筛选天数} 天 ${看的客户.length} / ${筛出.length}` : 筛着 ? `筛出 ${筛出.length} / ${p.客户.length}` : p.客户.length}）${项目模式 ? "：交出去时 TA 负责的项目一起走，同事负责的不动（待分配的也走）" : ""}`}
          style={{ marginBottom: p.项目.length ? 12 : 0 }}
        />
      )}
      {p.项目.length > 0 && (
        <Table<交接项目>
          size="small"
          rowKey="id"
          tableLayout="fixed"
          columns={项目列}
          dataSource={看的项目}
          pagination={看的项目.length > 20 ? { pageSize: 20, size: "small", showSizeChanger: false } : false}
          title={() => `TA 负责、${b.customer}不在 TA 名下的项目（${只看超 ? `超 ${交接沉默筛选天数} 天 ${看的项目.length} / ${p.项目.length}` : p.项目.length}）`}
        />
      )}
      <Modal open={!!改} title="改接手人" okText="改" cancelText="取消" onCancel={() => set改(null)} onOk={改成}
        okButtonProps={{ disabled: !新, loading: !!改 && 忙 === `w:${改.id}` }} destroyOnHidden>
        <p>这笔交接改给另一位，等新接手人确认；原接手人「{改?.接手人 ?? ""}」不用再确认。</p>
        <PickTaker 候选={候选.filter((u) => u.id !== 改?.接手人id)} 不要={p.id} value={新} onChange={set新} placeholder="选新接手人" className="ofb-full" />
      </Modal>
      <Modal open={平均开} title={`把「${p.name}」名下${筛着 ? "筛出的" : "的"}${b.customer}平均移交${筛出话}`} okText={接手们.length === 1 ? (单独指定 > 0 || 筛着 ? `交给 TA${筛出话}` : "全部交给 TA") : `平均移交${筛出话}`} cancelText="取消" onCancel={() => set平均开(false)} onOk={平均交}
        okButtonProps={{ loading: 忙 === "avg", disabled: 接手们.length === 0 }} destroyOnHidden width={560} className="ls-ho-avg-pop">
        <Typography.Paragraph className="ls-ho-avg-p">
          {接手们.length === 0
            ? "至少勾 1 位接手人。"
            : 接手们.length === 1
              ? (单独指定 > 0 || 筛着 ? `只勾了 1 位接手人，${参与.length} 位${b.customer}都交给「${接手们[0]?.name}」。` : `只勾了 1 位接手人，等同「全部交给」${接手们[0]?.name}。`)
              : `${参与.length} 位${b.customer}按级别从高到低轮流发给 ${接手们.length} 位成员，每人最多相差 1 位；${项目模式 ? "TA 负责的项目跟着客户走；" : ""}每位接手人各收到一笔，确认后才转过去。`}
          {单独指定 > 0 && ` 已单独指定接手人的 ${单独指定} 条不动。`}
          {单列.length > 0 && ` 其中 ${单列.length} 位${b.customer}谁都接不了（接手人都在公海转回冷却期内），不会发起，需单独交接。`}
          {筛着
            ? (不动话 && ` ${不动话}。`)
            : 其余 && ` 另有 ${其余}不在平均移交里，仍留在 TA 名下，之后可用「全部交给」或逐条交。`}
        </Typography.Paragraph>
        <Collapse size="small" items={平均候选.filter((u) => !参与单线 || !同线 || 同线.线成员[参与单线].includes(u.id)).map((u) => {
          const 勾 = !去掉.includes(u.id);
          return {
            key: u.id,
            label: (
              <span className="ls-ho-avg-row">
                <Checkbox checked={勾} onClick={(e) => e.stopPropagation()} onChange={(e) => set去掉((xs) => (e.target.checked ? xs.filter((x) => x !== u.id) : [...xs, u.id]))} style={{ marginRight: 8 }} />
                {u.name}：{勾 ? 分到.get(u.id)?.length ?? 0 : 0} 位{b.customer}
              </span>
            ),
            children: <div className="ls-ho-avg-list">{(勾 ? 分到.get(u.id) ?? [] : []).map((id) => { const c = 筛出.find((x) => x.id === id); return <div key={id} title={c?.name} style={省略}>{c?.级别 ? `${c.级别} · ` : ""}{c?.name}</div>; })}</div>,
          };
        })} />
      </Modal>
      {后果框}
    </Card>
  );
}

/** 上级给直属下属办离职（设置页只给系统管理员，11-03 D3-1）：只停用，名下原地不动，停完就出现在下面 */
function OffboardReport({ 下属 }: { 下属: 人[] }) {
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const [谁, set谁] = useState("");
  const 名 = 下属.find((u) => u.id === 谁)?.name ?? "";
  return (
    <Card size="small" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <Typography.Text style={{ fontSize: 13 }}>给直属下属办离职</Typography.Text>
        <Select
          showSearch
          optionFilterProp="label"
          placeholder="选成员"
          value={谁 || undefined}
          onChange={set谁}
          style={{ width: 220 }}
          popupMatchSelectWidth={false}
          options={下属.map((u) => ({ value: u.id, label: u.name }))}
        />
        <Button
          danger
          disabled={!谁}
          onClick={() => void 问后果({
            题: `停用成员「${名}」`,
            后果: [
              { 标: "登不了", 级: "警", 话: "停用后 TA 登录不了" },
              { 标: "不动", 话: "名下的客户、项目等原地不动（负责人还是 TA），停完在下面交给接手人" },
              { 标: "之后", 话: "重新启用的话，没交走的还在 TA 名下" },
            ],
            是: "停用",
            async 做() {
              const r = await deactivateUser(谁, "").catch(() => null);
              if (r?.ok) { set谁(""); router.refresh(); return { ok: true }; }
              return { ok: false, error: r && !r.ok ? r.error : "停用没成功，刷新再试" };
            },
          })}
        >
          办离职
        </Button>
        {后果框}
      </div>
    </Card>
  );
}

type 待交接行 = {
  id: string; name: string; 挂起天数: number; 挂起工作日: number; 超期: boolean; 原负责人: string; 原直属上级: string | null;
  /** 来源：停用账号名下被三态标了待交接 / 离职交接在等接手人确认；两种都占的只列一行 */
  状态: string; 状态说明: string;
};

/** 一位客户两种来源合成一行：挂起按先挂起的那个算（天数大的），超期任一超了就算 */
function 成行(p: 离职待交接, c: 离职待交接["客户"][number]): 待交接行 | null {
  const 标 = c.待交接日 && c.挂起天数 !== undefined ? { 天: c.挂起天数, 工作日: c.挂起工作日 ?? 0, 超期: !!c.超期 } : null;
  const 挂 = c.交接中 ? { 天: c.交接中.挂起天数, 工作日: c.交接中.挂起工作日, 超期: c.交接中.超期 } : null;
  if (!标 && !挂) return null;
  const 长 = 标 && 挂 ? (挂.天 >= 标.天 ? 挂 : 标) : (挂 ?? 标)!;
  const 等谁 = c.交接中 ? `交接中 · 等${c.交接中.接手人 ?? "接手人"}确认` : "";
  return {
    id: c.id, name: c.name, 挂起天数: 长.天, 挂起工作日: 长.工作日, 超期: !!(标?.超期 || 挂?.超期), 原负责人: p.name, 原直属上级: p.上级,
    状态: 等谁 || "停用待交接",
    状态说明: 标 && 挂
      ? `离职交接 ${c.交接中!.起日} 发起，在等接手人确认；此前 ${c.待交接日} 已被标待交接。挂起天数按先挂起的算`
      : 挂 ? `离职交接 ${c.交接中!.起日} 发起，在等接手人确认` : `账号已停用，${c.待交接日} 到了回收节点被标待交接`,
  };
}

/**
 * 「待交接」（M-公海-49 / 50 / 52：客户定的三态上线前置）：两种来源合成一张表——
 *   停用账号名下、被三态夜扫标了「待交接」的客户（T12）；离职交接还在等接手人确认的客户（T6，挂起天数从发起那天算）。
 * 四列必须有：待交接（客户）、挂起天数、原负责人、原直属上级；另加一列状态区分来源。挂起超过 15 个工作日或 30 个自然日（先到者）的行标红。
 * 只读：交给谁照旧在下面各人的卡片里交（用户 11-12 定）。久挂的排前面；一个都没有就不摆
 */
function TriPending({ 人们 }: { 人们: 离职待交接[] }) {
  const b = useBusiness();
  const 行们: 待交接行[] = 人们
    .flatMap((p) => p.客户.flatMap((c) => { const r = 成行(p, c); return r ? [r] : []; }))
    .sort((a, b2) => b2.挂起天数 - a.挂起天数 || (a.name < b2.name ? -1 : a.name > b2.name ? 1 : 0));
  if (!行们.length) return null;
  const 超期数 = 行们.filter((r) => r.超期).length;
  const 列: ColumnsType<待交接行> = [
    { title: "待交接", dataIndex: "name", ellipsis: true, render: (v: string, r) => <Link href={`/customers/${r.id}`} title={v} style={省略}>{v}<LinkPending /></Link> },
    { title: "状态", dataIndex: "状态", width: "18%", ellipsis: true, render: (v: string, r) => <span title={r.状态说明} style={省略}>{v}</span> },
    {
      // 超期的行除了底色，格子里也写「超期」（不靠颜色认），放最前免得窄屏被省略掉
      title: "挂起天数", key: "days", width: 204, ellipsis: true,
      render: (_: unknown, r) => {
        const 字 = `${r.超期 ? "超期 · " : ""}${r.挂起天数} 天 · ${r.挂起工作日} 个工作日`;
        return (
          <span className={r.超期 ? "tri-overdue-n" : undefined} style={省略} title={r.超期 ? `${字}：已超过 15 个工作日或 30 个自然日（哪条先到算哪条）` : 字}>
            {字}
          </span>
        );
      },
    },
    { title: "原负责人", dataIndex: "原负责人", width: "16%", ellipsis: true, render: (v: string) => <span title={`${v}（已停用）`} style={省略}>{v}（已停用）</span> },
    { title: "原直属上级", dataIndex: "原直属上级", width: "16%", ellipsis: true, render: (v: string | null) => <span title={v ?? undefined} style={省略}>{v ?? 空值符}</span> },
  ];
  return (
    <Card size="small" className="tri-pending" title={`已标待交接 / 等确认（${行们.length}）${超期数 ? ` · 超期 ${超期数}` : ""}`}>
      <Typography.Paragraph type="secondary" className="tri-pending-p">
        已停用账号名下、到了回收节点被标「待交接」的{b.customer}，和离职交接还在等接手人确认的{b.customer}。挂起超过 15 个工作日或 30 个自然日（哪条先到算哪条）的标红；交给谁在下面各人的卡片里交。
      </Typography.Paragraph>
      <Table<待交接行>
        size="small"
        rowKey="id"
        tableLayout="fixed"
        columns={列}
        dataSource={行们}
        rowClassName={(r) => (r.超期 ? "tri-overdue" : "")}
        pagination={行们.length > 20 ? { pageSize: 20, size: "small", showSizeChanger: false } : false}
      />
    </Card>
  );
}
