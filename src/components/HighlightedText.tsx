import { classifyPlaceholder } from './samples.ts';

interface HighlightedTextProps {
  text: string;
  emptyLabel?: string;
}

const PLACEHOLDER_SPLIT_REGEX = /(\[PC_[A-Z_]+_\d+_[A-F0-9]{6}\])/g;
const PLACEHOLDER_TEST_REGEX = /^\[PC_[A-Z_]+_\d+_[A-F0-9]{6}\]$/;

/**
 * Safely renders sanitized text with highlighted Precloak placeholders using
 * pure React text nodes (no raw HTML injection), tuned for white frosted glass.
 */
export function HighlightedText({ text, emptyLabel = 'No output yet.' }: HighlightedTextProps) {
  if (!text) {
    return <p className="text-sm text-[#7084A3]">{emptyLabel}</p>;
  }

  const segments = text.split(PLACEHOLDER_SPLIT_REGEX);

  return (
    <pre className="whitespace-pre-wrap break-words font-mono text-[13px] leading-6 text-[#18294A]">
      {segments.map((segment, index) => {
        if (!PLACEHOLDER_TEST_REGEX.test(segment)) {
          return <span key={index}>{segment}</span>;
        }

        const kind = classifyPlaceholder(segment);
        const styles =
          kind === 'secret'
            ? 'bg-amber-500/14 text-amber-800 ring-1 ring-inset ring-amber-500/35'
            : kind === 'custom'
            ? 'bg-indigo-500/12 text-indigo-800 ring-1 ring-inset ring-indigo-500/30'
            : 'bg-blue-500/12 text-blue-800 ring-1 ring-inset ring-blue-500/30';

        const kindLabel =
          kind === 'secret'
            ? 'Secret redacted'
            : kind === 'custom'
            ? 'Custom rule match'
            : 'Personal data redacted';

        return (
          <mark
            key={index}
            title={kindLabel}
            className={`inline rounded-md px-1.5 py-0.5 font-mono text-[12px] font-medium transition-transform duration-150 hover:scale-[1.03] ${styles}`}
          >
            {segment}
          </mark>
        );
      })}
    </pre>
  );
}
