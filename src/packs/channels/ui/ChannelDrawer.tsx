"use client";

/**
 * 渠道详情抽屉（2026-10-29 渠道改版）：上面是渠道的资料和那一排统计，下面是投入记录。
 * 投入一笔一行，只有系统管理员、市场管理能录、能删（10-29 P16、11-19，channel-stats.ts 的 能录投入），别人只看；
 * 录完 / 删完刷新页面，列表上的「当前投入」「投入产出比」跟着变。
 * 右上「编辑」只给能管渠道的人（10-30 B1，channel-stats.ts 的 能管渠道）：不给 onEdit 就不摆。
 */
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Descriptions, Form, Input, Segmented, Skeleton, Space, Tag, Tooltip } from "antd";
import AmountInput, { 金额框挡住话, 金额认不出 } from "@/components/AmountInput";
import { DeleteOutlined, EditOutlined, PlusOutlined } from "@/components/icons";
import type { Dayjs } from "dayjs";
import DatePicker from "@/components/BusinessDatePicker";
import CurrencySelect from "@/components/CurrencySelect";
import { InfoTip } from "@/components/SchemeC";
import { UserCell } from "@/components/ui";
import InlineConfirm from "@/components/InlineConfirm";
import { MetricStrip, Section, SideDrawer, type Metric } from "@/components/kit";
import SaveButton from "@/components/SaveButton";
import { useBusiness } from "@/lib/business-client";
import { 合计文字 } from "@/lib/currency";
import { 待核旁注 } from "@/lib/project-core/amount-pending-words";
import { isFormValidationError, 没填好话, 是没填好话, 跳到第一处 } from "@/lib/form-validation";
import { dayjs, fmtDate } from "@/lib/utils";
import Link from "next/link";
import { 拆来源, 数字链接, 名单段, 到达口径键, 不点开键, 有效线索显示, 已流失话, 已流失公式, type 名单键, type 名单时段, type 渠道统计, type 产出比分布, type 转化 } from "@/packs/channels/lib/channel-stats";
import { 子渠道名, 渠道启用, 渠道状态文字 } from "@/lib/enterprise/channel-main-core";
import { 转化率字 } from "@/lib/project-core/stage-reach";
import { addChannelInvest, deleteChannelInvest, listChannelInvests, type 投入行 } from "@/packs/channels/ui/actions";
import type { 渠道行 } from "@/packs/channels/ui/ChannelsView";
import { RosterNote } from "@/packs/channels/ui/RosterNote";
import BalanceBox from "@/packs/channels/ui/balance-box";
import { useSinceLink, useSinceOn } from "@/packs/channels/ui/since-ctx";
import { 记一次使用 } from "@/lib/use-count-client";

const 投入备注上限 = 200;
const 无 = <span className="muted">—</span>;
/**
 * 空值写「—」，原因用 Tooltip（悬停、触屏点按都出，规范「空值」「悬停 / 长按」），不只靠 title；
 * 触发用 hover + focus 不用 click（触屏按下 pointerenter 延时开、抬起后 click 又关，闪一下就没）
 */
const 空因 = (因: string | null | undefined) => (因 ? (
  <Tooltip title={因} trigger={["hover", "focus"]}>
    <span className="muted chan-empty-tip" tabIndex={0} aria-label={`— ${因}`}>—</span>
  </Tooltip>
) : 无);

/**
 * 同名分布：同一个渠道名称下各来源的产出比平均值 / 最高值 / 最低值（列表那三列算好的，传进来跟着「投入产出比」摆）；
 * undefined = 开关关着不摆，null = 开着但一个来源都算不了
 */
