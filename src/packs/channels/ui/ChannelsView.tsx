"use client";

import { 看别人时收 } from "@/components/ViewAsContext";
import { isFormValidationError, 跳到第一处 } from "@/lib/form-validation";

import { useMe, 默认负责人 } from "@/lib/me-client";
import { useMemo, useRef, useState, useTransition, type CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import CustomRangePicker from "@/components/CustomRangePicker";
import { Button, Space, Tag, Modal, Form, Input, Select, Tooltip, Row as 行, Col, Dropdown, Segmented, type MenuProps } from "antd";
import { PlusOutlined, SearchOutlined, MoreOutlined } from "@/components/icons";
import type { Dayjs } from "dayjs";
import ResetFilters from "@/components/ResetFilters";
import { useListKeep } from "@/lib/list-keep";
import { useCustomFilters } from "@/components/CustomFilters";
import DatePicker from "@/components/BusinessDatePicker";
import { 列表不问归属 } from "@/lib/solo";
import { PageHead, UserCell } from "@/components/ui";
import DataList, { type 列 } from "@/components/DataList";
import { 全列手机卡 } from "@/components/DataListCards";
import { useMobileSort, useMobile收次要 } from "@/packs/channels/ui/mobile-sort";
import { 合计文字 } from "@/lib/currency";
import { 待核旁注 } from "@/lib/project-core/amount-pending-words";
import { dayjs, fmtDate, 成员选项, 独自一人, 可选成员 } from "@/lib/utils";
import { saveChannel, toggleChannel, deleteChannel } from "@/packs/channels/ui/actions";
import type { 取漏斗名单 } from "@/packs/channels/ui/FunnelList";
import type { 渠道行 } from "@/packs/channels/ui/channel-row";
import { useBusiness } from "@/lib/business-client";
import { 聚焦首项 } from "@/lib/modal-focus";
import { useFormGuard } from "@/lib/form-guard";
import Link from "next/link";
import { RosterNote } from "@/packs/channels/ui/RosterNote"; import { 起算开Provider, 链起算of } from "@/packs/channels/ui/since-ctx"; import { 余额列 } from "@/packs/channels/ui/balance-col";
import { 拼全称, 全称上限, 显示产出比分布, 产出比分布, 数字链接, 名单段, 到达口径键, 不点开键, 有效线索显示, 市场合格率, SQL有效率, 已流失话, 已流失公式, type 渠道统计, type 转化 } from "@/packs/channels/lib/channel-stats";
import { 转化率字 } from "@/lib/project-core/stage-reach";
import OptionInput from "@/components/OptionInput";
import { 子渠道提示, 主渠道名上限, 渠道启用, 渠道状态文字, 是历史渠道, type 主渠道行 } from "@/lib/enterprise/channel-main-core";
import { 按主渠道汇总, 只有主渠道的, type 主渠道汇总 } from "@/packs/channels/lib/channel-main-sum";
import MainChannels, { MainChannelEdit, 主渠道编辑初值, type 主渠道编辑中 } from "@/packs/channels/ui/MainChannels";
import ChannelDrawer from "@/packs/channels/ui/ChannelDrawer";
import { 名字宽, 编辑初值 } from "@/packs/channels/ui/channel-form-init";
import ChannelDash, { 百分, 时段字 } from "@/packs/channels/ui/ChannelDashBlock";
import SaveButton from "@/components/SaveButton";
import InlineConfirm, { 露出来 } from "@/components/InlineConfirm";
import { 列表行, 删不了 } from "@/packs/channels/ui/list-rows";
import { 看板时段, 周期们, 自定义, 档自地址, type 档, type 看板底数, type 看板公海 } from "@/packs/channels/lib/channel-dash";
import { 读日期段, type 日期段 } from "@/lib/custom-date-range";
import { 动作出错话 } from "@/lib/stale-deploy";
import FilterSelect from "@/components/FilterSelect";
import { FilterEmpty } from "@/components/EmptyBlock"; import CreditList from "@/packs/channels/ui/CreditList";

export type { 渠道行 };
type Row = 渠道行;

const 空转化: 转化 = { 分子: 0, 分母: 0, 比例: null };
const 空统计: 渠道统计 = { 关联线索: 0, 有效线索: 0, 已判定: 0, 关联商机: 0, 关联订单: 0, 关联项目: 0, 累计成交: [], 当前投入: [], 产出比: null, 产出比说明: "还没录投入", 累计运营天数: 0, 线索转商机: 空转化, 商机转订单: 空转化 };
type 有统计 = { 统计?: 渠道统计 };
const 统计 = (r: 有统计) => r.统计 ?? 空统计;
/** 没有统计可显示（历史渠道的子渠道行没有统计、历史渠道的主渠道汇总行是空合并）：显示「—」不是 0（E-1186，没数据 =「—」） */
const 无统计 = (r: 有统计 & { 历史?: boolean; 历史专用?: boolean }) => !r.统计 || Boolean(r.历史) || Boolean(r.历史专用);
/** 没有数据（「—」）：走 --empty-fg（globals.css .chan-empty，C-新5：「—」= 没有数据、「0」= 有数据但为 0） */
const 无 = <span className="muted chan-empty">—</span>;
/** 列表里的个数一律千分位（T-0249，同看板 ChannelDash 的 数()）；0 另走「—」柔灰 */
const 千分 = (n: number) => n.toLocaleString("zh-CN");
/** 眼下算不算启用：渠道启用（channel-main-core.ts）一个口径，列表、筛选、详情、来源下拉、服务端都调它 */
const 启用着 = (r: Row) => 渠道启用(r);
/** 渠道名那一列最宽多少（再长省略、悬停看全称）：这一列钉在左边，1024 宽也得给后面的数留地方 */
const 名字最宽 = 184;
/** 渠道状态：启用 / 停用（Form.Item 注入 value / onChange；圆角滑块分段，同全站） */
function 启停分段({ value, onChange }: { value?: boolean; onChange?: (v: boolean) => void }) {
  return <Segmented aria-label="渠道状态" options={["启用", "停用"]} value={value === false ? "停用" : "启用"} onChange={(v) => onChange?.(v === "启用")} />;
}

/**
 * 渠道全称（P16）：不让手填，永远是「渠道名称|来源」拼出来的（服务端 saveChannel 也照这个重拼）。
 * 这里只给预览；编辑一条老渠道、拼出来和原来的全称不一样时，写清保存后会从什么改成什么，免得悄悄被换掉
 */
function FullNamePreview({ 原名, 两层 }: { 原名: string | null; 两层: boolean }) {
  const form = Form.useFormInstance();
  const platform = Form.useWatch("platform", form) as string | undefined;
  const source = Form.useWatch("source", form) as string | undefined;
  const 新 = 拼全称(platform, source);
  const 会改 = 原名 !== null && 新 !== "" && 新 !== 原名;
  return (
    <Form.Item
      label="渠道全称"
      extra={两层 ? "按「主渠道|子渠道」自动拼，不用填；子渠道留空时全称就是主渠道。全称不能和别的渠道重名" : "按「渠道名称|来源」自动拼，不用填；改全称就改上面两项。全称不能和别的渠道重名"}
    >
      <div aria-live="polite" style={{ overflowWrap: "anywhere", minHeight: 22 }}>
        {新 ? <strong>{新}</strong> : <span className="muted">{两层 ? "填了主渠道后自动出来" : "填了渠道名称和来源后自动出来"}</span>}
      </div>
      {会改 && (
        <div className="muted" style={{ fontSize: 12, marginTop: 4, overflowWrap: "anywhere" }}>
          保存后全称从「{原名}」改成「{新}」
        </div>
      )}
    </Form.Item>
  );
}

function ChannelsView({
  rows: 原行,
  users,
  属性选项 = [],
  能录 = false,
  能管 = true, 取归属,
  看板底数,
  看板段 = null, 创成 = null,
  公海 = null,
  主渠道们 = [],
  策略选项 = [],
  两层: 开两层 = false, 起算开 = false, 取名单,
}: {
  /** 漏斗「商机」「订单」点开取名单的服务端动作，由 page.tsx 给；不给就不能点 */
  取名单?: 取漏斗名单;
  rows: Row[];
  users: 可选成员[];
  /** 字典里启用着的渠道属性（设置 → 字典 → 渠道属性） */
  属性选项?: string[];
  /** 能录投入的才在行上摆「录投入」（系统管理员、市场管理，channel-stats.ts 的 能录投入），别人摆「详情」 */
  能录?: boolean;
  /**
   * 能不能新建、编辑、停用、删除渠道（10-30 B1）：企业版只有系统管理员、市场管理（channel-stats.ts 的 能管渠道），
   * 别人只读——「新建渠道」、空态的新建、行上「⋯」、抽屉里的「编辑」都不出。服务端 挡管 再挡一道
   */
  能管?: boolean; 取归属?: Parameters<typeof CreditList>[0]["取"];
  /** 总览看板的底数（企业版才有，channel-dash.ts）；没有就不摆看板 */
  看板底数?: 看板底数 | null;
  /** 看板选着「自定义」时那一段（服务端读好地址栏）；没选 = null */
  看板段?: 日期段 | null; 创成?: import("@/packs/channels/lib/creator-deals").创成底 | null;
  /** 看板的「进公海」那段（11-04 P-界面-09，只给市场成员 / 市场管理）；别人 null 不摆 */
  公海?: 看板公海 | null;
  /** 主渠道清单（企业版渠道两层，11-08）；是不是两层看下面的「两层」，不看这里空不空 */
  主渠道们?: 主渠道行[];
  /** 企业版渠道两层（11-08）：开着时主渠道一个都还没有，也照样走「主渠道 + 子渠道」表单，不退回老的单个名字 */
  两层?: boolean; /** 渠道页的数按数据核算起始时间截了：链出去的名单带 ss=1（T-0422） */ 起算开?: boolean;
  /** 字典里启用着的运营策略（设置 → 字典 → 运营策略），没有默认项 */
  策略选项?: string[];
}) {
  const router = useRouter();
  const 我 = useMe();
  /** 哪一行的「⋯」正在就地问（停用 / 删除） */
  const [问着, set问着] = useState<{ id: string; 事: "停用" | "删除" } | null>(null);
  /** 这一行刚才没做成的原因：就地写在操作格里，几秒后收（不弹顶部提示） */
  const [行错, set行错] = useState<{ id: string; 话: string } | null>(null);
  const 行错计时 = useRef<ReturnType<typeof setTimeout> | null>(null);
  function 说行错(id: string, 话: string) {
    if (行错计时.current) clearTimeout(行错计时.current);
    set行错({ id, 话 });
    行错计时.current = setTimeout(() => set行错(null), 5000);
  }
  const b = useBusiness();
  /*
    列表统计跟看板时间段（员工反馈第 2 批 2D）：档放这里、看板和列表共用一个，看板上切，列表、抽屉、按主渠道合计跟着换。
    默认同看板：地址栏带着自定义就是自定义，不然「全部」（= 原来的列表）。没有看板（不是企业版）就一直是全部
  */
  const 地址参数 = useSearchParams();
  const [期, set期] = useState<档>(() => (看板段 ? 自定义 : 档自地址(地址参数.get("view"))));
  const 有期 = Boolean(看板底数) && 期 !== "全部";
  /** 停用了的主渠道：下面的子渠道一起算停用（主停用） */
  const 停用的主 = useMemo(() => new Set(主渠道们.filter((m) => !m.active).map((m) => m.id)), [主渠道们]);
  const 全部行 = useMemo(
    () => 原行.map((r) => ({
      ...r,
      ...(有期 ? { 统计: r.期统计 ? r.期统计[期] : r.统计 } : {}),
      ...(r.mainId && 停用的主.has(r.mainId) ? { 主停用: true } : {}),
    })),
    [原行, 有期, 期, 停用的主],
  );
  /* 时间胶囊摆在页头（UI-1226 第 1 条）：换档写地址栏的口径同看板——自定义要服务端现算走 router，三个预设只换地址 */
  const 路径 = usePathname();
  const [换着, 开换] = useTransition();
  const 显段 = 看板段 ?? 读日期段();
  const 写自定义 = (d: 日期段) => {
    const q = new URLSearchParams(地址参数.toString());
    q.set("view", 自定义);
    q.set("from", d.from);
    q.set("to", d.to);
    开换(() => router.replace(`${路径}?${q.toString()}`, { scroll: false }));
  };
  const 换档 = (v: 档) => {
    set期(v);
    if (v === 自定义) return 写自定义(显段);
    const q = new URLSearchParams(地址参数.toString());
    q.delete("from");
    q.delete("to");
    if (v === "全部") q.delete("view");
    else q.set("view", v);
    const qs = q.toString();
    window.history.replaceState(window.history.state, "", qs ? `${路径}?${qs}` : 路径);
  };
  /** 点数字进项目列表带的同一段创建时间（北京日）；全部 = null 不带 */
  const 时段 = 有期 ? 看板时段(期, new Date(), 看板段 ?? 读日期段()) : null;
  /* 自定义那一段在路上（看板在换、或这一段的数还没到）：表格出骨架，同看板，不拿「—」冒充没数 */
  const 等自定义 = 有期 && 期 === 自定义 && (换着 || 原行.some((r) => r.期统计 && !r.期统计.自定义));
  /*
    筛选条件都在本地：行已经全在手上了。
    记在这个标签页里（29R 推广，11-20）：点数字进项目 / 客户列表再回来、刷新，筛的还在；看板时间段跟地址栏走，不在这里记
  */
  const [kw, setKw] = useListKeep("list-keep:channels:kw", "");
  const [attr, setAttr] = useListKeep("list-keep:channels:attr", "");
  const [ownerId, setOwnerId] = useListKeep("list-keep:channels:owner", "");
  const [active, setActive] = useListKeep("list-keep:channels:active", "");
  const [creator, setCreator] = useListKeep("list-keep:channels:creator", "");
  const [主, set主] = useListKeep("list-keep:channels:main", "");
  const 两层 = 开两层;
  /** 统计按两层看（P-渠道-01 附.5）：按子渠道一行（原样）/ 按主渠道并成一行；只有两层时才有这个切换 */
  const [按主看, set按主看] = useListKeep("list-keep:channels:by-main", false);
  // 只管列表：总览按全部渠道算（T-1179）
  const rows = useMemo(() => 列表行(全部行, 主渠道们, { kw, attr, ownerId, active, creator, 主 }, 两层 && 按主看), [全部行, 主渠道们, kw, attr, ownerId, active, creator, 主, 两层, 按主看]);
  /** 每个主渠道下挂了几个渠道（主渠道管理里摆） */
  const 子渠道数 = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of 全部行) if (r.mainId) m.set(r.mainId, (m.get(r.mainId) ?? 0) + 1);
    return m;
  }, [全部行]);
  /**
   * 按主渠道看：筛过的子渠道按主渠道并行，数照 合并统计 加（转化率按分子分母重算、钱按币种加）；
   * 一个子渠道都没有的主渠道接在后面各出一行（迁移 118），按主渠道自己的负责人、属性、名字、状态筛
   */
  const 主行们 = useMemo(
    () => (两层 && 按主看 ? [...按主渠道汇总(rows, 主渠道们), ...只有主渠道的(主渠道们, new Set(子渠道数.keys()), { kw, attr, ownerId, active, creator, 主 })] : []),
    [两层, 按主看, rows, 主渠道们, 子渠道数, kw, attr, ownerId, active, creator, 主],
  );
  /** 页头计数：跟当前视图走——按子渠道 = 渠道个数，按主渠道 = 主渠道个数；都不带筛选 */
  const 头计数 = useMemo(
    () => (两层 && 按主看
      ? 按主渠道汇总(全部行, 主渠道们).length + 只有主渠道的(主渠道们, new Set(子渠道数.keys()), { kw: "", attr: "", ownerId: "", active: "", creator: "", 主: "" }).length
      : 全部行.length),
    [两层, 按主看, 全部行, 主渠道们, 子渠道数],
  );
  /** 从「按主渠道」那张表打开的主渠道编辑弹窗（能管渠道的人才有） */
  const [改主, set改主] = useState<主渠道编辑中 | null>(null);
  const 按id找主 = useMemo(() => new Map(主渠道们.map((m) => [m.id, m])), [主渠道们]);
  /** 这个渠道挂的主渠道叫什么（还没补挂的按渠道名称） */
  const 主名 = (r: Row) => (r.mainId ? 按id找主.get(r.mainId)?.name : null) ?? r.platform ?? r.name;
  const 开改主 = (id: string) => { const m = 按id找主.get(id); if (m) set改主(主渠道编辑初值(m)); };
  const 按名找主 = useMemo(() => new Map(主渠道们.map((m) => [m.name, m])), [主渠道们]);
  const [开主渠道, set开主渠道] = useState(false);
  /** 属性筛选：字典里的 + 表里实际出现的（停用了的旧属性也能筛出来） */
  const 筛选属性 = useMemo(() => [...new Set([...属性选项, ...全部行.map((r) => r.attr), ...主渠道们.map((m) => m.attr)].filter((x): x is string => Boolean(x)))], [属性选项, 全部行, 主渠道们]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [详情id, set详情id] = useListKeep<string | null>("list-keep:channels:drawer", null);
  /** 从行上「录投入」打开的：抽屉一开就展开录入表单 */
  const [先录, set先录] = useState(false);
  function 看详情(id: string, 录 = false) {
    set先录(录);
    set详情id(id);
  }
  const 详情 = 详情id ? 全部行.find((r) => r.id === 详情id) ?? null : null;
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  // 点外面不关、关前问一句、新建的草稿留在本机（2026-10-19 客户反馈，lib/form-guard.tsx）
  const 守 = useFormGuard({ open, form, 草稿键: editing ? `编辑渠道:${editing.id}` : "新建渠道", 编辑: !!editing, 关: () => { setOpen(false); setEditing(null); }, 忙: saving, afterOpenChange: 聚焦首项 });
  /** 只有一个人：渠道负责人那一列和筛选都不摆（审查 D2 / M3） */
  const 不问归属 = !ownerId && 列表不问归属(users, 全部行.map((r) => r.channelOwnerName));
  const 创建人们 = useMemo(() => [...new Set(全部行.map((r) => r.createdByName).filter((x): x is string => Boolean(x)))], [全部行]);
  // 自定义筛选（11-06）：搜索框固定；默认摆的和原来一样（属性、负责人、状态），「创建人」收在更多筛选
  // 两层（11-08）多了「主渠道」：「状态」默认也收进更多筛选，否则 1024 宽筛选行摆不下一行（e2e window-sizes 守着）；有值时照样外露
  const { 外露: 筛选外露, 更多按钮: 更多筛选按钮 } = useCustomFilters("channels", [
    ...(两层 ? [{ 键: "main", 名: "主渠道", 宽: 160, 默认外露: true, 有值: !!主, 渲染: (style: CSSProperties) => <FilterSelect style={style} aria-label="主渠道" placeholder="全部主渠道" allowClear popupMatchSelectWidth={false} value={主 || undefined} onChange={(v?: string) => set主(v ?? "")} options={主渠道们.filter((m) => m.active || 子渠道数.get(m.id)).map((m) => ({ value: m.id, label: m.active ? m.name : `${m.name}（已停用）` }))} /> }] : []),
    { 键: "attr", 名: "属性", 宽: 140, 默认外露: true, 有值: !!attr, 渲染: (style: CSSProperties) => <FilterSelect style={style} aria-label="属性" placeholder="全部属性" showSearch={false} allowClear value={attr || undefined} onChange={(v?: string) => setAttr(v ?? "")} options={筛选属性.map((x) => ({ value: x, label: x }))} /> },
    ...(!不问归属 ? [{ 键: "ownerId", 名: "渠道负责人", 宽: 160, 默认外露: true, 有值: !!ownerId, 渲染: (style: CSSProperties) => <FilterSelect style={style} aria-label="渠道负责人" placeholder="渠道负责人" allowClear popupMatchSelectWidth={false} value={ownerId || undefined} onChange={(v?: string) => setOwnerId(v ?? "")} options={成员选项(users)} /> }] : []),
    { 键: "active", 名: "状态", 宽: 130, 默认外露: !两层, 有值: !!active, 渲染: (style: CSSProperties) => <FilterSelect style={style} aria-label="状态" placeholder="全部状态" allowClear value={active || undefined} onChange={(v?: string) => setActive(v ?? "")} options={[{ value: "on", label: "已启用" }, { value: "off", label: "已停用" }]} /> },
    ...(!不问归属 ? [{ 键: "creator", 名: "创建人", 宽: 130, 默认外露: false, 有值: !!creator, 渲染: (style: CSSProperties) => <FilterSelect style={style} aria-label="创建人" placeholder="全部创建人" allowClear popupMatchSelectWidth={false} value={creator || undefined} onChange={(v?: string) => setCreator(v ?? "")} options={创建人们.map((x) => ({ value: x, label: x }))} /> }] : []),
  ]);
  /** 刚停用 / 恢复的那一行亮两秒（row-fresh） */
  const [亮行, set亮行] = useState<string[]>([]);
  const 亮计时 = useRef<ReturnType<typeof setTimeout> | null>(null);
  function 亮一下(id: string) {
    if (亮计时.current) clearTimeout(亮计时.current);
    set亮行([]);
    requestAnimationFrame(() => set亮行([id]));
    亮计时.current = setTimeout(() => set亮行([]), 2000);
  }
  /** 新建渠道表单里，属性、负责人哪几项是人自己动过的：没动过的才跟着选的主渠道带（迁移 118） */
  const 自己动过 = useRef(new Set<string>());
  function openForm(r: Row | null) {
    自己动过.current = new Set();
    setEditing(r);
    setOpen(true);
  }

  /**
   * 新建 / 编辑渠道的保存（g.save）：成败都在保存键里（SaveButton），不弹顶部提示；✓ 放完再关框（关框() 由 成了 调）。
   * 表单没填好：回原因，按钮里写「没保存上」，各项下面照旧标红。
   */
  async function onOk() {
    setSaving(true);
    try {
      let v;
      try {
        v = await form.validateFields();
      } catch (e) {
        if (isFormValidationError(e)) { 跳到第一处(form)(e); return { ok: false, error: "还有必填项没填" }; }
        throw e;
      }
      // 网断了 / 服务端抛错：同原来那句（结果不确定，先刷新确认再重试），写在保存键里
      const res = await saveChannel({
        id: editing?.id,
        版本: editing?.updatedAt,
        // 全称不让手填（P16）：服务端也照「渠道名称|来源」重拼，这里交一份一样的
        name: 拼全称(v.platform, v.source),
        phone: editing?.phone ?? null,
        remark: v.remark ?? null,
        channelOwnerId: v.channelOwnerId,
        attr: editing?.属性沿用 && !自己动过.current.has("attr") && 按名找主.get((v.platform ?? "").trim())?.attr ? "" : v.attr ?? "", // 沿用着没动过：交空，服务端照主渠道最新的走（T-1595）
        platform: v.platform ?? "",
        source: v.source ?? "",
        ...(两层 ? { strategies: (v.strategies as string[] | undefined) ?? [] } : {}),
        endDate: v.endDate ? (v.endDate as Dayjs).format("YYYY-MM-DD") : null,
        active: v.active !== false,
      }).catch((出错) => ({ ok: false as const, error: 动作出错话(出错, "保存失败，请刷新确认结果后重试") }));
      if (!res.ok) return res;
      守.存好了();
      router.refresh();
      return { ok: true };
    } finally {
      setSaving(false);
    }
  }

  type 数键 = "关联线索" | "有效线索" | "关联商机" | "关联订单" | "关联项目";
  // 列工厂对「按子渠道」「按主渠道」两种行都能用（只看 统计）
  const 数列 = <T extends 有统计,>(键: 数键, 说明: string, 标题: string = 键): 列<T> => ({
    title: 键 === "有效线索" ? (
      // 设计语言 C-A2 · C-新5：「—」和「0」意思不同，表头写个「?」说清；点「?」、键盘在「?」上按 Enter / 空格都不触发排序
      <span className="nowrap chan-th">
        {标题}
        {/* hover + focus 不用 click：触屏按下 pointerenter 延时开、抬起后 click 又切回关，闪一下就没（C-A1 3704 实操） */}
        <Tooltip trigger={["hover", "focus"]} title={<>「—」= 这批线索销售还没在线索验证里判过；「0」= 判过了、没有判有效的。<br />{说明}</>}>
          <span className="chan-dash-q" tabIndex={0} role="button" aria-label="「—」和「0」的区别" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); }}>?</span>
        </Tooltip>
      </span>
    ) : <Tooltip title={说明}><span className="nowrap">{标题}</span></Tooltip>, 列名: 标题, key: 键, width: 键 === "有效线索" ? 132 : 112, 最小宽: 键 === "有效线索" ? 124 : 键 === "关联线索" ? 84 : 76, align: "right",
    // 「有效线索」列 132：表头字 +「?」（16）+ 它点击区多出的 6 + 排序箭头 + 左右 14 内边距，Linux 字体下要 127（PR #413 排版闸门「字溢出」，原 120）
    // 带「?」的那列不要 antd 的「点击升序」提示：悬停时和「?」的说明叠成两个
    ...(键 === "有效线索" ? { showSorterTooltip: false } : {}),
    // 有效线索没判过（「—」）排在判过、0 条有效的后面（同看板，有效线索显示）
    sorter: (a, b2) => (键 === "有效线索" ? (有效线索显示(统计(a)) ?? -1) - (有效线索显示(统计(b2)) ?? -1) : 统计(a)[键] - 统计(b2)[键]),
    render: (_: unknown, r: T) => {
      if (无统计(r)) return 无; // 历史渠道没有统计：「—」不是 0（E-1186）
      const n = 统计(r)[键];
      // 关联线索不数已流失的：格子旁写「不含已流失 N 条」（E-578、E-585），样式同差额说明；0 条不写
      const 流 = 键 === "关联线索" ? 已流失话(统计(r).已流失) : null;
      const 格 = 数格(r, 键, n);
      return 流 ? <span className="chan-num-lost">{格}<span className="muted chan-lost-note" title={`${流}。${已流失公式}`}>{流}</span></span> : 格;
    },
  });
  const 数格 = <T extends 有统计,>(r: T, 键: 数键, n: number) => {
      // 有效线索（客户 11-18 第 10 题 A）：这批一条都没判过写「—」；判过了照实写，0 也写 0
      if (键 === "有效线索") {
        const 有效 = 有效线索显示(统计(r));
        return 有效 === null ? <Tooltip title="这批线索销售还没在线索验证里判过">{无}</Tooltip> : <span className="chan-num">{千分(有效)}</span>;
      }
      if (n <= 0) return 无;
      // 子渠道行带名单的（企业版）：数字点了去项目列表看这几条（11-11）；主渠道合计行没有名单，照旧只是个数
      const 名单 = 统计(r).名单;
      const id = (r as { id?: string }).id;
      if (!名单 || !id) return <span className="chan-num">{千分(n)}</span>;
      // 有效线索按线索验证的判定数（同看板），项目列表筛不出来：只给数
      if (不点开键.includes(键)) return <span className="chan-num">{千分(n)}</span>;
      // 选了时间段的商机、订单按到达时间数（同看板）：项目列表不按到达时间筛，点开看全部时间的，不出差额说明（对不上是口径不同，不是少了）
      if (有期 && 到达口径键.includes(键)) {
        const 阶 = 键 === "关联商机" ? "商机" : "订单";
        return <Tooltip title={`这段时间到${阶}的${起算开 ? "（起始时间之后的）" : ""} ${n} 个（同看板）；点开是这个渠道全部时间的${阶}，项目列表不按到达时间筛`}><Link href={链起算of(起算开)(数字链接(id, 键, 名单[键]))} className="chan-num">{千分(n)}</Link></Tooltip>;
      }
      // 差额说明放进悬停提示，两段各自能点（项目列表 / 公海页渠道名单）；全在公海的数字直接去公海页
      const 链 = <Link href={链起算of(起算开)(数字链接(id, 键, 名单[键], 时段))} className="chan-num">{千分(n)}</Link>;
      return 名单段(n, 名单[键])
        ? <Tooltip title={<RosterNote 总数={n} 名单={名单[键]} channelId={id} 键={键} 时段={时段} />}>{链}</Tooltip>
        : <Tooltip title={`在项目列表里看这 ${n} 条`}>{链}</Tooltip>;
  };
  /** 两个转化率列（10-30 B5）：分母 0 显示「—」，鼠标停上去看几个里有几个；口径见 channel-stats.ts 的 算转化 */
  const 转化列 = <T extends 有统计,>(键: "线索转商机" | "商机转订单", 标题: string, 说明: string): 列<T> => ({
    title: <Tooltip title={说明}><span className="nowrap">{标题}</span></Tooltip>, key: 键, width: 112, 最小宽: 104, align: "right",
    sorter: (a, b2) => (统计(a)[键].比例 ?? -1) - (统计(b2)[键].比例 ?? -1),
    render: (_: unknown, r: T) => {
      if (无统计(r)) return 无;
      const z = 统计(r)[键];
      return z.比例 === null ? 无 : <Tooltip title={`${z.分母} 个里 ${z.分子} 个`}><span className="chan-num">{转化率字(z.比例)}</span></Tooltip>;
    },
  });
  /**
   * MQL 合格率（市场判定，E-951 / T-0098）：开关开着才有这一列（关着列和列名都和原来一模一样）。
   * = 判合格 ÷ 判过（未判不进分母），一条没判「—」；和看板同一个算法函数（channel-stats.ts 市场合格率），主渠道行 = 子渠道按条数合起来再算，不平均比率。
   * 和「SQL 有效率（销售验证）」各算各的、不折算；起算后才有，之前不回溯
   */
  const 判开 = 看板底数?.市场判定开 === true;
  const 收列查询 = "(min-width: 1200px) and (max-width: 1599px)";
  const 市场列 = <T extends 有统计,>(说明: string): 列<T> => ({
    title: <Tooltip title={说明}><span className="nowrap">MQL 合格率</span></Tooltip>, 列名: "MQL 合格率", key: "市场合格率", width: 110, 最小宽: 102, align: "right",
    sorter: (a, b2) => (市场合格率(统计(a)) ?? -1) - (市场合格率(统计(b2)) ?? -1),
    render: (_: unknown, r: T) => {
      if (无统计(r)) return 无;
      const s = 统计(r);
      const 率 = 市场合格率(s);
      return 率 === null ? <Tooltip title="还没有市场判过的线索（开关打开前的线索不判、不回溯）">{无}</Tooltip> : <Tooltip title={`${s.市场判过 ?? 0} 条里 ${s.市场判合格 ?? 0} 条判合格`}><span className="chan-num">{百分(率)}</span></Tooltip>;
    },
  });
  /**
   * SQL 有效率（销售验证，T-0098）：开关开着才有，和 MQL 合格率相邻并列；= 判有效 ÷ 已判定，用看板「有效率」同一个除法（review/metrics.ts SQL有效率）。
   * 一条没判「—」；主渠道行 = 子渠道的有效线索、已判定分别加起来再算，不平均比率
   */
  const SQL列 = <T extends 有统计,>(说明: string): 列<T> => ({
    title: <Tooltip title={说明}><span className="nowrap">SQL 有效率</span></Tooltip>, 列名: "SQL 有效率", key: "SQL有效率", width: 110, 最小宽: 102, align: "right",
    sorter: (a, b2) => (SQL有效率(统计(a)) ?? -1) - (SQL有效率(统计(b2)) ?? -1),
    render: (_: unknown, r: T) => {
      if (无统计(r)) return 无;
      const s = 统计(r);
      const 率 = SQL有效率(s);
      return 率 === null ? <Tooltip title="这批线索销售还没在线索验证里判过">{无}</Tooltip> : <Tooltip title={`${s.已判定} 条里 ${s.有效线索} 条判有效`}><span className="chan-num">{百分(率)}</span></Tooltip>;
    },
  });
  const 本位 = (x: { 币种: string; 合计: number }[]) => x.find((y) => y.币种 === b.currency)?.合计 ?? 0;
  const 钱列 = <T extends 有统计,>(键: "累计成交" | "当前投入", 说明: string): 列<T> => ({
    title: <Tooltip title={说明}><span className="nowrap">{键}</span></Tooltip>, 列名: 键, key: 键, width: 112, 最小宽: 100, align: "right",
    // 排序只看本位币那一份（不换汇）
    sorter: (a, b2) => 本位(统计(a)[键]) - 本位(统计(b2)[键]),
    render: (_: unknown, r: T) => {
      if (无统计(r) || !统计(r)[键].length) return 无;
      const 待核 = 键 === "累计成交" ? 待核旁注(统计(r).累计成交待核 ?? 0) : "";
      return (
        <span className="chan-num-money">
          <span className="chan-num nowrap">{合计文字(统计(r)[键], b.currency)}</span>
          {待核 && <span className="muted chan-num-note" title={`${合计文字(统计(r)[键], b.currency)}，${待核}`}>{待核}</span>}
        </span>
      );
    },
  });

  /** 产出比平均值 / 最高值 / 最低值（显示产出比分布 打开才摆）：同一个「渠道名称」下各来源的产出比，抽屉里也用 */
  const 分布 = useMemo(() => {
    const m = new Map<string, ReturnType<typeof 产出比分布>>();
    if (!显示产出比分布) return m;
    const 组 = new Map<string, 渠道统计[]>();
    for (const r of 全部行) {
      const k = r.mainId ?? r.platform ?? r.name; // 按主渠道编号归组：打码后两个主渠道名可能一样
      (组.get(k) ?? 组.set(k, []).get(k)!).push(统计(r));
    }
    for (const [k, v] of 组) m.set(k, 产出比分布(v));
    return m;
  }, [全部行]);
  const 分布说明 = { 平均: "简单平均，不按投入加权", 最高: "取最高的那个", 最低: "取最低的那个" } as const;
  const 分布列: 列<Row>[] = 显示产出比分布
    ? (["平均", "最高", "最低"] as const).map((k) => ({
        列名: `产出比${k}值`,
        title: (
          <Tooltip title={`同一个渠道名称下各来源的投入产出比，${分布说明[k]}；没录投入、混了币种的来源不算`}>
            <span className="nowrap">产出比{k}值</span>
          </Tooltip>
        ),
        key: `产出比${k}`, width: 128, align: "right" as const, 默认: false,
        sorter: (a: Row, b2: Row) => (分布.get(a.mainId ?? a.platform ?? a.name)?.[k] ?? -1) - (分布.get(b2.mainId ?? b2.platform ?? b2.name)?.[k] ?? -1),
        render: (_: unknown, r: Row) => {
          const 名 = r.platform ?? r.name;
          const d = 分布.get(r.mainId ?? 名);
          return d ? (
            <Tooltip title={`「${名}」下 ${d.个数} 个来源能算产出比`}>
              <span className="chan-num">{d[k]}</span>
            </Tooltip>
          ) : (
            <Tooltip title={`「${名}」下的来源都还算不了产出比`}>{无}</Tooltip>
          );
        },
      }))
    : [];

  /** 关联线索、有效线索各成一列（客户 11-18 第 10 题选 A），每行一样也不合 */
  const 线索说明 = `这个渠道的${b.customer}名下，在线索阶段、没流失的项目（不含已流失）；这段时间新建、现在已进商机或订单的，也不在这里（${已流失公式}）`;
  /** 选了时段时商机按进商机的时间数（E-578：客户以为是这段时间建的项目，实际会出现别人建的老项目）；没选时段照旧 */
  const 商机说明 = 有期 ? "按进商机的时间算：这段时间里进商机的项目，不看谁建的、哪天建的" : "眼下在商机阶段的项目";
  /** 有效线索：同看板「有效线索」（审核 11-18 统计 P1-3） */
  const 有效说明 = "线索验证里销售判了「有效」的，和上面看板的「有效线索」同一个数；判无效、还没判的不算，这批一条都没判过显示「—」";

  const 市场说明 = "MQL 合格率（市场判定）：市场判定判「合格」的线索 ÷ 市场判过的线索（未判的不算）；和「SQL 有效率」各算各的、不折算；开关打开后才起算，之前的不回溯";
  const 销售说明 = "SQL 有效率（销售验证）：线索验证里判「有效」的线索 ÷ 判过有效或无效的线索（没判的不算）；和「MQL 合格率」各算各的、不折算";

  /** 渠道名下那一行淡字：主渠道（和渠道名不同才写）· 负责人 */
  const 副行 = (r: Row) => [两层 && 主名(r) !== r.name ? 主名(r) : "", 不问归属 ? "" : r.channelOwnerName].filter(Boolean).join(" · ");
  /** 渠道名一列的宽：按最长的名字估（名字宽），最窄 180、最宽 名字最宽 */
  const 名列宽 = Math.min(名字最宽, Math.max(180, ...全部行.map((r) => 名字宽(r.name))));

  /**
   * ch.toggle：停用在「⋯」那里就地确认一次（启用不问）；成了行原地变灰、名字下面那行写「已停用」，亮一下，不弹顶部提示。
   * 没成：原因就地写在这一行的操作格里（行错），几秒后收。
   */
  async function 切停用(r: Row) {
    const res = await toggleChannel(r.id, !r.active);
    if (!res.ok) {
      说行错(r.id, res.error);
      return res;
    }
    router.refresh();
    亮一下(r.id);
    return { ok: true };
  }
  async function 删渠道(r: Row) {
    const res = await deleteChannel(r.id);
    if (!res.ok) {
      说行错(r.id, res.error);
      return res;
    }
    router.refresh();
    return { ok: true };
  }

  const 列表: 列<Row>[] = [
    {
      /*
        渠道名一列、渠道属性一列（11-01 用户：「把名字和公域引流这个分开显示……然后所有列都要一行显示」）：
        名字一行不折，列宽按最长的名字估（名字宽）；再长也只到 名字最宽，超出的省略、悬停看全称。停用的写在名字下面那行（T-1654：属性列在 1024～1599 默认收起，放那里看不见）
      */
      title: "渠道", key: "name", dataIndex: "name", width: 名列宽, 最小宽: 判开 ? 140 : 156, 常驻: true,
      render: (v: string, r) => {
        const 按钮 = <button type="button" className={`link-plain link-strong chan-name${r.历史专用 || (判开 && r.余额?.some((x) => x.低)) ? " chan-shrink" : ""}`} title={v} aria-label={`${v} 的详情`} aria-haspopup="dialog" onClick={() => 看详情(r.id)}>{v}</button>;
        // 余额列在 1200–1599 宽默认收起（市场判定开着时），收起时低余额标到名字旁（显隐在 chan-default-cols.css）
        const 低标 = 判开 && !无统计(r) && r.余额?.some((x) => x.低);
        const 名行 = r.历史专用 ? (
          <span className="chan-tags">
            {按钮}
            <Tooltip title="历史专用：只承载历史客户，不进按渠道的统计"><Tag>历史专用</Tag></Tooltip>
          </span>
        ) : 低标 ? (
          <span className="chan-tags">
            {按钮}
            <Tag color="error" className="chan-bal-tag chan-low-mini">余额低</Tag>
          </span>
        ) : 按钮;
        const 下行 = [启用着(r) ? "" : r.active ? 渠道状态文字(r) : "已停用", 副行(r)].filter(Boolean).join(" · ");
        return 下行 ? <>{名行}<span className="chan-sub muted" title={下行}>{下行}</span></> : 名行;
      },
    },
    {
      title: "渠道属性", key: "attr", 默认态按宽收: true, dataIndex: "attr", width: 96, 最小宽: 判开 ? 72 : 84,
      render: (v: string, r) => (v ? (
        <span className="chan-tags chan-attr">
          <Tag>{v}</Tag>
        </span>
      ) : 无),
    },
    数列<Row>("关联线索", 线索说明),
    { ...数列<Row>("有效线索", 有效说明), 默认: false },
    ...(判开 ? [市场列<Row>(市场说明), SQL列<Row>(销售说明)] : []),
    数列<Row>("关联商机", 商机说明),
    数列<Row>("关联订单", "眼下在订单阶段的项目"),
    { ...转化列<Row>("线索转商机", "线索→商机", "从线索起步的项目里，后来到过商机（含已进订单）的占几成；退回去的也算到过。导入时直接落在商机、订单的不算在里面，也不算系统补建的"), 默认: false },
    { ...转化列<Row>("商机转订单", "商机→订单", "到过商机的项目里，现在在订单的占几成，划出订单的不算；导入时直接落在订单的不算在里面，也不算系统补建的"), 默认: false },
    // 1366 宽放得下（规则 G）：关联项目、创建日期、累计运营天数默认收进「列」里，要看再勾
    { ...数列<Row>("关联项目", "这个渠道带来的全部项目，各阶段都算"), 默认: false },
    钱列<Row>("累计成交", "订单阶段、不是异常状态的项目金额；按币种分开写，不换汇"),
    { ...钱列<Row>("当前投入", "在渠道详情里录的投入合计"), 默认态按宽收: true }, 余额列<Row>(b.currency, 无, 无统计),
    {
      title: <Tooltip title="累计成交 ÷ 当前投入"><span className="nowrap">投入产出比</span></Tooltip>, 列名: "投入产出比", key: "产出比", width: 100, 最小宽: 92, align: "right",
      sorter: (a, b2) => (统计(a).产出比 ?? -1) - (统计(b2).产出比 ?? -1),
      render: (_: unknown, r: Row) => {
        if (无统计(r)) return 无;
        const s = 统计(r);
        return s.产出比 === null ? <Tooltip title={s.产出比说明}>{无}</Tooltip> : <span className="chan-num">{s.产出比}</span>;
      },
    },
    ...分布列,
    ...(两层
      ? [{
          title: "运营策略", key: "strategies", width: 160, 默认: false, ellipsis: true,
          render: (_: unknown, r: Row) => (r.strategies?.length ? <span>{r.strategies.join("、")}</span> : 无),
        } as 列<Row>]
      : []),
    { title: "创建日期", key: "createdAt", dataIndex: "createdAt", width: 116, 默认: false, sorter: (a, b2) => a.createdAt.localeCompare(b2.createdAt), render: (v: string) => <span className="muted nowrap">{fmtDate(v)}</span> },
    {
      title: <Tooltip title="从创建日期到结束日期；没填结束日期就算到今天">累计运营天数</Tooltip>, 列名: "累计运营天数", key: "累计运营天数", width: 116, align: "right", 默认: false,
      sorter: (a, b2) => 统计(a).累计运营天数 - 统计(b2).累计运营天数,
      render: (_: unknown, r: Row) => (r.历史专用 ? 无 : <span className="chan-num nowrap">{统计(r).累计运营天数} 天</span>),
    },
    ...(不问归属 ? [] : [{ title: "负责人", key: "channelOwnerName", dataIndex: "channelOwnerName", width: 120, 最小宽: 104, 默认: false, render: (v: string) => <UserCell name={v} size={24} /> }]),
    { title: "结束日期", key: "endDate", dataIndex: "endDate", width: 116, 默认: false, render: (v: string | null) => (v ? <span className="nowrap">{fmtDate(v)}</span> : 无) },
    // 创建人、备注是辅助列：一行省略照旧（ellipsis 下 antd 自己给字符串格子写 title，悬停看全）
    { title: "创建人", key: "createdByName", dataIndex: "createdByName", width: 110, 默认: false, ellipsis: true, render: (v: string | null) => v ?? 无 },
    // 备注照旧折行写完（11-04 用户：「除了备注，备注信息有时候过多」）
    { title: "备注", key: "remark", dataIndex: "remark", width: 200, 默认: false, 折行: true, render: (v: string | null) => v ?? 无 },
    ...(!能录 && !能管 ? [] : [{
      /* 整行点开详情（UI-1226 第 4 条），行上只给能录投入的留「录投入」；编辑、停用、删除收进「⋯」。
         删除（设计语言 C-A2，规则「确认」）：删了找不回来，红字 + 前面一条分隔线，确认方式不变（P-界面-40） */
      title: "", key: "act", width: 能录 ? 124 : 72, 常驻: true, fixed: "right" as const,
      render: (_: unknown, r: Row) => {
        const 删因 = 删不了(r, b.customer);
        const 菜单: NonNullable<MenuProps["items"]> = [
          { key: "edit", label: "编辑", onClick: () => openForm(r) },
          r.主停用
            // 主渠道停了：这里开关不管用（开了也选不到），灰掉、写去哪里启用
            ? {
                key: "toggle",
                disabled: true,
                label: (
                  <div>
                    <div>启用</div>
                    <div className="muted chan-menu-note">主渠道「{主名(r)}」已停用，先到「主渠道」里启用</div>
                  </div>
                ),
              }
            : {
                key: "toggle",
                label: r.active ? "停用" : "启用",
                onClick: () => (r.active ? set问着({ id: r.id, 事: "停用" }) : void 切停用(r)),
              },
          { type: "divider" as const },
          {
            key: "delete",
            danger: true,
            disabled: Boolean(删因),
            label: 删因 ? (
              <div>
                <div>删除</div>
                <div className="muted chan-menu-note">{删因}</div>
              </div>
            ) : "删除",
            onClick: () => set问着({ id: r.id, 事: "删除" }),
          },
        ];
        const 问这行 = 问着?.id === r.id ? 问着.事 : null;
        return (
          // 确认条、报错里的字点了不算点这一行
          <span className="ch-act" onClick={(e) => e.stopPropagation()}>
          <Space size={2}>
            {能录 && (
              // D09：行内动作一种样式——文字按钮、不带框，只靠 .row-act（L-B 定的款，globals.css），不自己设 type
              <Button className="row-act" aria-label={`给 ${r.name} 录投入`} size="small" onClick={() => 看详情(r.id, true)}>录投入</Button>
            )}
            {能管 && (
              <Dropdown trigger={["click"]} menu={{ items: 菜单, onClick: ({ domEvent }) => domEvent.stopPropagation() }}>
                <Button className="row-act" aria-label={`更多操作 ${r.name}`} type="text" size="small" icon={<MoreOutlined />} />
              </Dropdown>
            )}
          </Space>
          {/* 确认从「⋯」处长出来，盖在这一行右端（列窄，放不下就往左盖），不弹框 */}
          {问这行 && (
            <span className="ch-act-ask" ref={露出来}>
              <InlineConfirm
                开
                set开={(v) => { if (!v) set问着(null); }}
                问={问这行 === "停用" ? "停用后新线索里选不到" : 两层 && r.mainId && r.name === 主名(r) ? "只删这个子渠道，同名主渠道留着" : "删除这个渠道？"}
                是={问这行}
                中性={问这行 === "停用"}
                做={() => (问这行 === "停用" ? 切停用(r) : 删渠道(r))}
              >
                <span />
              </InlineConfirm>
            </span>
          )}
          {行错?.id === r.id && <span className="ch-act-err" role="alert" title={行错.话}>{行错.话}</span>}
          </span>
        );
      },
    } as 列<Row>]),
  ];

  /** 按主渠道看的列：只摆能相加的统计；点主渠道名 = 回到按子渠道、筛这个主渠道 */
  const 主名列宽 = Math.min(名字最宽, Math.max(180, ...主行们.map((r) => 名字宽(r.name) + (r.历史 || !r.active ? 84 : 0))));
  const 主列表: 列<主渠道汇总>[] = [
    {
      title: "主渠道", key: "name", dataIndex: "name", width: 主名列宽, 最小宽: 判开 ? 140 : 156, 常驻: true,
      render: (v: string, r) => (
        <>
        {/* 名字可缩、标签不缩：超长主渠道名省略，「历史渠道」「已停用」不被挤出格子（1024 宽量过） */}
        <span className="chan-tags" style={{ display: "flex", alignItems: "center", flexWrap: "nowrap", minWidth: 0, maxWidth: "100%" }}>
          {r.mainId && r.子渠道数 === 0 ? (
            // 一个子渠道都没有：底下没东西可看，点名字就是编辑这个主渠道（能管的人）；别人只看名字
            能管 ? <button type="button" className="link-plain link-strong chan-name chan-shrink" title={`${v}：还没有子渠道，点开编辑`} onClick={() => 开改主(r.mainId!)}>{v}</button>
              : <span className="chan-name chan-shrink" title={`${v}（还没有子渠道）`}>{v}</span>
          ) : r.mainId ? (
            <button type="button" className="link-plain link-strong chan-name" style={{ minWidth: 0 }} title={`${v}：看底下的子渠道`} onClick={() => { set主(r.mainId!); set按主看(false); }}>{v}</button>
          ) : (
            <span className="chan-name" style={{ minWidth: 0 }} title={`${v}（还没挂到主渠道上）`}>{v}</span>
          )}
          {r.历史 && <Tag style={{ margin: 0, flex: "none" }} title="历史专用：只承载历史客户，新数据不能选，也不进按渠道的统计">历史专用</Tag>}
          {!r.active && <Tag style={{ margin: 0, flex: "none" }}>已停用</Tag>}
        </span>
        {!不问归属 && r.负责人id && <span className="chan-sub muted">{r.负责人 ?? "已不在的成员"}</span>}
        </>
      ),
    },
    // 主渠道自己的渠道属性（= 获客方式）、负责人（迁移 118）：和按子渠道那张表同名同位——属性紧跟名字、负责人靠后
    {
      title: <Tooltip title="主渠道自己的渠道属性，即获客方式；下面的子渠道没单独填时沿用"><span className="nowrap">渠道属性</span></Tooltip>, 列名: "渠道属性", key: "属性", 默认态按宽收: true, dataIndex: "属性", width: 96, 最小宽: 84, ellipsis: true,
      render: (v: string | null) => (v ? <Tag className="chan-attr" title={v}>{v}</Tag> : 无),
    },
    { title: "子渠道数", key: "子渠道数", dataIndex: "子渠道数", width: 96, 最小宽: 84, align: "right", sorter: (a, b2) => a.子渠道数 - b2.子渠道数, render: (v: number) => <span className="chan-num">{千分(v)}</span> },
    数列<主渠道汇总>("关联线索", `${线索说明}；这个主渠道下各子渠道加起来`),
    { ...数列<主渠道汇总>("有效线索", `${有效说明}；这个主渠道下各子渠道加起来`), 默认: false },
    ...(判开 ? [市场列<主渠道汇总>(`${市场说明}；这个主渠道下各子渠道的条数加起来再算，不是把比例平均`), SQL列<主渠道汇总>(`${销售说明}；这个主渠道下各子渠道的条数加起来再算，不是把比例平均`)] : []),
    数列<主渠道汇总>("关联商机", 商机说明),
    数列<主渠道汇总>("关联订单", "眼下在订单阶段的项目"),
    { ...转化列<主渠道汇总>("线索转商机", "线索→商机", "各子渠道的分子、分母分别加起来再算，不是把比例平均；不算系统补建的"), 默认: false },
    { ...转化列<主渠道汇总>("商机转订单", "商机→订单", "各子渠道的分子、分母分别加起来再算，不是把比例平均；不算系统补建的"), 默认: false },
    { ...数列<主渠道汇总>("关联项目", "这个主渠道下各子渠道带来的全部项目"), 默认: false },
    钱列<主渠道汇总>("累计成交", "各子渠道加起来；按币种分开写，不换汇"),
    { ...钱列<主渠道汇总>("当前投入", "各子渠道录的投入加起来"), 默认态按宽收: true },
    {
      title: <Tooltip title="合起来的累计成交 ÷ 合起来的当前投入"><span className="nowrap">投入产出比</span></Tooltip>, 列名: "投入产出比", key: "产出比", width: 100, align: "right",
      sorter: (a, b2) => (统计(a).产出比 ?? -1) - (统计(b2).产出比 ?? -1),
      render: (_: unknown, r) => {
        if (无统计(r)) return 无;
        const s = 统计(r);
        return s.产出比 === null ? <Tooltip title={s.产出比说明}>{无}</Tooltip> : <span className="chan-num">{s.产出比}</span>;
      },
    },
    ...(不问归属 ? [] : [{
      title: <Tooltip title="主渠道自己的负责人；换人不影响下面的子渠道和已有客户"><span className="nowrap">负责人</span></Tooltip>, 列名: "负责人", key: "负责人", dataIndex: "负责人", width: 120, 最小宽: 104, 默认: false,
      render: (_: unknown, r: 主渠道汇总) => (r.负责人id ? <UserCell name={r.负责人 ?? "已不在的成员"} size={24} /> : 无),
    } as 列<主渠道汇总>]),
    // 行尾「编辑」：改这个主渠道的名字、负责人、渠道属性（能管渠道的人才有；还没补挂主渠道的老渠道那几行没有）
    ...(能管 ? [{
      title: "", key: "act", width: 72, 常驻: true, fixed: "right",
      render: (_: unknown, r: 主渠道汇总) => (r.mainId ? <Button className="row-act" aria-label={`编辑主渠道 ${r.name}`} size="small" onClick={() => 开改主(r.mainId!)}>编辑</Button> : null),
    } as 列<主渠道汇总>] : []),
  ];

  /** 整列都没数的列默认收起（列设置里能开，UI-1226 第 4 条）。按全部渠道、「全部」时段看，不跟筛选和时段，免得列跳；一个渠道都没有时不收 */
  const 空列 = new Set<string>();
  if (全部行.length > 0) {
    // 原行的 统计 是全部时段的；全部行 会换成当前档的
    const 全期 = new Map(原行.map((r) => [r.id, r.统计]));
    const 全期行 = 全部行.map((r) => ({ ...r, 统计: 全期.get(r.id) }));
    const 没数 = (键: string, 有: (r: Row) => unknown) => { if (!全期行.some(有)) 空列.add(键); };
    const 有统计行 = (有: (s: 渠道统计) => unknown) => (r: Row) => !无统计(r) && 有(统计(r));
    没数("关联线索", 有统计行((s) => s.关联线索 > 0 || s.已流失));
    没数("关联商机", 有统计行((s) => s.关联商机 > 0));
    没数("关联订单", 有统计行((s) => s.关联订单 > 0));
    没数("累计成交", 有统计行((s) => s.累计成交.length));
    没数("当前投入", 有统计行((s) => s.当前投入.length));
    没数("产出比", 有统计行((s) => s.产出比 !== null));
    没数("市场合格率", 有统计行((s) => 市场合格率(s) !== null));
    没数("SQL有效率", 有统计行((s) => SQL有效率(s) !== null));
    没数("attr", (r) => r.attr);
    if (!主渠道们.some((m) => m.attr) && 空列.has("attr")) 空列.add("属性");
  }
  const 收空 = <C extends { key?: unknown }>(列们: C[]) => 列们.map((c) => (空列.has(String(c.key)) ? { ...c, 默认: false } : c));

  /* 768–1199（T-1096）：默认摆的列不多过 1366，次要列收进「列」里要看再勾；筛不出东西时不铺空表头，只留一句话。手机一个渠道一张卡，能按函数排的列改由卡片上方的排序钮排 */
  const { 窄, 收次要 } = useMobile收次要();
  const 主手机 = useMobileSort(收空(收次要(主列表)), 主行们);
  const 子手机 = useMobileSort(收空(收次要(列表)), rows);

  /** 表单下拉：字典里启用的 + 正在编辑的这条原来的属性（后来停用了也照旧能留着） */
  const 表单属性 = editing?.attr && !属性选项.includes(editing.attr) ? [...属性选项, editing.attr] : 属性选项;
  /** 运营策略下拉：字典里启用的 + 这条原来就有的（后来停用了也照旧留着） */
  const 表单策略 = [...new Set([...策略选项, ...(editing?.strategies ?? [])])];
  /** 主渠道候选：启用的；编辑时原来挂的那个停用了也列上 */
  const 主候选 = 主渠道们.filter((m) => m.active || m.id === editing?.mainId).map((m) => m.name);
  const 填的主 = ((Form.useWatch("platform", form) as string | undefined) ?? "").trim();
  const 选的主 = 填的主 ? 按名找主.get(填的主) ?? null : null;
  const 原子 = editing ? 编辑初值(editing).source : "";
  const 主没动 = Boolean(editing && 选的主 && editing.mainId === 选的主.id);
  /** 选的主渠道不设子渠道：子渠道锁住留空；编辑老渠道、主渠道没换、原来就有子渠道的照留（服务端同一个口径） */
  const 锁子 = 两层 && Boolean(选的主 && !选的主.allowSub);
  const 主提示 = !两层 || !填的主
    ? undefined
    : !选的主
      ? `保存时新建主渠道「${填的主}」`
      : !选的主.active && !主没动
        ? `主渠道「${填的主}」已停用，换一个或先到「主渠道」里启用`
        : undefined;

  /* 统计按两层看（P-渠道-01 附.5）：看板 + 列表一起切 */
  const 口径钮 = 两层 ? (
    <Segmented
      aria-label="统计口径"
      value={按主看 ? "主" : "子"}
      onChange={(v) => set按主看(v === "主")}
      options={[{ value: "子", label: "按子渠道" }, { value: "主", label: "按主渠道" }]}
    />
  ) : null;
  /* 总览按全部渠道算（去掉历史专用），不跟筛选；记住同一份数组，筛选时总览不重算、不重画动画 */
  const 总览行 = useMemo(() => 全部行.filter((r) => !r.历史专用), [全部行]);
  const 列表时段说明 = 有期 ? "项目、线索按这段时间新建的算；商机、订单、成交按到达该阶段的时间算（同看板），点开商机、订单看全部时间的；投入按投入日期；累计运营天数不分时段。在页头切换" : "全部时间；在页头切换时段";
  const 没筛到 = (行数: number) => (全部行.length > 0 && 行数 === 0 && !等自定义 ? <FilterEmpty /> : undefined);
  // 待认领（E-564）不进任何一格统计，在这一行说一句有多少没算；按筛过的行加
  const 待认领合计 = rows.reduce((n, r) => n + (统计(r).待认领 ?? 0), 0);
  /* 看板 + 下面一行写明列表按哪一段算（2D）：看板可能很高，滚到列表时看不到看板上的档，这一行贴着表格说 */
  const 看板块 = 看板底数 && 全部行.length > 0 ? (
      <ChannelDash 创成={创成} 渠道们={总览行} 底数={看板底数} 主渠道们={主渠道们.filter((m) => !是历史渠道(m.category))} 按主看={两层 && 按主看} 段={看板段} 期={期} 换着={换着} 公海={公海} 筛了负责人={false} 能录={能录} 看详情={看详情} 取名单={取名单} />
  ) : undefined;
  /* 设计语言 C-A2 · C3：统计说明在表格那一块最上面「渠道（N）· 统计：本月 · …」，时段换了跟着写；按哪种时间算那句长话进「?」悬停（触屏点开） */
  const 列表头 = 看板块 ? (
      <div className="chan-period-note chan-list-head" data-testid="chan-period-note">
        <b className="section-title">{两层 && 按主看 ? "主渠道" : "渠道"}<span className="card-count">（{(两层 && 按主看 ? 主行们.length : rows.length).toLocaleString("zh-CN")}）</span></b>
        <span className="chan-period-label">· 统计：{时段字(期, 时段)}</span>
        {待认领合计 > 0 && <span className="chan-period-label" data-testid="chan-pending-note" title={`另有 ${待认领合计.toLocaleString("zh-CN")} 个待认领的项目没算进上面的数（11-17 补建后没人接手的）`}>· 另有 {待认领合计.toLocaleString("zh-CN")} 个待认领没算在内</span>}
        <Tooltip trigger={["hover", "focus"]} title={<span className="chan-period-hint">{列表时段说明}</span>}>
          <span className="chan-dash-q" tabIndex={0} role="button" aria-label="列表按哪段时间算">?</span>
        </Tooltip>
      </div>
  ) : undefined;

  /* 渠道页一次就把行全拿下来了（没有服务端分页），所以筛在本地做；按主渠道看时筛的还是子渠道，筛完再并 */
  const 筛选条 = (
    <Space wrap size={[10, 10]}>
      <Input
        className="chan-kw"
        placeholder="搜名称、属性"
        prefix={<SearchOutlined style={{ color: "var(--text-muted)" }} />}
        value={kw}
        allowClear
        onChange={(e) => setKw(e.target.value)}
      />
      {筛选外露}
      {更多筛选按钮}
      <ResetFilters 显示={Boolean(kw || attr || ownerId || active || creator || 主)} onClick={() => { setKw(""); setAttr(""); setOwnerId(""); setActive(""); setCreator(""); set主(""); }} />
    </Space>
  );

  return (
    <起算开Provider 开={起算开}><>
      <PageHead
        title="渠道"
        titleAside={
          // 页头一行（UI-1226 第 1 条）：标题、数、子 / 主渠道胶囊、时间胶囊；右边主钮
          <>
            <span className="page-count" aria-label={两层 && 按主看 ? `共 ${头计数} 个主渠道` : `共 ${头计数} 个渠道`}>{头计数}</span>
            {口径钮}
            {看板底数 && 全部行.length > 0 && (
              <>
                <Segmented value={期} onChange={(v) => 换档(v as 档)} options={[...周期们, 自定义]} aria-label="统计周期" />
                {期 === 自定义 && <CustomRangePicker 段={显段} 改={写自定义} />}
              </>
            )}
          </>
        }
        extra={
          <>{取归属 && <CreditList 取={取归属} />}{能管 && (
            <Space size={8} wrap>
              {两层 && <Button onClick={() => set开主渠道(true)}>主渠道</Button>}
              <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm(null)}>
                新建渠道
              </Button>
            </Space>
          )}</>
        }
      />

      <div className="chan-list wmod-page">
      {两层 && 按主看 ? (
        <DataList<主渠道汇总>
          页="channels-main" 空表藏头
          // 横滚停在最左时表头不被钉住的操作列压成半截（C-新6），多出来的宽给「渠道属性」
          补宽列="属性"
          替表格={没筛到(主行们.length)}
          // 开关开着多了两列：1200–1599 宽默认态把「渠道属性」「当前投入」收起（页面级 CSS chan-mid-hide），放得下；关着不传 = 和原来一样
          默认态按宽收={判开 ? { 类: "chan-mid-hide", 查询: 收列查询 } : undefined}
          缩列查询={判开 || 窄 ? "(min-width: 768px)" : undefined}
          // 进详情再回来、刷新：第几页、横滚还原（29R 推广）
          回来还原
          空库={全部行.length === 0 && 主渠道们.length === 0}
          列={主手机.列}
          行={主手机.行}
          排序={主手机.排序}
          手机卡={全列手机卡(主手机.列, { 名: "name", 操作: 能管 ? "act" : undefined, 收默认藏: true })}
          行类={(r) => (r.active ? undefined : "row-off")}
          汇总={看板块}
          表头={列表头} 白底="分块" 筛选在表头下
          加载中={等自定义}
          空态={{ title: "还没有渠道", hint: "先建主渠道和子渠道，这里按主渠道把各子渠道的数加起来。" }}
          筛选={筛选条}
        />
      ) : (
      <DataList<Row>
        页="channels" 空表藏头
        // 横滚停在最左时「关联订单」这类表头不被钉住的操作列和渐隐压成半截（C-新6），多出来的宽给「渠道属性」
        补宽列="attr"
        替表格={没筛到(rows.length)}
        默认态按宽收={判开 ? { 类: "chan-mid-hide", 查询: 收列查询 } : undefined}
        // UI-04（2-一-2d）：1200 以上框放不下各列时，写了 最小宽 的列一起收窄到刚好放下，负责人不被推到钉住的操作列底下
        缩列查询="(min-width: 768px)"
        // 进详情再回来、刷新：第几页、勾选、横滚还原（29R 推广）
        回来还原
        空库={全部行.length === 0}
        列={子手机.列}
        行点击={(r) => 看详情(r.id)}
        行={子手机.行}
        排序={子手机.排序}
        手机卡={全列手机卡(子手机.列, { 名: "name", 操作: !能录 && !能管 ? undefined : "act", 收默认藏: true })}
        亮={亮行}
        行类={(r) => (启用着(r) ? undefined : "row-off")}
        汇总={看板块}
          表头={列表头} 白底="分块" 筛选在表头下
        加载中={等自定义}
        空态={{
          title: "还没有渠道",
          hint: `渠道是${b.customer}从哪来的：按「渠道属性 → 渠道名称 → 来源」建一条，新建${b.customer}时从清单里选；在渠道详情里录投入，这里就算得出投入产出比。不再用的渠道停用即可。`,
          primary: 能管 ? { label: "新建第一个渠道", onClick: () => openForm(null) } : undefined,
        }}
        筛选={筛选条}
      />
      )}
      </div>

      {开主渠道 && <MainChannels 主渠道们={主渠道们} 子渠道数={子渠道数} users={users} 属性选项={属性选项} onClose={() => set开主渠道(false)} />}

      {改主 && <MainChannelEdit key={改主.id ?? "新"} 编辑={改主} users={users} 属性选项={属性选项} 子渠道数={改主.id ? 子渠道数.get(改主.id) ?? 0 : 0} onClose={() => set改主(null)} />}

      {详情 && <ChannelDrawer key={详情.id} row={详情} 时段={时段} 时段名={有期 ? 时段字(期, 时段) : null} 先录={先录} 同名分布={显示产出比分布 ? (分布.get(详情.mainId ?? 详情.platform ?? 详情.name) ?? null) : undefined} 不问归属={不问归属} onClose={() => set详情id(null)} onEdit={能管 ? () => openForm(详情) : undefined} />}

      {open && (
        <Modal
          {...守.弹窗}
          open
          title={editing ? "编辑渠道" : "新建渠道"}
          /* ch.new：弹窗从「新建渠道」那颗键处长出（antd 默认按点击位置，这里不改 transitionName）；保存键自己转圈 → ✓，✓ 放完关框（g.save） */
          footer={(_, { CancelBtn }) => (
            <>
              <CancelBtn />
              <SaveButton 做={onOk} 成了={() => { setOpen(false); setEditing(null); }}>保存</SaveButton>
            </>
          )}
          cancelText="取消"
          destroyOnHidden
          rootClassName="ch-form-modal"
          width={680}
        >
          {守.提示}
          <Form
            form={form}
            layout="vertical"
            style={{ marginTop: 8 }}
            onValuesChange={(改: { platform?: string; attr?: string; channelOwnerId?: string }) => {
              守.改了();
              // 只有人手改才走到这儿（setFieldValue 不触发），记下属性、负责人是不是自己动过
              for (const k of ["attr", "channelOwnerId"] as const) if (k in 改) 自己动过.current.add(k);
              // 换到一个不设子渠道的主渠道：子渠道清空（主渠道没换回原来那个、原来的子渠道才照留）
              if (两层 && 改.platform !== undefined) {
                const m = 按名找主.get(改.platform.trim());
                if (m && !m.allowSub && !(editing && editing.mainId === m.id)) form.setFieldValue("source", "");
                if (m && !m.allowSub && editing && editing.mainId === m.id) form.setFieldValue("source", 原子);
                // 选了主渠道：属性、负责人自己还没动过的，先带主渠道的（迁移 118）；动过的不盖。编辑时只有属性本来就沿用的才跟着换（T-1595）
                if (m && (!editing || editing.属性沿用)) {
                  if (m.attr && !自己动过.current.has("attr")) form.setFieldValue("attr", m.attr);
                  if (!editing && m.ownerId && !自己动过.current.has("channelOwnerId") && users.some((u) => u.id === m.ownerId)) form.setFieldValue("channelOwnerId", m.ownerId);
                }
              }
            }}
            // 新建时渠道负责人默认是我（团队同步之后候选里有同事）
            initialValues={editing ? 编辑初值(editing) : { active: true, channelOwnerId: 默认负责人(我, users) }}
          >
            {/* 12-08 渠道页：双列紧凑排，字段、必填、校验不变 */}
            <行 gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item label="渠道属性" name="attr" rules={[{ required: true, message: "请选择渠道属性" }]}>
                  <Select placeholder="请选择" options={表单属性.map((x) => ({ value: x, label: x }))} notFoundContent="字典里还没有渠道属性，到 设置 → 字典 里加" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item label="渠道状态" name="active" extra={editing?.主停用 ? `主渠道「${主名(editing)}」已停用：这里开着也选不到，要用先到「主渠道」里启用` : undefined}>
                  <启停分段 />
                </Form.Item>
              </Col>
              {两层 ? (
                <>
                  <Col xs={24} md={12}>
                    <Form.Item
                      label="主渠道"
                      name="platform"
                      extra={主提示}
                      rules={[
                        { required: true, whitespace: true, message: "请选择或填写主渠道" },
                        { pattern: /^[^|｜]*$/, message: "主渠道名里不能有「|」" },
                      ]}
                    >
                      <OptionInput options={主候选} maxLength={主渠道名上限} placeholder="选一个主渠道，没有的直接填" popupMatchSelectWidth={false} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item
                      label="子渠道"
                      name="source"
                      dependencies={["platform"]}
                      extra={锁子 ? (主没动 && 原子 ? `主渠道「${填的主}」不设子渠道，原来的子渠道照留` : `主渠道「${填的主}」不设子渠道，子渠道留空`) : 子渠道提示}
                      rules={[
                        ({ getFieldValue }) => ({
                          validator: (_, v: string | undefined) =>
                            拼全称(getFieldValue("platform"), v).length > 全称上限
                              ? Promise.reject(new Error(`主渠道加子渠道拼成的全称最多 ${全称上限} 个字，请缩短`))
                              : Promise.resolve(),
                        }),
                      ]}
                    >
                      <Input placeholder={锁子 ? "留空" : "可留空"} maxLength={全称上限} disabled={锁子} />
                    </Form.Item>
                  </Col>
                </>
              ) : (
                <>
                <Col xs={24} md={12}>
                  <Form.Item label="渠道名称" name="platform" rules={[{ required: true, whitespace: true, message: "请填写渠道名称" }]}>
                    <Input placeholder="如：短视频平台" maxLength={全称上限} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item
                    label="来源"
                    name="source"
                    dependencies={["platform"]}
                    rules={[
                      { required: true, whitespace: true, message: "请填写来源" },
                      ({ getFieldValue }) => ({
                        validator: (_, v: string | undefined) =>
                          拼全称(getFieldValue("platform"), v).length > 全称上限
                            ? Promise.reject(new Error(`渠道名称加来源拼成的全称最多 ${全称上限} 个字，请缩短`))
                            : Promise.resolve(),
                      }),
                    ]}
                  >
                    <Input placeholder="如：官方账号" maxLength={全称上限} />
                  </Form.Item>
                </Col>
                </>
              )}
              <Col span={24}>
                <FullNamePreview 原名={editing?.name ?? null} 两层={两层} />
              </Col>
              {两层 && (
                <Col span={24}>
                  <Form.Item label="运营策略" name="strategies" extra="可多选；选项在 设置 → 字典 → 运营策略 里加">
                    <Select mode="multiple" allowClear placeholder="请选择" options={表单策略.map((x) => ({ value: x, label: x }))} notFoundContent="还没有运营策略选项，到 设置 → 字典 → 运营策略 里加" />
                  </Form.Item>
                </Col>
              )}
              <Col xs={24} md={12}>
                <Form.Item label="结束日期" name="endDate" extra="不填 = 还在运营，天数算到今天">
                  <DatePicker style={{ width: "100%" }} format="YYYY-MM-DD" />
                </Form.Item>
              </Col>
              {/*
                **只有一个人时不问这一项**（2026-09-18）：让他从一个只有自己的下拉里选一次自己，
                是在问一个只有一个答案的问题。留空交给服务端填（actions.ts 的 唯一负责人）。
                编辑一条挂在别人名下的旧记录时照样问。
              */}
              {!独自一人(users, editing?.channelOwnerId) && (
                <Col xs={24} md={12}>
                  <Form.Item
                    label="负责人"
                    name="channelOwnerId"
                    rules={[{ required: true, message: "请选择渠道负责人" }]}
                    extra={`之后由该渠道新增的${b.customer}归此人；已有的归属不变`}
                  >
                    <Select placeholder="请选择" options={成员选项(users)} />
                  </Form.Item>
                </Col>
              )}
              <Col span={24}>
                <Form.Item label="备注" name="remark">
                  <Input.TextArea rows={2} placeholder="渠道背景、合作方式…" />
                </Form.Item>
              </Col>
            </行>
          </Form>
        </Modal>
      )}
    </></起算开Provider>
  );
}

/** 看别人视角时收起写入钮（只读管理员同一套收法） */
export default 看别人时收(ChannelsView, { 能录: false, 能管: false });
