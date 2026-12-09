import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Fingerprint,
  Loader2,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AuditFinding, ScannedFile } from '../types/scanner';
import {
  AUDIO_PREVIEW_EXTS,
  CATEGORY_META,
  IMAGE_PREVIEW_EXTS,
  VIDEO_PREVIEW_EXTS,
  formatBytes,
  formatDate,
  guessMimeType,
  isBinaryBuffer,
  isLikelyTextFile,
} from '../scanner/classifiers';
import { computeFileSha256 } from '../scanner/engine';
import { downloadScannedFile } from '../scanner/exporters';

interface FileInspectorDrawerProps {
  file: ScannedFile | null;
  findings: AuditFinding[];
  onClose: () => void;
}

type InspectorTab = 'preview' | 'hex';

const TEXT_PREVIEW_LIMIT = 200 * 1024; // 200 KB default cap
const HEX_PREVIEW_LIMIT = 4096; // 4 KB hex view

function buildHexLines(bytes: Uint8Array, limit = HEX_PREVIEW_LIMIT): Array<{
  offset: string;
  hex: string;
  ascii: string;
}> {
  const len = Math.min(bytes.length, limit);
  const rows: Array<{ offset: string; hex: string; ascii: string }> = [];

  for (let i = 0; i < len; i += 16) {
    const slice = bytes.subarray(i, Math.min(i + 16, len));
    const offset = i.toString(16).padStart(8, '0');
    let hex = '';
    let ascii = '';

    for (let j = 0; j < 16; j++) {
      if (j === 8) hex += ' ';
      if (j < slice.length) {
        const b = slice[j];
        hex += `${b.toString(16).padStart(2, '0')} `;
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
      } else {
        hex += '   ';
        ascii += ' ';
      }
    }
    rows.push({ offset, hex: hex.trimEnd(), ascii });
  }
  return rows;
}

function detectMagicSignature(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  const h = (n: number) => Array.from(bytes.subarray(0, n)).map((b) => b.toString(16).padStart(2, '0')).join('');
  const h4 = h(4);
  if (h4 === '89504e47') return 'PNG Image (89 50 4E 47)';
  if (h4.startsWith('ffd8ff')) return 'JPEG Image (FF D8 FF)';
  if (h4 === '47494638') return 'GIF Image (GIF8)';
  if (h4 === '25504446') return 'PDF Document (%PDF)';
  if (h4 === '504b0304') return 'ZIP / Office / JAR Container (PK\\x03\\x04)';
  if (h4.startsWith('1f8b')) return 'GZIP Compressed Stream (1F 8B)';
  if (h4 === '0061736d') return 'WebAssembly Binary (\\0asm)';
  if (h4 === '774f4632') return 'WOFF2 Web Font (wOF2)';
  if (h4 === '7f454c46') return 'ELF Executable (\\x7FELF)';
  if (h4.startsWith('4d5a')) return 'Windows PE / MZ Executable (MZ)';
  if (h4 === 'cafebabe') return 'Java Class / Mach-O Fat Binary (CAFEBABE)';
  return null;
}

