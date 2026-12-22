/**
 * 写一个最小的 .xlsx（2026-10-05，客户导出带上跟进记录）。浏览器里、服务端都能用，只靠 fflate 打包。
 *
 * 为什么不再是 CSV：外贸客户要「导出客户的时候把跟进记录也一并导出」。一位客户有几十条跟进，
 * CSV 一行一位客户装不下，挤进一格又没法看。xlsx 能放两张表：「客户」和原来一样（能原样导回来，
 * 导入只读第一张表，见 lib/import/xlsx.ts）、「跟进记录」一条跟进一行。
 * 顺带解决两件 CSV 的老毛病：Excel 打开不再靠 BOM 认中文；号码、「=」开头的备注都是文本格，
 * 不会被当成数字吃掉开头的 + 和 0，也不会被当成公式执行（inlineStr 永远是文本，不用像 CSV 那样前面垫单引号）。
 *
 * 只做导出要的：文本格（inlineStr）、表头加粗、冻结首行、列宽；给了 列式 的表另有数字格和填写列底色。不做合并、公式。
 */
import { strToU8, zipSync } from "fflate";

export type 工作表 = { 名: string; 表头: readonly string[]; 行: readonly (readonly unknown[])[]; 列宽?: readonly number[];
  /** 每列的格式（核对表导出，T-0575）。不给 = 全部文本格，和原来一字不差。金额 / 数字：是 number 的写成 Excel 数字格；填写：留给人填的列，浅黄底，文字列按文本存（20 位发票号不会被 Excel 改成科学计数） */
  列式?: readonly 列格式[] };
export type 列格式 = { 型: "文字" | "金额" | "数字"; 填写?: boolean;
  /** 下拉选项（写成 Excel 数据验证，第 2 行到最后一行，留空也行）。只提醒 = 填了别的弹提醒、能继续；不给 = 拦住。选项里不能有英文逗号 */
  选项?: { 值: readonly string[]; 只提醒?: boolean } };

/** XML 里不许出现的控制字符（除了 \t \n \r）去掉 */
const 去控制 = (s: string): string => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");

