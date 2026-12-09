import { useMemo, useState } from 'react';
import { ChevronRight, Folder, File as FileIcon, ArrowUpLeft } from 'lucide-react';
import type { DirectoryNode, ScannedFile } from '../types/scanner';
import { CATEGORY_META, formatBytes } from '../scanner/classifiers';

interface TreemapItem {
  id: string;
  name: string;
  size: number;
  kind: 'folder' | 'file';
  fileCount?: number;
  folderNode?: DirectoryNode;
  file?: ScannedFile;
  color: string;
}

interface LaidOutRect {
  item: TreemapItem;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Simple squarified treemap layout in normalized 0..100 coordinates.
 */
function layoutSquarified(items: TreemapItem[], x = 0, y = 0, w = 100, h = 100): LaidOutRect[] {
  const valid = items.filter((it) => it.size > 0).sort((a, b) => b.size - a.size);
  if (valid.length === 0 || w <= 0 || h <= 0) return [];

  const total = valid.reduce((sum, it) => sum + it.size, 0);
  if (total <= 0) return [];

  const rects: LaidOutRect[] = [];

  function recurse(list: TreemapItem[], rx: number, ry: number, rw: number, rh: number, listTotal: number) {
    if (list.length === 0 || rw <= 0.01 || rh <= 0.01) return;
    if (list.length === 1) {
      rects.push({ item: list[0], x: rx, y: ry, w: rw, h: rh });
      return;
    }

    // Split into two balanced partitions along the longer axis
    const horizontalSplit = rw >= rh;
    let accum = 0;
    let splitIndex = 0;
    const half = listTotal / 2;

    for (let i = 0; i < list.length - 1; i++) {
      accum += list[i].size;
      splitIndex = i + 1;
      if (accum >= half) break;
    }

    const firstGroup = list.slice(0, splitIndex);
    const secondGroup = list.slice(splitIndex);
    const firstTotal = firstGroup.reduce((s, i) => s + i.size, 0);
    const secondTotal = listTotal - firstTotal;
    const ratio = firstTotal / listTotal;

    if (horizontalSplit) {
      const firstW = rw * ratio;
      recurse(firstGroup, rx, ry, firstW, rh, firstTotal);
      recurse(secondGroup, rx + firstW, ry, rw - firstW, rh, secondTotal);
    } else {
      const firstH = rh * ratio;
      recurse(firstGroup, rx, ry, rw, firstH, firstTotal);
      recurse(secondGroup, rx, ry + firstH, rw, rh - firstH, secondTotal);
    }
  }

  recurse(valid, x, y, w, h, total);
  return rects;
}

const FOLDER_PALETTE = [
  '#1E40AF',
  '#0F766E',
  '#334155',
  '#4338CA',
  '#0369A1',
  '#3F6212',
  '#6D28D9',
  '#9A3412',
];

interface StorageTreemapProps {
  rootNode: DirectoryNode;
  onSelectFile: (file: ScannedFile) => void;
  onOpenFolderInExplorer?: (folderPath: string) => void;
}

export function StorageTreemap({ rootNode, onSelectFile, onOpenFolderInExplorer }: StorageTreemapProps) {
  const [currentPath, setCurrentPath] = useState<string>('');
  const [hoveredItem, setHoveredItem] = useState<TreemapItem | null>(null);

  const { activeNode, breadcrumbs } = useMemo(() => {
    const trail: DirectoryNode[] = [rootNode];
    if (!currentPath) return { activeNode: rootNode, breadcrumbs: trail };

    const segments = currentPath.split('/');
    let node = rootNode;
    for (const seg of segments) {
      const next = node.children.find((c) => c.name === seg);
      if (!next) break;
      node = next;
      trail.push(node);
    }
    return { activeNode: node, breadcrumbs: trail };
  }, [rootNode, currentPath]);

  const laidOut = useMemo(() => {
    const rawItems: TreemapItem[] = [];

    activeNode.children.forEach((child, idx) => {
      if (child.totalSize > 0) {
        rawItems.push({
          id: `dir:${child.path}`,
          name: child.name,
          size: child.totalSize,
          kind: 'folder',
          fileCount: child.fileCount,
          folderNode: child,
          color: FOLDER_PALETTE[idx % FOLDER_PALETTE.length],
        });
      }
    });

    activeNode.files.forEach((file) => {
      if (file.size > 0) {
        rawItems.push({
          id: `file:${file.id}`,
          name: file.name,
          size: file.size,
          kind: 'file',
          file,
          color: CATEGORY_META[file.category].color,
        });
      }
    });

    // Cap visible distinct tiles at 32; group tiny tail into an "Other small items" tile
    rawItems.sort((a, b) => b.size - a.size);
    const topItems = rawItems.slice(0, 32);
    if (rawItems.length > 32) {
      const tail = rawItems.slice(32);
      const tailSize = tail.reduce((sum, it) => sum + it.size, 0);
      topItems.push({
        id: 'other-tail',
        name: `${tail.length} smaller items`,
        size: tailSize,
        kind: 'folder',
        fileCount: tail.length,
        color: '#64748B',
      });
    }

    return layoutSquarified(topItems);
  }, [activeNode]);

  const parentPath = useMemo(() => {
    if (!activeNode.path) return null;
    const idx = activeNode.path.lastIndexOf('/');
    return idx === -1 ? '' : activeNode.path.slice(0, idx);
  }, [activeNode]);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col">
      {/* Header & drill-down breadcrumbs */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0 text-sm">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 mr-2">
            Storage Map
          </h2>
          <nav aria-label="Treemap path" className="flex items-center gap-1 overflow-x-auto text-xs text-slate-500 dark:text-slate-400">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <div key={crumb.path || '__root__'} className="flex items-center gap-1 shrink-0">
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                  <button
                    type="button"
                    onClick={() => setCurrentPath(crumb.path)}
                    disabled={isLast}
                    className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap ${
                      isLast
                        ? 'font-medium text-slate-900 dark:text-slate-100 cursor-default'
                        : 'hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </div>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {parentPath !== null && (
            <button
              type="button"
              onClick={() => setCurrentPath(parentPath)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowUpLeft className="w-3.5 h-3.5" />
              Up one level
            </button>
          )}
          {onOpenFolderInExplorer && (
            <button
              type="button"
              onClick={() => onOpenFolderInExplorer(activeNode.path)}
              className="px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Open in Explorer
            </button>
          )}
        </div>
      </div>

      {/* Treemap canvas */}
      <div className="p-4">
        {laidOut.length === 0 ? (
          <div className="h-[300px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded">
            No non-empty files in this directory.
          </div>
        ) : (
          <div
            className="relative w-full h-[320px] bg-slate-100 dark:bg-slate-950 rounded overflow-hidden select-none"
            onMouseLeave={() => setHoveredItem(null)}
          >
            {laidOut.map(({ item, x, y, w, h }) => {
              const pct = activeNode.totalSize > 0 ? (item.size / activeNode.totalSize) * 100 : 0;
              const isInteractive = Boolean(item.folderNode || item.file);
              const showTitle = w > 9 && h > 11;
              const showMeta = w > 14 && h > 20;

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!isInteractive}
                  onMouseEnter={() => setHoveredItem(item)}
                  onFocus={() => setHoveredItem(item)}
                  onClick={() => {
                    if (item.folderNode) {
                      setCurrentPath(item.folderNode.path);
                      setHoveredItem(null);
                    } else if (item.file) {
                      onSelectFile(item.file);
                    }
                  }}
                  style={{
                    left: `${x}%`,
                    top: `${y}%`,
                    width: `${w}%`,
                    height: `${h}%`,
                  }}
                  className="absolute p-[1.5px] text-left group focus:outline-none focus-visible:z-20"
                  title={`${item.name} — ${formatBytes(item.size)} (${pct.toFixed(1)}%)`}
                >
                  <div
                    style={{ backgroundColor: item.color }}
                    className={`w-full h-full rounded-[3px] p-2 flex flex-col justify-between overflow-hidden transition-opacity duration-150 ${
                      isInteractive
                        ? 'opacity-90 group-hover:opacity-100 group-focus-visible:ring-2 group-focus-visible:ring-white cursor-pointer'
                        : 'opacity-75 cursor-default'
                    }`}
                  >
                    {showTitle && (
                      <div className="flex items-center gap-1.5 min-w-0 text-white">
                        {item.kind === 'folder' ? (
                          <Folder className="w-3.5 h-3.5 shrink-0 opacity-90" />
                        ) : (
                          <FileIcon className="w-3.5 h-3.5 shrink-0 opacity-85" />
                        )}
                        <span className="text-xs font-medium truncate leading-tight">
                          {item.name}
                        </span>
                      </div>
                    )}
                    {showMeta && (
                      <div className="text-[11px] font-mono tabular-nums text-white/85 truncate">
                        {formatBytes(item.size)} · {pct.toFixed(1)}%
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Clean inline inspection status footer */}
      <div className="px-5 py-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
        {hoveredItem ? (
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
              {hoveredItem.name}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              {formatBytes(hoveredItem.size)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              {activeNode.totalSize > 0
                ? `${((hoveredItem.size / activeNode.totalSize) * 100).toFixed(1)}%`
                : '0%'}
            </span>
            {hoveredItem.kind === 'folder' && typeof hoveredItem.fileCount === 'number' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">
                  {hoveredItem.fileCount.toLocaleString()} files (click to drill down)
                </span>
              </>
            )}
            {hoveredItem.kind === 'file' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">Click to inspect</span>
              </>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate">
              Showing {activeNode.name} ({formatBytes(activeNode.totalSize)})
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              Click a folder block to drill down or a file to inspect
            </span>
          </div>
        )}
        <span className="font-mono tabular-nums whitespace-nowrap shrink-0 text-slate-500">
          {activeNode.fileCount.toLocaleString()} files
        </span>
      </div>
    </div>
  );
}
