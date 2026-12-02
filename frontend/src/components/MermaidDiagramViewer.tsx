import React, { useEffect, useId, useState } from 'react';
import { AlertCircle, Loader2, Workflow } from 'lucide-react';

export interface MermaidDiagramViewerProps {
  code: string;
  className?: string;
}

let strictMermaidInstance: any = null;

export const MermaidDiagramViewer: React.FC<MermaidDiagramViewerProps> = ({ code, className = '' }) => {
  const [svg, setSvg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const uniqueId = useId().replace(/[:]/g, '_');

  useEffect(() => {
    let mounted = true;
    const render = async () => {
      if (!code.trim()) {
        if (mounted) {
          setSvg('');
          setErrorMsg(null);
          setIsLoading(false);
        }
        return;
      }
      setIsLoading(true);
      try {
        if (!strictMermaidInstance) {
          const mod = await import('mermaid');
          strictMermaidInstance = mod.default;
          strictMermaidInstance.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: 'base',
            themeVariables: {
              darkMode: false,
              fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
              fontSize: '12px',
              primaryColor: '#FFF0F5',
              primaryBorderColor: '#F472B6',
              primaryTextColor: '#1E293B',
              lineColor: '#9333EA',
              secondaryColor: '#ECFDF5',
              secondaryBorderColor: '#6EE7B7',
              secondaryTextColor: '#065F46'
            }
          });
        }
        const renderId = `wb_mermaid_${uniqueId}_${Date.now()}`;
        const result = await strictMermaidInstance.render(renderId, code);
        if (mounted) {
          setSvg(result.svg);
          setErrorMsg(null);
          setIsLoading(false);
        }
      } catch (err: any) {
        if (mounted) {
          setErrorMsg(err?.message || 'Ошибка синтаксиса Mermaid-схемы');
          setIsLoading(false);
        }
      }
    };
    void render();
    return () => {
      mounted = false;
    };
  }, [code, uniqueId]);

  if (isLoading) {
    return (
      <div className={`flex items-center justify-center p-6 text-xs text-slate-400 gap-2 ${className}`}>
        <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
        Рендеринг схемы Mermaid...
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className={`p-3 rounded-xl bg-amber-950/30 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2 ${className}`}>
        <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
        <div>
          <p className="font-bold">Не удалось отобразить Mermaid-диаграмму</p>
          <p className="text-[11px] opacity-80 mt-0.5">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!svg) return null;

  return (
    <div className={`bg-white rounded-xl p-3 overflow-x-auto border border-pastel-border ${className}`}>
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-purple-700 mb-2">
        <Workflow className="w-3.5 h-3.5" />
        Диаграмма (Mermaid)
      </div>
      <div className="min-w-0 flex justify-center [&>svg]:max-w-full [&>svg]:h-auto" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
};

export default MermaidDiagramViewer;
