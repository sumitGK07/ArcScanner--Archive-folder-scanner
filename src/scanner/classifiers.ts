import type { AuditFinding, FileCategory, ScannedFile } from '../types/scanner';

const CODE_EXTS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts',
  'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'php', 'swift', 'scala', 'dart', 'lua', 'r',
  'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'astro', 'sql',
  'graphql', 'gql', 'proto', 'dockerfile', 'makefile', 'cmake', 'gradle', 'tf', 'hcl',
]);

const DATA_EXTS = new Set([
  'json', 'jsonc', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv', 'ini', 'env', 'conf',
  'config', 'properties', 'lock', 'plist', 'parquet', 'avro', 'sqlite', 'db', 'ndjson',
]);

const DOCUMENT_EXTS = new Set([
  'md', 'mdx', 'txt', 'rtf', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'odt', 'ods', 'odp', 'epub', 'pages', 'numbers', 'key', 'tex', 'rst', 'log',
]);

const IMAGE_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif', 'tif', 'tiff',
  'heic', 'heif', 'psd', 'ai', 'eps', 'raw', 'cr2', 'nef',
]);

const MEDIA_EXTS = new Set([
  'mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'flv', 'wmv',
  'mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus', 'mid', 'midi',
  'ttf', 'otf', 'woff', 'woff2', 'eot',
]);

const ARCHIVE_EXTS = new Set([
  'zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'jar', 'war', 'ear', 'apk',
  'ipa', 'whl', 'nupkg', 'crx', 'xpi', 'iso', 'dmg', 'deb', 'rpm',
]);

const EXECUTABLE_EXTS = new Set([
  'exe', 'dll', 'so', 'dylib', 'msi', 'app', 'bin', 'elf', 'com', 'scr',
  'sh', 'bash', 'zsh', 'fish', 'bat', 'cmd', 'ps1', 'vbs', 'wsf', 'hta', 'wasm',
]);

export const ZIP_CONTAINER_EXTS = new Set([
  'zip', 'jar', 'war', 'ear', 'apk', 'whl', 'docx', 'xlsx', 'pptx', 'epub', 'nupkg', 'crx', 'xpi',
]);

export const TEXT_PREVIEW_EXTS = new Set([
  ...CODE_EXTS,
  ...DATA_EXTS,
  'md', 'mdx', 'txt', 'log', 'rst', 'tex', 'svg', 'sh', 'bash', 'zsh', 'bat', 'cmd', 'ps1',
  'gitignore', 'dockerignore', 'editorconfig', 'npmrc', 'nvmrc', 'htaccess', 'pem', 'pub', 'crt',
]);

export const IMAGE_PREVIEW_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif']);
export const AUDIO_PREVIEW_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus']);
export const VIDEO_PREVIEW_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v']);

export const CATEGORY_META: Record<
  FileCategory,
  { label: string; color: string; darkColor: string; bgClass: string }
> = {
  code: { label: 'Code', color: '#2563EB', darkColor: '#3B82F6', bgClass: 'bg-blue-600 dark:bg-blue-500' },
  data: { label: 'Data & Config', color: '#0D9488', darkColor: '#14B8A6', bgClass: 'bg-teal-600 dark:bg-teal-500' },
  document: { label: 'Documents', color: '#475569', darkColor: '#94A3B8', bgClass: 'bg-slate-600 dark:bg-slate-400' },
  image: { label: 'Images', color: '#7C3AED', darkColor: '#8B5CF6', bgClass: 'bg-violet-600 dark:bg-violet-500' },
  media: { label: 'Media & Fonts', color: '#DB2777', darkColor: '#EC4899', bgClass: 'bg-pink-600 dark:bg-pink-500' },
  archive: { label: 'Archives', color: '#D97706', darkColor: '#F59E0B', bgClass: 'bg-amber-600 dark:bg-amber-500' },
  executable: { label: 'Executables & Scripts', color: '#DC2626', darkColor: '#EF4444', bgClass: 'bg-red-600 dark:bg-red-500' },
  other: { label: 'Other', color: '#94A3B8', darkColor: '#64748B', bgClass: 'bg-slate-400 dark:bg-slate-600' },
};

export function extractExtension(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.gz')) return 'tar.gz';
  if (lower.endsWith('.tar.bz2')) return 'tar.bz2';
  if (lower.endsWith('.tar.xz')) return 'tar.xz';

  const base = lower.split('/').pop() || lower;
  if (base === 'dockerfile' || base === 'makefile' || base === 'license' || base === 'readme') {
    return base;
  }
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) {
    // Dotfiles like .gitignore or .env
    if (base.startsWith('.') && base.length > 1) {
      return base.slice(1);
    }
    return '';
  }
  return base.slice(dotIdx + 1);
}