export function FileInspectorDrawer({ file, findings, onClose }: FileInspectorDrawerProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('preview');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [showFullText, setShowFullText] = useState(false);
  const [sha256, setSha256] = useState<string | null>(null);
  const [hashing, setHashing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'path' | 'hash' | 'text' | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    setActiveTab('preview');
    setShowFullText(false);
    setLoadError(null);
    setBytes(null);
    setSha256(file.sha256 || null);

    // Load file bytes locally (cap eager reading for huge > 35 MB files until downloaded/hashed)
    if (file.size > 35 * 1024 * 1024) {
      setLoading(false);
      return;
    }

    setLoading(true);
    file
      .getBytes()
      .then((data) => {
        if (!cancelled) {
          setBytes(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to read file locally');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [file]);

  const previewKind = useMemo(() => {
    if (!file || !bytes) return 'none';
    if (file.size === 0) return 'empty';
    if (IMAGE_PREVIEW_EXTS.has(file.extension)) return 'image';
    if (AUDIO_PREVIEW_EXTS.has(file.extension)) return 'audio';
    if (VIDEO_PREVIEW_EXTS.has(file.extension)) return 'video';
    if (isLikelyTextFile(file) || !isBinaryBuffer(bytes)) return 'text';
    return 'binary';
  }, [file, bytes]);

  const mediaUrl = useMemo(() => {
    if (!file || !bytes) return null;
    if (previewKind !== 'image' && previewKind !== 'audio' && previewKind !== 'video') return null;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: guessMimeType(file.extension) });
    return URL.createObjectURL(blob);
  }, [file, bytes, previewKind]);

  useEffect(() => {
    return () => {
      if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    };
  }, [mediaUrl]);

  const decodedText = useMemo(() => {
    if (!bytes || previewKind !== 'text') return null;
    const truncated = !showFullText && bytes.byteLength > TEXT_PREVIEW_LIMIT;
    const slice = truncated ? bytes.subarray(0, TEXT_PREVIEW_LIMIT) : bytes;
    const text = new TextDecoder('utf-8', { fatal: false }).decode(slice);
    const lines = text.split('\n');
    return { text, lines, truncated };
  }, [bytes, previewKind, showFullText]);

  const hexRows = useMemo(() => {
    if (!bytes || activeTab !== 'hex') return [];
    return buildHexLines(bytes);
  }, [bytes, activeTab]);

  const magicSignature = useMemo(() => (bytes ? detectMagicSignature(bytes) : null), [bytes]);

  if (!file) return null;

  const fileFindings = findings.filter((f) => f.fileId === file.id);

  const handleComputeHash = async () => {
    setHashing(true);
    try {
      const digest = await computeFileSha256(file);
      setSha256(digest);
    } finally {
      setHashing(false);
    }
  };

  const handleCopy = async (text: string, key: 'path' | 'hash' | 'text') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/35 dark:bg-black/55"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Inspect ${file.name}`}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {file.name}
            </h2>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono truncate" title={file.path}>
                {file.path}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(file.path, 'path')}
                className="text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 shrink-0 cursor-pointer"
                title="Copy path"
              >
                {copiedKey === 'path' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadScannedFile(file)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Extract
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Metadata Grid */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Size</div>
            <div className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
              {formatBytes(file.size)}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Category</div>
            <div className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
              {CATEGORY_META[file.category].label}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Modified</div>
            <div className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatDate(file.lastModified)}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">
              {file.compressedSize !== undefined ? 'Packed Size' : 'MIME Type'}
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
              {file.compressedSize !== undefined
                ? formatBytes(file.compressedSize)
                : guessMimeType(file.extension)}
            </div>
          </div>
        </div>

        {/* SHA-256 Digest Row */}
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Fingerprint className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400 shrink-0">SHA-256</span>
            {sha256 ? (
              <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate" title={sha256}>
                {sha256}
              </span>
            ) : (
              <span className="text-slate-400">Not computed yet</span>
            )}
          </div>

          {sha256 ? (
            <button
              type="button"
              onClick={() => handleCopy(sha256, 'hash')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'hash' ? 'Copied' : 'Copy digest'}
            </button>
          ) : (
            <button
              type="button"
              disabled={hashing}
              onClick={handleComputeHash}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {hashing ? 'Hashing...' : 'Compute SHA-256'}
            </button>
          )}
        </div>

        {/* Audit Findings for this File */}
        {fileFindings.length > 0 && (
          <div className="px-5 py-3 border-b border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 space-y-1.5">
            {fileFindings.map((finding) => (
              <div key={finding.id} className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">{finding.title}:</span>{' '}
                  <span className="text-amber-800 dark:text-amber-300">{finding.detail}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Inspector Mode Tabs */}
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab === 'preview'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('hex')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab === 'hex'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Hex Dump
            </button>
          </div>

          {activeTab === 'preview' && decodedText && (
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono tabular-nums">
                {decodedText.lines.length.toLocaleString()} lines
              </span>
              <button
                type="button"
                onClick={() => handleCopy(decodedText.text, 'text')}
                className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
              >
                {copiedKey === 'text' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'text' ? 'Copied' : 'Copy text'}
              </button>
            </div>
          )}
        </div>

        {/* Main Content Viewport */}
        <div className="flex-1 overflow-auto p-5">
          {loading && (
            <div className="h-48 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Reading local bytes...
            </div>
          )}

          {loadError && (
            <div className="text-sm text-red-600 dark:text-red-400">
              Unable to preview file: {loadError}
            </div>
          )}

          {!loading && !loadError && !bytes && file.size > 35 * 1024 * 1024 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center text-sm text-slate-600 dark:text-slate-400">
              File exceeds 35 MB ({formatBytes(file.size)}). Use <span className="font-medium text-slate-900 dark:text-slate-100">Extract</span> above to save locally or compute its SHA-256 checksum.
            </div>
          )}

          {!loading && !loadError && bytes && activeTab === 'preview' && (
            <>
              {previewKind === 'empty' && (
                <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center text-sm text-slate-500">
                  Empty 0-byte file.
                </div>
              )}

              {previewKind === 'image' && mediaUrl && (
                <div className="space-y-4">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-6 bg-slate-50 dark:bg-slate-950 flex items-center justify-center min-h-[240px]">
                    <img
                      src={mediaUrl}
                      alt={file.name}
                      referrerPolicy="no-referrer"
                      className="max-w-full max-h-[420px] object-contain"
                    />
                  </div>
                  {file.extension === 'svg' && (
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      SVG rendered safely in sandboxed image mode (no script execution). Switch to Hex Dump or extract to inspect raw source.
                    </div>
                  )}
                </div>
              )}

              {previewKind === 'audio' && mediaUrl && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-6 bg-slate-50 dark:bg-slate-950">
                  <audio controls src={mediaUrl} className="w-full" />
                </div>
              )}

              {previewKind === 'video' && mediaUrl && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-black">
                  <video controls src={mediaUrl} className="w-full max-h-[420px]" />
                </div>
              )}

              {previewKind === 'text' && decodedText && (
                <div className="space-y-3">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950 overflow-x-auto">
                    <pre className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200">
                      <code>{decodedText.text}</code>
                    </pre>
                  </div>
                  {decodedText.truncated && (
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>Showing first 200 KB of {formatBytes(file.size)}.</span>
                      <button
                        type="button"
                        onClick={() => setShowFullText(true)}
                        className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Load full file
                      </button>
                    </div>
                  )}
                </div>
              )}

              {previewKind === 'binary' && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <FileCode2 className="w-4 h-4 text-slate-500" />
                    <span>Binary File</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Binary data cannot be displayed as UTF-8 text. Switch to the <span className="font-medium text-slate-900 dark:text-slate-100">Hex Dump</span> tab to inspect raw header bytes or extract the file locally.
                  </p>
                  {magicSignature && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Detected Magic Header: </span>
                      <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                        {magicSignature}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {!loading && !loadError && bytes && activeTab === 'hex' && (
            <div className="space-y-3">
              {magicSignature && (
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  Signature: <span className="font-mono font-medium text-slate-900 dark:text-slate-100">{magicSignature}</span>
                </div>
              )}
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950 overflow-x-auto p-3.5">
                <table className="font-mono text-[11px] leading-5 border-collapse whitespace-pre">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="text-left pr-4 pb-1.5 font-normal">Offset</th>
                      <th className="text-left pr-4 pb-1.5 font-normal">00 01 02 03 04 05 06 07  08 09 0A 0B 0C 0D 0E 0F</th>
                      <th className="text-left pb-1.5 font-normal">ASCII</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hexRows.map((row) => (
                      <tr key={row.offset} className="hover:bg-slate-200/40 dark:hover:bg-slate-800/40">
                        <td className="pr-4 text-slate-400 select-none">{row.offset}</td>
                        <td className="pr-4 text-slate-800 dark:text-slate-200">{row.hex}</td>
                        <td className="text-slate-500 dark:text-slate-400">{row.ascii}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {bytes.length > HEX_PREVIEW_LIMIT && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Showing first {HEX_PREVIEW_LIMIT.toLocaleString()} bytes of {bytes.length.toLocaleString()} bytes.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
