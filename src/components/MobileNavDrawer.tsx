"use client";

/**
 * 手机主菜单（T-1095）：左边滑出的全高抽屉，每项 44 高，当前页高亮；点关闭、遮罩、Esc 收起后焦点回到菜单按钮。
 * 点了某一项是去新页面，不把焦点抢回来。开合通知给外壳（它在打开时预热菜单里的页）。
 * 开着时按手机的返回只关菜单、不退页（T-1119，lib/use-back-close）。
 */
import { useRef, useState } from "react";
import { useBackClose } from "@/lib/use-back-close";
import { Button, Drawer, Menu, type MenuProps } from "antd";
import { MenuOutlined } from "@/components/icons";
import { useCloseFocus } from "@/lib/close-focus";

export default function MobileNavDrawer({ 产品名, items, 亮项, 开合, 点 }: {
  产品名: string;
  items: MenuProps["items"];
  亮项: string;
  开合: (开: boolean) => void;
  点: (key: string) => void;
}) {
  const [开, set开] = useState(false);
  const 钮 = useRef<HTMLButtonElement>(null);
  const 走了 = useRef(false);
  const 合 = () => { set开(false); 开合(false); };
  const 返回 = useBackClose(合);
  const 焦 = useCloseFocus(开);
  return (
    <>
      <Button ref={钮} type="text" icon={<MenuOutlined />} aria-label="打开导航菜单" aria-haspopup="dialog" aria-expanded={开} onClick={() => { 走了.current = false; set开(true); 开合(true); 返回.记(); }} />
      <Drawer placement="left" size="min(280px, 82vw)" rootClassName={`m-nav ${焦.类}`} focusable={{ focusTriggerAfterClose: 焦.可还 }} title={产品名} open={开} onClose={() => { 合(); 返回.撤(); }} afterOpenChange={(v) => { if (!v && !走了.current && 焦.可还) 钮.current?.focus(); }}>
        <Menu mode="inline" items={items} selectedKeys={[亮项]} onClick={({ key }) => { 走了.current = true; 合(); 返回.撤(() => 点(key)); }} />
      </Drawer>
    </>
  );
}
