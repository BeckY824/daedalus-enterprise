"use client";

/* antd 的全站配置（中文、主题、两个字的按钮不插空格）放在浏览器端组件里（11-15 列表页瘦身）：
   原来在根布局（服务端）直接写 <ConfigProvider locale theme>，这两个对象（约 7 KB）每个整页 HTML 都要序列化一遍塞进 RSC 负载；
   挪到这里后它们跟着 JS 包走、浏览器缓存，页面里不再带。渲染出来的东西和原来一样 */
import { useSyncExternalStore } from "react";
import "@/components/icons/antd";
import { ConfigProvider, message } from "antd";
import zhCN from "antd/locale/zh_CN";
import { themeConfig, 轻量主题 } from "@/lib/theme";
import { 轻量 } from "@/lib/reduced-motion";
import { 软提示合并 } from "@/lib/message-soft";
import { 触屏提示自己收 } from "@/lib/touch-tip";

/* 不经 App.useApp、直接 import { message } 的静态调用（NotCountedTag 等）也走同一套：顶部居中、同一时刻一条（12-08） */
message.config({ top: "calc(var(--fb-top) + var(--undo-h, 0px))", duration: 4, maxCount: 3 });
软提示合并(message);
if (typeof document !== "undefined") 触屏提示自己收(document);

/* 点按钮时往外扩的那圈品牌色水波也是蓝框，全站关掉（T-0901）。直接调的 Modal.confirm 渲染在组件树外，读不到下面的 ConfigProvider，单独包一层 */
const 关水波 = { disabled: true };
// 点钮出来的面板不带小三角：左边线对齐触发钮、离钮 4（UI 三改丙二）
const 无三角 = { arrow: false };
ConfigProvider.config({ holderRender: (里) => <AntdConfig>{里}</AntdConfig> });

const 不订 = () => () => {};

export default function AntdConfig({ children }: { children: React.ReactNode }) {
  const 老机 = useSyncExternalStore(不订, 轻量, () => false); // T-1763：服务端和水合那一帧用原主题，之后才换，不出水合差
  // 两个字的按钮 antd 默认中间插空格（「客 户」「确 定」），全站不插（10-27 界面统一）
  return <ConfigProvider locale={zhCN} theme={老机 ? 轻量主题 : themeConfig} button={{ autoInsertSpace: false }} wave={关水波} popover={无三角}>{children}</ConfigProvider>;
}
