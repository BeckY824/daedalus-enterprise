/**
 * 贴纪要留下的原文存成附件（T-0519）：一条沟通只留一份。第一次请求超时其实还在写、两个标签同时点，都可能再来一次。
 * 编号由沟通编号算出来，主键就是锁：同时来两次，后到的插不进去，拿先到的那份回去
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 附件目录, 附件文件, 给界面 } from "@/lib/biz-core/attachments";
import { 纪要原文分类, type 附件 } from "@/lib/attachment-rules";

const 算编号 = (followUpId: string) => crypto.createHash("sha256").update(`${纪要原文分类}:${followUpId}`).digest("hex").slice(0, 32);

export async function 已有纪要原文(followUpId: string): Promise<附件 | null> {
  const 行 = await prisma.attachment.findFirst({ where: { followUpId, tag: 纪要原文分类 }, orderBy: { createdAt: "asc" } });
  return 行 && 给界面(行);
}

/** 返回存下的那份；null = 同一条沟通的另一次请求先存上了 */
export async function 存纪要原文(x: { followUpId: string; name: string; mime: string; 字节: Uint8Array; userId: string }): Promise<附件 | null> {
  const 目录 = 附件目录();
  fs.mkdirSync(目录, { recursive: true });
  const id = 算编号(x.followUpId), 文件 = 附件文件(id, 目录);
  const 临时 = path.join(目录, `.tmp-${id}-${crypto.randomUUID()}`);
  fs.writeFileSync(临时, x.字节);
  try {
    // 先占住行再放文件：反过来的话，没占到的那次会盖掉、删掉先到那份的文件
    const 行 = await prisma.attachment.create({ data: { id, followUpId: x.followUpId, name: x.name, mime: x.mime, size: x.字节.byteLength, sha256: crypto.createHash("sha256").update(x.字节).digest("hex"), userId: x.userId, tag: 纪要原文分类 } });
    try { fs.renameSync(临时, 文件); } catch (e) { await prisma.attachment.deleteMany({ where: { id } }); throw e; }
    return 给界面(行, 目录);
  } catch (e) {
    fs.rmSync(临时, { force: true });
    if ((e as { code?: string }).code === "P2002") return null;
    throw e;
  }
}
