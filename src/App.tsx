import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  FolderTree,
  LayoutGrid,
  Loader2,
  Moon,
  Plus,
  ShieldAlert,
  Sun,
  FileJson,
} from 'lucide-react';
import type {
  FileCategory,
  ScanOptions,
  ScanProgress,
  ScanResult,
  ScannedFile,
  WorkspaceTab,
} from './types/scanner';
import {
  DEFAULT_SCAN_OPTIONS,
  computeDuplicates,
  scanDirectoryHandle,
  scanDroppedDataTransfer,
  scanFileList,
} from './scanner/engine';
import { scanDemoWorkspace } from './scanner/demoWorkspace';
import { exportInventoryCsv, exportMarkdownTree, exportReportJson } from './scanner/exporters';
import { formatBytes } from './scanner/classifiers';
import { DropIntake } from './components/DropIntake';
import { OverviewView } from './components/OverviewView';
import { ExplorerView } from './components/ExplorerView';
import { DuplicatesView } from './components/DuplicatesView';
import { AuditView } from './components/AuditView';
import { FileInspectorDrawer } from './components/FileInspectorDrawer';

interface WindowWithPicker extends Window {
  showDirectoryPicker?: (opts?: { mode?: 'read' }) => Promise<unknown>;
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('afs_theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const [options, setOptions] = useState<ScanOptions>(DEFAULT_SCAN_OPTIONS);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [selectedFile, setSelectedFile] = useState<ScannedFile | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [isHashingDuplicates, setIsHashingDuplicates] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [globalDragOver, setGlobalDragOver] = useState(false);

  // External drill-down filters for ExplorerView
  const [explorerFolder, setExplorerFolder] = useState<string>('');
  const [explorerCategory, setExplorerCategory] = useState<FileCategory | 'all'>('all');
  const [explorerExtension, setExplorerExtension] = useState<string>('');

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('afs_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('afs_theme', 'light');
    }
  }, [darkMode]);

  const executeScan = useCallback(async (runner: () => Promise<ScanResult>) => {
    setErrorMessage(null);
    setSelectedFile(null);
    setIsScanning(true);
    setScanProgress({ phase: 'reading', processedFiles: 0, currentItem: 'Preparing local scan...' });
    try {
      const result = await runner();
      setScanResult(result);
      setActiveTab('overview');
      setExplorerFolder('');
      setExplorerCategory('all');
      setExplorerExtension('');
    } catch (err) {
      // Ignore user cancellation on native picker
      if (err instanceof DOMException && err.name === 'AbortError') {
        setIsScanning(false);
        setScanProgress(null);
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Unable to scan the selected files.');
    } finally {
      setIsScanning(false);
      setScanProgress(null);
    }
  }, []);

  const handlePickFolder = useCallback(async () => {
    const win = window as WindowWithPicker;
    // Try File System Access API when running top-level; gracefully fall back to webkitdirectory in iframes/Firefox/Safari
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const handle = await win.showDirectoryPicker({ mode: 'read' });
        await executeScan(() => scanDirectoryHandle(handle, options, setScanProgress));
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // SecurityError inside cross-origin iframes -> fall back to webkitdirectory input
      }
    }
    folderInputRef.current?.click();
  }, [executeScan, options]);

  const handlePickFiles = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleLoadDemo = useCallback(() => {
    executeScan(() => scanDemoWorkspace(options, setScanProgress));
  }, [executeScan, options]);

  const handleDropDataTransfer = useCallback(
    (dt: DataTransfer) => {
      executeScan(() => scanDroppedDataTransfer(dt, options, setScanProgress));
    },
    [executeScan, options]
  );

  const handleRunDuplicateScan = useCallback(async () => {
    if (!scanResult) return;
    setIsHashingDuplicates(true);
    try {
      const groups = await computeDuplicates(scanResult.files);
      setScanResult((prev) =>
        prev
          ? {
              ...prev,
              duplicates: groups,
              duplicatesComputed: true,
            }
          : prev
      );
    } finally {
      setIsHashingDuplicates(false);
    }
  }, [scanResult]);

  const handleFilterByCategory = useCallback((category: FileCategory) => {
    setExplorerCategory(category);
    setExplorerExtension('');
    setExplorerFolder('');
    setActiveTab('explorer');
  }, []);

  const handleFilterByExtension = useCallback((ext: string) => {
    setExplorerExtension(ext);
    setExplorerCategory('all');
    setExplorerFolder('');
    setActiveTab('explorer');
  }, []);

  const handleOpenFolderInExplorer = useCallback((folderPath: string) => {
    setExplorerFolder(folderPath);
    setExplorerCategory('all');
    setExplorerExtension('');
    setActiveTab('explorer');
  }, []);

  const handleResetScan = useCallback(() => {
    setScanResult(null);
    setSelectedFile(null);
    setErrorMessage(null);
    setExplorerFolder('');
    setExplorerCategory('all');
    setExplorerExtension('');
  }, []);

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: typeof LayoutGrid;
    count?: string;
  }> = scanResult
    ? [
        { id: 'overview', label: 'Overview', icon: LayoutGrid },
        {
          id: 'explorer',
          label: 'File Explorer',
          icon: FolderTree,
          count: scanResult.summary.totalFiles.toLocaleString(),
        },
        {
          id: 'duplicates',
          label: 'Duplicates',
          icon: Copy,
          count: scanResult.duplicatesComputed ? String(scanResult.duplicates.length) : undefined,
        },
        {
          id: 'audit',
          label: 'Security Audit',
          icon: ShieldAlert,
          count: String(scanResult.findings.length),
        },
      ]
    : [];

  return (
    <div
      className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
      onDragOver={(e) => {
        if (scanResult) {
          e.preventDefault();
          if (!globalDragOver) setGlobalDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (scanResult && e.currentTarget === e.target) {
          setGlobalDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (scanResult) {
          e.preventDefault();
          setGlobalDragOver(false);
          if (e.dataTransfer && (e.dataTransfer.items?.length || e.dataTransfer.files?.length)) {
            handleDropDataTransfer(e.dataTransfer);
          }
        }
      }}
    >
      {/* Hidden local file & directory pickers */}
      <input
        ref={folderInputRef}
        type="file"
        className="hidden"
        multiple
        webkitdirectory=""
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            executeScan(() => scanFileList(files, options, setScanProgress));
          }
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        multiple
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            executeScan(() => scanFileList(files, options, setScanProgress));
          }
          e.target.value = '';
        }}
      />

      {/* Global Top Bar — Clean 3-zone contract */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-6">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleResetScan}
            className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ArcScanner
          </button>
          {scanResult && (
            <div className="hidden sm:flex items-center gap-2 min-w-0 text-sm text-slate-500 dark:text-slate-400">
              <span aria-hidden="true">/</span>
              <span className="font-mono text-xs text-slate-700 dark:text-slate-200 truncate max-w-[300px]" title={scanResult.summary.sourceLabel}>
                {scanResult.summary.sourceLabel}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setDarkMode((v) => !v)}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {scanResult ? (
            <button
              type="button"
              onClick={handleResetScan}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Scan
            </button>
          ) : (
            <button
              type="button"
              onClick={handlePickFolder}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Select Folder
            </button>
          )}
        </div>
      </header>

      {/* Main Content Shell */}
      {!scanResult ? (
        <main className="flex-1">
          <DropIntake
            options={options}
            onChangeOptions={setOptions}
            onPickFolder={handlePickFolder}
            onPickFiles={handlePickFiles}
            onLoadDemo={handleLoadDemo}
            onDropDataTransfer={handleDropDataTransfer}
            errorMessage={errorMessage}
          />
        </main>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Desktop Workspace Sidebar */}
          <aside className="lg:w-60 shrink-0 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <div className="p-3 lg:p-4">
              {/* Mobile & Desktop Nav */}
              <nav aria-label="Workspace views" className="flex lg:flex-col gap-1 overflow-x-auto">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-50'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Icon className={`w-4 h-4 ${active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                        <span>{item.label}</span>
                      </span>
                      {item.count !== undefined && (
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Export Actions */}
              <div className="hidden lg:block mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
                <div className="px-3 text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Export Report
                </div>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => exportReportJson(scanResult)}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                  >
                    <FileJson className="w-3.5 h-3.5 text-slate-400" />
                    <span>Download JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportInventoryCsv(scanResult)}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400" />
                    <span>Download CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportMarkdownTree(scanResult)}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    <span>Download Tree (.md)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Quiet Local Privacy Summary */}
            <div className="hidden lg:block p-4 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
              <div className="font-medium text-slate-700 dark:text-slate-300 truncate" title={scanResult.summary.sourceLabel}>
                {scanResult.summary.sourceLabel}
              </div>
              <div className="font-mono tabular-nums">
                {formatBytes(scanResult.summary.totalSize)} · {scanResult.summary.totalFiles.toLocaleString()} files
              </div>
              <div className="pt-1 text-slate-400 dark:text-slate-500">
                Processed locally in browser
              </div>
            </div>
          </aside>

          {/* Main Workspace Viewport */}
          <main className="flex-1 min-w-0 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
            {/* Compact Mobile Export Strip */}
            <div className="flex lg:hidden items-center justify-between gap-2 mb-4 text-xs">
              <span className="font-mono text-slate-600 dark:text-slate-400 truncate">
                {scanResult.summary.sourceLabel}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => exportReportJson(scanResult)}
                  className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300"
                >
                  <Download className="w-3 h-3" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => exportInventoryCsv(scanResult)}
                  className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300"
                >
                  <Download className="w-3 h-3" />
                  CSV
                </button>
              </div>
            </div>

            {activeTab === 'overview' && (
              <OverviewView
                result={scanResult}
                onSelectFile={setSelectedFile}
                onNavigateTab={setActiveTab}
                onFilterByCategory={handleFilterByCategory}
                onFilterByExtension={handleFilterByExtension}
                onOpenFolderInExplorer={handleOpenFolderInExplorer}
              />
            )}

            {activeTab === 'explorer' && (
              <ExplorerView
                result={scanResult}
                selectedFileId={selectedFile?.id || null}
                initialFolderPath={explorerFolder}
                initialCategory={explorerCategory}
                initialExtension={explorerExtension}
                onSelectFile={setSelectedFile}
                onClearExternalFilters={() => {
                  setExplorerFolder('');
                  setExplorerCategory('all');
                  setExplorerExtension('');
                }}
              />
            )}

            {activeTab === 'duplicates' && (
              <DuplicatesView
                result={scanResult}
                isHashing={isHashingDuplicates}
                onRunDuplicateScan={handleRunDuplicateScan}
                onSelectFile={setSelectedFile}
              />
            )}

            {activeTab === 'audit' && (
              <AuditView result={scanResult} onSelectFile={setSelectedFile} />
            )}
          </main>
        </div>
      )}

      {/* Local File Inspector Slide-over */}
      <FileInspectorDrawer
        file={selectedFile}
        findings={scanResult?.findings || []}
        onClose={() => setSelectedFile(null)}
      />

      {/* Active Scan Progress Modal */}
      {isScanning && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 dark:bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 w-full max-w-md shadow-xl">
            <div className="flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {scanProgress?.phase === 'extracting' && 'Extracting archive locally...'}
                  {scanProgress?.phase === 'auditing' && 'Running local security & hygiene checks...'}
                  {scanProgress?.phase === 'hashing' && 'Computing local SHA-256 digests...'}
                  {scanProgress?.phase === 'building' && 'Building directory tree...'}
                  {(!scanProgress || scanProgress.phase === 'reading') && 'Reading local files...'}
                </div>
                <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                  {scanProgress
                    ? `${scanProgress.processedFiles.toLocaleString()} items · ${scanProgress.currentItem}`
                    : 'Initializing...'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Global Drag-to-Rescan Overlay when a scan is already open */}
      {globalDragOver && scanResult && (
        <div className="fixed inset-0 z-50 bg-blue-950/35 backdrop-blur-[1px] flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white dark:bg-slate-900 border-2 border-dashed border-blue-600 rounded-lg px-10 py-8 text-center shadow-xl">
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Drop folder or archive to start a new local scan
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              All parsing remains 100% inside your browser
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
