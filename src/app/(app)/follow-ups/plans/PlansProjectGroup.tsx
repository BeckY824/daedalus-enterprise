"use client";

import { useContext, useEffect, useState } from "react";
import { 抽屉里 } from "@/lib/drawer-return";
import { 项目每批 } from "@/lib/plans-project-light";
import { Button, Tag, Tooltip } from "antd";
import { ProjectOutlined } from "@ant-design/icons";
import { RowLink, UserCell } from "@/components/ui";
import { fmtDateTime } from "@/lib/utils";
import { 截止说法 } from "@/lib/deadline";
import { 下一步时刻, type 存下一步时间 } from "@/components/NextStepTimeButton";
import type { 项目下一步 } from "./PlansView";

const 标签样式 = { margin: 0 } as const;
const 图标样式 = { width: 24, display: "inline-flex", justifyContent: "center", color: "var(--text-muted)" } as const;
const 客户名样式 = { minWidth: 0, overflowWrap: "anywhere" } as const;

/** T-0615：一组「项目下一步」可到上千行：先摆前 100 行，点「再看」加一批。计数各组自己的；父级用 key 绑范围（scope），切「我的 / 全部成员」重挂复位 */
export default function PlansProjectGroup({ 名 = "", 项目, 看全部, 只有我, 存下一步, 补详情 }: { 补详情?: (keys: string[]) => Promise<{ 项目下一步?: 项目下一步[] }>; 名?: string; 项目: 项目下一步[]; 看全部: boolean; 只有我: boolean; 存下一步?: 存下一步时间 }) {
  const 记 = useContext(抽屉里);
  const [显示, set显示] = useState(() => 记?.[名] ?? 项目每批);
  const 再看 = () => set显示((n) => { if (记) 记[名] = n + 项目每批; return n + 项目每批; });
  // T-1071：分批时超出首批的行没有详情，摆到了才去取；项目换了一版（刷新过）就作废重来
  const [补, set补] = useState<{ 源: 项目下一步[]; 行: Map<string, 项目下一步>; 没了: Set<string> }>(() => ({ 源: 项目, 行: new Map(), 没了: new Set() }));
  const 到 = 补.源 === 项目 ? 补 : null;
  const 摆 = 项目.slice(0, 显示).flatMap((x) => (x.待取 ? (到?.没了.has(x.key) ? [] : [到?.行.get(x.key) ?? x]) : [x]));
  const 缺 = 摆.filter((x) => x.待取).map((x) => x.key).slice(0, 500).join(",");
  const [补失败, set补失败] = useState<string | null>(null);
  const [第几次, set第几次] = useState(0);
  const 没取到 = 补失败 !== null && 补失败 === 缺;
  useEffect(() => {
    if (!缺 || !补详情) return;
    let 停 = false;
    const keys = 缺.split(",");
    补详情(keys).then((r) => {
      if (停) return;
      set补((v) => {
        const 行 = new Map(v.源 === 项目 ? v.行 : []), 没了 = new Set(v.源 === 项目 ? v.没了 : []);
        for (const x of r.项目下一步 ?? []) 行.set(x.key, x);
        for (const k of keys) if (!行.has(k)) 没了.add(k);
        return { 源: 项目, 行, 没了 };
      });
    }).catch(() => { if (!停) set补失败(缺); });
    return () => { 停 = true; };
  }, [缺, 补详情, 项目, 第几次]);
  return (
    <>
      {摆.map((x) => x.待取 ? (
        <div key={x.key} className="plan-row plan-row-wait" aria-busy={!没取到}>
          <span aria-hidden style={图标样式}><ProjectOutlined /></span>
          <span className="plan-row-m"><span className="plan-row-t">{没取到 ? "没取到" : "正在取…"}</span></span>
          {没取到 && <Button type="link" size="small" onClick={() => { set补失败(null); set第几次((n) => n + 1); }}>重试</Button>}
        </div>
      ) : (
        <div key={x.key} className="plan-row">
          <ProjectOutlined aria-hidden style={图标样式} />
          <span className="plan-row-m">
            <span className="plan-row-t">{x.下一步 || "下一步"}</span>
            <span className="plan-row-s">
              {x.进不了 ? <span style={客户名样式}>{x.项目名}</span> : <RowLink href={x.地址 ?? `/projects/${x.id}`} style={客户名样式}>{x.项目名}</RowLink>}
              <Tag style={标签样式}>来自项目</Tag>
            </span>
          </span>
          {!只有我 && 看全部 && <UserCell name={x.ownerName} size={22} />}
          {x.能改下一步 && 存下一步
            ? <下一步时刻 projectId={x.id} 墙钟={x.墙钟 ?? null} 能改 存={存下一步} className="plan-row-d" />
            : <Tooltip title={x.有效时刻 ? fmtDateTime(x.有效时刻) : undefined}><span className="plan-row-d">{截止说法(x.有效时刻 ?? x.时间)}</span></Tooltip>}
        </div>
      ))}
      {项目.length > 显示 && <Button block type="text" size="small" className="pipe-more" onClick={再看}>再看 {Math.min(项目每批, 项目.length - 显示)} 个项目下一步<span className="pipe-n">还有 {项目.length - 显示}</span></Button>}
    </>
  );
}
