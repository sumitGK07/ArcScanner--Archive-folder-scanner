import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Search,
  ArrowUpDown,
  X,
  File as FileIcon,
  AlertCircle,
} from 'lucide-react';
import type { DirectoryNode, FileCategory, ScanResult, ScannedFile } from '../types/scanner';
import { CATEGORY_META, formatBytes, formatDate } from '../scanner/classifiers';

type SortKey = 'name' | 'size' | 'category' | 'modified';
type SortDir = 'asc' | 'desc';
type SizeFilter = 'all' | 'empty' | '100kb' | '1mb' | '10mb';

const PAGE_SIZE = 150;

interface ExplorerViewProps {
  result: ScanResult;
  selectedFileId: string | null;
  initialFolderPath: string;
  initialCategory: FileCategory | 'all';
  initialExtension: string;
  onSelectFile: (file: ScannedFile) => void;
  onClearExternalFilters: () => void;
}

interface TreeRowProps {
  node: DirectoryNode;
  rootTotalSize: number;
  selectedPath: string;
  expandedPaths: Set<string>;
  onToggleExpand: (path: string) => void;
  onSelectFolder: (path: string) => void;
}

function FolderTreeBranch({
  node,
  rootTotalSize,
  selectedPath,
  expandedPaths,
  onToggleExpand,
  onSelectFolder,
}: TreeRowProps) {
  const isSelected = selectedPath === node.path;
  const isExpanded = expandedPaths.has(node.path);
  const hasChildren = node.children.length > 0;
  const sharePct = rootTotalSize > 0 ? Math.min(100, (node.totalSize / rootTotalSize) * 100) : 0;

  return (
    <div>
      <div
        className={`group flex items-center gap-1.5 py-1.5 pr-2.5 rounded text-xs transition-colors cursor-pointer ${
          isSelected
            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-medium'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
        }`}
        style={{ paddingLeft: `${Math.min(node.depth * 14 + 8, 96)}px` }}
        onClick={() => onSelectFolder(node.path)}
      >
        <button
          type="button"
          aria-label={isExpanded ? 'Collapse folder' : 'Expand folder'}
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) onToggleExpand(node.path);
          }}
          className={`w-4 h-4 flex items-center justify-center shrink-0 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 ${
            hasChildren ? 'visible' : 'invisible'
          }`}
        >
          {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>

        {isExpanded && hasChildren ? (
          <FolderOpen className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
        ) : (
          <Folder className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
        )}

        <span className="truncate flex-1" title={node.path || node.name}>
          {node.name}
        </span>

        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          {formatBytes(node.totalSize)}
        </span>
      </div>

      {/* Subtle proportion hairline under selected or top-level folders */}
      {node.depth <= 1 && sharePct > 1 && (
        <div
          className="h-[2px] bg-slate-100 dark:bg-slate-800/70 mr-2.5 mb-0.5 rounded-full overflow-hidden"
          style={{ marginLeft: `${Math.min(node.depth * 14 + 28, 112)}px` }}
        >
          <div
            className="h-full bg-blue-500/40 dark:bg-blue-400/40"
            style={{ width: `${sharePct}%` }}
          />
        </div>
      )}

      {isExpanded && hasChildren && (
        <div>
          {node.children.map((child) => (
            <FolderTreeBranch
              key={child.path}
              node={child}
              rootTotalSize={rootTotalSize}
              selectedPath={selectedPath}
              expandedPaths={expandedPaths}
              onToggleExpand={onToggleExpand}
              onSelectFolder={onSelectFolder}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ExplorerView({
  result,
  selectedFileId,
  initialFolderPath,
  initialCategory,
  initialExtension,
  onSelectFile,
  onClearExternalFilters,
}: ExplorerViewProps) {
  const [selectedFolder, setSelectedFolder] = useState<string>(initialFolderPath);
  const [includeSubfolders, setIncludeSubfolders] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [useRegex, setUseRegex] = useState<boolean>(false);
  const [categoryFilter, setCategoryFilter] = useState<FileCategory | 'all'>(initialCategory);
  const [extensionFilter, setExtensionFilter] = useState<string>(initialExtension);
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>('all');
  const [showHidden, setShowHidden] = useState<boolean>(true);
  const [sortKey, setSortKey] = useState<SortKey>('size');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [page, setPage] = useState<number>(1);

  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => {
    const initial = new Set<string>(['']);
    for (const child of result.rootNode.children.slice(0, 6)) {
      initial.add(child.path);
    }
    return initial;
  });

  // Sync external drill-down props when user clicks from Overview
  useEffect(() => {
    setSelectedFolder(initialFolderPath);
    if (initialFolderPath) {
      const next = new Set(expandedPaths);
      next.add('');
      const parts = initialFolderPath.split('/');
      let cur = '';
      for (const p of parts) {
        cur = cur ? `${cur}/${p}` : p;
        next.add(cur);
      }
      setExpandedPaths(next);
    }
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFolderPath]);

  useEffect(() => {
    setCategoryFilter(initialCategory);
    setPage(1);
  }, [initialCategory]);

  useEffect(() => {
    setExtensionFilter(initialExtension);
    setPage(1);
  }, [initialExtension]);

  const findingsByFile = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of result.findings) {
      map.set(f.fileId, (map.get(f.fileId) || 0) + 1);
    }
    return map;
  }, [result.findings]);

  const { regexObj, regexError } = useMemo(() => {
    if (!useRegex || !searchQuery.trim()) return { regexObj: null, regexError: null };
    try {
      return { regexObj: new RegExp(searchQuery, 'i'), regexError: null };
    } catch (e) {
      return { regexObj: null, regexError: e instanceof Error ? e.message : 'Invalid regex' };
    }
  }, [useRegex, searchQuery]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = result.files.filter((file) => {
      if (!showHidden && file.isHidden) return false;

      if (selectedFolder) {
        if (includeSubfolders) {
          if (file.directory !== selectedFolder && !file.directory.startsWith(`${selectedFolder}/`)) {
            return false;
          }
        } else if (file.directory !== selectedFolder) {
          return false;
        }
      } else if (!includeSubfolders && file.directory !== '') {
        return false;
      }

      if (categoryFilter !== 'all' && file.category !== categoryFilter) return false;
      if (extensionFilter && file.extension !== extensionFilter) return false;

      if (sizeFilter === 'empty' && file.size !== 0) return false;
      if (sizeFilter === '100kb' && file.size < 100 * 1024) return false;
      if (sizeFilter === '1mb' && file.size < 1024 * 1024) return false;
      if (sizeFilter === '10mb' && file.size < 10 * 1024 * 1024) return false;

      if (q) {
        if (useRegex) {
          if (regexObj && !regexObj.test(file.path)) return false;
        } else {
          if (!file.path.toLowerCase().includes(q)) return false;
        }
      }

      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'size') cmp = a.size - b.size;
      else if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortKey === 'category') cmp = a.category.localeCompare(b.category);
      else if (sortKey === 'modified') cmp = a.lastModified - b.lastModified;
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return list;
  }, [
    result.files,
    showHidden,
    selectedFolder,
    includeSubfolders,
    categoryFilter,
    extensionFilter,
    sizeFilter,
    searchQuery,
    useRegex,
    regexObj,
    sortKey,
    sortDir,
  ]);

  const filteredTotalBytes = useMemo(
    () => filteredFiles.reduce((sum, f) => sum + f.size, 0),
    [filteredFiles]
  );

  const totalPages = Math.max(1, Math.ceil(filteredFiles.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageFiles = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredFiles.slice(start, start + PAGE_SIZE);
  }, [filteredFiles, safePage]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' || key === 'category' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const toggleExpand = (path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const expandAll = () => {
    const all = new Set<string>(['']);
    const walk = (node: DirectoryNode) => {
      all.add(node.path);
      for (const c of node.children) walk(c);
    };
    walk(result.rootNode);
    setExpandedPaths(all);
  };

  const collapseAll = () => {
    setExpandedPaths(new Set(['']));
  };

  const hasActiveFilters =
    Boolean(searchQuery) ||
    categoryFilter !== 'all' ||
    Boolean(extensionFilter) ||
    sizeFilter !== 'all' ||
    !showHidden ||
    Boolean(selectedFolder);

  const resetAllFilters = () => {
    setSelectedFolder('');
    setSearchQuery('');
    setUseRegex(false);
    setCategoryFilter('all');
    setExtensionFilter('');
    setSizeFilter('all');
    setShowHidden(true);
    setPage(1);
    onClearExternalFilters();
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col lg:flex-row min-h-[620px]">
      {/* Left Pane: Hierarchical Folder Tree */}
      <aside className="lg:w-72 xl:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col max-h-[300px] lg:max-h-[760px]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Directory Tree
          </span>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={expandAll}
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            >
              Expand
            </button>
            <span aria-hidden="true">/</span>
            <button
              type="button"
              onClick={collapseAll}
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            >
              Collapse
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          <FolderTreeBranch
            node={result.rootNode}
            rootTotalSize={result.summary.totalSize}
            selectedPath={selectedFolder}
            expandedPaths={expandedPaths}
            onToggleExpand={toggleExpand}
            onSelectFolder={(path) => {
              setSelectedFolder(path);
              setPage(1);
            }}
          />
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeSubfolders}
              onChange={(e) => {
                setIncludeSubfolders(e.target.checked);
                setPage(1);
              }}
              className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
            />
            <span>Include files in subfolders</span>
          </label>
        </div>
      </aside>

      {/* Right Pane: Filter Toolbar & High-Density File Table */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Search & Filter Toolbar */}
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search Box */}
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={useRegex ? 'Filter paths with regex (e.g. \\.tsx$)' : 'Filter by filename or path...'}
                className="w-full pl-8 pr-16 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => {
                  setUseRegex((v) => !v);
                  setPage(1);
                }}
                title="Toggle regular expression matching"
                className={`absolute right-1.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                  useRegex
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                .*
              </button>
            </div>

            {/* Category Select */}
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as FileCategory | 'all');
                setPage(1);
              }}
              className="py-1.5 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="all">All categories</option>
              {(Object.keys(CATEGORY_META) as FileCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_META[cat].label}
                </option>
              ))}
            </select>

            {/* Size Select */}
            <select
              aria-label="Filter by file size"
              value={sizeFilter}
              onChange={(e) => {
                setSizeFilter(e.target.value as SizeFilter);
                setPage(1);
              }}
              className="py-1.5 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="all">Any size</option>
              <option value="empty">Empty (0 B)</option>
              <option value="100kb">Over 100 KB</option>
              <option value="1mb">Over 1 MB</option>
              <option value="10mb">Over 10 MB</option>
            </select>

            {/* Hidden files checkbox */}
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={showHidden}
                onChange={(e) => {
                  setShowHidden(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
              />
              <span>Dotfiles</span>
            </label>
          </div>

          {regexError && (
            <div className="text-xs text-red-600 dark:text-red-400 font-mono">
              Regex error: {regexError}
            </div>
          )}

          {/* Active scope & counts line (zero pills!) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 font-medium">
                {filteredFiles.length.toLocaleString()} {filteredFiles.length === 1 ? 'file' : 'files'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatBytes(filteredTotalBytes)}</span>
              {selectedFolder && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono truncate max-w-[260px]" title={selectedFolder}>
                    in /{selectedFolder}
                  </span>
                </>
              )}
              {extensionFilter && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">extension .{extensionFilter}</span>
                </>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                Reset filters
              </button>
            )}
          </div>
        </div>

        {/* High-Density Sortable File Table */}
        <div className="flex-1 overflow-auto max-h-[600px]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 pl-4 pr-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>File</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('category')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>Category</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('size')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap ml-auto"
                  >
                    <span>Size</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap hidden sm:table-cell">
                  Share
                </th>
                <th className="py-2.5 pl-3 pr-4 font-medium text-right whitespace-nowrap hidden md:table-cell">
                  <button
                    type="button"
                    onClick={() => toggleSort('modified')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap ml-auto"
                  >
                    <span>Modified</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {pageFiles.map((file) => {
                const isSelected = selectedFileId === file.id;
                const share =
                  result.summary.totalSize > 0 ? (file.size / result.summary.totalSize) * 100 : 0;
                const findingCount = findingsByFile.get(file.id) || 0;

                return (
                  <tr
                    key={file.id}
                    onClick={() => onSelectFile(file)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 pl-4 pr-3 max-w-[340px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {file.name}
                            </span>
                            {findingCount > 0 && (
                              <span
                                title={`${findingCount} audit finding${findingCount > 1 ? 's' : ''}`}
                                className="inline-flex items-center gap-0.5 text-[11px] text-amber-700 dark:text-amber-400 shrink-0"
                              >
                                <AlertCircle className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                          {file.directory && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {file.directory}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {CATEGORY_META[file.category].label}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatBytes(file.size)}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap hidden sm:table-cell">
                      {share >= 0.1 ? `${share.toFixed(1)}%` : '<0.1%'}
                    </td>

                    <td className="py-2.5 pl-3 pr-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap hidden md:table-cell">
                      {formatDate(file.lastModified)}
                    </td>
                  </tr>
                );
              })}

              {pageFiles.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    No files match the current filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              Showing {((safePage - 1) * PAGE_SIZE + 1).toLocaleString()}–
              {Math.min(safePage * PAGE_SIZE, filteredFiles.length).toLocaleString()} of{' '}
              {filteredFiles.length.toLocaleString()}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-default"
              >
                Previous
              </button>
              <span className="font-mono tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-default"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
