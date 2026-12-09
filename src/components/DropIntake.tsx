import { useState } from 'react';
import { FolderOpen, FileArchive, ShieldCheck, Layers, Fingerprint, FileSearch } from 'lucide-react';
import type { ScanOptions } from '../types/scanner';

interface DropIntakeProps {
  options: ScanOptions;
  onChangeOptions: (next: ScanOptions) => void;
  onPickFolder: () => void;
  onPickFiles: () => void;
  onLoadDemo: () => void;
  onDropDataTransfer: (dt: DataTransfer) => void;
  errorMessage: string | null;
}

export function DropIntake({
  options,
  onChangeOptions,
  onPickFolder,
  onPickFiles,
  onLoadDemo,
  onDropDataTransfer,
  errorMessage,
}: DropIntakeProps) {
  const [isDragging, setIsDragging] = useState(false);

  return (
    <div className="max-w-4xl mx-auto py-8 sm:py-14 px-4 sm:px-6">
      {/* Header prose */}
      <div className="max-w-2xl">
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 [text-wrap:balance]">
          Inspect folders and archives without uploading a single byte.
        </h1>
        <p className="mt-3 text-base text-slate-600 dark:text-slate-400 leading-relaxed">
          Drop any local directory or compressed archive to map storage usage, detect exact SHA-256 duplicates, audit sensitive files, and preview contents strictly inside your browser.
        </p>
      </div>

      {/* Error feedback */}
      {errorMessage && (
        <div className="mt-6 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-4 py-3 text-sm text-red-800 dark:text-red-200">
          {errorMessage}
        </div>
      )}

      {/* Dominant Focal Anchor: Local Dropzone */}
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.currentTarget === e.target) {
            setIsDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
          if (e.dataTransfer) {
            onDropDataTransfer(e.dataTransfer);
          }
        }}
        className={`mt-8 rounded-lg border transition-colors p-8 sm:p-12 ${
          isDragging
            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 dark:border-blue-500'
            : 'border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex flex-col items-start sm:items-center sm:text-center max-w-xl mx-auto">
          <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200">
            <FileArchive className="w-5 h-5" />
          </div>

          <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
            {isDragging ? 'Release to scan locally' : 'Drop a folder or archive here'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Supports folders, <span className="font-mono">.zip</span>, <span className="font-mono">.tar</span>,{' '}
            <span className="font-mono">.tar.gz</span>, <span className="font-mono">.tgz</span>,{' '}
            <span className="font-mono">.gz</span>, <span className="font-mono">.jar</span>,{' '}
            <span className="font-mono">.docx</span>, <span className="font-mono">.xlsx</span>, and loose files.
          </p>

          {/* Action buttons */}
          <div className="mt-6 flex flex-wrap items-center sm:justify-center gap-3">
            <button
              type="button"
              onClick={onPickFolder}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" />
              Select Folder
            </button>
            <button
              type="button"
              onClick={onPickFiles}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileArchive className="w-4 h-4" />
              Select Archive or Files
            </button>
          </div>

          <div className="mt-5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap sm:justify-center">
            <span>Want to explore first?</span>
            <button
              type="button"
              onClick={onLoadDemo}
              className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Load sample workspace archive
            </button>
          </div>
        </div>

        {/* Local Scan Options Bar */}
        <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={options.inspectNestedArchives}
                onChange={(e) =>
                  onChangeOptions({ ...options, inspectNestedArchives: e.target.checked })
                }
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
              />
              <span>Expand nested archives inside folders</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={options.runContentAudit}
                onChange={(e) =>
                  onChangeOptions({ ...options, runContentAudit: e.target.checked })
                }
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
              />
              <span>Run local secret & hygiene checks</span>
            </label>
          </div>

          <div className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Zero network uploads · Local browser memory only</span>
          </div>
        </div>
      </div>

      {/* Capability Summary — Hairline separated, no nested cards */}
      <div className="mt-10 pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-8">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Layers className="w-4 h-4 text-slate-500" />
            <span>Hierarchy & Storage Map</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Drill through interactive treemaps and rolled-up folder trees to spot oversized bundles, deep paths, and compression ratios.
          </p>
        </div>

        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Fingerprint className="w-4 h-4 text-slate-500" />
            <span>Exact SHA-256 Duplicates</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Two-pass byte-size grouping followed by native Web Crypto SHA-256 digests uncovers redundant assets and reclaimable space.
          </p>
        </div>

        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <FileSearch className="w-4 h-4 text-slate-500" />
            <span>Safe Local Inspection</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Preview source code, JSON, images, audio, and hex dumps directly from archives, or export full JSON, CSV, and Markdown tree reports.
          </p>
        </div>
      </div>
    </div>
  );
}
