import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * The one code block used everywhere on the site.
 *
 * Deliberately light: it inherits the same `lg-surface` glass treatment as every
 * other card, so the docs look like the product instead of a different product.
 * Click anywhere on the body to copy, or use the button.
 */
export function CodeCard({
  title,
  hint,
  code,
  id,
}: {
  title: string;
  hint?: string;
  code: string;
  id?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const ok = await copyText(code);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="lg-surface overflow-hidden rounded-3xl">
      <div className="flex items-center justify-between gap-3 border-b lg-hairline px-5 py-3">
        <div className="min-w-0">
          <span className="text-xs font-semibold text-[#1E3A63]">{title}</span>
          {hint ? <p className="mt-0.5 text-[11px] leading-relaxed text-[#7B8AA3]">{hint}</p> : null}
        </div>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`Copy ${title}`}
          className="btn-secondary-saas inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-blue-600" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>

      <div className="group relative">
        <pre
          id={id}
          className="overflow-x-auto bg-white/40 px-5 py-4 font-mono text-[11.5px] leading-6 text-[#18294A] selection:bg-blue-500/20"
        >
          {code}
        </pre>
        <button
          type="button"
          onClick={() => void copy()}
          aria-hidden="true"
          tabIndex={-1}
          className="absolute inset-0 cursor-copy focus:outline-none"
        />
      </div>
    </div>
  );
}

/**
 * Clipboard API first, `document.execCommand` fallback second.
 *
 * The site is also viewed inside sandboxed iframes (previews, docs embeds) where
 * `navigator.clipboard` rejects without a user gesture chain the browser trusts —
 * so a silent no-op is not acceptable. If both paths fail we still flash nothing;
 * the code stays selectable by hand.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* fall through */
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
