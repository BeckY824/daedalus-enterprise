"use client";
/**
 * 设置 →「授权信息」（2.2）：只读。版本、授权类型、启用的功能、席位、授权有效期至。
 * 「有效期至」只原样显示，不比现在、不变色、不弹窗、不倒计时；停用靠换授权文件或关开关（部署动作）。
 */
import { Card, Tag } from "antd";
import type { 授权信息视图 } from "@/lib/license-view";

export default function LicenseTab({ value }: { value: 授权信息视图 }) {
  const 行: [string, React.ReactNode][] = [
    ["授权版本", value.版本],
    ["授权类型", value.类型],
    ["席位", `已用 ${value.席位已用} / 上限 ${value.席位上限}`],
    ["授权有效期至", value.有效期至],
  ];
  return (
    {/* 标题「授权信息」由外层段标题写（U-15⑥），卡上不再写第二遍 */}
    <Card size="small" data-set-id="license.info" data-set-find="授权 席位 有效期 版本 功能">
      {value.原因 && <p className="set-id-who" data-testid="license-reason">{value.原因}</p>}
      <dl className="set-license">
        {行.map(([k, v]) => (
          <div key={k} className="set-license-row">
            <dt>{k}</dt>
            <dd title={typeof v === "string" ? v : undefined}>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="set-license-feat">
        <div className="set-license-feat-h">启用的功能（{value.功能说明}）</div>
        <div className="set-license-tags" data-testid="license-features">
          {value.功能们.length ? value.功能们.map((f) => <Tag key={f.key}>{f.名}</Tag>) : "—"}
        </div>
      </div>
    </Card>
  );
}
