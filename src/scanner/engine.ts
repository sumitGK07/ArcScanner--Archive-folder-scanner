import JSZip from 'jszip';
import { gunzipSync } from 'fflate';
import type {
  AuditFinding,
  CategoryStats,
  DirectoryNode,
  DuplicateGroup,
  FileCategory,
  ScanOptions,
  ScanProgress,
  ScanResult,
  ScannedFile,
} from '../types/scanner';
import {
  auditFileContents,
  auditFileMetadata,
  categorizeFile,
  extractExtension,
  hasTraversalPath,
  isSupportedArchiveName,
  normalizeArchivePath,
} from './classifiers';
import { parseTarArchive } from './tarParser';

export const DEFAULT_SCAN_OPTIONS: ScanOptions = {
  inspectNestedArchives: true,
  runContentAudit: true,
  maxEntries: 50000,
  maxNestedDepth: 2,
};

const MAX_NESTED_ARCHIVE_BYTES = 30 * 1024 * 1024; // 30 MB safety limit for auto-expanding nested archives

let fileIdCounter = 0;
function nextFileId(): string {
  fileIdCounter += 1;
  return `f_${fileIdCounter}_${Math.random().toString(36).slice(2, 7)}`;
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes SHA-256 hex digest 100% locally via Web Crypto API.
 */
export async function computeSha256Bytes(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return bufferToHex(digest);
  }
  // Lightweight FNV-1a 64-bit fallback only if crypto.subtle is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193);
    h2 = Math.imul(h2 ^ bytes[bytes.length - 1 - i], 0x01000193);
  }
  return `fnv_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function computeFileSha256(file: ScannedFile): Promise<string> {
  if (file.sha256) return file.sha256;
  const bytes = await file.getBytes();
  const hash = await computeSha256Bytes(bytes);
  file.sha256 = hash;
  return hash;
}

function makeScannedFile(params: {
  rawPath: string;
  size: number;
  compressedSize?: number;
  lastModified: number;
  sourceType: ScannedFile['sourceType'];
  archiveOrigin?: string;
  getBytes: () => Promise<Uint8Array>;
}): ScannedFile | null {
  const traversal = hasTraversalPath(params.rawPath);
  const normalized = normalizeArchivePath(params.rawPath);
  if (!normalized) return null;

  const segments = normalized.split('/');
  const name = segments[segments.length - 1];
  const directory = segments.slice(0, -1).join('/');
  const depth = segments.length - 1;
  const extension = extractExtension(name);
  const category = categorizeFile(name, extension);
  const isHidden = segments.some((seg) => seg.startsWith('.') && seg !== '.');

  return {
    id: nextFileId(),
    name,
    path: normalized,
    directory,
    extension,
    category,
    size: Math.max(0, params.size),
    compressedSize: params.compressedSize,
    lastModified: params.lastModified || 0,
    depth,
    sourceType: params.sourceType,
    archiveOrigin: params.archiveOrigin,
    isHidden,
    isTraversalRisk: traversal,
    getBytes: params.getBytes,
  };
}

interface ScanContext {
  files: ScannedFile[];
  warnings: string[];
  truncated: boolean;
  totalCompressedSize: number;
  hasCompressedStats: boolean;
  options: ScanOptions;
  onProgress?: (progress: ScanProgress) => void;
}

interface ZipInternalMeta {
  _data?: {
    uncompressedSize?: number;
    compressedSize?: number;
  };
}

async function parseArchiveBuffer(
  buffer: Uint8Array,
  archiveName: string,
  prefixPath: string,
  archiveType: 'zip' | 'tar' | 'targz' | 'gz',
  nestedDepth: number,
  ctx: ScanContext
): Promise<void> {
  const sourceType: ScannedFile['sourceType'] = nestedDepth > 0 ? 'nested-archive' : 'archive';

  ctx.onProgress?.({
    phase: 'extracting',
    processedFiles: ctx.files.length,
    currentItem: archiveName,
  });

  if (archiveType === 'zip') {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch (err) {
      ctx.warnings.push(`Could not parse ZIP archive "${archiveName}": ${err instanceof Error ? err.message : 'corrupt or encrypted archive'}`);
      return;
    }

    const entries = Object.values(zip.files);
    let processedSinceYield = 0;

    for (const entry of entries) {
      if (entry.dir) continue;
      if (ctx.files.length >= ctx.options.maxEntries) {
        ctx.truncated = true;
        ctx.warnings.push(`Stopped at ${ctx.options.maxEntries.toLocaleString()} entries to protect browser memory.`);
        break;
      }

      const internal = entry as unknown as ZipInternalMeta;
      const uncompressedSize = internal._data?.uncompressedSize ?? 0;
      const compressedSize = internal._data?.compressedSize;

      if (typeof compressedSize === 'number') {
        ctx.hasCompressedStats = true;
        ctx.totalCompressedSize += compressedSize;
      }

      // Guard against zip bombs (extreme compression ratio with large output)
      if (compressedSize && compressedSize > 0 && uncompressedSize > 100 * 1024 * 1024 && uncompressedSize / compressedSize > 100) {
        ctx.warnings.push(`High compression ratio detected on "${entry.name}" (${Math.round(uncompressedSize / compressedSize)}:1). Skipped auto-expansion.`);
      }

      const combinedPath = prefixPath ? `${prefixPath}/${entry.name}` : entry.name;
      const entryDate = entry.date ? entry.date.getTime() : 0;

      // Check if nested archive
      const nestedType = isSupportedArchiveName(entry.name);
      if (
        nestedType &&
        ctx.options.inspectNestedArchives &&
        nestedDepth < ctx.options.maxNestedDepth &&
        uncompressedSize > 0 &&
        uncompressedSize <= MAX_NESTED_ARCHIVE_BYTES
      ) {
        try {
          const nestedBytes = await entry.async('uint8array');
          const nestedPrefix = normalizeArchivePath(combinedPath);
          await parseArchiveBuffer(nestedBytes, entry.name, nestedPrefix, nestedType, nestedDepth + 1, ctx);
          continue;
        } catch {
          // Fall back to indexing as normal archive file
        }
      }

      const getBytes = () => entry.async('uint8array');
      const scanned = makeScannedFile({
        rawPath: combinedPath,
        size: uncompressedSize,
        compressedSize,
        lastModified: entryDate,
        sourceType,
        archiveOrigin: archiveName,
        getBytes,
      });

      if (scanned) {
        ctx.files.push(scanned);
      }

      processedSinceYield++;
      if (processedSinceYield >= 150) {
        processedSinceYield = 0;
        ctx.onProgress?.({
          phase: 'extracting',
          processedFiles: ctx.files.length,
          currentItem: entry.name,
        });
        await yieldFrame();
      }
    }
    return;
  }

  if (archiveType === 'targz' || archiveType === 'gz') {
    let inflated: Uint8Array;
    try {
      inflated = gunzipSync(buffer);
      ctx.hasCompressedStats = true;
      ctx.totalCompressedSize += buffer.byteLength;
    } catch (err) {
      ctx.warnings.push(`Failed to decompress GZIP "${archiveName}": ${err instanceof Error ? err.message : 'invalid stream'}`);
      return;
    }

    if (archiveType === 'gz') {
      const innerName = archiveName.replace(/\.gz$/i, '') || `${archiveName}.out`;
      const combinedPath = prefixPath ? `${prefixPath}/${innerName}` : innerName;
      const scanned = makeScannedFile({
        rawPath: combinedPath,
        size: inflated.byteLength,
        compressedSize: buffer.byteLength,
        lastModified: Date.now(),
        sourceType,
        archiveOrigin: archiveName,
        getBytes: async () => inflated,
      });
      if (scanned) ctx.files.push(scanned);
      return;
    }

    // Fall through into TAR parsing for .tar.gz / .tgz
    await parseArchiveBuffer(inflated, archiveName, prefixPath, 'tar', nestedDepth, ctx);
    return;
  }

  if (archiveType === 'tar') {
    const remaining = Math.max(0, ctx.options.maxEntries - ctx.files.length);
    const { entries, truncated } = parseTarArchive(buffer, remaining);
    if (truncated) {
      ctx.truncated = true;
      ctx.warnings.push(`TAR archive "${archiveName}" reached the ${ctx.options.maxEntries.toLocaleString()} entry safety limit.`);
    }

    let processedSinceYield = 0;
    for (const entry of entries) {
      if (entry.type !== 'file') continue;
      const combinedPath = prefixPath ? `${prefixPath}/${entry.name}` : entry.name;

      const nestedType = isSupportedArchiveName(entry.name);
      if (
        nestedType &&
        ctx.options.inspectNestedArchives &&
        nestedDepth < ctx.options.maxNestedDepth &&
        entry.size > 0 &&
        entry.size <= MAX_NESTED_ARCHIVE_BYTES
      ) {
        try {
          await parseArchiveBuffer(entry.data, entry.name, normalizeArchivePath(combinedPath), nestedType, nestedDepth + 1, ctx);
          continue;
        } catch {
          // Fall back to indexing file directly
        }
      }

      const dataRef = entry.data;
      const scanned = makeScannedFile({
        rawPath: combinedPath,
        size: entry.size,
        lastModified: entry.mtime,
        sourceType,
        archiveOrigin: archiveName,
        getBytes: async () => dataRef,
      });
      if (scanned) ctx.files.push(scanned);

      processedSinceYield++;
      if (processedSinceYield >= 200) {
        processedSinceYield = 0;
        ctx.onProgress?.({
          phase: 'extracting',
          processedFiles: ctx.files.length,
          currentItem: entry.name,
        });
        await yieldFrame();
      }
    }
  }
}

async function ingestBrowserFile(
  file: File,
  relativePath: string,
  treatSingleArchiveAsRoot: boolean,
  ctx: ScanContext
): Promise<void> {
  if (ctx.files.length >= ctx.options.maxEntries) {
    ctx.truncated = true;
    return;
  }

  const archiveType = isSupportedArchiveName(file.name);
  const shouldExpandArchive =
    archiveType !== null &&
    (treatSingleArchiveAsRoot || (ctx.options.inspectNestedArchives && file.size <= MAX_NESTED_ARCHIVE_BYTES));

  if (shouldExpandArchive && archiveType) {
    try {
      const arrayBuf = await file.arrayBuffer();
      const prefix = treatSingleArchiveAsRoot ? '' : normalizeArchivePath(relativePath);
      await parseArchiveBuffer(
        new Uint8Array(arrayBuf),
        file.name,
        prefix,
        archiveType,
        treatSingleArchiveAsRoot ? 0 : 1,
        ctx
      );
      return;
    } catch (err) {
      ctx.warnings.push(`Could not expand archive "${file.name}": ${err instanceof Error ? err.message : 'unknown error'}`);
    }
  }

  const scanned = makeScannedFile({
    rawPath: relativePath || file.name,
    size: file.size,
    lastModified: file.lastModified,
    sourceType: relativePath.includes('/') ? 'folder' : 'file',
    getBytes: async () => new Uint8Array(await file.arrayBuffer()),
  });
  if (scanned) {
    ctx.files.push(scanned);
  }
}

export function buildDirectoryTree(files: ScannedFile[], rootName: string): {
  rootNode: DirectoryNode;
  totalFolders: number;
  maxDepth: number;
} {
  const root: DirectoryNode = {
    name: rootName,
    path: '',
    depth: 0,
    totalSize: 0,
    ownSize: 0,
    fileCount: 0,
    folderCount: 0,
    children: [],
    files: [],
  };

  const dirMap = new Map<string, DirectoryNode>();
  dirMap.set('', root);

  let maxDepth = 0;

  for (const file of files) {
    if (file.depth > maxDepth) maxDepth = file.depth;

    let currentPath = '';
    let currentNode = root;

    if (file.directory) {
      const parts = file.directory.split('/');
      for (let i = 0; i < parts.length; i++) {
        const seg = parts[i];
        currentPath = currentPath ? `${currentPath}/${seg}` : seg;
        let nextNode = dirMap.get(currentPath);
        if (!nextNode) {
          nextNode = {
            name: seg,
            path: currentPath,
            depth: i + 1,
            totalSize: 0,
            ownSize: 0,
            fileCount: 0,
            folderCount: 0,
            children: [],
            files: [],
          };
          dirMap.set(currentPath, nextNode);
          currentNode.children.push(nextNode);
        }
        currentNode = nextNode;
      }
    }

    currentNode.files.push(file);
    currentNode.ownSize += file.size;
  }

  function rollup(node: DirectoryNode): { size: number; files: number; folders: number } {
    let totalSize = node.ownSize;
    let totalFiles = node.files.length;
    let totalFolders = node.children.length;

    for (const child of node.children) {
      const stats = rollup(child);
      totalSize += stats.size;
      totalFiles += stats.files;
      totalFolders += stats.folders;
    }

    node.totalSize = totalSize;
    node.fileCount = totalFiles;
    node.folderCount = totalFolders;

    // Sort children descending by totalSize, then alphabetically
    node.children.sort((a, b) => b.totalSize - a.totalSize || a.name.localeCompare(b.name));
    node.files.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));

    return { size: totalSize, files: totalFiles, folders: totalFolders };
  }

  rollup(root);

  return {
    rootNode: root,
    totalFolders: Math.max(0, dirMap.size - 1),
    maxDepth,
  };
}

export async function runAuditSuite(
  files: ScannedFile[],
  runContentAudit: boolean,
  onProgress?: (progress: ScanProgress) => void
): Promise<AuditFinding[]> {
  const findings: AuditFinding[] = [];
  let checked = 0;

  for (const file of files) {
    findings.push(...auditFileMetadata(file));
    if (runContentAudit) {
      const contentFindings = await auditFileContents(file);
      findings.push(...contentFindings);
    }

    checked++;
    if (checked % 120 === 0) {
      onProgress?.({
        phase: 'auditing',
        processedFiles: checked,
        currentItem: file.name,
      });
      await yieldFrame();
    }
  }

  const severityOrder = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || a.filePath.localeCompare(b.filePath));
  return findings;
}

/**
 * Two-pass local SHA-256 duplicate finder:
 * 1) Group non-empty files by exact byte size.
 * 2) Hash only size-collision candidates via Web Crypto API.
 */
export async function computeDuplicates(
  files: ScannedFile[],
  onProgress?: (progress: ScanProgress) => void
): Promise<DuplicateGroup[]> {
  const bySize = new Map<number, ScannedFile[]>();
  for (const f of files) {
    if (f.size === 0) continue;
    const list = bySize.get(f.size);
    if (list) list.push(f);
    else bySize.set(f.size, [f]);
  }

  const candidates: ScannedFile[] = [];
  for (const list of bySize.values()) {
    if (list.length > 1) {
      candidates.push(...list);
    }
  }

  const byHash = new Map<string, ScannedFile[]>();
  let hashed = 0;

  for (const file of candidates) {
    // Skip hashing huge single files > 120 MB to avoid browser OOM
    if (file.size > 120 * 1024 * 1024) continue;
    try {
      const hash = await computeFileSha256(file);
      const list = byHash.get(hash);
      if (list) list.push(file);
      else byHash.set(hash, [file]);
    } catch {
      // Skip unreadable entry
    }

    hashed++;
    if (hashed % 20 === 0 || hashed === candidates.length) {
      onProgress?.({
        phase: 'hashing',
        processedFiles: hashed,
        currentItem: file.name,
      });
      await yieldFrame();
    }
  }

  const groups: DuplicateGroup[] = [];
  for (const [hash, groupFiles] of byHash.entries()) {
    if (groupFiles.length > 1) {
      const size = groupFiles[0].size;
      groups.push({
        hash,
        size,
        wastedBytes: size * (groupFiles.length - 1),
        files: groupFiles.sort((a, b) => a.path.localeCompare(b.path)),
      });
    }
  }

  groups.sort((a, b) => b.wastedBytes - a.wastedBytes || b.files.length - a.files.length);
  return groups;
}

export async function finalizeScanResult(params: {
  sourceLabel: string;
  sourceKind: ScanResult['summary']['sourceKind'];
  files: ScannedFile[];
  warnings: string[];
  truncated: boolean;
  totalCompressedSize?: number;
  startedAt: number;
  options: ScanOptions;
  onProgress?: (progress: ScanProgress) => void;
}): Promise<ScanResult> {
  params.onProgress?.({
    phase: 'building',
    processedFiles: params.files.length,
    currentItem: 'Building directory tree',
  });

  const { rootNode, totalFolders, maxDepth } = buildDirectoryTree(params.files, params.sourceLabel);

  const categoryBreakdown: Record<FileCategory, CategoryStats> = {
    code: { count: 0, size: 0 },
    data: { count: 0, size: 0 },
    document: { count: 0, size: 0 },
    image: { count: 0, size: 0 },
    media: { count: 0, size: 0 },
    archive: { count: 0, size: 0 },
    executable: { count: 0, size: 0 },
    other: { count: 0, size: 0 },
  };

  const extMap = new Map<string, { count: number; size: number; category: FileCategory }>();
  let totalSize = 0;
  let largestFile: ScannedFile | null = null;

  for (const f of params.files) {
    totalSize += f.size;
    categoryBreakdown[f.category].count += 1;
    categoryBreakdown[f.category].size += f.size;

    if (!largestFile || f.size > largestFile.size) {
      largestFile = f;
    }

    const extKey = f.extension || '(none)';
    const existing = extMap.get(extKey);
    if (existing) {
      existing.count += 1;
      existing.size += f.size;
    } else {
      extMap.set(extKey, { count: 1, size: f.size, category: f.category });
    }
  }

  const extensionBreakdown = Array.from(extMap.entries())
    .map(([ext, stats]) => ({ ext, ...stats }))
    .sort((a, b) => b.size - a.size || b.count - a.count)
    .slice(0, 24);

  const findings = await runAuditSuite(params.files, params.options.runContentAudit, params.onProgress);

  // Automatically compute SHA-256 duplicates when workspace size is reasonable (<= 150 MB total)
  let duplicates: DuplicateGroup[] = [];
  let duplicatesComputed = false;
  if (totalSize <= 150 * 1024 * 1024 && params.files.length <= 8000) {
    duplicates = await computeDuplicates(params.files, params.onProgress);
    duplicatesComputed = true;
  }

  const durationMs = Math.max(1, Math.round(performance.now() - params.startedAt));

  return {
    summary: {
      sourceLabel: params.sourceLabel,
      sourceKind: params.sourceKind,
      scannedAt: Date.now(),
      durationMs,
      totalFiles: params.files.length,
      totalFolders,
      totalSize,
      totalCompressedSize: params.totalCompressedSize,
      maxDepth,
      largestFile,
      warnings: params.warnings,
      truncated: params.truncated,
      categoryBreakdown,
      extensionBreakdown,
    },
    files: params.files,
    rootNode,
    findings,
    duplicates,
    duplicatesComputed,
  };
}

// --- Recursive WebKit DataTransfer Entry Traversal ---

function readAllDirectoryEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    const readBatch = () => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(all);
          } else {
            all.push(...batch);
            readBatch();
          }
        },
        (err) => reject(err)
      );
    };
    readBatch();
  });
}

function getEntryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

async function walkFileSystemEntry(
  entry: FileSystemEntry,
  parentPath: string,
  treatSingleArchiveAsRoot: boolean,
  ctx: ScanContext
): Promise<void> {
  if (ctx.files.length >= ctx.options.maxEntries) {
    ctx.truncated = true;
    return;
  }

  if (entry.isFile) {
    try {
      const file = await getEntryFile(entry as FileSystemFileEntry);
      const relPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
      await ingestBrowserFile(file, relPath, treatSingleArchiveAsRoot, ctx);
      if (ctx.files.length % 100 === 0) {
        ctx.onProgress?.({
          phase: 'reading',
          processedFiles: ctx.files.length,
          currentItem: relPath,
        });
        await yieldFrame();
      }
    } catch {
      ctx.warnings.push(`Could not read dropped file "${entry.name}".`);
    }
  } else if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    try {
      const children = await readAllDirectoryEntries(reader);
      const nextParent = parentPath ? `${parentPath}/${entry.name}` : entry.name;
      for (const child of children) {
        await walkFileSystemEntry(child, nextParent, false, ctx);
      }
    } catch {
      ctx.warnings.push(`Permission denied or unreadable folder "${entry.name}".`);
    }
  }
}

export async function scanDroppedDataTransfer(
  dataTransfer: DataTransfer,
  options: ScanOptions = DEFAULT_SCAN_OPTIONS,
  onProgress?: (progress: ScanProgress) => void
): Promise<ScanResult> {
  const startedAt = performance.now();
  const ctx: ScanContext = {
    files: [],
    warnings: [],
    truncated: false,
    totalCompressedSize: 0,
    hasCompressedStats: false,
    options,
    onProgress,
  };

  const items = Array.from(dataTransfer.items || []);
  const entries: FileSystemEntry[] = [];

  for (const item of items) {
    if (item.kind === 'file') {
      const entry = item.webkitGetAsEntry?.();
      if (entry) entries.push(entry);
    }
  }

  let sourceLabel = 'Dropped Items';
  let sourceKind: ScanResult['summary']['sourceKind'] = 'mixed';

  if (entries.length > 0) {
    const isSingle = entries.length === 1;
    const first = entries[0];
    if (isSingle && first.isDirectory) {
      sourceLabel = first.name;
      sourceKind = 'folder';
      // Strip the top directory wrapper prefix so contents sit cleanly at root
      const reader = (first as FileSystemDirectoryEntry).createReader();
      const children = await readAllDirectoryEntries(reader);
      for (const child of children) {
        await walkFileSystemEntry(child, '', false, ctx);
      }
    } else if (isSingle && first.isFile && isSupportedArchiveName(first.name)) {
      sourceLabel = first.name;
      sourceKind = 'archive';
      await walkFileSystemEntry(first, '', true, ctx);
    } else {
      sourceLabel = isSingle ? first.name : `${entries.length} Dropped Items`;
      sourceKind = entries.every((e) => e.isDirectory) ? 'folder' : 'mixed';
      for (const entry of entries) {
        await walkFileSystemEntry(entry, '', false, ctx);
      }
    }
  } else {
    const rawFiles = Array.from(dataTransfer.files || []);
    return scanFileList(rawFiles, options, onProgress);
  }

  return finalizeScanResult({
    sourceLabel,
    sourceKind,
    files: ctx.files,
    warnings: ctx.warnings,
    truncated: ctx.truncated,
    totalCompressedSize: ctx.hasCompressedStats ? ctx.totalCompressedSize : undefined,
    startedAt,
    options,
    onProgress,
  });
}

export async function scanFileList(
  fileList: FileList | File[],
  options: ScanOptions = DEFAULT_SCAN_OPTIONS,
  onProgress?: (progress: ScanProgress) => void
): Promise<ScanResult> {
  const startedAt = performance.now();
  const filesArr = Array.from(fileList);
  const ctx: ScanContext = {
    files: [],
    warnings: [],
    truncated: false,
    totalCompressedSize: 0,
    hasCompressedStats: false,
    options,
    onProgress,
  };

  if (filesArr.length === 0) {
    throw new Error('No files were selected.');
  }

  const singleFile = filesArr.length === 1 ? filesArr[0] : null;
  const singleArchive = singleFile && isSupportedArchiveName(singleFile.name);
  const hasWebkitRelativePaths = filesArr.some((f) => Boolean(f.webkitRelativePath));

  let sourceLabel = 'Selected Files';
  let sourceKind: ScanResult['summary']['sourceKind'] = 'mixed';
  let commonRootPrefix = '';

  if (singleArchive && singleFile) {
    sourceLabel = singleFile.name;
    sourceKind = 'archive';
  } else if (hasWebkitRelativePaths) {
    const firstRel = filesArr[0].webkitRelativePath || '';
    const rootSegment = firstRel.split('/')[0];
    if (rootSegment && filesArr.every((f) => f.webkitRelativePath?.startsWith(`${rootSegment}/`))) {
      sourceLabel = rootSegment;
      commonRootPrefix = `${rootSegment}/`;
      sourceKind = 'folder';
    } else {
      sourceLabel = 'Local Folder';
      sourceKind = 'folder';
    }
  } else if (singleFile) {
    sourceLabel = singleFile.name;
    sourceKind = 'mixed';
  } else {
    sourceLabel = `${filesArr.length} Selected Files`;
    sourceKind = 'mixed';
  }

  for (let i = 0; i < filesArr.length; i++) {
    const file = filesArr[i];
    if (ctx.files.length >= ctx.options.maxEntries) {
      ctx.truncated = true;
      break;
    }

    let relPath = file.webkitRelativePath || file.name;
    if (commonRootPrefix && relPath.startsWith(commonRootPrefix)) {
      relPath = relPath.slice(commonRootPrefix.length);
    }

    await ingestBrowserFile(file, relPath, Boolean(singleArchive), ctx);

    if (i % 100 === 0) {
      onProgress?.({
        phase: 'reading',
        processedFiles: ctx.files.length,
        currentItem: relPath,
      });
      await yieldFrame();
    }
  }

  return finalizeScanResult({
    sourceLabel,
    sourceKind,
    files: ctx.files,
    warnings: ctx.warnings,
    truncated: ctx.truncated,
    totalCompressedSize: ctx.hasCompressedStats ? ctx.totalCompressedSize : undefined,
    startedAt,
    options,
    onProgress,
  });
}

// --- Modern File System Access API Directory Handle Scanner ---

interface ModernDirectoryHandle {
  name: string;
  kind: 'directory';
  values: () => AsyncIterable<ModernDirectoryHandle | ModernFileHandle>;
}

interface ModernFileHandle {
  name: string;
  kind: 'file';
  getFile: () => Promise<File>;
}

async function walkDirectoryHandle(
  dirHandle: ModernDirectoryHandle,
  parentPath: string,
  ctx: ScanContext
): Promise<void> {
  for await (const entry of dirHandle.values()) {
    if (ctx.files.length >= ctx.options.maxEntries) {
      ctx.truncated = true;
      return;
    }
    const relPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
    if (entry.kind === 'file') {
      try {
        const file = await entry.getFile();
        await ingestBrowserFile(file, relPath, false, ctx);
        if (ctx.files.length % 100 === 0) {
          ctx.onProgress?.({
            phase: 'reading',
            processedFiles: ctx.files.length,
            currentItem: relPath,
          });
          await yieldFrame();
        }
      } catch {
        ctx.warnings.push(`Could not read "${relPath}".`);
      }
    } else {
      try {
        await walkDirectoryHandle(entry, relPath, ctx);
      } catch {
        ctx.warnings.push(`Could not enter folder "${relPath}".`);
      }
    }
  }
}

export async function scanDirectoryHandle(
  handle: unknown,
  options: ScanOptions = DEFAULT_SCAN_OPTIONS,
  onProgress?: (progress: ScanProgress) => void
): Promise<ScanResult> {
  const dirHandle = handle as ModernDirectoryHandle;
  const startedAt = performance.now();
  const ctx: ScanContext = {
    files: [],
    warnings: [],
    truncated: false,
    totalCompressedSize: 0,
    hasCompressedStats: false,
    options,
    onProgress,
  };

  await walkDirectoryHandle(dirHandle, '', ctx);

  return finalizeScanResult({
    sourceLabel: dirHandle.name || 'Local Directory',
    sourceKind: 'folder',
    files: ctx.files,
    warnings: ctx.warnings,
    truncated: ctx.truncated,
    totalCompressedSize: ctx.hasCompressedStats ? ctx.totalCompressedSize : undefined,
    startedAt,
    options,
    onProgress,
  });
}
