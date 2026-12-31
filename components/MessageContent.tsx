import React from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { safeHttpUrl } from '../services/urlSafety';

/** Render model formatting as elements. HTML and remote images are not executed. */
export default function MessageContent({ text }: { text: string }) {
  return <div className="chat-markdown">
    <Markdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      urlTransform={url => safeHttpUrl(url) ?? ''}
      components={{
        a: ({ href, children }) => {
          const safe = safeHttpUrl(href);
          return safe ? <a href={safe} target="_blank" rel="noopener noreferrer nofollow">{children}</a> : <span>{children}</span>;
        },
        img: () => null,
        pre: ({ children }) => <pre dir="ltr">{children}</pre>,
        code: ({ children, className }) => <code dir="ltr" className={className}>{children}</code>,
        table: ({ children }) => <div className="chat-table-scroll" tabIndex={0} role="region" aria-label="Comparison / مقارنة"><table>{children}</table></div>,
        h1: 'h3', h2: 'h3',
      }}
    >{text}</Markdown>
  </div>;
}