export function categorizeFile(filename: string, ext: string): FileCategory {
  const lower = filename.toLowerCase();
  if (lower === 'dockerfile' || lower === 'makefile') return 'code';
  if (lower === '.env' || lower.startsWith('.env.')) return 'data';
  if (lower === 'license' || lower === 'readme') return 'document';
  if (ext === 'tar.gz' || ext === 'tar.bz2' || ext === 'tar.xz') return 'archive';

  if (CODE_EXTS.has(ext)) return 'code';
  if (DATA_EXTS.has(ext)) return 'data';
  if (DOCUMENT_EXTS.has(ext)) return 'document';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (MEDIA_EXTS.has(ext)) return 'media';
  if (ARCHIVE_EXTS.has(ext)) return 'archive';
  if (EXECUTABLE_EXTS.has(ext)) return 'executable';
  return 'other';
}

export function isSupportedArchiveName(filename: string): 'zip' | 'tar' | 'targz' | 'gz' | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'targz';
  if (lower.endsWith('.tar')) return 'tar';
  if (lower.endsWith('.gz')) return 'gz';
  const ext = extractExtension(lower);
  if (ZIP_CONTAINER_EXTS.has(ext)) return 'zip';
  return null;
}

export function guessMimeType(ext: string): string {
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
    avif: 'image/avif',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    pdf: 'application/pdf',
    json: 'application/json',
    xml: 'application/xml',
    html: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    ts: 'text/typescript',
    csv: 'text/csv',
    md: 'text/markdown',
    txt: 'text/plain',
    zip: 'application/zip',
    tar: 'application/x-tar',
    gz: 'application/gzip',
  };
  return map[ext] || 'application/octet-stream';
}

export function isLikelyTextFile(file: ScannedFile): boolean {
  const lower = file.name.toLowerCase();
  if (lower === 'dockerfile' || lower === 'makefile' || lower === 'readme' || lower === 'license') return true;
  if (lower.startsWith('.env')) return true;
  return TEXT_PREVIEW_EXTS.has(file.extension);
}

export function isBinaryBuffer(bytes: Uint8Array): boolean {
  const checkLen = Math.min(bytes.length, 4096);
  let suspicious = 0;
  for (let i = 0; i < checkLen; i++) {
    const b = bytes[i];
    if (b === 0) return true;
    if (b < 7 || (b > 14 && b < 32)) {
      suspicious++;
    }
  }
  return checkLen > 0 && suspicious / checkLen > 0.15;
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 B';
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const val = bytes / Math.pow(k, i);
  return `${i === 0 ? Math.round(val) : val.toFixed(dm)} ${sizes[i]}`;
}

export function formatDate(ms: number): string {
  if (!ms || ms <= 0) return '—';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function formatNumber(n: number): string {
  return n.toLocaleString();
}

export function hasTraversalPath(rawPath: string): boolean {
  if (rawPath.startsWith('/') || rawPath.startsWith('\\') || /^[a-zA-Z]:[\\/]/.test(rawPath)) {
    return true;
  }
  const segments = rawPath.replace(/\\/g, '/').split('/');
  return segments.some((s) => s === '..');
}

export function normalizeArchivePath(rawPath: string): string {
  const cleaned = rawPath
    .replace(/\\/g, '/')
    .replace(/^[a-zA-Z]:\//, '')
    .replace(/^\/+/, '');
  const parts = cleaned.split('/').filter((p) => p && p !== '.' && p !== '..');
  return parts.join('/');
}

const OS_JUNK_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', '.spotlight-v100', '.trashes']);

const DOUBLE_EXT_PATTERN = /\.(pdf|docx?|xlsx?|png|jpe?g|txt|csv|zip)\.(exe|bat|cmd|scr|js|vbs|ps1|sh|msi|com)$/i;

const SENSITIVE_FILE_NAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  'id_rsa',
  'id_ed25519',
  'id_dsa',
  '.npmrc',
  '.pypirc',
  '.netrc',
  'credentials.json',
  'service-account.json',
]);

const SENSITIVE_EXTS = new Set(['pem', 'key', 'p12', 'pfx', 'jks', 'keystore', 'kdbx']);

interface SecretPattern {
  rule: string;
  title: string;
  severity: 'high' | 'medium';
  regex: RegExp;
}

