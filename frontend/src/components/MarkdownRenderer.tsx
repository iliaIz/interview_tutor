import React, { useContext, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeViewer } from './CodeViewer';

export interface MarkdownRendererProps {
  content: string;
  className?: string;
  compact?: boolean;
  defaultCodeLanguage?: string;
}

export const IsInsidePreContext = React.createContext(false);

interface MarkdownCodeProps extends React.HTMLAttributes<HTMLElement> {
  className?: string;
  children?: React.ReactNode;
  compact?: boolean;
  defaultCodeLanguage?: string;
}

export const MarkdownCodeNode: React.FC<MarkdownCodeProps> = ({
  className: codeClass,
  children,
  compact = false,
  defaultCodeLanguage = 'java',
  ...props
}) => {
  const isInsidePre = useContext(IsInsidePreContext);
  const match = /language-([\w-]+)/.exec(codeClass || '');
  const language = match ? match[1] : defaultCodeLanguage;
  const rawCode = String(children ?? '').replace(/\n$/, '');

  if (isInsidePre) {
    const isDiff = language === 'diff' || language === 'patch';
    return (
      <div className="my-2.5 w-full max-w-full min-w-0">
        <CodeViewer
          code={rawCode}
          language={isDiff ? 'java' : language}
          isDiff={isDiff}
          showLineNumbers={!compact}
        />
      </div>
    );
  }

  return (
    <code
      className="px-1.5 py-0.5 mx-0.5 rounded-md bg-pastel-lavender/60 text-pastel-accentViolet font-mono text-[0.88em] font-semibold border border-pastel-accentViolet/25 shadow-2xs break-anywhere [word-break:break-word]"
      {...props}
    >
      {children}
    </code>
  );
};

const MarkdownRendererComponent: React.FC<MarkdownRendererProps> = ({
  content,
  className = '',
  compact = false,
  defaultCodeLanguage = 'java',
}) => {
  const markdownComponents = useMemo(() => ({
    pre({ children }: any) {
      return (
        <IsInsidePreContext.Provider value={true}>
          <div className="my-2.5 w-full max-w-full min-w-0">{children}</div>
        </IsInsidePreContext.Provider>
      );
    },
    code({ node: _node, ...codeProps }: any) {
      return (
        <MarkdownCodeNode
          compact={compact}
          defaultCodeLanguage={defaultCodeLanguage}
          {...codeProps}
        />
      );
    },
    p({ children }: any) {
      return <p className={`my-1.5 break-anywhere ${compact ? 'text-xs' : 'text-sm'}`}>{children}</p>;
    },
    ul({ children }: any) {
      return (
        <ul className={`list-disc list-inside space-y-1 my-1.5 ${compact ? 'text-xs' : 'text-sm'}`}>
          {children}
        </ul>
      );
    },
    ol({ children }: any) {
      return (
        <ol className={`list-decimal list-inside space-y-1 my-1.5 ${compact ? 'text-xs' : 'text-sm'}`}>
          {children}
        </ol>
      );
    },
    li({ children }: any) {
      return <li className="leading-relaxed break-anywhere">{children}</li>;
    },
    h1({ children }: any) {
      return <h1 className="text-base font-bold text-pastel-text mt-3 mb-1.5">{children}</h1>;
    },
    h2({ children }: any) {
      return <h2 className="text-sm font-bold text-pastel-text mt-2.5 mb-1">{children}</h2>;
    },
    h3({ children }: any) {
      return <h3 className="text-xs font-bold text-pastel-accentViolet mt-2 mb-1">{children}</h3>;
    },
    blockquote({ children }: any) {
      return (
        <blockquote className="border-l-3 border-pastel-accentRose pl-3 my-2 text-pastel-muted italic text-xs bg-pastel-rose/20 py-1 rounded-r-xl">
          {children}
        </blockquote>
      );
    },
    table({ children }: any) {
      return (
        <div className="overflow-x-auto scroll-touch-x my-2 rounded-xl border border-pastel-border shadow-2xs w-full max-w-full min-w-0">
          <table className="min-w-full text-xs text-left divide-y divide-pastel-border">
            {children}
          </table>
        </div>
      );
    },
    th({ children }: any) {
      return <th className="px-3 py-2 bg-pastel-card font-bold text-pastel-text">{children}</th>;
    },
    td({ children }: any) {
      return <td className="px-3 py-1.5 border-t border-pastel-border/60 break-anywhere">{children}</td>;
    },
    strong({ children }: any) {
      return <strong className="font-bold text-pastel-text">{children}</strong>;
    },
    a({ href, children }: any) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-pastel-accentViolet underline hover:text-pastel-accentRose transition"
        >
          {children}
        </a>
      );
    }
  }), [compact, defaultCodeLanguage]);

  if (!content) return null;

  return (
    <div className={`markdown-content leading-relaxed break-anywhere ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export const MarkdownRenderer = React.memo(MarkdownRendererComponent);
export default MarkdownRenderer;
