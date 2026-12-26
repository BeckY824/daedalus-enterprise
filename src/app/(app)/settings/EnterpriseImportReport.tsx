"use client";

import { useMemo, useRef, useState } from "react";
import { App, Alert, Button, Checkbox, Collapse, Input, Modal, Progress, Radio, Select, Space, Table, Tag, Typography } from "antd"; import InlineConfirm from "@/components/InlineConfirm";
import { 实体名, 实体顺序, 标准字段, 字段中文, type 实体, type 格式类, type 问题, type 值对照名 } from "@/lib/enterprise-import/types";
import type { 试跑报告, 映射改动, 报告列 } from "@/lib/enterprise-import/report";
import { 是导入拒绝 } from "@/lib/enterprise-import/refuse"; import { 没写格话, type 没写格 } from "@/lib/enterprise-import/cell-skip";
import { 改映射重新试跑, 丢掉试跑, 正式导入一段, 下载对照表, 填回对照表, type 企业版概况 } from "./enterprise-import-actions";
import { useViewAs } from "@/components/ViewAsContext";
import { 视图外部话 } from "@/lib/enterprise/view-as-words";
import { 补停用成员选项 } from "@/lib/enterprise-import/member-options";
import { 无负责人占位名 } from "@/lib/pool";
import { useSettingsNote } from "./InlineNote";
import { 出错原话 } from "@/lib/stale-deploy"; import { WhyOff } from "@/components/SchemeC";

/**
 * 企业版导入的试跑报告：看清这次会写多少、哪些跳过、映射认得对不对；改了映射重新试跑；确认后正式导入。
 *
 * 报告是服务端试跑存下的那一份（report.ts 的 试跑报告），这里只摆和收集改动。
 * 改动先攒在本地（映射改动），点「按改的重新试跑」一次交上去：重新试跑不再问 AI，人改的标「手动」。
 * 正式导入一段一段调（每段 20 秒左右），进度条照 写到 / 总数 走，中途关掉页面也不丢——批次列表里点「接着导入」。
 */

/** 列落到「进备注」：清洗那边认这个特殊值（clean.ts），和标准字段不重名 */
const 进备注 = "+remark";

const 说明色: Record<string, string> = { 规则: "default", AI: "purple", 手动: "blue" };

const 错话 = (e: unknown) => 出错原话(e, "没成功，请重试");