export default function ChannelDrawer({ row, 同名分布, 不问归属, 先录 = false, 时段, 时段名, onClose, onEdit }: {
  row: 渠道行;
  /** 列表统计跟看板时间段（2D）：row.统计 已是这一档的；数字点进去带同一段创建时间，统计标题写明哪一段。全部 = 不给 */
  时段?: 名单时段;
  时段名?: string | null;
  /** 从列表行上「录投入」打开：一开就展开录入表单（不能录的照旧不摆，见 能录） */
  先录?: boolean;
  同名分布?: ReturnType<typeof 产出比分布>;
  不问归属: boolean;
  onClose: () => void;
  /** 不能管渠道的人不给，右上的「编辑」就不出 */
  onEdit?: () => void;
}) {
  const 链起算 = useSinceLink();
  const 起算开 = useSinceOn();
  const router = useRouter();
  const b = useBusiness();
  useEffect(() => { 记一次使用("channel-drawer"); }, []); // 抽屉挂上 = 打开
  // 设计语言 C-A1 C5：三块卡头统一（动作在卡头右侧 ghost）、字段行无冒号定宽、空值一律「—」原因进悬停、投入空态句
  const [投入, set投入] = useState<投入行[] | null>(null);
  const [能录, set能录] = useState(false);
  const [不能录因, set不能录因] = useState<string | null>(null);
  const [错, set错] = useState<string | null>(null);
  const [录, set录] = useState(先录);
  const [form] = Form.useForm();
  // 金额框按选的币种核字里写的记号（「5000元」配美元说对不上）
  const 录币种 = Form.useWatch("currency", form) as string | undefined;
  // 金额框里敲的原文：认不出挡住时配选的币种说清是认不出还是币种对不上（审查 11-20 第二轮）
  const 金额原文 = useRef<string | null>(null);
  const s: 渠道统计 | undefined = row.统计;

  // 录投入展开时 Esc 只收它：焦点不一定在表单里（点按钮展开后焦点掉到抽屉 / body），所以挂在 window 上；下拉 / 日期面板开着时那一下归它们
  useEffect(() => {
    if (!录) return;
    const 按 = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[aria-expanded='true']") || document.querySelector(".ant-select-open, .ant-picker-dropdown:not(.ant-picker-dropdown-hidden)")) return;
      // 捕获阶段先收、并拦住往下传：否则 set录 的重渲染在微任务里先把抽屉的 keyboard 翻成 true，后面的抽屉自己的 Esc 监听就把整个抽屉关了
      e.stopPropagation();
      form.resetFields();
      set录(false);
    };
    window.addEventListener("keydown", 按, true);
    return () => window.removeEventListener("keydown", 按, true);
  }, [录, form]);

  const 读 = useCallback(async () => {
    const res = await listChannelInvests(row.id);
    if (!res.ok) {
      set错(res.error);
      set投入([]);
      return;
    }
    set错(null);
    set投入(res.rows);
    set能录(res.能录);
    set不能录因(res.不能录因 ?? null);
  }, [row.id]);

  useEffect(() => {
    // 换渠道时外面按 key 重新挂载，初始就是 null（骨架），这里不用再清
    let 作废 = false;
    listChannelInvests(row.id).then((res) => {
      if (作废) return;
      if (!res.ok) {
        set错(res.error);
        set投入([]);
        return;
      }
      set错(null);
      set投入(res.rows);
      set能录(res.能录);
      set不能录因(res.不能录因 ?? null);
    });
    return () => {
      作废 = true;
    };
  }, [row.id]);

  /**
   * ch.invest：保存的成败都在按钮里（SaveButton 转圈 → ✓ / 没保存上 + 原因），不弹顶部提示。
   * 成了先把新记录拉回来（滑进列表），✓ 放完再收表单。
   */
  async function 存() {
    let v;
    try {
      v = await form.validateFields();
    } catch (e) {
      // 红字写在各格下面（金额那句见下面表单里的 fm-err），焦点落到第一处没填好的格；按钮回原样，不浮「没存上」（T-0273）
      if (isFormValidationError(e)) {
        跳到第一处(form)(e);
        return { ok: false, error: 没填好话 };
      }
      throw e;
    }
    const res = await addChannelInvest({
      channelId: row.id,
      amount: Number(v.amount),
      currency: v.currency ?? b.currency,
      date: (v.date as Dayjs).format("YYYY-MM-DD"),
      remark: v.remark ?? null,
      kind: v.kind,
    });
    if (!res.ok) return res;
    await 读();
    router.refresh();
    return { ok: true };
  }

  /** ch.delinv：垃圾桶就地确认；删成了这一行从列表里拿掉（下面的补上），不弹提示；没删成原因写在列表上方 */
  async function 删(id: string) {
    const res = await deleteChannelInvest(id);
    if (!res.ok) {
      set错(res.error);
      return res;
    }
    set错(null);
    set投入((xs) => (xs ? xs.filter((x) => x.id !== id) : xs));
    router.refresh();
    return { ok: true };
  }

  /** 转化率：分母 0 是「—」，有数的后面带上几个里几个 */
  const 转 = (z: 转化 | undefined) =>
    z && z.比例 !== null ? <span>{转化率字(z.比例)}<span className="muted">（{z.分母} 个里 {z.分子} 个）</span></span> : 无;
  /**
   * 线索 / 商机 / 订单 / 项目几个数（11-11 渠道负责人：「如何能直接看见这 179 条线索」）：点了去项目列表，筛好这个渠道和同口径的阶段，
   * 在那儿按创建时间、负责人再筛再排。列表比这个数少的（在公海、只能数到的）在数字下面说一句。没有名单（团队版）照旧只是个数
   */
  const 数 = (st: 渠道统计 | undefined, 键: 名单键) => {
    if (!st || row.历史专用) return 无; // 历史渠道没有统计：「—」不是 0（E-1186）
    const n = st[键] ?? 0;
    // 有效线索按线索验证的判定数（同看板「有效线索」），项目列表筛不出来：只给数
    if (!st?.名单 || n === 0 || 不点开键.includes(键)) return n;
    const 名单 = st.名单[键];
    // 选了时间段的商机、订单按到达时间数（同看板）：点开不带时间段、看全部时间的，不出差额说明
    if (时段 && 到达口径键.includes(键)) {
      const 阶 = 键 === "关联商机" ? "商机" : "订单";
      return <Link href={链起算(数字链接(row.id, 键, 名单))} className="chan-num" title={`这段时间到${阶}的${起算开 ? "（起始时间之后的）" : ""} ${n} 个（同看板）；点开是这个渠道全部时间的${阶}，项目列表不按到达时间筛`}>{n}</Link>;
    }
    // 项目列表里一条没有、全在公海的：数字直接去公海页的渠道名单，不先落到空的项目列表
    const 去公海 = 名单.列表 === 0 && 名单.公海 > 0;
    return (
      <span>
        <Link href={链起算(数字链接(row.id, 键, 名单, 时段))} className="chan-num" title={去公海 ? `这 ${n} 条都在公海，到公海页看` : `在项目列表里看这 ${n} 条，能按创建时间、负责人再筛`}>{n}</Link>
        {名单段(n, 名单) && <span className="muted chan-num-note"><RosterNote 总数={n} 名单={名单} channelId={row.id} 键={键} 时段={时段} /></span>}
      </span>
    );
  };
  const 钱 = (x: { 币种: string; 合计: number }[] | undefined) => (x && x.length ? 合计文字(x, b.currency) : "—");

  /* 基本信息里能补的空项合成一句「还没填：…」（用户 12-25 一轮审看：抽屉不要框中框、空值不铺一片「—」），不再一项一个「—」 */
  const 两层 = row.mainId !== undefined;
  const 子 = 两层 ? (row.platform ? 子渠道名(row.name, row.platform) : "") : row.platform ? 拆来源(row.name, row.platform) : "";
  const 没填 = [
    ...(row.attr ? [] : ["渠道属性"]),
    ...(两层 && !row.strategies?.length ? ["运营策略"] : []),
    ...(row.endDate ? [] : ["结束日期"]),
    ...(row.remark ? [] : ["备注"]),
  ];
  const 数条: Metric[] = [
    { key: "线索", 标签: "关联线索", 数: <>{数(s, "关联线索")}{已流失话(s?.已流失) && <span className="muted chan-num-note" title={已流失公式}>{已流失话(s?.已流失)}</span>}</> },
    { key: "商机", 标签: "关联商机", 数: 数(s, "关联商机") },
    { key: "订单", 标签: "关联订单", 数: 数(s, "关联订单") },
    { key: "成交", 标签: "累计成交", 数: !s?.累计成交?.length ? 无 : <>{s.累计成交.map((x, i) => <Fragment key={x.币种}>{i > 0 && " · "}<span className="nowrap">{钱([x])}</span></Fragment>)}{!!s.累计成交待核 && <span className="muted chan-num-note" title={待核旁注(s.累计成交待核)}>{待核旁注(s.累计成交待核)}</span>}</> },
  ];

  return (
    <SideDrawer
      open
      宽={560}
      rootClassName="chan-drawer"
      onClose={onClose}
      keyboard={!录}
      title={<span className="chan-full" title={row.name}><span>{row.name}</span>{!渠道启用(row) && <Tag style={{ margin: 0, flex: "none" }}>已停用</Tag>}</span>}
      destroyOnHidden
    >
      {/* 三块白色模块（T-1238）：统计数字大字，下面字段一行一个、名左值右 */}
      <section className="wmod kit-mod" aria-label="统计">
      <Section 标题={`统计 · ${时段名 ?? "全部时间"}`}>
      <div className="chan-drawer-nums"><MetricStrip label="渠道数字" 项={数条} /></div>
      <Descriptions
        className="chan-desc"
        size="small"
        colon={false}
        column={1}
        items={[
          // 有效线索同看板，一条都没判过写「—」（客户 11-18 第 10 题 A）
          { key: "有效", label: "有效线索", children: 有效线索显示(s) ?? <span className="muted" title="这批线索销售还没在线索验证里判过">—</span> },
          { key: "项目", label: "关联项目", children: 数(s, "关联项目") },
          { key: "线索转商机", label: <>线索→商机<InfoTip text="从线索起步的项目里，后来到过商机的占几成；不算系统补建的" label="线索→商机" /></>, children: 转(s?.线索转商机) },
          { key: "商机转订单", label: <>商机→订单<InfoTip text="到过商机的项目里，现在在订单的占几成；不算系统补建的" label="商机→订单" /></>, children: 转(s?.商机转订单) },
          { key: "投入", label: "当前投入", children: !s?.当前投入?.length ? 无 : 钱(s?.当前投入) },
          { key: "比", label: "投入产出比", children: s?.产出比 ?? 空因(s?.产出比说明) },
          ...(同名分布 !== undefined
            ? [{
                key: "分布",
                label: "同名渠道产出比",
                children: 同名分布 ? (
                  <span className="chan-desc-wrap">
                    平均值 {同名分布.平均} · 最高值 {同名分布.最高} · 最低值 {同名分布.最低}
                    <span className="muted">（「{row.platform ?? row.name}」下 {同名分布.个数} 个来源能算）</span>
                  </span>
                ) : (
                  空因(`「${row.platform ?? row.name}」下的来源都还算不了产出比`)
                ),
              }]
            : []),
        ]}
      />
      </Section>
      </section>

      <section className="wmod kit-mod" aria-label="基本信息">
      <Section 标题="基本信息" 动作={onEdit && <Button size="small" type="text" icon={<EditOutlined />} onClick={onEdit}>编辑</Button>}>
      <Descriptions
        className="chan-desc"
        size="small"
        colon={false}
        column={1}
        items={[
          ...(row.attr ? [{ key: "attr", label: "渠道属性", children: row.attr }] : []),
          // 企业版渠道两层（11-08）：主渠道 / 子渠道，子渠道留空 = 单一入口
          { key: "platform", label: 两层 ? "主渠道" : "渠道名称", children: row.platform ?? 无 },
          ...(子 ? [{ key: "source", label: 两层 ? "子渠道" : "来源", children: 子 }] : []),
          ...(两层 && row.strategies?.length ? [{ key: "strategies", label: "运营策略", children: <span className="chan-desc-wrap">{row.strategies.join("、")}</span> }] : []),
          // 主渠道停了：下面的子渠道一起算停用（P-渠道-13），写明是主渠道停的
          { key: "active", label: "渠道状态", children: 渠道状态文字(row) },
          { key: "createdAt", label: "创建日期", children: fmtDate(row.createdAt) },
          ...(row.endDate ? [{ key: "endDate", label: "结束日期", children: fmtDate(row.endDate) }] : []),
          { key: "days", label: "累计运营天数", children: `${s?.累计运营天数 ?? 0} 天` },
          ...(不问归属 ? [] : [{ key: "owner", label: "负责人", children: <UserCell name={row.channelOwnerName} size={20} /> }]),
          { key: "createdBy", label: "创建人", children: row.createdByName ?? 无 },
          ...(row.remark ? [{ key: "remark", label: "备注", children: <span className="chan-desc-wrap">{row.remark}</span> }] : []),
        ]}
      />
      {没填.length > 0 && (
        onEdit
          ? <button type="button" className="link-plain chan-drawer-blank" onClick={onEdit}>还没填：{没填.join("、")}</button>
          : <p className="muted chan-drawer-blank">还没填：{没填.join("、")}</p>
      )}
      </Section>
      </section>

      <section className="wmod kit-mod" aria-label="投入记录">
      <Section
        标题="投入记录"
        数={投入 && 投入.length > 0 ? 投入.length : undefined}
        动作={能录 && !录 && <Button size="small" type="text" icon={<PlusOutlined />} onClick={() => set录(true)}>录一笔投入</Button>}
      >
      {/* 只能看的人说一句为什么没有「录一笔投入」，免得以为按钮丢了 */}
      {!能录 && 不能录因 && 投入 !== null && <div className="muted" style={{ margin: "4px 0 8px", fontSize: 12 }}>{不能录因}</div>}

      {投入?.some((x) => x.kind === "充值" && !x.起算前) || 能录 || row.提醒线 != null ? (
        投入 && <BalanceBox channelId={row.id} 投入={投入} 线={row.提醒线} 线币种={row.提醒线币种} 能改={能录} 存了={() => router.refresh()} />
      ) : null}

      {能录 && 录 && (
        <Form
          form={form}
          layout="vertical"
          className="chan-invest-form"
          // 浮层栈（K1-4）：录投入是抽屉里最上面一层，Esc 只收它、抽屉留着（焦点在不在表单里都一样，见上面 useEffect）
          style={{ margin: "8px 0 16px" }}
          initialValues={{ currency: b.currency, date: dayjs(), kind: "消耗" }}
        >
          <Space.Compact block>
            <Form.Item name="currency" noStyle>
              <CurrencySelect aria-label="币种" />
            </Form.Item>
            <Form.Item
              name="amount"
              noStyle
              // 认不出时只出一句（金额认不出 和「金额要大于 0」不同时报）
              validateFirst
              // 改了币种重核一遍：「对不上」那句里的币种名跟着变
              dependencies={["currency"]}
              rules={[
                { required: true, message: "请填写金额" },
                { validator: (_, v) => (金额认不出(v) ? Promise.reject(new Error(金额框挡住话(金额原文.current, form.getFieldValue("currency")))) : Promise.resolve()) },
                { type: "number", min: 0.01, message: "金额要大于 0" },
              ]}
            >
              <AmountInput aria-label="投入金额" placeholder="投入金额" min={0} precision={2} style={{ width: "100%" }} currency={录币种} on原文={(s) => (金额原文.current = s)} />
            </Form.Item>
          </Space.Compact>
          {/* 金额那一格的 Form.Item 是 noStyle（和币种并排），自己不画红字：这里补一行，认不出 / 要大于 0 / 没填都在这（T-0273） */}
          <Form.Item noStyle shouldUpdate>
            {() => { const 错 = form.getFieldError("amount")[0]; return 错 ? <div className="fm-err" role="alert">{错}</div> : null; }}
          </Form.Item>
          <Form.Item label="投入日期" name="date" rules={[{ required: true, message: "请选择日期" }]} style={{ marginTop: 12 }}>
            <DatePicker style={{ width: "100%" }} format="YYYY-MM-DD" />
          </Form.Item>
          <Form.Item label="类型" name="kind">
            <Segmented aria-label="投入类型" options={["消耗", "充值"]} />
          </Form.Item>
          <Form.Item label="备注" name="remark" rules={[{ max: 投入备注上限, message: `备注最多 ${投入备注上限} 个字` }]}>
            <Input placeholder="如：十月投流" maxLength={投入备注上限} />
          </Form.Item>
          <Space>
            <Button onClick={() => { form.resetFields(); set录(false); }}>取消</Button>
            <SaveButton 做={存} 原因在别处={是没填好话} 成了={() => { form.resetFields(); set录(false); }}>保存</SaveButton>
          </Space>
        </Form>
      )}

      {错 && <div className="muted" role="alert" style={{ margin: "8px 0" }}>{错}</div>}
      {投入 === null ? (
        <Skeleton active paragraph={{ rows: 2 }} title={false} />
      ) : 投入.length === 0 ? (
        // D21：空态一句「还没有 X」+ 一句说明，不带插图
        <div className="chan-invest-none">
          <span className="chan-invest-none-t">还没有投入记录</span>
          {能录 && <span className="chan-invest-none-s">录了之后列表上就算得出投入产出比</span>}
        </div>
      ) : (
        <ul className="chan-invest">
          {投入.map((x) => (
            <li key={x.id}>
              <div className="chan-invest-main">
                <span className="chan-num">{合计文字([{ 币种: x.currency, 合计: x.amount }], b.currency)}</span>
                {x.kind === "充值" && <Tag className="nowrap">充值</Tag>}
                <span className="muted nowrap">{fmtDate(x.date)}</span>
                {x.userName && <span className="muted chan-invest-who" title={x.userName}>{x.userName} 录</span>}
                {x.起算前 && <span className="muted nowrap" data-testid="chan-invest-before-start">起始时间之前，不计入合计</span>}
              </div>
              {x.remark && <div className="muted chan-invest-remark">{x.remark}</div>}
              {能录 && (
                <span className="chan-invest-del">
                  <InlineConfirm 问="删除这笔投入？" 做={() => 删(x.id)}>
                    <Button aria-label="删除这笔投入" title="删除" type="text" size="small" danger icon={<DeleteOutlined />} />
                  </InlineConfirm>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      </Section>
      </section>
    </SideDrawer>
  );
}
