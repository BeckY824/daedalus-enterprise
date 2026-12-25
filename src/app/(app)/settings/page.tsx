import "./settings-1214.css";
import "./settings-members.css";
import "./settings-drawer.css";
import "./settings-frame.css";
import SettingsBody from "./SettingsBody";

/**
 * 设置整页（12-07 起唯一一份，没有浮层）：应用内点「设置」、刷新、深链、桌面端 ⌘, 都落这里。
 * 旧 /settings?tab=<key> 链接照旧可用：进来后滚到该栏。
 */
export const dynamic = "force-dynamic";

export default function SettingsPage() {
  return <SettingsBody />;
}
