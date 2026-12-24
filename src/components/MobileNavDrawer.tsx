"use client";

/**
 * 手机主菜单（T-1095）：左边滑出的全高抽屉，每项 44 高，当前页高亮；点关闭、遮罩、Esc 收起后焦点回到菜单按钮。
 * 点了某一项是去新页面，不把焦点抢回来。开合通知给外壳（它在打开时预热菜单里的页）。
 */
import { useRef, useState } from "react";
import { Button, Menu, type MenuProps } from "antd";
import { MenuOutlined } from "@ant-design/icons";
import Drawer from "@/components/LazyDrawer";

export default function MobileNavDrawer({ 产品名, items, 亮项, 开合, 点 }: {
  产品名: string;
  items: MenuProps["items"];
  亮项: string;
  开合: (开: boolean) => void;
  点: (key: string) => void;
}) {
  const [开, set开] = useState(false);
  const [挂过, set挂过] = useState(false);
  const 钮 = useRef<HTMLButtonElement>(null);
  const 走了 = useRef(false);
  const 切 = (v: boolean) => {
    set开(v);
    开合(v);
  };
  return (
    <>
      <Button ref={钮} type="text" icon={<MenuOutlined />} aria-label="打开导航菜单" aria-haspopup="dialog" aria-expanded={开} onClick={() => { 走了.current = false; set挂过(true); 切(true); }} />
      {挂过 && (
        <Drawer placement="left" size="min(280px, 82vw)" rootClassName="m-nav" title={产品名} open={开} onClose={() => 切(false)} afterOpenChange={(v) => { if (!v && !走了.current) 钮.current?.focus(); }}>
          <Menu mode="inline" items={items} selectedKeys={[亮项]} onClick={({ key }) => { 走了.current = true; 切(false); 点(key); }} />
        </Drawer>
      )}
    </>
  );
}