/** 去控制字符，& < > " 转义 */
function 转义(v: unknown): string {
  return 去控制(v == null ? "" : String(v)).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 第 n 列（从 0 起）的字母：0 → A，26 → AA */
export function 列字母(n: number): string {
  let s = "";
  for (let x = n + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** 工作表名：Excel 限 31 个字，不许 \ / ? * [ ] :，不许以单引号开头或结尾（不然打开时提示「修复」） */
function 表名(s: string): string {
  return [...s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "").replace(/[\\/?*[\]:]/g, " ").replace(/^[\s']+|[\s']+$/g, "")].slice(0, 31).join("").replace(/[\s']+$/g, "") || "Sheet";
}

/** 一格最多 32767 个字（Excel 的上限，超了打不开），超了截掉、尾巴写明 */
const 格上限 = 32767;
function 格(v: unknown): string {
  const s = v == null ? "" : String(v);
  if (s.length <= 格上限) return s;
  // 按 UTF-16 截可能切在 emoji 的半个代理对上，留下一个坏字符：退一位
  let 到 = 格上限 - 20;
  if (/[\uD800-\uDBFF]/.test(s[到 - 1] ?? "")) 到--;
  return `${s.slice(0, 到)}…（太长，后面截掉了）`;
}

/** 一格文字真正落到文件里的样子（截断、去控制字符）。核对表的行校验按它算，和写表同一规则 */
export const 落格字 = (v: unknown): string => 去控制(格(v));

/**
 * 带格式的一格。样式号见 styles.xml 的 cellXfs：1 表头、2 文字（带 quotePrefix：= + - @ 开头的字在 Excel 里双击再回车也不会变成公式）、
 * 3 金额、4 填写列表头、5 填写列文字、6 填写列数字
 */
function 带式格(位: string, v: unknown, 式: 列格式, 头: boolean): string {
  const 字 = (n: number) => `<c r="${位}" t="inlineStr" s="${n}"><is><t xml:space="preserve">${转义(格(v))}</t></is></c>`;
  if (头) return 字(式.填写 ? 4 : 1);
  if (typeof v === "number" && 式.型 !== "文字" && Number.isFinite(v)) return `<c r="${位}" s="${式.填写 ? 6 : 式.型 === "金额" ? 3 : 0}"><v>${v}</v></c>`;
  if (v == null || v === "") return 式.填写 ? `<c r="${位}" s="${式.型 === "文字" ? 5 : 6}"/>` : "";
  return 字(式.填写 ? 5 : 2);
}

/** 有下拉的列 → <dataValidations>；没有下拉、没有数据行 = 空串（别的导出一个字节都不变） */
function 下拉xml(t: 工作表): string {
  if (!t.行.length) return "";
  const 们 = (t.列式 ?? []).flatMap((c, j) => {
    if (!c.选项) return [];
    const 串 = c.选项.值.join(",");
    // Excel 的行内名单最多 255 个字，英文逗号是分隔符：写错当场抛，不出一张打不开的表
    if (串.length > 255 || c.选项.值.some((x) => x.includes(","))) throw new Error(`「${t.表头[j]}」的下拉选项写不进 Excel`);
    const 列 = 列字母(j);
    return [`<dataValidation type="list"${c.选项.只提醒 ? ' errorStyle="warning"' : ""} allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="${列}2:${列}${t.行.length + 1}"><formula1>"${转义(串)}"</formula1></dataValidation>`];
  });
  return 们.length ? `<dataValidations count="${们.length}">${们.join("")}</dataValidations>` : "";
}

function 表xml(t: 工作表): string {
  const 行们 = [t.表头, ...t.行];
  const 宽 = t.列宽 ?? t.表头.map((h) => Math.max(10, Math.min(40, String(h).length * 2 + 4)));
  const rows = 行们
    .map((r, i) => {
      const cells = r
        .map((v, j) => {
          const 式 = t.列式?.[j];
          if (式) return 带式格(`${列字母(j)}${i + 1}`, v, 式, i === 0);
          const s = 格(v);
          if (!s) return "";
          // s="1"：表头那一行用加粗的样式（styles.xml 里第 2 个 cellXfs）
          return `<c r="${列字母(j)}${i + 1}" t="inlineStr"${i === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${转义(s)}</t></is></c>`;
        })
        .join("");
      return `<row r="${i + 1}">${cells}</row>`;
    })
    .join("");
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${宽.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData>${rows}</sheetData>${下拉xml(t)}` +
    "</worksheet>"
  );
}

/** 几张表 → .xlsx 的字节 */
export function 写xlsx(表们: readonly 工作表[]): Uint8Array {
  const 名们: string[] = [];
  for (const t of 表们) {
    let n = 表名(t.名);
    // Excel 认表名不分大小写：「Sheet」和「sheet」算重名
    const 撞 = (x: string) => 名们.some((y) => y.toLowerCase() === x.toLowerCase());
    for (let k = 2; 撞(n); k++) {
      const suffix = ` ${k}`;
      n = `${[...表名(t.名)].slice(0, 31 - suffix.length).join("")}${suffix}`;
    }
    名们.push(n);
  }
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        表们.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
        "</Types>",
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>",
    ),
    "xl/workbook.xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets>${名们.map((n, i) => `<sheet name="${转义(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>` +
        "</workbook>",
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        表们.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
        `<Relationship Id="rId${表们.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        "</Relationships>",
    ),
    "xl/styles.xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF8DC"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1"/>' +
        '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
        '<xf numFmtId="49" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>' +
        '<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        "</styleSheet>",
    ),
  };
  表们.forEach((t, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(表xml(t))));
  return zipSync(files, { level: 6 });
}
