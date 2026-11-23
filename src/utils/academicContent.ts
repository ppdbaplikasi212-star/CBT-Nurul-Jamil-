import DOMPurify from 'dompurify';
import katex from 'katex';

const ARABIC_RUN_REGEX = /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF][\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u064B-\u065F\u0670\s،؛؟.,!0-9]*[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF])/g;

function wrapArabicInHtml(html: string): string {
  // Split by HTML tags so we only inspect text nodes outside tags & KaTeX spans
  const parts = html.split(/(<[^>]+>)/g);
  let insideKatex = 0;
  let insideRtl = 0;

  return parts
    .map((part) => {
      if (part.startsWith('<')) {
        const lower = part.toLowerCase();
        if (lower.includes('class="katex') || lower.includes("class='katex")) {
          insideKatex++;
        } else if (lower.startsWith('</span') && insideKatex > 0) {
          insideKatex--;
        }
        if (lower.includes('dir="rtl"') || lower.includes("dir='rtl'") || lower.includes('font-arabic')) {
          insideRtl++;
        } else if ((lower.startsWith('</p') || lower.startsWith('</div') || lower.startsWith('</span')) && insideRtl > 0) {
          insideRtl--;
        }
        return part;
      }

      if (insideKatex > 0 || insideRtl > 0 || !part.trim()) {
        return part;
      }

      return part.replace(ARABIC_RUN_REGEX, (match) => {
        return `<span dir="rtl" class="arabic-inline">${match}</span>`;
      });
    })
    .join('');
}

function renderLatexExpressions(input: string): string {
  // 1. Block display math: $$...$$
  let out = input.replace(/\$\$([\s\S]+?)\$\$/g, (_match, expr: string) => {
    try {
      return katex.renderToString(expr.trim(), {
        displayMode: true,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return `<code>${expr}</code>`;
    }
  });

  // 2. Inline math: $...$ (avoid matching currency like $500 followed by space)
  out = out.replace(/(?<!\\)\$([^$\n]+?)\$/g, (_match, expr: string) => {
    const trimmed = expr.trim();
    if (!trimmed) return _match;
    try {
      return katex.renderToString(trimmed, {
        displayMode: false,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return `<code>${trimmed}</code>`;
    }
  });

  return out;
}

/**
 * Renders KaTeX math ($...$, $$...$$), auto-wraps Arabic RTL text in Amiri font,
 * and sanitizes the output with DOMPurify against XSS.
 */
export function renderAcademicHtml(raw: string | null | undefined): string {
  if (!raw) return '';

  // Convert bare plain text with newlines into paragraphs if no HTML tags are present
  const hasTags = /<[a-z][\s\S]*>/i.test(raw);
  const baseHtml = hasTags
    ? raw
    : raw
        .split(/\n{2,}/)
        .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
        .join('');

  const withMath = renderLatexExpressions(baseHtml);
  const withArabic = wrapArabicInHtml(withMath);

  return DOMPurify.sanitize(withArabic, {
    USE_PROFILES: { html: true, mathMl: true, svg: true },
    ADD_ATTR: ['dir', 'style', 'aria-hidden', 'focusable', 'viewBox', 'xmlns'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  });
}

export function isMostlyArabic(text: string): boolean {
  const arabicChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latinChars = (text.match(/[A-Za-z]/g) || []).length;
  return arabicChars > 2 && arabicChars >= latinChars;
}
