import { useMemo } from 'react';
import { AlertTriangle, ArrowUpRight, Copy, ShieldAlert } from 'lucide-react';
import type { FileCategory, ScanResult, ScannedFile, WorkspaceTab } from '../types/scanner';
import { CATEGORY_META, formatBytes, formatNumber } from '../scanner/classifiers';
import { StorageTreemap } from './StorageTreemap';

interface OverviewViewProps {
  result: ScanResult;
  onSelectFile: (file: ScannedFile) => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
  onFilterByCategory: (category: FileCategory) => void;
  onFilterByExtension: (ext: string) => void;
  onOpenFolderInExplorer: (folderPath: string) => void;
}

export function OverviewView({
  result,
  onSelectFile,
  onNavigateTab,
  onFilterByCategory,
  onFilterByExtension,
  onOpenFolderInExplorer,
}: OverviewViewProps) {
  const { summary, findings, duplicates, files, rootNode } = result;

  const totalWastedBytes = useMemo(
    () => duplicates.reduce((sum, g) => sum + g.wastedBytes, 0),
    [duplicates]
  );

  const severityCounts = useMemo(() => {
    let high = 0;
    let medium = 0;
    let low = 0;
    for (const f of findings) {
      if (f.severity === 'high') high++;
      else if (f.severity === 'medium') medium++;
      else low++;
    }
    return { high, medium, low };
  }, [findings]);

  const sortedCategories = useMemo(() => {
    return (Object.keys(summary.categoryBreakdown) as FileCategory[])
      .map((key) => ({
        key,
        ...summary.categoryBreakdown[key],
        meta: CATEGORY_META[key],
      }))
      .filter((item) => item.count > 0)
      .sort((a, b) => b.size - a.size || b.count - a.count);
  }, [summary.categoryBreakdown]);

  const largestFiles = useMemo(() => {
    return [...files].sort((a, b) => b.size - a.size).slice(0, 10);
  }, [files]);

  const compressionRatio = useMemo(() => {
    if (!summary.totalCompressedSize || summary.totalSize <= 0) return null;
    const saved = Math.max(0, summary.totalSize - summary.totalCompressedSize);
    const pct = (saved / summary.totalSize) * 100;
    return { compressed: summary.totalCompressedSize, pct };
  }, [summary.totalCompressedSize, summary.totalSize]);

  return (
    <div className="space-y-6">
      {/* Warnings strip if any */}
      {summary.warnings.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">Scanner Notices ({summary.warnings.length})</div>
            <ul className="space-y-0.5 text-amber-800 dark:text-amber-300/90">
              {summary.warnings.slice(0, 4).map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
              {summary.warnings.length > 4 && (
                <li>And {summary.warnings.length - 4} more notices.</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* Primary KPI Strip — Single flat container divided by crisp hairlines */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Uncompressed Size</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {formatBytes(summary.totalSize)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {compressionRatio
              ? `${formatBytes(compressionRatio.compressed)} packed · ${compressionRatio.pct.toFixed(0)}% saved`
              : `Scanned in ${summary.durationMs} ms locally`}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Indexed Structure</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {formatNumber(summary.totalFiles)} <span className="text-sm font-sans font-normal text-slate-500">files</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">{formatNumber(summary.totalFolders)}</span> folders · max depth{' '}
            <span className="font-mono tabular-nums">{summary.maxDepth}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('duplicates')}
          className="p-5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors group"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Duplicate Storage</span>
            <Copy className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {result.duplicatesComputed ? formatBytes(totalWastedBytes) : 'On demand'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {result.duplicatesComputed
              ? duplicates.length > 0
                ? `${duplicates.length} exact SHA-256 ${duplicates.length === 1 ? 'group' : 'groups'}`
                : 'No identical files found'
              : 'Open Duplicates tab to hash files'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('audit')}
          className="p-5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors group"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Security & Hygiene</span>
            <ShieldAlert className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {formatNumber(findings.length)}{' '}
            <span className="text-sm font-sans font-normal text-slate-500">
              {findings.length === 1 ? 'finding' : 'findings'}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span className={severityCounts.high > 0 ? 'text-red-600 dark:text-red-400 font-medium' : ''}>
              {severityCounts.high} high
            </span>{' '}
            ·{' '}
            <span className={severityCounts.medium > 0 ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}>
              {severityCounts.medium} med
            </span>{' '}
            · {severityCounts.low} low
          </div>
        </button>
      </div>

      {/* Main Focal Row: Storage Treemap + Category Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8">
          <StorageTreemap
            rootNode={rootNode}
            onSelectFile={onSelectFile}
            onOpenFolderInExplorer={onOpenFolderInExplorer}
          />
        </div>

        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Storage by Category
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Click to filter</span>
          </div>
          <div className="p-5 space-y-3.5">
            {sortedCategories.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No files categorized.</p>
            ) : (
              sortedCategories.map((cat) => {
                const pct = summary.totalSize > 0 ? (cat.size / summary.totalSize) * 100 : 0;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => onFilterByCategory(cat.key)}
                    className="w-full text-left group block focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
                  >
                    <div className="flex items-baseline justify-between gap-2 text-xs mb-1.5">
                      <span className="font-medium text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        {cat.meta.label}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatBytes(cat.size)} · {cat.count.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${cat.meta.bgClass}`}
                        style={{ width: `${Math.max(pct, cat.size > 0 ? 1.5 : 0)}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Largest Files + Top Extensions */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Largest Files
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('explorer')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Browse all
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-5 pr-3 font-medium">File Path</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Size</th>
                  <th className="py-2.5 pl-3 pr-5 font-medium text-right whitespace-nowrap">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {largestFiles.map((file) => {
                  const share = summary.totalSize > 0 ? (file.size / summary.totalSize) * 100 : 0;
                  return (
                    <tr
                      key={file.id}
                      onClick={() => onSelectFile(file)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pl-5 pr-3 max-w-[340px]">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {file.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {file.directory || '/'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {formatBytes(file.size)}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {share.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
                {largestFiles.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      No files in this scan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Top Extensions
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">By total bytes</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Extension</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Files</th>
                  <th className="py-2.5 pl-3 pr-5 font-medium text-right whitespace-nowrap">Total Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {summary.extensionBreakdown.slice(0, 10).map((item) => (
                  <tr
                    key={item.ext}
                    onClick={() => item.ext !== '(none)' && onFilterByExtension(item.ext)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 pl-5 pr-3">
                      <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                        {item.ext === '(none)' ? '(no extension)' : `.${item.ext}`}
                      </span>
                      <span className="ml-2 text-slate-400 dark:text-slate-500">
                        {CATEGORY_META[item.category].label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {item.count.toLocaleString()}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {formatBytes(item.size)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
