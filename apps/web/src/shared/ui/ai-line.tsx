import * as React from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from './utils';

// The spark of the AI, in front of AiLine and of AiBox: decoration for a screen reader, in the brand orange, which is
// never a text colour (reports/prototype-design-diff.md 6.6, item 5). It is as high as one line of the text next to it,
// so it sits in the middle of the first line however that text wraps.
function AiSpark() {
  return (
    <span aria-hidden="true" className="flex h-lh shrink-0 items-center">
      <Sparkles className="size-4 text-brand" />
    </span>
  );
}

// The AI line of the prototype (HTML prototype `.ai-line`, lines 372–373, `aiLine` at 1197;
// reports/prototype-design-diff.md, section 3, „AI ред“): one muted line of small text with the spark in front, saying
// what the AI did or decided („AI: фирмата е получател, значи е разход“). It only shows: the text comes ready from the
// screen. A longer text wraps under its own start and the spark stays on the first line, as the spark of AiBox
// (`.aibox`, line 455), so a screen puts two lines one under the other with a gap of its stack and the sparks stay in
// one column.
function AiLine({ className, children, ...props }: React.ComponentProps<'p'>) {
  return (
    <p data-slot="ai-line" className={cn('flex items-start gap-2 text-sm text-muted-foreground', className)} {...props}>
      <AiSpark />
      <span className="min-w-0 wrap-break-word">{children}</span>
    </p>
  );
}

export { AiLine, AiSpark };
