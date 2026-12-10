"use client";

import { Avatar } from "antd";
import { avatarColor, initial, AVATAR_TEXT } from "@/lib/utils";

/**
 * 当前账号的头像：左栏账号行和首页对话里「你的话」旁边用同一个组件、同一份取数（名字 → 颜色 + 首字），不各画各的。
 */
export default function UserAvatar({ name, size = 24, fontSize = 12 }: { name: string; size?: number; fontSize?: number }) {
  return (
    <Avatar size={size} className="user-avatar" style={{ background: avatarColor(name), color: AVATAR_TEXT, fontSize, fontWeight: 600, flex: "none" }}>
      {initial(name)}
    </Avatar>
  );
}
