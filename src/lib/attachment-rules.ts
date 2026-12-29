/**
 * 商机 / 订单附件的规矩（2026-10-22 D-24）：上限、哪些算图片、大小怎么写给人看。服务端和界面共用，不碰 node。
 */

/**
 * 单个附件的上限。团队版那边测完存储量后总控会给一个数，**只改这一处**（服务端拒收、界面提示都读它）
 */
export const 附件上限字节 = 20 * 1024 * 1024;

/** 建档时首条沟通附件的票走这个请求头（lib/enterprise/first-follow-ticket.ts，11-18） */
export const 首条附件票头 = "x-first-follow-ticket";

/** 图片在本机压到长边这么多像素再存（用户 10-22：「压到长边约 2000 像素」） */
export const 图片长边 = 2000;

/** 一个商机 / 订单下最多挂几个：防拖进一整个文件夹 */
export const 每条最多 = 100;

/** 浏览器能直接显示、按图片对待（缩略图、点开看大图）。SVG 不算：里面能带脚本 */
const 图片类型 = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp"]);
export function 是图片(mime: string): boolean {
  return 图片类型.has(mime.toLowerCase());
}

/**
 * 这一版只收图片（用户 10-22：商机、订单的产品图片；合同、方案、图纸这类文件先不做）。
 * 通用附件的存取都还在，放开别的类型只要改这里 + 界面上的 accept
 */
export const 只收图片 = true;
export const 收的类型 = [...图片类型].join(",");
/**
 * 企业版项目附件（2026-10-29 P11）什么文件都收：合同、方案、报价单都挂在项目上；平台结算批次和到账凭证（T-1056）同样。
 * 取文件那头非图片一律当下载（octet-stream + sandbox），在本站打开跑不了脚本
 */
export function 收所有文件(挂在: 归属): boolean {
  return "projectId" in 挂在 || "settleId" in 挂在 || "settleReceiptId" in 挂在;
}

/**
 * 录音（企业版沟通记录，2026-10-31 F-跟进-07）：MP3 / M4A / WAV / AAC / AMR / OGG。
 * 取文件那头录音按原类型放出去（<audio> 能直接播），照样带 sandbox + nosniff
 */
