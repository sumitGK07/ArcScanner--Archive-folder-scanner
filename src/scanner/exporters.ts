import type { DirectoryNode, ScanResult, ScannedFile } from '../types/scanner';
import { formatBytes, guessMimeType } from './classifiers';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function sanitizeBaseName(label: string): string {
  return label.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_').slice(0, 60) || 'scan';
}

export function exportReportJson(result: ScanResult): void {
  const payload = {
    generatedAt: new Date().toISOString(),
    scanner: 'ArcScanner (100% Local)',
    summary: {
      sourceLabel: result.summary.sourceLabel,
      sourceKind: result.summary.sourceKind,
      totalFiles: result.summary.totalFiles,
      totalFolders: result.summary.totalFolders,
      totalSize: result.summary.totalSize,
      totalCompressedSize: result.summary.totalCompressedSize,
      maxDepth: result.summary.maxDepth,
      durationMs: result.summary.durationMs,
      categoryBreakdown: result.summary.categoryBreakdown,
      extensionBreakdown: result.summary.extensionBreakdown,
    },
    findings: result.findings.map(({ rawSnippet: _omit, ...safe }) => safe),
    duplicates: result.duplicates.map((g) => ({
      sha256: g.hash,
      size: g.size,
      wastedBytes: g.wastedBytes,
      paths: g.files.map((f) => f.path),
    })),
    files: result.files.map((f) => ({
      path: f.path,
      name: f.name,
      category: f.category,
      extension: f.extension,
      size: f.size,
      compressedSize: f.compressedSize,
      lastModified: f.lastModified ? new Date(f.lastModified).toISOString() : null,
      sourceType: f.sourceType,
      sha256: f.sha256 || null,
    })),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `${sanitizeBaseName(result.summary.sourceLabel)}-report.json`);
}

function csvEscape(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '';
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportInventoryCsv(result: ScanResult): void {
  const headers = ['Path', 'Name', 'Extension', 'Category', 'Size (Bytes)', 'Compressed (Bytes)', 'Modified', 'Source', 'SHA-256'];
  const rows = result.files.map((f) =>
    [
      f.path,
      f.name,
      f.extension,
      f.category,
      f.size,
      f.compressedSize ?? '',
      f.lastModified ? new Date(f.lastModified).toISOString() : '',
      f.sourceType,
      f.sha256 ?? '',
    ]
      .map(csvEscape)
      .join(',')
  );
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `${sanitizeBaseName(result.summary.sourceLabel)}-inventory.csv`);
}

function renderMarkdownTree(node: DirectoryNode, prefix = '', isRoot = true): string[] {
  const lines: string[] = [];
  if (isRoot) {
    lines.push(`${node.name}/ (${formatBytes(node.totalSize)}, ${node.fileCount} files)`);
  }

  const totalItems = node.children.length + node.files.length;
  let index = 0;

  for (const child of node.children) {
    index++;
    const isLast = index === totalItems;
    const connector = isLast ? '└── ' : '├── ';
    lines.push(`${prefix}${connector}${child.name}/ (${formatBytes(child.totalSize)})`);
    const nextPrefix = prefix + (isLast ? '    ' : '│   ');
    lines.push(...renderMarkdownTree(child, nextPrefix, false));
  }

  for (const file of node.files) {
    index++;
    const isLast = index === totalItems;
    const connector = isLast ? '└── ' : '├── ';
    lines.push(`${prefix}${connector}${file.name} (${formatBytes(file.size)})`);
  }

  return lines;
}

export function exportMarkdownTree(result: ScanResult): void {
  const lines = [
    `# Directory Scan: ${result.summary.sourceLabel}`,
    '',
    `- **Total Files:** ${result.summary.totalFiles.toLocaleString()}`,
    `- **Total Folders:** ${result.summary.totalFolders.toLocaleString()}`,
    `- **Total Size:** ${formatBytes(result.summary.totalSize)}`,
    `- **Audit Findings:** ${result.findings.length}`,
    '',
    '```text',
    ...renderMarkdownTree(result.rootNode),
    '```',
    '',
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  triggerDownload(blob, `${sanitizeBaseName(result.summary.sourceLabel)}-tree.md`);
}

export async function downloadScannedFile(file: ScannedFile): Promise<void> {
  const bytes = await file.getBytes();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: guessMimeType(file.extension) });
  triggerDownload(blob, file.name);
}
