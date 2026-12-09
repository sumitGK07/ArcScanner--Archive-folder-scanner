export type FileCategory =
  | 'code'
  | 'data'
  | 'document'
  | 'image'
  | 'media'
  | 'archive'
  | 'executable'
  | 'other';

export type AuditSeverity = 'high' | 'medium' | 'low';

export interface AuditFinding {
  id: string;
  fileId: string;
  filePath: string;
  severity: AuditSeverity;
  rule: string;
  title: string;
  detail: string;
  maskedSnippet?: string;
  rawSnippet?: string;
}

export interface ScannedFile {
  id: string;
  name: string;
  path: string;
  directory: string;
  extension: string;
  category: FileCategory;
  size: number;
  compressedSize?: number;
  lastModified: number;
  depth: number;
  sourceType: 'folder' | 'archive' | 'file' | 'nested-archive';
  archiveOrigin?: string;
  isHidden: boolean;
  isTraversalRisk: boolean;
  sha256?: string;
  getBytes: () => Promise<Uint8Array>;
}

export interface DirectoryNode {
  name: string;
  path: string;
  depth: number;
  totalSize: number;
  ownSize: number;
  fileCount: number;
  folderCount: number;
  children: DirectoryNode[];
  files: ScannedFile[];
}

export interface DuplicateGroup {
  hash: string;
  size: number;
  wastedBytes: number;
  files: ScannedFile[];
}

export interface CategoryStats {
  count: number;
  size: number;
}

export interface ExtensionStat {
  ext: string;
  count: number;
  size: number;
  category: FileCategory;
}

export interface ScanSummary {
  sourceLabel: string;
  sourceKind: 'folder' | 'archive' | 'mixed' | 'demo';
  scannedAt: number;
  durationMs: number;
  totalFiles: number;
  totalFolders: number;
  totalSize: number;
  totalCompressedSize?: number;
  maxDepth: number;
  largestFile: ScannedFile | null;
  warnings: string[];
  truncated: boolean;
  categoryBreakdown: Record<FileCategory, CategoryStats>;
  extensionBreakdown: ExtensionStat[];
}

export interface ScanResult {
  summary: ScanSummary;
  files: ScannedFile[];
  rootNode: DirectoryNode;
  findings: AuditFinding[];
  duplicates: DuplicateGroup[];
  duplicatesComputed: boolean;
}

export interface ScanOptions {
  inspectNestedArchives: boolean;
  runContentAudit: boolean;
  maxEntries: number;
  maxNestedDepth: number;
}

export interface ScanProgress {
  phase: 'reading' | 'extracting' | 'auditing' | 'hashing' | 'building';
  processedFiles: number;
  currentItem: string;
}

export type WorkspaceTab = 'overview' | 'explorer' | 'duplicates' | 'audit';