const 音频类型 = new Set([
  "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/wav", "audio/x-wav", "audio/wave",
  "audio/vnd.wave", "audio/aac", "audio/x-aac", "audio/amr", "audio/ogg",
]);
export function 是音频(mime: string): boolean {
  return 音频类型.has(mime.toLowerCase());
}
/** 沟通记录上传框的 accept：浏览器对 m4a / amr 给的类型不一，扩展名一起写上 */
export const 收的沟通类型 = [...图片类型, ...音频类型, ".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".mp3", ".m4a", ".wav", ".aac", ".amr", ".ogg"].join(",");
/** 沟通记录上传框的 accept（E-848）：截图、录音，再加导出的聊天记录 / 通话记录常见文件（选了对应类型才收） */
export const 收的沟通类型含文件 = `${收的沟通类型},.txt,.html,.htm,.pdf,.zip,.rar,.csv,.json,.md,.eml,.doc,.docx,.xls,.xlsx`;
/** 按扩展名猜录音类型：有的浏览器传 m4a / amr 时 type 是空或 application/octet-stream */
export function 猜音频类型(名字: string): string | null {
  const 扩 = 名字.toLowerCase().split(".").pop() ?? "";
  return ({ mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", aac: "audio/aac", amr: "audio/amr", ogg: "audio/ogg" } as Record<string, string>)[扩] ?? null;
}

/** 沟通附件的类型（E-843 / E-848，存在 Attachment.tag；普通 = 不存）：聊天记录 = 转发的聊天记录文件，通话记录 = 通话记录文件 */
export const 沟通附件类型们 = ["聊天记录", "通话记录"] as const;
export const 是沟通附件类型 = (v: unknown): v is (typeof 沟通附件类型们)[number] => (沟通附件类型们 as readonly unknown[]).includes(v);

/**
 * 系统替「贴纪要」生成的那份原文（T-0519）：专门的分类，不在上传框里给人选；不算聊天记录 / 通话记录，不当有效依据（附件认法 归「其它」）。
 * 分类、文件名、纯文本三样都对才收，浏览器和服务端都走 不收说明；员工自己挂的 txt 照旧不收
 */
export const 纪要原文分类 = "会议纪要原文";
export const 会议纪要原文名 = "会议纪要原文.txt";
/** 沟通录音开关关着时，附件接口拒原文回的这句，界面也认它 */
export const 原文功能已关话 = "原文没存：功能已关";
const 是纪要原文 = (名字: string, mime: string, 类型?: string | null) => 类型 === 纪要原文分类 && 名字 === 会议纪要原文名 && mime.split(";")[0].trim().toLowerCase() === "text/plain";

export function 不收说明(名字: string, mime: string, 挂在?: 归属, 类型?: string | null): string | null {
  if (挂在 && "followUpId" in 挂在) {
    // 选了「聊天记录」「通话记录」的什么文件都收（导出的聊天记录多是 txt / html / pdf / zip）
    if (是沟通附件类型(类型) || 是纪要原文(名字, mime, 类型)) return null;
    if (类型 === 纪要原文分类) return `「${名字}」不是贴纪要留下的原文，不能按会议纪要原文存`;
    if (是图片(mime) || 是音频(mime)) return null;
    // 浏览器认不出类型的录音（m4a / amr 常见）按扩展名放行，服务端同样按扩展名定类型
    if ((!mime || mime === "application/octet-stream") && 猜音频类型(名字)) return null;
    return `「${名字}」不是图片或录音，沟通记录只收截图和录音（导出的聊天记录、通话记录文件请在上传时选对应类型；JPG、PNG、GIF、WebP、BMP，MP3、M4A、WAV、AAC、AMR、OGG）`;
  }
  if (!只收图片 || 是图片(mime) || (挂在 && 收所有文件(挂在))) return null;
  return `「${名字}」不是图片，这里只收 JPG、PNG、GIF、WebP、BMP 图片`;
}

/** 能在本机压的：GIF 不压（动图压了就不动了） */
export function 可以压(mime: string): boolean {
  return 是图片(mime) && mime.toLowerCase() !== "image/gif";
}

/**
 * 这张图要不要在这台电脑上重画一遍：长边超了要缩；JPEG / WebP / BMP 不超也重画——
 * 手机拍的照片 EXIF 里带拍摄地点（GPS）、相机型号，重画以后就没了。PNG 不超就原样（多是截图、图标，重画只会变大）
 */
export function 要重画(mime: string, 宽: number, 高: number): boolean {
  if (!可以压(mime)) return false;
  return Math.max(宽, 高) > 图片长边 || mime.toLowerCase() !== "image/png";
}

/** 1.2 MB / 340 KB / 12 字节 */
export function 读大小(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} 字节`;
}

/** 超了就说清超了多少；没超 = null */
export function 超限说明(名字: string, 大小: number, 上限 = 附件上限字节): string | null {
  if (大小 <= 上限) return null;
  return `「${名字}」有 ${读大小(大小)}，超了 ${读大小(大小 - 上限)}（单张最多 ${读大小(上限)}）`;
}

/** 文件名收拾一下：去掉路径、控制字符，最长 120 个字 */
export function 规整文件名(名: string): string {
  const 去路径 = 名.split(/[\\/]/).pop() ?? "";
  const 干净 = 去路径.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (干净 || "附件").slice(0, 120);
}

/** 压成 JPEG 以后扩展名跟着换 */
export function 换成jpg(名: string): string {
  const i = 名.lastIndexOf(".");
  return (i > 0 ? 名.slice(0, i) : 名) + ".jpg";
}

/** 附件编号：cuid，只许字母数字（拼文件路径、IPC 都靠它挡 ../） */
export function 是附件编号(id: unknown): id is string {
  return typeof id === "string" && /^[a-z0-9]{8,40}$/i.test(id);
}

/** 沟通附件上传人本人能删的分钟数（P-删-11；服务端判定见 lib/enterprise/follow-attach-del.ts） */
export const 沟通附件本人删分钟 = 30;

export type 附件 = {
  /** 名片原图：看的人电话打码，不给打开 */
  打不开?: boolean;
  id: string;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  createdAt: string;
  /** 文件在不在这台电脑上（团队版以后：行同步过来了、文件还没下载） */
  有文件: boolean;
  /** 沟通附件（企业版）：我能不能删。"总" = 任何时候（系统管理员），"限时" = 上传人本人、到 删截止 为止（P-删-11）；不给 = 不能删 */
  /** 沟通附件：谁传的（服务端算 可删 用；算完就去掉，不下发浏览器：projects/[id]/load.ts、customer-follow-feed.ts） */
  传的人?: string | null;
  可删?: "总" | "限时";
  删截止?: string;
  /** 沟通附件的类型（E-848）：聊天记录 / 通话记录；普通不给 */
  类型?: "聊天记录" | "通话记录";
  /** 有这一格 = 这行是已存的沟通录音（T-0519），不是附件：听、看文字、删走 /api/coach-rec/:id */
  录音?: { 时长毫秒: number | null; 声音已删: boolean };
  /** 内容指纹（T-0505）：只有项目附件列表和回款凭证列表给；null = 老附件没记（浏览器退回名字 + 大小比） */
  sha256?: string | null;
};

/**
 * 挂在哪：商机（D-24）；线索 / 联系人只在企业版（2026-10-28 联系人附件，接口按 企业版() 放行）。订单那种 2026-10-29 随订单表删了。
 * 项目（P11，2026-10-29）只在企业版、项目模式开着时认；沟通记录（2026-10-31 F-跟进-07）同样，只认挂在项目上的沟通
 */
export type 归属 = { opportunityId: string } | { leadId: string } | { contactId: string } | { projectId: string } | { followUpId: string } | { settleId: string } | { settleReceiptId: string };

/** 归属的那一个键和编号：拼查询串、日志用 */
export type 归属键名 = "opportunityId" | "leadId" | "contactId" | "projectId" | "followUpId" | "settleId" | "settleReceiptId";
export function 归属键(挂在: 归属): [归属键名, string] {
  return Object.entries(挂在)[0] as [归属键名, string];
}

/**
 * 卡片上该显示哪些附件（11-02）：服务端给的 + 刚传上去、服务端那份还没带上的 - 刚删掉的。
 * 组件的 prop 会随 router.refresh 变，不能只在挂载时 useState 一次（不然要整页刷新才看得到）；按 id 去重，刷新回来不会多出一份
 */
export function 合并附件<T extends { id: string }>(服务端: readonly T[], 新传: readonly T[], 删了: readonly string[]): T[] {
  const 有 = new Set(服务端.map((a) => a.id));
  return [...服务端, ...新传.filter((a) => !有.has(a.id))].filter((a) => !删了.includes(a.id));
}

/** 名片原图不给打开时说的话（lib/enterprise/card-photo-mask.ts） */
export const 名片打不开话 = "名片上有完整号码，你看到的号码是打码的，所以这张图打不开";
