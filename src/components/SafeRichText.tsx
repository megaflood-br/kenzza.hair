import { Fragment, type ReactNode } from 'react';

interface SafeRichTextProps {
  html: string;
  className?: string;
}

function renderDomNode(node: Node, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const children = Array.from(el.childNodes).map((child, idx) =>
    renderDomNode(child, `${key}-${idx}`)
  );

  switch (tag) {
    case 'br':
      return <br key={key} />;
    case 'b':
    case 'strong':
      return (
        <strong key={key} className="font-semibold text-[#111113]">
          {children}
        </strong>
      );
    case 'i':
    case 'em':
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case 'u':
      return (
        <span key={key} className="underline">
          {children}
        </span>
      );
    case 'h2':
    case 'h3':
      return (
        <h3
          key={key}
          className="mt-3 mb-1.5 text-base font-semibold tracking-tight text-[#111113] first:mt-0"
        >
          {children}
        </h3>
      );
    case 'h4':
      return (
        <h4
          key={key}
          className="mt-2.5 mb-1 text-sm font-semibold uppercase tracking-wide text-[#111113]"
        >
          {children}
        </h4>
      );
    case 'ul':
      return (
        <ul key={key} className="my-2 list-disc space-y-1 pl-5">
          {children}
        </ul>
      );
    case 'ol':
      return (
        <ol key={key} className="my-2 list-decimal space-y-1 pl-5">
          {children}
        </ol>
      );
    case 'li':
      return <li key={key}>{children}</li>;
    case 'p':
    case 'div':
      return (
        <p key={key} className="my-1.5 leading-relaxed first:mt-0 last:mb-0">
          {children}
        </p>
      );
    default:
      return <Fragment key={key}>{children}</Fragment>;
  }
}

export function SafeRichText({ html, className = '' }: SafeRichTextProps) {
  if (!html.trim()) return null;

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const nodes = Array.from(doc.body.childNodes).map((child, idx) =>
    renderDomNode(child, `rt-${idx}`)
  );

  return <div className={className}>{nodes}</div>;
}
