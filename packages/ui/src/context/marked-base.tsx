import { Marked } from "marked"

export function createMarkdownBase() {
  return new Marked({
    tokenizer: {
      // GFM strikethrough needs a double tilde, but marked's built-in `del` also accepts a single `~` as a
      // delimiter, so `0.7~1.0 s = 0.24~0.34 ms` closes a `<del>` span after `0.24`, conceals both tildes, and
      // reads as `0.71.0 s = 0.240.34 ms` struck through. Only a double tilde defers to the built-in
      // algorithm; a lone `~` is not a delimiter, so the tokenizer chain keeps it as text.
      del(src) {
        if (src.startsWith("~~")) return false
      },
    },
    renderer: {
      link({ href, title, tokens }) {
        const titleAttr = title ? ` title="${title}"` : ""
        const text = this.parser.parseInline(tokens)

        // A fragment link points within the document, so it stays in the page.
        if (href.startsWith("#")) return `<a href="${href}"${titleAttr}>${text}</a>`

        return `<a href="${href}"${titleAttr} class="external-link" target="_blank" rel="noopener noreferrer">${text}</a>`
      },
    },
  })
}

let smallParser: Marked | undefined

export function parseSmallMarkdown(text: string) {
  // Any possible KaTeX delimiter stays on the worker, including escaped ones.
  // Dollar math needs a pair, so a lone price such as `$5` can stay on this path.
  if (
    text.length > 1024 ||
    text.includes("\\(") ||
    text.includes("\\[") ||
    text.indexOf("$") !== text.lastIndexOf("$")
  )
    return

  // Ordinary prose does not need the block/inline lexer's cold regular expressions.
  // Keep every possible Markdown construct, autolink, and hard break on that lexer.
  if (
    /^[\p{L}\p{N} \t\r\n,.;:!?'"’“”()\-–—…$%]+$/u.test(text) &&
    !/(?:^|[\r\n])(?:[ \t]|\d|[-])| {2}(?:\r\n?|\n)|www\./.test(text)
  ) {
    return text
      .replace(/\r\n?/g, "\n")
      .replace(/^\n+|\n+$/g, "")
      .split(/\n{2,}/)
      .filter(Boolean)
      .map((paragraph) => `<p>${paragraph.replace(/["']/g, (value) => (value === '"' ? "&quot;" : "&#39;"))}</p>\n`)
      .join("")
  }

  const parser = (smallParser ??= createMarkdownBase())
  const paragraphs = text.replace(/\r\n?/g, "\n")

  // Inline formatting in ordinary paragraphs does not need the block lexer.
  // Any possible block opener, HTML, table, or reference definition stays on it.
  if (
    !/[<|]/.test(paragraphs) &&
    !/^(?:[ \t>\d\[\-=]|#{1,6}(?:[ \t]|$)|[`~]{3}|[+*](?:[ \t]|$)|(?:[*_][ \t]*){3,}$)/m.test(paragraphs)
  ) {
    return paragraphs
      .replace(/^\n+|\n+$/g, "")
      .split(/\n{2,}/)
      .filter(Boolean)
      .map((paragraph) => `<p>${parser.parseInline(paragraph, { async: false })}</p>\n`)
      .join("")
  }

  const tokens = parser.lexer(text)
  let worker = false
  parser.walkTokens(tokens, (token) => {
    if (token.type === "code" || token.type === "checkbox") worker = true
  })

  if (worker) return

  return parser.parser(tokens)
}
