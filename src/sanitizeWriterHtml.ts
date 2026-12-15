const ALLOWED_TAGS = new Set([
  "P", "BR", "DIV", "SPAN", "H1", "H2", "H3", "H4", "BLOCKQUOTE",
  "STRONG", "B", "EM", "I", "U", "S", "SUB", "SUP", "MARK",
  "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD",
  "A", "IMG", "HR"
]);
const DROP_WITH_CONTENT = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "OPTION", "SVG", "MATH", "VIDEO", "AUDIO"]);

function safeStyle(value: string): string {
  const allowed = new Set([
    "font-family", "font-size", "font-weight", "font-style", "color",
    "background-color", "text-align", "text-decoration", "text-indent",
    "line-height", "letter-spacing", "word-spacing", "vertical-align",
    "white-space", "list-style-type", "margin", "margin-top", "margin-right",
    "margin-bottom", "margin-left", "padding", "padding-top", "padding-right",
    "padding-bottom", "padding-left", "border", "border-width", "border-style",
    "border-color", "border-collapse", "width", "height", "max-width",
    "min-width", "max-height", "min-height"
  ]);
  return value.split(";").map((declaration) => {
    const separator = declaration.indexOf(":");
    if (separator < 1) return "";
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const content = declaration.slice(separator + 1).trim();
    if (!allowed.has(property) || !content || /url\s*\(|expression\s*\(|@import|javascript:|vbscript:|behavior\s*:|-moz-binding/i.test(content)) return "";
    return property + ":" + content.slice(0, 300);
  }).filter(Boolean).join(";").slice(0, 4000);
}

function safeUrl(value: string, image = false): boolean {
  const url = value.trim();
  if (image) return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(url) || /^https?:\/\//i.test(url);
  return /^(https?:|mailto:|#)/i.test(url);
}

/** Sanitizes imported/native UniWriter HTML before it reaches contentEditable. */
export function sanitizeWriterHtml(input: string): string {
  if (typeof DOMParser === "undefined") return "";
  const doc = new DOMParser().parseFromString(input, "text/html");
  const clean = (root: ParentNode) => {
    for (const node of Array.from(root.childNodes)) {
      if (node.nodeType !== 1) continue;
      const element = node as HTMLElement;
      if (DROP_WITH_CONTENT.has(element.tagName)) {
        element.remove();
        continue;
      }
      if (!ALLOWED_TAGS.has(element.tagName)) {
        clean(element);
        element.replaceWith(...Array.from(element.childNodes));
        continue;
      }
      for (const attr of Array.from(element.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on") || name === "srcset" || name === "formaction" || name === "xmlns") {
          element.removeAttribute(attr.name);
        } else if (name === "style") {
          const value = safeStyle(attr.value);
          if (value.trim()) element.setAttribute("style", value);
          else element.removeAttribute("style");
        } else if (name === "href" && (element.tagName !== "A" || !safeUrl(attr.value))) {
          element.removeAttribute(attr.name);
        } else if (name === "src" && (element.tagName !== "IMG" || !safeUrl(attr.value, true))) {
          element.removeAttribute(attr.name);
        } else if (!["style", "href", "src", "alt", "title", "width", "height", "colspan", "rowspan", "align", "target", "rel"].includes(name)) {
          element.removeAttribute(attr.name);
        }
      }
      if (element.tagName === "A" && element.getAttribute("target") === "_blank") {
        element.setAttribute("rel", "noopener noreferrer");
      }
      clean(element);
    }
  };
  clean(doc.body);
  return doc.body.innerHTML;
}
