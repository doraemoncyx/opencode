import iconv from "iconv-lite"

export type FileEncoding = "utf-8" | "gb18030"

export function detectEncoding(bytes: Uint8Array): FileEncoding {
  const utf8 = utf8Scan(bytes)
  // 页可能把一行的末尾截在字符中间：这仍是 UTF-8，不能因为尾部不完整就判成 GB18030。
  if (utf8 === "incomplete") return "utf-8"
  // 非法 UTF-8 只有在字节本身就是 GBK 文本时才算 GB18030；两者都解不通的是坏字节，
  // 按 UTF-8 解出替换符，游标仍能按字节前进（进程被杀、终端写坏都会留下这类字节）。
  if (utf8 === "invalid") return gb18030ReadsAsText(bytes) ? "gb18030" : "utf-8"
  // EF BB BF 前缀按惯例视为 UTF-8 BOM（GB18030 恰好也能把它解码成两个汉字并回环）
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8"
  if (bytes.length === 0 || !bytes.some((byte) => byte >= 0x80)) return "utf-8"

  // 字节同时是合法 UTF-8 与合法 GB18030 时（约 8% 的 GB18030 汉字恰好构成合法 UTF-8），
  // 先做 GB18030 回环确保两种解释都成立，再做可行性对比：真正的 UTF-8 文本（含 CJK、
  // 拉丁、西里尔等）按 UTF-8 解码是有意义的字符，不能仅因 GB18030 也能解码出 CJK 就改判；
  // 只有 UTF-8 解码出现控制/不可打印字符、而 GB18030 解码给出可读文本时（例如回环样例
  // 0xC2 0x80：UTF-8 为 U+0080 控制符，GB18030 为「聙」），才判 GB18030。
  const gbText = gb18030TextDecoder().decode(bytes)
  if (!gb18030ReadsAsText(bytes)) return "utf-8"
  const utf8Text = new TextDecoder("utf-8").decode(bytes)
  if (countCjk(utf8Text) > 0) return "utf-8"
  if (countCjk(gbText) === 0) return "utf-8"
  // 真正的 UTF-8 文本解码后是连贯可读文本（ASCII/拉丁/希腊/西里尔/常用符号）；
  // GB18030 回环样例按 UTF-8 解码则常出现控制符或生僻字符。仅后者判 GB18030，
  // 避免把 café、Привет 这类合法 UTF-8 误判成 GB18030。
  if (isCoherentText(utf8Text)) return "utf-8"
  return "gb18030"
}

// 文件内容的编码判定，比 shell 输出保守：只有严格 UTF-8 解码失败才判 GB18030。
// 文件工具会按此结果重新编码写回，误判会把合法 UTF-8 文件（emoji、假名等触发的
// 回环样例）写坏，所以这里不做回环启发式，宁可漏判也不误判。
export function detectFileEncoding(bytes: Uint8Array): FileEncoding {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    return "utf-8"
  } catch {
    return "gb18030"
  }
}

// 文本是否为连贯可读文本：仅含空白、ASCII 可见字符、常见拉丁/希腊/西里尔字母与常用符号
function isCoherentText(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0)!
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue
    // U+FEFF 是零宽不换行空格（BOM 字符）：出现在文本中间不说明编码，不能据此判成 GB18030。
    if (code === 0xfeff) continue
    if (code >= 0x20 && code <= 0x7e) continue
    if (code >= 0xa0 && code <= 0x24f) continue
    if (code >= 0x2b0 && code <= 0x2ff) continue
    if (code >= 0x370 && code <= 0x4ff) continue
    if (code >= 0x2000 && code <= 0x2bff) continue
    // 补充平面字符（emoji 等）在 UTF-8 里是四字节序列：含 emoji 的合法 UTF-8 行不能因为 GB18030 也能
    // 回环成生僻汉字就被改判。
    if (code > 0xffff) continue
    return false
  }
  return true
}

export function decodeText(bytes: Uint8Array, encoding: FileEncoding): string {
  if (encoding === "utf-8") return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
  return gb18030TextDecoder().decode(bytes)
}

