"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Button, Grid, Input, Select, Table, Tag } from "antd";
import { DownOutlined, RightOutlined } from "@ant-design/icons";
import { LongTable, 每页 } from "./LongTable";
import DatePicker from "@/components/BusinessDatePicker";
import type { Dayjs } from "dayjs";
import { dayjs, fmtDateTime } from "@/lib/utils";
import { businessDayjs } from "@/lib/business-clock";
import { 写xlsx } from "@/lib/xlsx-write";
import { 出错原话 } from "@/lib/stale-deploy";
import { useSettingsNote } from "./InlineNote";
import type { 台账行, 台账条件 } from "@/lib/enterprise/merge-ledger";
import type { 查合并台账, 导出合并台账Action } from "./merge-ledger-actions";
import { WhyOff } from "@/components/SchemeC";
import { useViewAs } from "@/components/ViewAsContext";
import { 视图外部话 } from "@/lib/enterprise/view-as-words";

/**
 * 设置 → 合并台账（2026-12-02，客户 E-336 / E-337 / E-339）：项目合并一单一行，只读，只给系统管理员（SettingsBody 判、动作里再判）。
 * 运营对账；系统管理员每周一拿它和财务开票清单对一遍，误勾的 30 天内到被并项目详情里撤回（公海客户合并到留下那家客户详情的历史变更里撤回）——台账上不做撤回，项目名点过去就是详情。
 * 客户 / 项目名在新标签页打开：对账时台账的筛选留着，撤回完回来接着对；也免得设置浮层盖在详情上（@modal 软导航不收）。
 * 筛：合并时间范围 + 客户名 / 项目名；导出按同一组条件在服务端重查（导一次记导出日志），这里拼 xlsx。
 * 一行、放不下省略号，悬停看全（11-04）。默认最多 7 列、不横滚（T-1091）：窄了再收起几列，没摆出来的字段点行首箭头展开看；导出还是全部列。
 */

type 段 = [Dayjs | null, Dayjs | null] | null;
const 时 = (v: string | null) => (v ? fmtDateTime(v) : "");
/** 只传北京日期串：选择器回来的是业务钟实例（BusinessDatePicker），预设也是业务钟，直接 format；边界由服务端换成时刻 */
const 条件of = (范围: 段, 词: string, 类型: string = ""): 台账条件 => ({
  起: 范围?.[0] ? 范围[0].format("YYYY-MM-DD") : null,
  止: 范围?.[1] ? 范围[1].format("YYYY-MM-DD") : null,
  词: 词.trim() || null,
  类型: 类型 || null,
});
/** 类型筛选（服务端 台账类型们 的同一组值；客户端组件不引服务端模块，这里照抄）：空 = 全部 */
const 类型选项 = [{ value: "", label: "全部类型" }, { value: "同负责人", label: "同负责人" }, { value: "跨负责人", label: "跨负责人" }, { value: "公海客户", label: "公海客户" }];
/** 周一对账用：本周、上周都从周一算（不跟 dayjs 语言包的周起点走） */
function 周一(d: Dayjs) {
  return d.subtract((d.day() + 6) % 7, "day").startOf("day");
}
const 预设 = () => {
  const 今 = businessDayjs();
  return [
    { label: "上周", value: [周一(今).subtract(7, "day"), 周一(今).subtract(1, "day")] as [Dayjs, Dayjs] },
    { label: "本周", value: [周一(今), 今] as [Dayjs, Dayjs] },
    { label: "近 30 天", value: [今.subtract(29, "day"), 今] as [Dayjs, Dayjs] },
  ];
};

const 表头 = ["类型", "合并时间", "发起人", "客户", "留下项目", "被并项目", "留下项目负责人", "被并项目负责人", "开票自查勾选人", "开票自查时间", "状态", "撤回人", "撤回时间", "撤回路径", "发起方式", "申请时间", "确认人", "确认人层级", "30 天截止"] as const;
/** 类型一格：跨负责人合并写「跨负责人项目合并」，同负责人和老单仍写「项目合并」 */
const 类型名 = (r: 台账行) => (r.类型 === "项目合并" && r.子类 === "跨负责人" ? "跨负责人项目合并" : r.类型);
/** 被并那一格：项目合并是被并项目名；公海客户合并是被并客户（有编号带上 NO.xxxxx），台账上看得出并掉的是哪家 */
const 被并名 = (r: 台账行) => (r.类型 === "公海客户合并" ? [r.被并编号, r.被并客户].filter(Boolean).join(" ") : r.被并项目);
const 成格 = (r: 台账行) => [类型名(r), 时(r.at), r.发起人, r.客户, r.留下项目, 被并名(r), r.留下负责人, r.被并负责人, r.自查人, 时(r.自查时间), r.状态, r.撤回人, 时(r.撤回时间), r.撤回路径 ?? "", r.发起方式 ?? "", 时(r.申请时间 ?? null), r.确认人 ?? "", r.确认人层级 ?? "", 时(r.三十天截止 ?? null)];

