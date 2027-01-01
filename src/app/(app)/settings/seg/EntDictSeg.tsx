"use client";

import { LeftOutlined } from "@/components/icons";
import { useEffect, useState } from "react";
import { Button, Segmented } from "antd";
import { 加企业选项, 改企业选项 } from "../ent-dict-actions";
import { 字典种类们, 字典定义, type 字典种类 } from "@/lib/biz-core/dict-kinds";
import { 是锁死字典 } from "@/lib/biz-core/dict-lock";
import { 是状态类, 新值怎么算 } from "@/lib/biz-core/status-dict";
import type { 分配谁能用配置 } from "@/lib/biz-core/assign-use";
import { 跳到项事件, 字典锚种类 } from "@/lib/enterprise/settings-jump";
import { 卡忙, 字典项 } from "@/components/settings/project-shared";
import DictCard from "./DictCard";
import AssignTable from "./AssignTable";

/** 企业版选项字典：上面切换是哪一类，下面就是那一类的字典卡。只给选项，哪里都不强制必填 */
/** 显示顺序（E-1026）：客户类型、客户属性排最前，其余照 字典种类们；只管下拉里的排列，不动种类本身的顺序 */
const 显示顺序: readonly 字典种类[] = ["custType", "custAttr", ...字典种类们.filter((k) => k !== "custType" && k !== "custAttr")];

/** 改名后老数据确实还显示旧名的几类（T-1671）；号码类型、客户状态、合同 / 备货状态会跟着变，别的类没逐个核过，都不写 */
const 改名留旧字: readonly 字典种类[] = ["custType", "projTag", "recycle", "invalid"];

export default function EntDictCard({ 各类, 谁能用配置, 挡, 卡, 分配在别处 }: {
  各类: Record<string, 字典项[]>; 谁能用配置: 分配谁能用配置; 挡: string | null; 卡: (键: string) => 卡忙; 分配在别处?: boolean;
}) {
  const [种类, set种类] = useState<字典种类>(显示顺序[0]);
  const [进了, set进了] = useState(false);
  const 定义 = 字典定义[种类];
  /* 搜索 / 深链 #dict.<种类>：切到那一类（E-1026）。已挂载听跳转事件；刚挂上读一次地址栏的 # */
  useEffect(() => {
    const 认 = (id: string) => { const k = 字典锚种类(id); if (k && !(分配在别处 && k === "assign")) { set种类(k); set进了(true); } };
    认(decodeURIComponent(window.location.hash.slice(1)));
    const 听 = (e: Event) => 认(String((e as CustomEvent).detail ?? ""));
    window.addEventListener(跳到项事件, 听);
    return () => window.removeEventListener(跳到项事件, 听);
  }, [分配在别处]);
  const 类们 = 分配在别处 ? 显示顺序.filter((k) => k !== "assign") : 显示顺序;
  return (
    // data-set-find：设置搜索直达的锚点（SettingsView 找卡），这几个词落在这一块，标题里没有
    // 左右两栏（U363）：左边选哪一类，右边改这一类；窄屏先列后进（settings.css 按 data-in 切）
    <div className="ent-dict" data-in={进了 ? "1" : "0"} data-set-find={分配在别处 ? "字典 回收原因" : "字典 分配方式 回收原因"}>
      <div className="ent-dict-cols">
        {/* 窄屏回到列表后再点当前这一类也要能进去：值没变不触发 onChange，单选钮本身的点击会冒上来（键盘空格也算） */}
        <div className="ent-dict-nav" onClickCapture={(e) => { if ((e.target as HTMLElement).closest(".ant-segmented-item")) set进了(true); }}>
          <Segmented data-set-id="project.dict_tabs"
            vertical
            block
            aria-label="选项类别"
            value={种类}
            onChange={(v) => { set种类(v as 字典种类); set进了(true); }}
            options={类们.map((k) => ({ value: k, label: 字典定义[k].名 }))}
          />
        </div>
        <div className="ent-dict-main">
          <Button data-set-id="project.dict_tabs" className="ent-dict-back" type="link" onClick={() => set进了(false)}><LeftOutlined aria-hidden /> 全部分类</Button>
          <div data-set-id={`dict.${种类}`} className="ent-dict-anchor">
            {种类 === "assign" ? <AssignTable 项们={各类.assign ?? []} 配置={谁能用配置} 挡={挡} 卡={卡} /> : (
              <DictCard
                key={种类}
                title={`企业选项 · ${定义.名}`} 叫法="选项" 用的说法="处在用" 新的提示={`新${定义.名}`}
                锁死={是锁死字典(种类)}
                说明={是锁死字典(种类) ? `${定义.说明}固定的几种，不能新增、停用、删除，名字可以改。` : `${定义.说明}只给选项，不强制填。停用的选项不能再选，已经选过的照样显示。${是状态类(种类) ? `标「系统用」的项有逻辑跟着走，只能改显示名、不能停用。${新值怎么算[种类]}。` : ""}`}
                停用说明="停用后不能再选；已经选过的照样显示"
                改名说明={!改名留旧字.includes(种类) ? undefined : "只改以后选的：已经选了旧名的不会跟着变，还显示旧名"}
                项们={各类[种类] ?? []} 挡={挡} 跑={卡(`企业选项-${种类}`).跑}
                加={(name) => 加企业选项(种类, name)} 改={改企业选项}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
