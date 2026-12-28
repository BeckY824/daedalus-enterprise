"use client";

/**
 * 企业版客户页联系人小卡上的「附件」一行（2026-10-28 联系人附件）：名片原图、和这位联系人有关的图片。
 * 一行只写几张，点开是一个弹窗，里面就是商机 / 订单用的那个附件区（缩略图、看原图、上传、删除）。
 * 只读的客户（同事的、虚线下属的）只能看：没有就写「无」不给点；服务端也会拒（api/attachments/access.ts）
 */
import { 空值符 } from "@/lib/empty-value";
import { useState } from "react";
import { Button, Modal } from "antd";
import { PlusOutlined } from "@/components/icons";
import AttachmentsPanel from "@/components/AttachmentsPanel";
import type { 附件分类 } from "@/lib/enterprise/customer-v2";
import { 名片打不开话 } from "@/lib/attachment-rules";

/** 分类：企业版联系人附件的一格（名片 / 相册，2026-10-29）；不给 = 不分格（项目详情页那边照旧） */
/** 能删：只读时仍给删（公海里系统管理员，服务端删按删除挡另判，#403 审查） */
type 入口参数 = { contactId: string; 名字: string; 起始个数: number; 只读: boolean; 能删?: boolean; 分类?: 附件分类; 打不开?: boolean };

/**
 * 只是「N 张 / 添加名片或图片」那个入口和弹窗，不带外面那一行（2026-10-28）：项目详情页联系人那一行下面也用它，
 * 那边的行样式是项目卡自己的
 */
export function ContactAttachmentsButton({ contactId, 名字, 起始个数, 只读, 能删, 分类, 打不开 }: 入口参数) {
  const [开, set开] = useState(false);
  const [个数, set个数] = useState(起始个数);
  const 添加叫法 = 分类 === "名片" ? "添加名片" : 分类 === "相册" ? "添加图片" : "添加名片或图片";
  if (只读 && 个数 === 0) return <span className="rec-field-empty">{空值符}</span>;
  // 名片打不开（看的人电话打码）：张数照显示，不给点；还能传、能删的照样进得去，图在里面写着打不开
  if (打不开 && 个数 && 只读 && !能删) return <span>{`${个数} 张`} <span className="muted">{名片打不开话}</span></span>;
  return (
    <>
      {个数 ? (
        <Button type="link" size="small" style={{ padding: 0, height: "auto", fontSize: "inherit" }} onClick={() => set开(true)} aria-label={`${名字} 的附件`}>
          {`${个数} 张`}
        </Button>
      ) : (
        /* 设计语言 D3 · M4-c：空着写「—」，后面一颗小「＋ 添加」（原来整格是一句蓝字「添加名片」，一张卡四个蓝链接） */
        <span className="att-empty">
          <span className="rec-field-empty">{空值符}</span>
          <Button type="text" size="small" className="att-add" icon={<PlusOutlined />} onClick={() => set开(true)} aria-label={`${名字} 的附件`} title={添加叫法}>
            添加
          </Button>
        </span>
      )}
      <Modal
        open={开}
        onCancel={() => set开(false)}
        footer={null}
        // 弹窗标题里的名字可能很长：截断，悬停看全名
        title={<span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingRight: 24 }} title={名字}>{`${分类 ?? "联系人附件"} · ${名字}`}</span>}
        width={640}
        destroyOnHidden
      >
        <AttachmentsPanel
          归属={{ contactId }}
          只读={只读}
          能删={能删}
          分类={分类}
          说明={分类 === "名片" ? "把名片拖到这里，或点一下选图片" : 分类 === "相册" ? "把这位联系人相关的图片拖到这里，或点一下选图片" : "把名片或这位联系人相关的图片拖到这里，或点一下选图片"}
          on个数={set个数}
        />
      </Modal>
    </>
  );
}

export default function ContactAttachments(p: 入口参数) {
  return (
    <div className="rec-contact-line">
      <span className="rec-contact-k">{p.分类 ?? "附件"}</span>
      <ContactAttachmentsButton {...p} />
    </div>
  );
}
