import { useMemo, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Info, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AuditSeverity, ScanResult, ScannedFile } from '../types/scanner';

interface AuditViewProps {
  result: ScanResult;
  onSelectFile: (file: ScannedFile) => void;
}

const SEVERITY_STYLES: Record<AuditSeverity, { label: string; textClass: string }> = {
  high: {
    label: 'High',
    textClass: 'text-red-700 dark:text-red-400 font-semibold',
  },
  medium: {
    label: 'Medium',
    textClass: 'text-amber-700 dark:text-amber-400 font-semibold',
  },
  low: {
    label: 'Low',
    textClass: 'text-slate-600 dark:text-slate-400 font-medium',
  },
};

export function AuditView({ result, onSelectFile }: AuditViewProps) {
  const [severityFilter, setSeverityFilter] = useState<AuditSeverity | 'all'>('all');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());

  const fileLookup = useMemo(() => {
    const map = new Map<string, ScannedFile>();
    for (const f of result.files) map.set(f.id, f);
    return map;
  }, [result.files]);

  const counts = useMemo(() => {
    let high = 0;
    let medium = 0;
    let low = 0;
    for (const f of result.findings) {
      if (f.severity === 'high') high++;
      else if (f.severity === 'medium') medium++;
      else low++;
    }
    return { all: result.findings.length, high, medium, low };
  }, [result.findings]);

  const visibleFindings = useMemo(() => {
    if (severityFilter === 'all') return result.findings;
    return result.findings.filter((f) => f.severity === severityFilter);
  }, [result.findings, severityFilter]);

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-5">
      {/* Header & Interactive Severity Filter Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Local Security & Hygiene Audit
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Heuristic checks for path traversal, executables, credential files, OS metadata junk, and secret patterns — evaluated 100% locally.
          </p>
        </div>

        {/* Functional Segmented Filter Controls */}
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto shrink-0">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'high', label: `High (${counts.high})` },
              { id: 'medium', label: `Medium (${counts.medium})` },
              { id: 'low', label: `Low (${counts.low})` },
            ] as const
          ).map((tab) => {
            const active = severityFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSeverityFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Findings Table / Empty State */}
      {visibleFindings.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-12 text-center">
          <ShieldCheck className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            {severityFilter === 'all' ? 'No hygiene or security flags detected' : `No ${severityFilter}-severity findings`}
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {severityFilter === 'all'
              ? 'All scanned paths and inspected text files passed local heuristic checks.'
              : 'Switch the severity filter above to review other categories.'}
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-5 pr-3 font-medium whitespace-nowrap w-28">Severity</th>
                  <th className="py-2.5 px-3 font-medium">Finding</th>
                  <th className="py-2.5 pl-3 pr-5 font-medium">File Path</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {visibleFindings.map((finding) => {
                  const style = SEVERITY_STYLES[finding.severity];
                  const file = fileLookup.get(finding.fileId);
                  const isRevealed = revealedIds.has(finding.id);

                  return (
                    <tr
                      key={finding.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors align-top"
                    >
                      <td className="py-3.5 pl-5 pr-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 ${style.textClass}`}>
                          {finding.severity === 'high' && <ShieldAlert className="w-3.5 h-3.5" />}
                          {finding.severity === 'medium' && <AlertTriangle className="w-3.5 h-3.5" />}
                          {finding.severity === 'low' && <Info className="w-3.5 h-3.5" />}
                          <span>{style.label}</span>
                        </span>
                      </td>

                      <td className="py-3.5 px-3 max-w-xl">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {finding.title}
                        </div>
                        <p className="mt-0.5 text-slate-500 dark:text-slate-400 leading-relaxed">
                          {finding.detail}
                        </p>
                        {finding.maskedSnippet && (
                          <div className="mt-2 flex items-center gap-2 flex-wrap">
                            <code className="font-mono text-[11px] bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-2 py-1 rounded text-slate-800 dark:text-slate-200 break-all">
                              {isRevealed && finding.rawSnippet ? finding.rawSnippet : finding.maskedSnippet}
                            </code>
                            <button
                              type="button"
                              onClick={() => toggleReveal(finding.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                            >
                              {isRevealed ? (
                                <>
                                  <EyeOff className="w-3 h-3" />
                                  Mask
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3 h-3" />
                                  Reveal
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 pl-3 pr-5 max-w-[320px]">
                        {file ? (
                          <button
                            type="button"
                            onClick={() => onSelectFile(file)}
                            className="font-mono text-left text-blue-600 dark:text-blue-400 hover:underline break-all cursor-pointer"
                          >
                            {finding.filePath}
                          </button>
                        ) : (
                          <span className="font-mono text-slate-600 dark:text-slate-400 break-all">
                            {finding.filePath}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