// GB18030 是 GBK 的超集，解码即沿用 gb18030 标签（WHATWG 里 gbk 的解码器本就是 gb18030 解码器）。
// Bun 全局 Encoding 类型只收录了部分标签，"gb18030" 是合法 WHATWG 标签但类型未收录。
export const gb18030TextDecoder = () => new TextDecoder("gb18030" as never)

export function encodeText(text: string, encoding: FileEncoding): Uint8Array {
  if (encoding === "utf-8") return new TextEncoder().encode(text)
  return iconv.encode(text, "gb18030")
}

// 文本能否被目标编码无损表示。编码器会把不支持的字符替换成 '?' 或改写成别的码位，
// 写回前用它拦截，避免静默丢数据。
export function isEncodable(text: string, encoding: FileEncoding): boolean {
  return decodeText(encodeText(text, encoding), encoding) === text
}

// 一段输出可能同时含两种编码：现代工具（python/node/git）写 UTF-8，Windows 原生工具（cmd、svn、
// PowerShell 自己的报错信息）写 GB18030（GBK 超集）。0x0a 在两种编码里都是单字节，不会出现在多字节
// 字符内部，所以按行切分是安全的：每行各自判定编码，整流只用一个编码解会让少数派那些行整片乱码。
//
// `skip` 是窗口开头已被调用方交付过的字节数，其中的字符不再重发；`consumed` 是本窗口被解码的字节数，
// 供调用方推进字节游标。`final` 表示本窗口已到文件末尾：输出文件不会再增长，尾部残字符没有下一页
// 可以补齐，直接按替换符解出，否则游标会永远停在文件末尾之前。
export function decodeShellOutput(bytes: Uint8Array, skip = 0, final = false): { text: string; consumed: number } {
  const lines = []
  for (let start = 0; start < bytes.length; ) {
    const newline = bytes.indexOf(0x0a, start)
    const end = newline === -1 ? bytes.length : newline + 1
    const slice = bytes.subarray(start, end)
    // 窗口末尾没有换行的那行可能被页边界从字符中间截断；`detectEncoding` 把“合法前缀停在
    // 字符中间”判为 UTF-8，所以截断的尾部不会把合法 UTF-8 行误判成 GB18030。
    const encoding = detectEncoding(slice)
    // 带换行的行必然完整；窗口末尾没有换行的那行可能被页边界从字符中间截断，只取完整字符，
    // 尾部留给下一页重读。
    const used = newline === -1 && !final ? completeBytes(slice, encoding) : slice.length
    lines.push({ start, encoding, used, text: shellText(slice.subarray(0, used), encoding) })
    start = end
  }
  let skipped = 0
  for (const line of lines) {
    const limit = Math.min(skip - line.start, line.used)
    if (limit <= 0) break
    skipped += skippedUnits(bytes.subarray(line.start, line.start + line.used), line.encoding, limit)
  }
  return {
    text: lines
      .map((line) => line.text)
      .join("")
      .slice(skipped),
    consumed: lines.reduce((total, line) => total + line.used, 0),
  }
}

// shell 输出里的坏字节属于正常现象（进程被杀、终端写坏），一律按替换符解出并让游标继续前进；
// `decodeText` 的严格解码留给文件读写，那里丢一个字节就会写坏文件。
const shellText = (bytes: Uint8Array, encoding: FileEncoding) =>
  encoding === "utf-8"
    ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    : gb18030TextDecoder().decode(bytes)

const gb18030Roundtrips = (bytes: Uint8Array) =>
  iconv.encode(gb18030TextDecoder().decode(bytes), "gb18030").equals(Buffer.from(bytes))

// 这段字节能否按 GB18030 解出再原样编码回来。末尾被截断的半个字符不算数：那是页边界而不是坏字节。
// 0xFF 不是 GB18030 首字节，所以含它的字节串回环必然失败，那类字节是坏字节而不是 GBK。
const gb18030ReadsAsText = (bytes: Uint8Array) => gb18030Roundtrips(bytes.subarray(0, completeBytes(bytes, "gb18030")))