export default function EnterpriseImportReport({
  批次Id,
  报告,
  只读: 只看报告 = false, 没写格: 没写,
  概况,
  on改了,
  on完了,
}: {
  批次Id: string;
  报告: 试跑报告;
  /** 已经开始导入 / 导完的批次回头看报告：不给改、不给导 */
  只读?: boolean; /** 这一批有几处没写进去（T-0944）：重开的报告顶上说一句 */ 没写格?: 没写格;
  概况: Pick<企业版概况, "成员们" | "全部成员名" | "合法值们" | "写挡话">;
  /** 重新试跑后的新报告 */
  on改了: (r: 试跑报告) => void;
  /** 导完了、或者丢掉了：回到列表 */
  on完了: () => void;
}) {
  const { modal } = App.useApp();
  // 不弹顶部提示（原型 g.notice）：成没成写在报告底部的就地小条，出错 role=alert
  const [就地, 提示条] = useSettingsNote();
  const 视图中 = useViewAs(), 写挡 = 概况.写挡话, 只读 = 只看报告 || !!写挡; // 写挡：设了「只看某人」，会写的灰着，下载对照表照旧（T-0929）
  const [改, set改] = useState<映射改动>({});
  const [忙, set忙] = useState<"重跑" | "导入" | "丢掉" | "对照表" | null>(null);
  const 选对照表 = useRef<HTMLInputElement>(null);
  const [进度, set进度] = useState<{ 写到: number; 总数: number } | null>(null);
  // 企业版这批新建的客户、项目落哪条业务线：人手动选，不按地址猜（没选不让导）
  const 要选线 = !!报告.映射.项目;
  const [线, set线] = useState<string | null>(报告.映射.业务线 ?? null);
  // 正式导入只弹这一个清单：选业务线 → 看会写多少 → 导入，不另设页面确认
  const [清单开, set清单开] = useState(false);

  const 改了几处 = useMemo(
    () =>
      Object.keys(改.文件实体 ?? {}).length +
      Object.values(改.列 ?? {}).reduce((n, x) => n + Object.keys(x ?? {}).length, 0) +
      Object.values(改.值 ?? {}).reduce((n, x) => n + Object.keys(x ?? {}).length, 0) +
      Object.keys(改.负责人 ?? {}).length +
      (改.默认负责人Id !== undefined ? 1 : 0) +
      Object.values(改.格式 ?? {}).reduce((n, x) => n + Object.keys(x ?? {}).length, 0) +
      Object.keys(改.同一家 ?? {}).length +
      (改.不采用AI清洗 ? 1 : 0),
    [改],
  );

  const 成员选项 = useMemo(() => 概况.成员们.map((u) => ({ value: u.id, label: u.name })), [概况.成员们]);

  async function 重跑() {
    set忙("重跑");
    try {
      const r = await 改映射重新试跑(批次Id, 改);
      if (是导入拒绝(r)) return void 就地.error(r.原因);
      set改({});
      on改了(r);
      就地.success("已按改的重新试跑");
    } catch (e) {
      就地.error(错话(e));
    } finally {
      set忙(null);
    }
  }

  /** 对照表：列、阶段这些值、负责人怎么对，导出去给原系统那边的人填，填好传回来直接重新试跑 */
  async function 下对照表() {
    set忙("对照表");
    try {
      const csv = await 下载对照表(批次Id);
      if (是导入拒绝(csv)) return void 就地.error(csv.原因);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      a.download = "导入对照表.csv";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      就地.error(错话(e));
    } finally {
      set忙(null);
    }
  }

  async function 传对照表(f: File) {
    set忙("对照表");
    try {
      const fd = new FormData();
      fd.append("file", f);
      const r = await 填回对照表(批次Id, fd);
      if (是导入拒绝(r)) return void 就地.error(r.原因);
      if (r.改了) {
        set改({});
        on改了(r.报告);
      }
      const 话 = r.改了 ? `对照表改了 ${r.改了} 处，已重新试跑` : "对照表和现在的一样，没改";
      if (r.问题.length) modal.warning({ title: `${话}；有 ${r.问题.length} 行没认出来，没算`, content: <ul style={{ paddingLeft: 18, maxHeight: 320, overflow: "auto" }}>{r.问题.slice(0, 50).map((x) => <li key={x}>{x}</li>)}</ul> });
      else 就地.success(话);
    } catch (e) {
      就地.error(错话(e));
    } finally {
      set忙(null);
    }
  }

  async function 导入() {
    set忙("导入");
    set进度({ 写到: 0, 总数: 报告.合计.待写 });
    try {
      for (;;) {
        const r = await 正式导入一段(批次Id, 要选线 ? (线 ?? undefined) : undefined);
        if (是导入拒绝(r)) return void 就地.error(r.原因);
        set进度({ 写到: r.写到, 总数: r.总数 });
        if (r.完了 && r.没留批次) {
          modal.info({ title: "都和上次导的一样", content: "这次没有新建或更新任何东西，不留批次。" });
          on完了();
          return;
        }
        if (r.完了) {
          modal.success({
            title: "导入完成",
            content: `新建 ${r.新建}，更新 ${r.更新}，跳过 ${r.跳过}${r.冲突 ? `，${r.冲突} 条和我们这边改过的冲突，等人定` : ""}${r.失败 ? `，${r.失败} 条没写进去（批次列表里展开能看原因）` : ""}。${没写格话(r.没写格) && `${没写格话(r.没写格)}。`}${r.补建 ? `对不上项目的沟通 ${r.补建.沟通} 条挂到潜客培育项目（其中新建 ${r.补建.项目} 个）。` : ""}整批可以撤回。`,
          });
          on完了();
          return;
        }
        // 别处在写同一批（两个人同时点了导入）：它会写完，这边不抢
        if (r.状态 !== "applying") {
          就地.info("这一批别处正在导入，到批次列表里看进度");
          on完了();
          return;
        }
      }
    } catch (e) {
      就地.error(`${错话(e)}。已写进去的留着，到批次列表里点「接着导入」`);
    } finally {
      set忙(null); set进度(null);
    }
  }

  async function 丢掉() {
    set忙("丢掉");
    try {
      await 丢掉试跑(批次Id);
      on完了();
    } catch (e) {
      就地.error(错话(e));
      return { ok: false }; // 没成：确认条留着
    } finally {
      set忙(null);
    }
  }

  const 改列 = (e: 实体, 表头: string, 字段: string) => set改((x) => ({ ...x, 列: { ...x.列, [e]: { ...x.列?.[e], [表头]: 字段 } } }));
  const 改值 = (名: 值对照名, 原值: string, 值: string) => set改((x) => ({ ...x, 值: { ...x.值, [名]: { ...x.值?.[名], [原值]: 值 } } }));
  const 改人 = (写法: string, id: string) => set改((x) => ({ ...x, 负责人: { ...x.负责人, [写法]: id } }));
  const 改格式 = (类: 格式类, 原值: string, to: string) => set改((x) => ({ ...x, 格式: { ...x.格式, [类]: { ...x.格式?.[类], [原值]: to } } }));
  const 改同一家 = (键: string, 是: boolean) => set改((x) => ({ ...x, 同一家: { ...x.同一家, [键]: 是 } }));

  // 老批次的报告没有这一块
  const 清洗 = 报告.清洗 ?? { 格式: [], 同一家: [] };
  const 谁认 = (手动: boolean, 说明?: string) => (手动 ? <Tag color="blue">手动</Tag> : 说明 ? <Tag color={说明色[说明]}>{说明}</Tag> : null);

  const 列表格 = (e: 实体, 列们: 报告列[]) => {
    const 选项 = [
      ...标准字段[e].map((f) => ({ value: f, label: 字段中文[f] ?? f })),
      { value: 进备注, label: e === "followup" ? "拼进内容" : "拼进备注" },
      { value: "", label: "不用" },
    ];
    return (
      <Table<报告列> data-set-id="enterprise.rep.cols"
        key={e}
        rowKey="表头"
        size="small"
        pagination={false}
        dataSource={列们}
        title={() => <b>{名(e)}</b>}
        columns={[
          { title: "原系统的列", dataIndex: "表头", width: 180 },
          {
            title: "落到我们的",
            width: 200,
            render: (_, c) => (
              <WhyOff why={写挡}><Select data-set-id="enterprise.rep.col_target"
                size="small"
                style={{ width: 180 }}
                disabled={只读}
                value={改.列?.[e]?.[c.表头] ?? c.字段}
                options={选项}
                onChange={(v) => 改列(e, c.表头, v)}
              /></WhyOff>
            ),
          },
          { title: "谁认的", width: 80, render: (_, c) => (改.列?.[e]?.[c.表头] !== undefined ? <Tag color="blue">手动</Tag> : c.说明 ? <Tag color={说明色[c.说明]}>{c.说明}</Tag> : null) },
          { title: "样例", render: (_, c) => <Typography.Text type="secondary" ellipsis={{ tooltip: true }}>{c.样例.filter(Boolean).slice(0, 3).join(" / ") || "—"}</Typography.Text> },
        ]}
      />
    );
  };

  // 企业版只用项目时，「商机」行建成项目，界面上也叫项目
  const 名 = (e: 实体) => (e === "opportunity" && 报告.映射.项目 ? "项目" : 实体名[e]);
  const 要选类别 = 报告.文件.filter((f) => !f.实体);
  // 没变的（和上次导的一样）写的时候直接跳过，不算「会写」；全是没变的不给正式导入，免得留一个空批次（11-03 完成度 D7-5、D7-9）
  const 没变数 = 实体顺序.reduce((a, e) => a + 报告.按类[e].没变, 0);
  const 要写 = 报告.合计.待写 - 没变数;

  const 默认当前 = 改.默认负责人Id ?? 报告.映射.默认负责人.id;

  return (
    <Space orientation="vertical" size={14} style={{ display: "flex" }}>{没写格话(没写) && <Typography.Text role="status" data-testid="ent-import-cells-skipped">{没写格话(没写)}</Typography.Text>}
      {报告.提醒.length > 0 && (
        <Alert
          type="warning"
          showIcon
          title="这次试跑要你看一眼的"
          description={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {报告.提醒.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          }
        />
      )}

      {报告.文件.length > 0 && (
        <Table data-set-id="enterprise.rep.files"
          rowKey="名"
          size="small"
          pagination={false}
          dataSource={报告.文件}
          title={() => <b>读进来的文件</b>}
          columns={[
            { title: "文件", dataIndex: "名" },
            { title: "行数", dataIndex: "行数", width: 90 },
            {
              title: "是哪一类",
              width: 200,
              render: (_, f) => (
                <WhyOff why={写挡}><Select<实体> data-set-id="enterprise.rep.file_kind"
                  size="small"
                  style={{ width: 170 }}
                  // 从客户表里拆出来的联系人：跟着那张表走，改那张表的类别就行
                  disabled={只读 || !!f.拆自}
                  title={f.拆自 ? `从「${f.拆自}」里拆出来的，改那张表的类别` : undefined}
                  status={!f.实体 && !改.文件实体?.[f.名] ? "warning" : undefined}
                  placeholder="认不出，请选"
                  value={改.文件实体?.[f.名] ?? f.实体 ?? undefined}
                  options={实体顺序.map((e) => ({ value: e, label: 名(e) }))}
                  onChange={(v) => set改((x) => ({ ...x, 文件实体: { ...x.文件实体, [f.名]: v } }))}
                /></WhyOff>
              ),
            },
            { title: "读的时候发现的", render: (_, f) => f.提醒.join("；") || "—" },
          ]}
        />
      )}

      <Table data-set-id="enterprise.rep.sheets"
        rowKey="实体"
        size="small"
        pagination={false}
        title={() => (
          <b>
            一共 {报告.合计.记录} 条：会写 {要写} 条{没变数 > 0 && `，没变 ${没变数} 条（和上次导的一样，不再写）`}，跳过 {报告.合计.跳过} 条，要看一眼的 {报告.合计.提醒} 条
          </b>
        )}
        dataSource={实体顺序.map((e) => ({ 实体: e, ...报告.按类[e] })).filter((x) => x.待写 + x.跳过 + x.提醒 > 0)}
        columns={[
          { title: "类别", render: (_, x) => 名(x.实体) },
          { title: "新建", dataIndex: "新建" },
          { title: "更新", dataIndex: "更新" },
          { title: "没变", dataIndex: "没变" },
          { title: "并入已有", dataIndex: "并入" },
          { title: "跳过", dataIndex: "跳过" },
          { title: "要看一眼", dataIndex: "提醒" },
        ]}
      />

      {报告.预演 && (
        <Table data-set-id="enterprise.rep.preview"
          rowKey="实体"
          size="small"
          pagination={false}
          title={() => (
            <b>
              先照正式导入演了一遍（没写进库）：写完会新建 {报告.预演!.合计.新建} 条、更新 {报告.预演!.合计.更新} 条、跳过 {报告.预演!.合计.跳过} 条、冲突 {报告.预演!.合计.冲突} 条、写不进 {报告.预演!.合计.失败} 条{报告.预演!.补建 && `；对不上项目的沟通 ${报告.预演!.补建.沟通} 条挂到潜客培育项目（其中新建 ${报告.预演!.补建.项目} 个）`}
            </b>
          )}
          footer={() => (
            <Typography.Text type="secondary">
              以这张为准。上一张是按清洗分的：真写时没变的、并入已有的算跳过，我们这边改过的记冲突
              {报告.合计.跳过 > 0 && `；跳过里含清洗时就跳过的 ${报告.合计.跳过} 条`}
            </Typography.Text>
          )}
          dataSource={实体顺序.flatMap((e) => (报告.预演!.按类[e] ? [{ 实体: e, ...报告.预演!.按类[e]! }] : []))}
          columns={[
            { title: "类别", render: (_, x) => 名(x.实体) },
            { title: "新建", dataIndex: "新建" },
            { title: "更新", dataIndex: "更新" },
            { title: "跳过", dataIndex: "跳过" },
            { title: "冲突", dataIndex: "冲突" },
            { title: "写不进", dataIndex: "失败" },
          ]}
        />
      )}

      {报告.公海 && 报告.公海.会掉 > 0 && (
        <Alert type="info" showIcon title={`导入后会有 ${报告.公海.会掉} 个客户放进公海`} description={`业务设置里开了「${报告.公海.天数} 天没跟进放进公海」，按原系统的跟进时间算，这些客户已经超过期限。不想这样，导入前先去业务配置里调天数。`} />
      )}

      {(() => {
        // 落到默认负责人（没指定就进公海，11-02）的：原系统没写负责人 / 写了对不上。分类里是全量的数，问题表只列前一部分
        const 数 = (类别: 问题["类别"]) => 报告.问题分类.filter((c) => c.类别 === 类别).reduce((a, c) => a + c.数, 0);
        const 空 = 数("负责人空着"), 错 = 数("负责人对不上");
        if (!空 && !错) return null;
        const 默认Id = 改.默认负责人Id ?? 报告.映射.默认负责人.id;
        // 默认负责人是停用成员时也带「（已停用）」：和下面下拉同一份选项（补停用成员选项）里取
        const 谁 = 补停用成员选项(成员选项, 默认Id, 概况.全部成员名).find((o) => o.value === 默认Id)?.label ?? 报告.映射.默认负责人.名;
        const 条数 = [空 && `${空} 条没写负责人`, 错 && `${错} 条负责人对不上`].filter(Boolean).join("、");
        if (!默认Id) {
          return (
            <Alert
              type="warning"
              showIcon
              title={`${条数}，不会落到任何人，进公海`}
              description={`客户挂在「${无负责人占位名}」下面，项目没有负责人，都等人在公海里领。要归到人，就在下面「负责人对谁」里选默认负责人，或把原系统的写法对到具体的人，再试跑一遍。`}
            />
          );
        }
        return (
          <Alert
            type="warning"
            showIcon
            title={`${条数}，会落到「${谁}」名下`}
            description="导进来全挂在一个人名下，这个人的客户列表、待办会一下子多很多。不对就在下面「负责人对谁」里换默认负责人，或把原系统的写法对到具体的人，再试跑一遍。"
          />
        );
      })()}

      {报告.问题总数 > 0 && (
        <div>
          <Space wrap size={[6, 6]} style={{ marginBottom: 8 }}>
            {报告.问题分类.map((c) => (
              <Tag key={`${c.实体}-${c.级别}-${c.类别}`} color={c.级别 === "跳过" ? "red" : "gold"}>
                {名(c.实体)} · {c.类别} · {c.级别} {c.数}
              </Tag>
            ))}
          </Space>
          <Table<问题> data-set-id="enterprise.rep.issues"
            rowKey={(p) => `${p.实体}-${p.外部ID}-${p.类别}-${p.行号 ?? ""}`}
            size="small"
            dataSource={报告.问题}
            pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
            title={() =>
              报告.问题总数 > 报告.问题.length ? (
                <Typography.Text type="secondary">问题一共 {报告.问题总数} 条，这里列前 {报告.问题.length} 条；改好映射重新试跑会少很多</Typography.Text>
              ) : null
            }
            columns={[
              { title: "", width: 64, render: (_, p) => <Tag color={p.级别 === "跳过" ? "red" : "gold"}>{p.级别}</Tag> },
              { title: "类别", width: 110, dataIndex: "类别" },
              { title: "哪一条", width: 220, render: (_, p) => `${名(p.实体)} · ${p.出处 ? `${p.出处}${p.行号 ? ` 第 ${p.行号} 行` : ""}` : p.外部ID}` },
              {
                title: "说明",
                render: (_, p) => (
                  <>
                    {p.说明}
                    {/* 号码重复：撞到的那位点得进去（新开一页，报告不丢） */}
                    {p.链接?.map((x) => (
                      <a key={x.客户Id + x.名} href={`/customers/${encodeURIComponent(x.客户Id)}`} target="_blank" rel="noreferrer" style={{ marginLeft: 8 }}>
                        {x.名}
                      </a>
                    ))}
                  </>
                ),
              },
            ]}
          />
        </div>
      )}

      <Collapse
        items={[
          {
            key: "列",
            label: "列对到哪个字段",
            children: (
              <Space orientation="vertical" size={12} style={{ display: "flex" }}>
                {实体顺序.filter((e) => 报告.映射.列[e]?.length).map((e) => 列表格(e, 报告.映射.列[e]!))}
              </Space>
            ),
          },
          ...(报告.映射.值.length
            ? [
                {
                  key: "值",
                  label: `阶段、状态这些值怎么换（${报告.映射.值.length}）`,
                  children: (
                    <Table data-set-id="enterprise.rep.values"
                      rowKey={(v) => `${v.名}-${v.原值}`}
                      size="small"
                      pagination={false}
                      dataSource={报告.映射.值}
                      columns={[
                        { title: "", width: 100, dataIndex: "叫法" },
                        { title: "原系统的值", dataIndex: "原值" },
                        {
                          title: "换成我们的",
                          width: 220,
                          render: (_, v) => (
                            <WhyOff why={写挡}><Select data-set-id="enterprise.rep.value_to"
                              size="small"
                              style={{ width: 200 }}
                              disabled={只读}
                              value={改.值?.[v.名]?.[v.原值] ?? v.我们的值}
                              options={(概况.合法值们[v.名] ?? []).map((x) => ({ value: x.值, label: x.说法 }))}
                              onChange={(x) => 改值(v.名, v.原值, x)}
                            /></WhyOff>
                          ),
                        },
                        { title: "谁认的", width: 80, render: (_, v) => (改.值?.[v.名]?.[v.原值] !== undefined ? <Tag color="blue">手动</Tag> : v.说明 ? <Tag color={说明色[v.说明]}>{v.说明}</Tag> : null) },
                      ]}
                    />
                  ),
                },
              ]
            : []),
          ...(清洗.格式.length + 清洗.同一家.length
            ? [
                {
                  key: "清洗",
                  label: `AI 清洗认的（${清洗.格式.length + 清洗.同一家.length}）`,
                  children: (
                    <Space orientation="vertical" size={10} style={{ display: "flex" }}>
                      <Typography.Text type="secondary">
                        只补规则认不出的格子：AI 认的还要按规则再认一遍才用，认不出的照原样进备注。不对就在这里改，或整块不采用。
                      </Typography.Text>
                      <WhyOff why={写挡}><Checkbox data-set-id="enterprise.rep.no_ai_clean" disabled={只读} checked={!!改.不采用AI清洗} onChange={(e) => set改((x) => ({ ...x, 不采用AI清洗: e.target.checked || undefined }))}>
                        整块不采用 AI 认的（人改过的留着）
                      </Checkbox></WhyOff>
                      {清洗.格式.length > 0 && (
                        <Table data-set-id="enterprise.rep.formats"
                          rowKey={(f) => `${f.类}-${f.原值}`}
                          size="small"
                          pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
                          dataSource={清洗.格式}
                          title={() => <b>格子认作什么</b>}
                          columns={[
                            { title: "", width: 64, dataIndex: "类" },
                            { title: "原来写的", render: (_, f) => <Typography.Text ellipsis={{ tooltip: true }}>{f.原值}</Typography.Text> },
                            {
                              title: "认作",
                              width: 220,
                              render: (_, f) => (
                                <WhyOff why={写挡}><Input data-set-id="enterprise.rep.format_as"
                                  size="small"
                                  style={{ width: 200 }}
                                  disabled={只读}
                                  placeholder="不认，进备注"
                                  value={改.格式?.[f.类]?.[f.原值] ?? f.认作}
                                  onChange={(e) => 改格式(f.类, f.原值, e.target.value)}
                                /></WhyOff>
                              ),
                            },
                            { title: "谁认的", width: 80, render: (_, f) => 谁认(改.格式?.[f.类]?.[f.原值] !== undefined, f.说明) },
                          ]}
                        />
                      )}
                      {清洗.同一家.length > 0 && (
                        <Table data-set-id="enterprise.rep.same_firm"
                          rowKey="键"
                          size="small"
                          pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
                          dataSource={清洗.同一家}
                          title={() => <b>名字很像的两家</b>}
                          columns={[
                            { title: "前一家", render: (_, g) => <Typography.Text ellipsis={{ tooltip: true }}>{g.前}</Typography.Text> },
                            { title: "后一家", render: (_, g) => <Typography.Text ellipsis={{ tooltip: true }}>{g.后}</Typography.Text> },
                            {
                              title: "是不是同一家",
                              width: 160,
                              render: (_, g) => (
                                <WhyOff why={写挡}><Select data-set-id="enterprise.rep.same_firm_pick"
                                  size="small"
                                  style={{ width: 140 }}
                                  disabled={只读}
                                  value={改.同一家?.[g.键] ?? g.是}
                                  options={[
                                    { value: true, label: "同一家，合成一条" },
                                    { value: false, label: "不是，分开导" },
                                  ]}
                                  onChange={(v) => 改同一家(g.键, v)}
                                /></WhyOff>
                              ),
                            },
                            { title: "谁认的", width: 80, render: (_, g) => 谁认(改.同一家?.[g.键] !== undefined, g.说明) },
                          ]}
                        />
                      )}
                    </Space>
                  ),
                },
              ]
            : []),
          {
            key: "人",
            label: `负责人对谁（${报告.映射.负责人.length}）`,
            children: (
              <Space orientation="vertical" size={10} style={{ display: "flex" }}>
                <Space size={8}>
                  空着、对不上的落到
                  <WhyOff why={写挡}><Select data-set-id="enterprise.rep.default_owner"
                    size="small"
                    style={{ width: 180 }}
                    disabled={只读}
                    value={默认当前}
                    options={补停用成员选项([{ value: "", label: "不指定（进公海）" }, ...成员选项], 默认当前, 概况.全部成员名)}
                    onChange={(v) => set改((x) => ({ ...x, 默认负责人Id: v }))}
                  /></WhyOff>
                  名下
                </Space>
                {报告.映射.负责人.length > 0 && (
                  <Table data-set-id="enterprise.rep.owners"
                    rowKey="写法"
                    size="small"
                    pagination={false}
                    dataSource={报告.映射.负责人}
                    columns={[
                      { title: "原系统里写的", dataIndex: "写法" },
                      {
                        title: "我们的成员",
                        width: 220,
                        render: (_, p) => {
                          const 当前 = 改.负责人?.[p.写法] ?? p.成员Id;
                          return (
                          <WhyOff why={写挡}><Select data-set-id="enterprise.rep.owner_pick"
                            size="small"
                            style={{ width: 200 }}
                            disabled={只读}
                            value={当前}
                            options={补停用成员选项([{ value: "", label: "用默认负责人" }, ...成员选项], 当前, 概况.全部成员名)}
                            onChange={(v) => 改人(p.写法, v)}
                          /></WhyOff>
                          );
                        },
                      },
                      { title: "谁认的", width: 80, render: (_, p) => (改.负责人?.[p.写法] !== undefined ? <Tag color="blue">手动</Tag> : p.说明 ? <Tag color={说明色[p.说明]}>{p.说明}</Tag> : null) },
                    ]}
                  />
                )}
              </Space>
            ),
          },
        ]}
      />

      {进度 && <Progress percent={Math.floor((进度.写到 / Math.max(1, 进度.总数)) * 100)} status="active" format={() => `${进度.写到} / ${进度.总数}`} />}

      {!只看报告 && (
        <Space wrap size={8}>
          <WhyOff why={写挡 || (!改了几处 && "还没改映射，改了才用重新试跑")}><Button data-set-id="enterprise.act.enterpriseimportreport1" disabled={!改了几处 || !!忙 || !!写挡} loading={忙 === "重跑"} onClick={() => void 重跑()}>
            按改的重新试跑{改了几处 ? `（改了 ${改了几处} 处）` : ""}
          </Button></WhyOff>
          <WhyOff why={视图中 && 视图外部话}><Button data-set-id="enterprise.act.enterpriseimportreport1" disabled={!!忙 || 视图中} loading={忙 === "对照表"} onClick={() => void 下对照表()}>
            下载对照表
          </Button></WhyOff>
          <WhyOff why={写挡 || (改了几处 > 0 && "页面上改的还没重新试跑，先试跑或撤掉再传对照表")}><Button data-set-id="enterprise.act.enterpriseimportreport2" disabled={!!忙 || 改了几处 > 0 || !!写挡} onClick={() => 选对照表.current?.click()}>
            传回填好的对照表
          </Button></WhyOff>
          <input data-set-id="enterprise.rep.upload_sheet"
            ref={选对照表}
            type="file"
            accept=".csv,.xlsx"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void 传对照表(f);
            }}
          />
          <WhyOff why={写挡 ? 写挡 : 忙 ? null : 要写 <= 0 ? (没变数 > 0 ? "都和上次导的一样，没有要写的" : "没有要写的") : 要选类别.length === 报告.文件.length && 报告.文件.length > 0 && "先在上面给文件选类别"}><Button data-set-id="enterprise.act.enterpriseimportreport3"
            type="primary"
            disabled={!!忙 || !!写挡 || 要写 <= 0 || (要选类别.length === 报告.文件.length && 报告.文件.length > 0)}
            loading={忙 === "导入"}
            onClick={() => set清单开(true)}
          >
            确认，正式导入
          </Button></WhyOff>
          <Modal
            open={清单开}
            title="正式导入"
            okText="导入"
            okButtonProps={{ disabled: 改了几处 > 0 || (要选线 && !线), loading: 忙 === "导入" }}
            onOk={() => {
              set清单开(false);
              void 导入();
            }}
            onCancel={() => set清单开(false)}
            destroyOnHidden
          >
            <ol style={{ paddingLeft: 20, margin: 0, display: "grid", gap: 12 }}>
              {改了几处 > 0 && (
                <li>
                  <Typography.Text type="danger">你改的映射还没重新试跑，先点「按改的重新试跑」再导入</Typography.Text>
                </li>
              )}
              {要选线 && (
                <li>
                  <div style={{ marginBottom: 6 }}>这批新建的客户、项目归哪条业务线（必选）</div>
                  <Radio.Group data-set-id="enterprise.rep.line" value={线} onChange={(e) => set线(e.target.value)} options={["内贸", "外贸", "暂不分配"].map((x) => ({ value: x, label: x }))} />
                  <div>
                    <Typography.Text type="secondary">暂不分配的不进自动分配；已有的客户、项目不改业务线</Typography.Text>
                  </div>
                  {线 === "外贸" && !!报告.外贸缺号 && <Typography.Text type="warning">有 {报告.外贸缺号} 条没有能用的手机号（只有 WhatsApp 用户名，或号码认不出），选外贸不会导入，原因逐行写在报告里</Typography.Text>}
                </li>
              )}
              <li>
                {报告.预演
                  ? `会新建 ${报告.预演.合计.新建} 条、更新 ${报告.预演.合计.更新} 条，跳过 ${报告.预演.合计.跳过} 条，${报告.预演.合计.冲突} 条冲突${报告.预演.合计.失败 ? `，${报告.预演.合计.失败} 条写不进` : ""}。`
                  : `会写 ${要写} 条（跳过 ${报告.合计.跳过} 条${没变数 ? `，没变 ${没变数} 条` : ""}）。`}
                我们这边改过的不覆盖，只记一笔冲突。
              </li>
              <li>导完可以整批撤回。</li>
            </ol>
          </Modal>
          <WhyOff why={写挡}><InlineConfirm 问="只删这份报告，什么都没写进去" 是="不要了" 开={写挡 || 忙 ? false : undefined} 做={() => 丢掉()}>
            <Button type="text" danger disabled={!!忙 || !!写挡} loading={忙 === "丢掉"}>
              不要这次试跑
            </Button>
          </InlineConfirm></WhyOff>
        </Space>
      )}
      {提示条}
    </Space>
  );
}
