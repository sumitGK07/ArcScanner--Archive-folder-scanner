import { useState } from 'react';
import { Check, Copy, Fingerprint, File as FileIcon, Loader2 } from 'lucide-react';
import type { ScanResult, ScannedFile } from '../types/scanner';
import { formatBytes } from '../scanner/classifiers';

interface DuplicatesViewProps {
  result: ScanResult;
  isHashing: boolean;
  onRunDuplicateScan: () => void;
  onSelectFile: (file: ScannedFile) => void;
}

export function DuplicatesView({
  result,
  isHashing,
  onRunDuplicateScan,
  onSelectFile,
}: DuplicatesViewProps) {
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const totalWasted = result.duplicates.reduce((s, g) => s + g.wastedBytes, 0);
  const totalRedundantCopies = result.duplicates.reduce((s, g) => s + (g.files.length - 1), 0);

  const handleCopyHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(hash);
      setTimeout(() => setCopiedHash((cur) => (cur === hash ? null : cur)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  if (!result.duplicatesComputed) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center max-w-2xl mx-auto">
        <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center mx-auto text-slate-700 dark:text-slate-200">
          <Fingerprint className="w-5 h-5" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
          On-Demand SHA-256 Deduplication
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Because this workspace is large, cryptographic hashing was deferred to keep initial indexing instant. Click below to hash size-matched candidates locally using Web Crypto.
        </p>
        <button
          type="button"
          disabled={isHashing}
          onClick={onRunDuplicateScan}
          className="mt-6 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors disabled:opacity-60 cursor-pointer"
        >
          {isHashing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Hashing local files...
            </>
          ) : (
            <>
              <Fingerprint className="w-4 h-4" />
              Run SHA-256 Duplicate Scan
            </>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Reclaimable Space</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {formatBytes(totalWasted)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {result.summary.totalSize > 0
              ? `${((totalWasted / result.summary.totalSize) * 100).toFixed(1)}% of total scanned bytes`
              : '0% of workspace'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Duplicate Groups</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {result.duplicates.length.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Exact byte-for-byte SHA-256 matches
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Redundant Copies</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {totalRedundantCopies.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Extra copies beyond one canonical file per hash
          </div>
        </div>
      </div>

      {/* Duplicate Groups List */}
      {result.duplicates.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            No duplicate files detected
          </h3>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Every non-empty file in this workspace has a unique SHA-256 content digest.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {result.duplicates.map((group) => (
            <div key={group.hash} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatBytes(group.size)} each
                  </span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {group.files.length} copies
                  </span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span className="font-mono tabular-nums font-medium text-amber-700 dark:text-amber-400">
                    {formatBytes(group.wastedBytes)} wasted
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopyHash(group.hash)}
                  className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
                  title="Copy full SHA-256 digest"
                >
                  <span>SHA-256 {group.hash.slice(0, 14)}…</span>
                  {copiedHash === group.hash ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <ul className="mt-2.5 divide-y divide-slate-100 dark:divide-slate-800/50">
                {group.files.map((file) => (
                  <li key={file.id}>
                    <button
                      type="button"
                      onClick={() => onSelectFile(file)}
                      className="w-full py-2 px-2 -mx-2 rounded flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                          {file.path}
                        </span>
                      </div>
                      <span className="text-xs text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
                        Inspect
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