// 页可能从字符中间开始读，而 GB18030 不是自同步编码：从多字节字符内部偏移解码会错位其后所有字符。
// 所以按字节步长推进，页边界要么落在完整字符上，要么就把尾巴留给下一页。
const characterSize = (bytes: Uint8Array, encoding: FileEncoding, offset: number) => {
  if (encoding === "utf-8") return utf8Width(bytes, offset)
  const byte = bytes[offset]!
  // GB18030 由首字节 0x81-0xFE 起首：第二字节落在 0x30-0x39 时是四字节序列，否则是两字节。
  // 0x80 既不是首字节也不是单字节字符，0xFF 超出 GB18030 首字节范围，都按 1 字节算以保持偏移对齐。
  if (byte < 0x81 || byte === 0xff) return 1
  const second = bytes[offset + 1]
  return second !== undefined && second >= 0x30 && second <= 0x39 ? 4 : 2
}

// UTF-8 里 offset 处字符占的字节数。非法首字节、非法续字节都算 1 字节，坏字节因此也能推进游标，
// 解码后成为替换符；尾部不足的合法序列返回其应有长度，由调用方与缓冲区长度比较后判定为“被截断”。
const utf8Width = (bytes: Uint8Array, offset: number) => {
  const lead = bytes[offset]!
  if (lead < 0x80) return 1
  if (lead < 0xc2 || lead > 0xf4) return 1
  const width = lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4
  const second = bytes[offset + 1]
  if (second === undefined) return width
  if ((second & 0xc0) !== 0x80) return 1
  // 首字节与第二字节的组合范围约束（RFC 3629）：越界即非法，不是被截断。
  if (lead === 0xe0 && second < 0xa0) return 1
  if (lead === 0xed && second >= 0xa0) return 1
  if (lead === 0xf0 && second < 0x90) return 1
  if (lead === 0xf4 && second >= 0x90) return 1
  for (let index = 2; index < width; index++) {
    const next = bytes[offset + index]
    if (next === undefined) return width
    if ((next & 0xc0) !== 0x80) return 1
  }
  return width
}

// `incomplete`：合法前缀停在字符中间（页边界截断）；`invalid`：含坏字节。
const utf8Scan = (bytes: Uint8Array): "valid" | "incomplete" | "invalid" => {
  for (let offset = 0; offset < bytes.length; ) {
    const width = utf8Width(bytes, offset)
    if (width === 1 && bytes[offset]! >= 0x80) return "invalid"
    if (offset + width > bytes.length) return "incomplete"
    offset += width
  }
  return "valid"
}

// 完整字符前缀的字节长度：末尾若落在字符中间则裁掉残字节。页解码用它把尾巴留给下一页，
// 否则被页边界截断的尾部会变成替换符。
export const completeBytes = (bytes: Uint8Array, encoding: FileEncoding) => {
  let offset = 0
  while (offset < bytes.length) {
    const size = characterSize(bytes, encoding, offset)
    if (offset + size > bytes.length) break
    offset += size
  }
  return offset
}

// 已交付前缀覆盖的 UTF-16 code unit 数（和 `String#slice` 一致，emoji 占两个）。`limit` 落在字符中间
// 有两种情况：UTF-8 是自同步的，此时可证明调用方的游标在字符内部，那个字符算已交付、不再重发；
// GB18030 不能自证边界，若在此处丢弃就会丢数据，所以回退到字符起点重读（页起点已由 `boundaryBefore`
// 对齐）。
const skippedUnits = (bytes: Uint8Array, encoding: FileEncoding, limit: number) => {
  let offset = 0
  let units = 0
  while (offset < limit) {
    // 四字节序列在两种编码里都是补充平面字符，UTF-16 下占两个 code unit。
    const size = characterSize(bytes, encoding, offset)
    if (offset + size > limit && encoding !== "utf-8") break
    units += size === 4 ? 2 : 1
    offset += size
  }
  return units
}

// 统计文本中的 CJK 字符（汉字 + 中文标点），供编码判定做对比
function countCjk(text: string): number {
  let count = 0
  for (const ch of text) {
    const code = ch.codePointAt(0)!
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x3000 && code <= 0x303f)
    ) {
      count++
    }
  }
  return count
}