const SECRET_PATTERNS: SecretPattern[] = [
  {
    rule: 'private-key-block',
    title: 'Private key material detected',
    severity: 'high',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
  },
  {
    rule: 'aws-access-key',
    title: 'AWS access key pattern',
    severity: 'high',
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    rule: 'github-token',
    title: 'GitHub token pattern',
    severity: 'high',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/,
  },
  {
    rule: 'stripe-secret',
    title: 'Stripe secret key pattern',
    severity: 'high',
    regex: /\bsk_(?:live|test)_[A-Za-z0-9]{20,}\b/,
  },
  {
    rule: 'generic-secret-assignment',
    title: 'Hardcoded secret or API key assignment',
    severity: 'medium',
    regex: /(?:api[_-]?key|secret[_-]?key|access[_-]?token|private[_-]?key|db[_-]?password)\s*[:=]\s*["']?[A-Za-z0-9_\-/.+=]{16,}["']?/i,
  },
];

function maskValue(raw: string): string {
  if (raw.length <= 10) return '••••••••';
  return `${raw.slice(0, 6)}••••••••${raw.slice(-4)}`;
}

export function auditFileMetadata(file: ScannedFile): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const lowerName = file.name.toLowerCase();
  const lowerPath = file.path.toLowerCase();

  if (file.isTraversalRisk) {
    findings.push({
      id: `traversal-${file.id}`,
      fileId: file.id,
      filePath: file.path,
      severity: 'high',
      rule: 'path-traversal',
      title: 'Archive path traversal entry (Zip-Slip risk)',
      detail: 'Raw archive path contained parent-directory traversal (..) or an absolute root prefix.',
    });
  }

  if (DOUBLE_EXT_PATTERN.test(file.name)) {
    findings.push({
      id: `double-ext-${file.id}`,
      fileId: file.id,
      filePath: file.path,
      severity: 'high',
      rule: 'double-extension',
      title: 'Suspicious double file extension',
      detail: `File "${file.name}" pairs a document/media extension with an executable suffix.`,
    });
  }

  if (SENSITIVE_FILE_NAMES.has(lowerName) || SENSITIVE_EXTS.has(file.extension)) {
    findings.push({
      id: `sensitive-name-${file.id}`,
      fileId: file.id,
      filePath: file.path,
      severity: lowerName.includes('example') ? 'low' : 'high',
      rule: 'sensitive-filename',
      title: 'Sensitive credential or key file',
      detail: `Filename "${file.name}" commonly holds secrets, certificates, or environment credentials.`,
    });
  }

  if (file.category === 'executable' && !DOUBLE_EXT_PATTERN.test(file.name)) {
    findings.push({
      id: `exec-${file.id}`,
      fileId: file.id,
      filePath: file.path,
      severity: 'medium',
      rule: 'executable-file',
      title: 'Executable binary or shell script',
      detail: `Contains runnable format (.${file.extension || 'bin'}). Verify origin before executing locally.`,
    });
  }

  if (OS_JUNK_NAMES.has(lowerName) || lowerPath.includes('__macosx/')) {
    findings.push({
      id: `junk-${file.id}`,
      fileId: file.id,
      filePath: file.path,
      severity: 'low',
      rule: 'os-artifact',
      title: 'Operating system metadata artifact',
      detail: 'Unnecessary OS index or resource fork file that can safely be excluded from distributions.',
    });
  }

  if (file.size === 0) {
    findings.push({
      id: `empty-${file.id}`,
      fileId: file.id,
      filePath: file.path,
      severity: 'low',
      rule: 'empty-file',
      title: 'Zero-byte empty file',
      detail: 'File occupies 0 bytes and contains no data.',
    });
  } else if (file.size >= 50 * 1024 * 1024) {
    findings.push({
      id: `oversized-${file.id}`,
      fileId: file.id,
      filePath: file.path,
      severity: 'medium',
      rule: 'oversized-file',
      title: 'Large asset over 50 MB',
      detail: `File size is ${formatBytes(file.size)}, which may bloat repositories or archive transfers.`,
    });
  }

  return findings;
}

const textDecoder = new TextDecoder('utf-8', { fatal: false });

export async function auditFileContents(file: ScannedFile): Promise<AuditFinding[]> {
  // Strictly scan small text/config/code files under 512 KB for speed and memory safety
  if (file.size === 0 || file.size > 512 * 1024) return [];
  if (!isLikelyTextFile(file)) return [];

  try {
    const bytes = await file.getBytes();
    if (isBinaryBuffer(bytes)) return [];
    const text = textDecoder.decode(bytes);
    const findings: AuditFinding[] = [];

    for (const pattern of SECRET_PATTERNS) {
      const match = pattern.regex.exec(text);
      if (match) {
        const rawMatch = match[0].slice(0, 120);
        findings.push({
          id: `${pattern.rule}-${file.id}`,
          fileId: file.id,
          filePath: file.path,
          severity: pattern.severity,
          rule: pattern.rule,
          title: pattern.title,
          detail: `Local pattern match inside "${file.name}". Review and rotate if this represents a real credential.`,
          maskedSnippet: maskValue(rawMatch),
          rawSnippet: rawMatch,
        });
        // Limit to 2 content findings per file to avoid noise
        if (findings.length >= 2) break;
      }
    }
    return findings;
  } catch {
    return [];
  }
}
