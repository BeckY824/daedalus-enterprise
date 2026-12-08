#!/usr/bin/env python3
"""
生成企业版的手机号归属地离线表 src/lib/enterprise/phone-region-data.ts 及 phone-region-data/{city-table,runs}.ts（2026-10-26，测试清单 B7）。

私有部署可能不能联网，归属地得随包带着。数据取自 phone2region 0.0.3（MIT，npm）里的 phone.dat
（上游 pangongzi/phone，数据版本 2502 = 2025-02；文件格式沿用 xluohome/phonedata）。
不把那个包装进依赖：它 4.7MB、查询代码有毛病，我们只要「前 7 位 → 省市 + 运营商」这一张表。

用法（只读数据、不跑包里的代码）：
  python3 -I scripts/make-phone-region.py <phone.dat 路径>

phone.dat 格式：4 字节版本号 + int32 LE 索引起点；记录区是「省|市|邮编|区号\\0」；
索引区每条 9 字节 = int32 前 7 位 + int32 记录偏移 + int8 运营商。

输出分三个文件：phone-region-data.ts 只留头注释、数据版本和两行 re-export；city-table.ts 放城市表，runs.ts 放游程。
内容：城市表（省|市）+ 一串游程（前 7 位从 1300000 起连续，每段 = varint 段长 + uint16 值，
值 = 城市序号 * 8 + 运营商，0xFFFF = 这段没有数据），deflate 后 base64。
"""
import base64, struct, sys, zlib, os

src = sys.argv[1]
buf = open(src, "rb").read()
版本 = buf[:4].decode("ascii")
索引起 = struct.unpack_from("<i", buf, 4)[0]

def 记录(off):
    end = buf.index(b"\0", off)
    省, 市, *_ = buf[off:end].decode("utf-8").split("|")
    return f"{省}|{市}"

城市们, 城市号 = [], {}
起, 止 = 1300000, 2000000
值们 = [0xFFFF] * (止 - 起)
条数 = 0
for i in range(索引起, len(buf) - 8, 9):
    前缀, 偏移, 运营商 = struct.unpack_from("<iib", buf, i)
    if not (起 <= 前缀 < 止):
        continue
    名 = 记录(偏移)
    if 名 not in 城市号:
        城市号[名] = len(城市们)
        城市们.append(名)
    值们[前缀 - 起] = 城市号[名] * 8 + (运营商 & 7)
    条数 += 1

out = bytearray()
def varint(n):
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return
段数 = 0
i = 0
while i < len(值们):
    j = i
    while j < len(值们) and 值们[j] == 值们[i]:
        j += 1
    varint(j - i)
    out += struct.pack("<H", 值们[i])
    段数 += 1
    i = j

压 = zlib.compress(bytes(out), 9)
b64 = base64.b64encode(压).decode("ascii")
行宽 = 120
块 = [b64[k:k + 行宽] for k in range(0, len(b64), 行宽)]

CITY头 = "// 生成的文件，别手改：python3 -I scripts/make-phone-region.py <phone.dat>（与 ../phone-region-data.ts 同源，数据版本见该文件）\n\n"


def 写出(根, 版本, 条数, 段数, 城市们, 块):
    """根 = src/lib/enterprise 目录；写 phone-region-data.ts 和 phone-region-data/{city-table,runs}.ts。
    先全部写成临时文件，三个都写完再 os.replace，免得中途失败留下半新半旧。"""
    子 = os.path.join(根, "phone-region-data")
    os.makedirs(子, exist_ok=True)
    内容们 = {}

    入口 = [
        f"// 生成的文件，别手改：python3 -I scripts/make-phone-region.py <phone.dat>。数据版本 {版本}，{条数} 个号段，{段数} 段游程。\n",
        "// 数据来源 phone2region 0.0.3 的 phone.dat（MIT；上游 pangongzi/phone），说明见 scripts/make-phone-region.py\n\n",
        f"export const 数据版本 = {版本!r};\n",
        'export { 城市表 } from "./phone-region-data/city-table";\n',
        'export { 游程 } from "./phone-region-data/runs";\n',
    ]
    内容们[os.path.join(根, "phone-region-data.ts")] = "".join(入口)

    城 = [CITY头, "/** 城市序号 → 「省|市」 */\n", "export const 城市表: readonly string[] = [\n"]
    for k in range(0, len(城市们), 8):
        城.append("  " + " ".join(f'"{c}",' for c in 城市们[k:k + 8]) + "\n")
    城.append("];\n")
    内容们[os.path.join(子, "city-table.ts")] = "".join(城)

    游 = [CITY头, "/** 前 7 位从 1300000 起的游程表（varint 段长 + uint16 LE 值），deflate + base64 */\n",
          # 拆成数组再 join：一长串 + 连起来 eslint / tsc 的解析会爆栈
          "export const 游程 = [\n", "".join(f'  "{c}",\n' for c in 块), "].join(\"\");\n"]
    内容们[os.path.join(子, "runs.ts")] = "".join(游)

    临时们 = []
    try:
        for 目标, 内容 in 内容们.items():
            临时 = 目标 + ".tmp"
            临时们.append((临时, 目标))  # 先登记再打开：写一半出错也会被 finally 清掉
            with open(临时, "w", encoding="utf-8") as f:
                f.write(内容)
        for 临时, 目标 in 临时们:
            os.replace(临时, 目标)
    finally:
        for 临时, _ in 临时们:
            if os.path.exists(临时):
                os.remove(临时)


根 = os.environ.get("PHONE_REGION_OUT") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "lib", "enterprise")
写出(根, 版本, 条数, 段数, 城市们, 块)
print(f"版本 {版本}，号段 {条数}，城市 {len(城市们)}，游程 {段数}，原始 {len(out)} 字节，压缩 {len(压)} 字节，base64 {len(b64)} 字节")