/** 一格：一行、放不下省略号，悬停看全文 */
const 一行 = (v: string) => <span className="ml-cell" title={v}>{v || "—"}</span>;

export default function MergeLedgerTab({ 查, 导出 }: { 查: typeof 查合并台账; 导出: typeof 导出合并台账Action }) {
  const 视图中 = useViewAs();
  const 屏 = Grid.useBreakpoint();
  const [中, 宽] = [!!屏.md, !!屏.xl];
  const [就地, 提示条] = useSettingsNote();
  const [范围, set范围] = useState<段>(null);
  const [词, set词] = useState("");
  const [类型, set类型] = useState("");
  const [行, set行] = useState<台账行[] | null>(null);
  const [截断, set截断] = useState(false);
  const [读不到, set读不到] = useState<string | null>(null);
  const [导着, set导着] = useState(false);
  // 列表上次真正查过的条件（拉 成功后写入）：导出用它，不用输入框里还没搜的词
  const [已查, set已查] = useState<台账条件>({ 起: null, 止: null, 词: null, 类型: null });

  // 初次进来 行 本来就是 null（转圈）；用户改条件时先清成 null 再查，见 重拉
  // 请求号：只认最后一次发出的结果，早发的后回来直接丢（读写 ref 都放在 then 回调里）
  const 请求号 = useRef(0);
  const 末发 = useRef(JSON.stringify(条件of(null, "")));
  const 拉 = (范: 段, w: string, 型 = "") => {
    const 条件 = 条件of(范, w, 型);
    const 号 = (请求号.current += 1);
    return 查(条件)
      .catch((e: unknown) => ({ ok: false as const, error: 出错原话(e, "合并台账没读出来") }))
      .then((r) => {
        if (号 !== 请求号.current) return;
        if (!r.ok) {
          set读不到(r.error);
          set行([]);
          return;
        }
        set读不到(null);
        set已查(条件);
        set截断(r.截断);
        set行(r.行们);
      });
  };
  useEffect(() => {
    void 拉(null, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在进来时拉一次，之后由 重拉 按用户改的条件查
  }, []);
  const 重拉 = (范: 段, w: string, 型 = 类型) => {
    末发.current = JSON.stringify(条件of(范, w, 型));
    set行(null);
    void 拉(范, w, 型);
  };
  // 日期范围：rc-picker 改了结束日期后焦点会跳回开始框、弹层不收，onChange 要等弹层关了才来，
  // 所以范围凑齐（或清空）就由 onCalendarChange 立刻发；onChange 再来一次同条件的不重发
  const 改范围 = (v: 段) => {
    const 新 = v ?? null;
    if (新 && (!新[0] || !新[1])) return;
    set范围(新);
    if (JSON.stringify(条件of(新, 词, 类型)) !== 末发.current) 重拉(新, 词);
  };

  async function 导() {
    set导着(true);
    try {
      const r = await 导出(已查).catch((e: unknown) => ({ ok: false as const, error: 出错原话(e, "导出没能完成，请重试") }));
      if (!r.ok) return void 就地.error(r.error);
      const bytes = 写xlsx([{ 名: "合并台账", 表头, 行: r.行们.map(成格), 列宽: [16, 17, 10, 24, 24, 30, 12, 12, 12, 17, 8, 10, 17, 14, 10, 17, 10, 10, 17] }]);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `合并台账-${dayjs().format("YYYYMMDD")}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      就地.success(`已导出 ${r.行们.length} 单${r.截断 ? "（超上限，只导了最新的）" : ""}`);
    } finally {
      set导着(false);
    }
  }

  const 链格 = (href: string, 名: string) => (
    <a href={href} target="_blank" rel="noopener" className="ml-cell" title={名}>{名}</a>
  );
  const 项目格 = (id: string, 名: string) => 链格(`/projects/${id}`, 名);

  const 客户格 = (v: string, r: 台账行) => (r.客户id && r.客户状态 !== "已删" ? 链格(`/customers/${r.客户id}`, v) : 一行(v));
  const 留下格 = (v: string, r: 台账行) => (r.类型 === "项目合并" ? 项目格(r.留下id, v) : 一行(""));
  const 被并格 = (v: string, r: 台账行) => (r.类型 === "项目合并" ? 项目格(r.被并id, v) : 一行(被并名(r)));
  /** 展开的一行：这个宽度下表格没摆出来的字段都在这里 */
  function 详情(r: 台账行) {
    const 项: [ReactNode, ReactNode][] = [
      ...(宽 ? [] : [["类型", 一行(类型名(r))], ["发起人", 一行(r.发起人)]] as [ReactNode, ReactNode][]),
      ...(中 ? [] : [["合并时间", 一行(时(r.at))], ["留下项目", 留下格(r.留下项目, r)], ["被并项目", 被并格(r.被并项目, r)]] as [ReactNode, ReactNode][]),
      ["留下项目负责人", 一行(r.留下负责人)],
      ["被并项目负责人", 一行(r.被并负责人)],
      ["开票自查", 一行([r.自查人, 时(r.自查时间)].filter(Boolean).join(" · "))],
      ["撤回", 一行([r.撤回人, 时(r.撤回时间)].filter(Boolean).join(" · "))],
      [<span key="路径" data-set-id="merges.col.revert">撤回路径</span>, 一行(r.撤回路径 ?? "")],
      ["发起方式", 一行(r.发起方式 ?? "")],
      ["申请时间", 一行(时(r.申请时间 ?? null))],
      ["确认人", 一行([r.确认人, r.确认人层级].filter(Boolean).join(" · "))],
      ["30 天截止", 一行(时(r.三十天截止 ?? null))],
    ];
    return <dl className="ml-detail">{项.map(([名, 值], i) => <div key={i}><dt>{名}</dt><dd>{值}</dd></div>)}</dl>;
  }

  return (
    <div data-testid="合并台账">
      <Alert
        type="info"
        showIcon
        className="ml-tip"
        title="项目合并、公海客户合并一单一行，只读，只有系统管理员看得到"
        description="每周一和财务开票清单对一遍。开票自查勾错的，30 天内到被并项目详情里撤回；公海客户合并，到留下那家客户详情的历史变更里撤回。"
      />
      <LongTable 表前={提示条} 条={<>
        <DatePicker.RangePicker data-set-id="merges.range"
          aria-label="合并时间范围"
          className="ml-range"
          classNames={{ popup: { root: "ml-range-pop" } }}
          value={范围}
          presets={预设()}
          allowClear
          onChange={(v) => 改范围(v as 段)}
          onCalendarChange={(v) => 改范围(v as 段)}
        />
        <Select data-set-id="merges.type"
          aria-label="按类型筛"
          className="ml-type"
          value={类型}
          options={类型选项}
          onChange={(v: string) => { set类型(v); 重拉(范围, 词, v); }}
        />
        <Input.Search data-set-id="merges.search"
          aria-label="按客户名、项目名、确认人或原负责人搜"
          className="ml-search"
          placeholder="客户 / 项目 / 确认人 / 原负责人"
          allowClear
          value={词}
          onChange={(e) => {
            set词(e.target.value);
            // 点了清空：立刻回到不带词的列表
            if (!e.target.value) 重拉(范围, "");
          }}
          onSearch={(v) => 重拉(范围, v)}
        />
        <WhyOff why={视图中 ? 视图外部话 : !!行 && !行.length && "没有可导出的记录"}><Button data-set-id="merges.act.mergeledgertab1" onClick={() => void 导()} loading={导着} disabled={!行?.length || 视图中}>导出</Button></WhyOff>
        {行 && !读不到 && (
          <span className="ml-count" role="status">
            共 {行.length} 单{截断 ? "（超上限，只列了最新的，缩小时间范围再看）" : ""}
          </span>
        )}
      </>}>
      <Table<台账行> data-set-id="merges.table"
        rowKey="id"
        size={中 ? "middle" : "small"}
        loading={行 === null}
        dataSource={行 ?? []}
        tableLayout="fixed"
        pagination={{ pageSize: 每页, showSizeChanger: false, hideOnSinglePage: true }}
        locale={{
          emptyText: 读不到 ? (
            <span>
              {读不到}
              <Button data-set-id="merges.act.mergeledgertab2" type="link" size="small" onClick={() => 重拉(范围, 词)}>重试</Button>
            </span>
          ) : 范围 || 词 || 类型 ? "这个范围里没有合并单" : "还没有项目合并或公海客户合并",
        }}
        expandable={{
          columnWidth: 中 ? 68 : 52,
          expandedRowRender: (r) => 详情(r),
          expandIcon: ({ expanded, onExpand, record }) => (
            <Button data-set-id="merges.table" type="text" className="lt-hit" aria-label={expanded ? "收起详情" : "展开详情"} aria-expanded={expanded} icon={expanded ? <DownOutlined /> : <RightOutlined />} onClick={(e) => onExpand(record, e)} />
          ),
        }}
        columns={[
          { title: "合并时间", dataIndex: "at", width: 中 ? 150 : 108, render: (v: string) => <span className="ml-cell" title={时(v)}>{中 ? 时(v) : 时(v).slice(0, 10)}</span> },
          ...(宽 ? [{ title: "类型", key: "类型", width: 130, ellipsis: true, render: (_: unknown, r: 台账行) => 一行(类型名(r)) }, { title: "发起人", dataIndex: "发起人", width: 90, ellipsis: true, render: 一行 }] : []),
          { title: "客户", dataIndex: "客户", ellipsis: true, render: 客户格 },
          ...(中 ? [{ title: "留下项目", dataIndex: "留下项目", ellipsis: true, render: 留下格 }, { title: "被并项目", dataIndex: "被并项目", ellipsis: true, render: 被并格 }] : []),
          {
            title: "状态", dataIndex: "状态", width: 84,
            render: (v: string) => <Tag color={v === "已撤回" ? "default" : "geekblue"} className="ml-tag">{v}</Tag>,
          },
        ]}
      />
      </LongTable>
    </div>
  );
}
