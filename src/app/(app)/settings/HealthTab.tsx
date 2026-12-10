"use client";
/**
 * 设置 →「系统自检」（二阶段 11.6 F）：只给系统管理员，只读。
 * 夜扫各任务最近一次跑没跑 / 成败 / 耗时，通知（飞书推送）失败率，近期服务端报错计数。
 * 没记录的项写「暂无记录」，不写 0、不写「正常」。数据走 读系统自检()，服务端另判「能进设置」。
 */
import { useEffect, useState } from "react";
import { Card, Tag } from "antd";
import { 读系统自检, type 自检结果 } from "./health-actions";

const 暂无 = "暂无记录";
/** ISO → 北京时间 "MM-DD HH:mm"（纯格式化，不看现在） */
const 京 = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : 暂无);
const 毫秒话 = (ms: number | null) => (ms == null ? "—" : ms >= 1000 ? `${(ms / 1000).toFixed(1)} 秒` : `${ms} 毫秒`);
const 百分 = (x: number | null) => (x == null ? 暂无 : `${(x * 100).toFixed(1)}%`);

export default function HealthTab() {
  const [数, 设数] = useState<自检结果 | null>(null);
  useEffect(() => {
    let 活 = true;
    void 读系统自检().then((r) => 活 && 设数(r)).catch(() => {});
    return () => { 活 = false; };
  }, []);
  if (!数) return <Card title="系统自检" size="small" loading />;
  if (!数.ok) return <Card title="系统自检" size="small"><p className="set-id-who">{数.error}</p></Card>;
  const { 夜扫, 报错, 通知 } = 数;
  return (
    <div data-testid="health-board">
      <Card title="夜扫（定时任务）" size="small" data-set-find="自检 夜扫 定时任务 耗时">
        <p className="set-id-who">
          截至 {京(数.截至)}（北京时间）。只在起钟那遍、有任务出错、或整遍超 1 秒时才写记录，所以「最近一遍」是最近一次有记录的那遍，不是每分钟的心跳。
        </p>
        {!夜扫 ? (
          <p data-testid="health-nightly-empty">{暂无}（运行记录没开或还没写过）</p>
        ) : (
          <>
            <dl className="set-license">
              <div className="set-license-row"><dt>最近一遍</dt><dd>{京(夜扫.最近一遍)}{夜扫.最近一遍有出错 && <Tag color="red">有任务出错</Tag>}</dd></div>
              <div className="set-license-row"><dt>整遍耗时</dt><dd>{夜扫.最近一遍 ? 毫秒话(夜扫.最近一遍耗时毫秒) : 暂无}</dd></div>
            </dl>
            {夜扫.项们.length === 0 ? <p>{暂无}（近 7 天没有任务级记录）</p> : (
              <dl className="set-license" data-testid="health-nightly-items">
                {夜扫.项们.map((x) => (
                  <div key={x.项} className="set-license-row">
                    <dt title={x.项}>{x.项}</dt>
                    <dd title={`${京(x.最近记录)} · ${毫秒话(x.最近耗时毫秒)}`}>
                      {京(x.最近记录)} · {毫秒话(x.最近耗时毫秒)} · {x.最近结果 === "出错" ? <Tag color="red">出错{x.连败 > 1 ? `（连败 ${x.连败} 次）` : ""}</Tag> : <Tag color="green">成功</Tag>}
                      {x.出错次数 > 0 && <span> · 近 7 天出错 {x.出错次数} 次</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
      </Card>
      <Card title="通知发送（飞书推送）" size="small">
        <dl className="set-license" data-testid="health-notice">
          <div className="set-license-row"><dt>失败率（近 {通知.天数} 天）</dt><dd>{百分(通知.失败率)}</dd></div>
          <div className="set-license-row"><dt>已推 / 失败</dt><dd>{通知.已推} / {通知.失败}</dd></div>
          <div className="set-license-row"><dt>没推 / 待推</dt><dd>{通知.没推} / {通知.待推}</dd></div>
          {通知.原因们.map((r) => (
            <div key={r.原因} className="set-license-row"><dt>失败原因</dt><dd title={r.原因}>{r.原因} × {r.次数}</dd></div>
          ))}
        </dl>
        <p className="set-id-who">失败率 = 失败 /（已推 + 失败）；「没推」是开关关着或没绑飞书，不算失败。钉钉、站内铃铛没有发送状态，暂无记录。</p>
      </Card>
      <Card title="服务端报错" size="small">
        {!报错 ? <p>{暂无}（运行记录没开或还没写过）</p> : (
          <dl className="set-license" data-testid="health-errors">
            <div className="set-license-row"><dt>近 24 小时</dt><dd>{报错.近24小时} 条</dd></div>
            <div className="set-license-row"><dt>近 7 天</dt><dd>{报错.近7天} 条（其中夜扫任务出错 {报错.夜扫出错近7天}）</dd></div>
            <div className="set-license-row"><dt>最近一条</dt><dd>{报错.最近一条 ? 京(报错.最近一条) : "近 7 天没有"}</dd></div>
            {报错.按类.map((c) => <div key={c.类} className="set-license-row"><dt>{c.类}</dt><dd>{c.次数} 条</dd></div>)}
          </dl>
        )}
      </Card>
    </div>
  );
}
