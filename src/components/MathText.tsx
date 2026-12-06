import React from 'react';

function normalizeMathSymbols(expr: string): string {
  return expr
    .replace(/\\theta/g, 'θ')
    .replace(/\\mu_k/g, 'μₖ')
    .replace(/\\mu_s/g, 'μₛ')
    .replace(/\\mu/g, 'μ')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\Sigma/g, 'Σ')
    .replace(/\\cdot/g, '·')
    .replace(/\\times/g, '×')
    .replace(/\\approx/g, '≈')
    .replace(/\\le/g, '≤')
    .replace(/\\ge/g, '≥')
    .replace(/\\neq/g, '≠')
    .replace(/\\pm/g, '±')
    .replace(/\\rightarrow|\\to/g, '→')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
    .replace(/\\sin/g, 'sin')
    .replace(/\\cos/g, 'cos')
    .replace(/\\tan/g, 'tan')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .replace(/\^2/g, '²')
    .replace(/\^3/g, '³')
    .replace(/\\circ/g, '°');
}

function renderInlineSegments(text: string): React.ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|\$[^$]+\$|`[^`]+`)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
      const cleaned = normalizeMathSymbols(part.slice(1, -1).trim());
      return (
        <span
          key={idx}
          className="font-mono text-[0.92em] text-blue-200 bg-slate-800/70 px-1.5 py-0.5 rounded border border-slate-700/60"
        >
          {cleaned}
        </span>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="font-mono text-[0.9em] text-purple-200 bg-slate-800/80 px-1.5 py-0.5 rounded"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{normalizeMathSymbols(part)}</React.Fragment>;
  });
}

export function MathText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);

  return (
    <div className="space-y-2.5 text-[15px] leading-relaxed text-slate-200">
      {blocks.map((block, bIdx) => {
        const trimmed = block.trim();
        if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
          const eq = normalizeMathSymbols(trimmed.slice(2, -2).trim());
          return (
            <div
              key={bIdx}
              className="font-mono text-sm text-blue-200 bg-[#0B101B] border border-slate-800 rounded-lg px-3.5 py-2.5 overflow-x-auto"
            >
              {eq}
            </div>
          );
        }

        const lines = block.split('\n');
        const isList = lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l.trim()) || l.trim() === '');

        if (isList && lines.some((l) => l.trim().length > 0)) {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-4 list-disc marker:text-blue-400">
              {lines
                .filter((l) => l.trim().length > 0)
                .map((line, lIdx) => {
                  const content = line.trim().replace(/^([-*]|\d+\.)\s+/, '');
                  return <li key={lIdx}>{renderInlineSegments(content)}</li>;
                })}
            </ul>
          );
        }

        return (
          <p key={bIdx} className="whitespace-pre-line">
            {renderInlineSegments(block)}
          </p>
        );
      })}
    </div>
  );
}
