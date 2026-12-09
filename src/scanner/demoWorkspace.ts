import JSZip from 'jszip';
import type { ScanOptions, ScanProgress, ScanResult } from '../types/scanner';
import { DEFAULT_SCAN_OPTIONS, scanFileList } from './engine';

function makeRepeatedString(seed: string, targetBytes: number): string {
  const repeats = Math.max(1, Math.ceil(targetBytes / seed.length));
  return seed.repeat(repeats).slice(0, targetBytes);
}

/**
 * Synthesizes a real, valid ZIP archive in browser memory and runs it through
 * the exact same local scanning pipeline so users can test every view immediately.
 */
export async function scanDemoWorkspace(
  options: ScanOptions = DEFAULT_SCAN_OPTIONS,
  onProgress?: (progress: ScanProgress) => void
): Promise<ScanResult> {
  const zip = new JSZip();

  const sharedBrandSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240">
  <rect width="240" height="240" rx="28" fill="#0F172A"/>
  <rect x="28" y="28" width="184" height="184" rx="18" fill="none" stroke="#3B82F6" stroke-width="6"/>
  <path d="M72 156 L120 74 L168 156 Z" fill="#2563EB" fill-opacity="0.22" stroke="#60A5FA" stroke-width="6" stroke-linejoin="round"/>
  <circle cx="120" cy="132" r="14" fill="#F8FAFC"/>
</svg>`;

  const duplicatedSchemaJson = JSON.stringify(
    {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      title: 'TelemetryEvent',
      type: 'object',
      required: ['eventId', 'timestamp', 'service', 'payload'],
      properties: {
        eventId: { type: 'string', format: 'uuid' },
        timestamp: { type: 'string', format: 'date-time' },
        service: { type: 'string', enum: ['ingest', 'billing', 'scheduler', 'edge-proxy'] },
        region: { type: 'string', default: 'us-west-2' },
        payload: {
          type: 'object',
          additionalProperties: true,
        },
      },
      examples: Array.from({ length: 18 }, (_, i) => ({
        eventId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        timestamp: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T14:22:00Z`,
        service: ['ingest', 'billing', 'scheduler', 'edge-proxy'][i % 4],
        latencyMs: 14 + (i * 7) % 95,
      })),
    },
    null,
    2
  );

  // Source packages
  zip.file(
    'packages/core/src/index.ts',
    `export interface PipelineConfig {
  concurrency: number;
  retryBudget: number;
  strictValidation: boolean;
}

export function createPipeline(config: PipelineConfig) {
  const activeWorkers = Math.min(Math.max(config.concurrency, 1), 32);
  return {
    workers: activeWorkers,
    execute: async <T>(tasks: Array<() => Promise<T>>): Promise<T[]> => {
      const results: T[] = [];
      for (const task of tasks) {
        results.push(await task());
      }
      return results;
    },
  };
}
`
  );

  zip.file(
    'packages/core/src/parser.ts',
    makeRepeatedString(
      `export function parseRecord(line: string): Record<string, string> {\n  const [ts, level, msg] = line.split('\\t');\n  return { ts: ts || '', level: level || 'INFO', msg: msg || '' };\n}\n\n`,
      48000
    )
  );

  zip.file(
    'packages/web/src/App.tsx',
    makeRepeatedString(
      `import React from 'react';\nexport function MetricsRow({ label, value }: { label: string; value: number }) {\n  return <div className="flex justify-between py-2"><span>{label}</span><span>{value}</span></div>;\n}\n`,
      36000
    )
  );

  zip.file(
    'packages/web/src/styles/tokens.css',
    makeRepeatedString(`:root {\n  --surface-0: #ffffff;\n  --surface-1: #f8fafc;\n  --ink-primary: #0f172a;\n  --accent-primary: #2563eb;\n}\n`, 16000)
  );

  // Duplicate schemas across packages (real SHA-256 duplicate group #1)
  zip.file('packages/core/schemas/telemetry-event.json', duplicatedSchemaJson);
  zip.file('packages/web/schemas/telemetry-event.json', duplicatedSchemaJson);
  zip.file('infra/validators/telemetry-event.json', duplicatedSchemaJson);

  // Duplicate brand SVGs (real SHA-256 duplicate group #2)
  zip.file('packages/web/public/brand-mark.svg', sharedBrandSvg);
  zip.file('docs/assets/brand-mark-copy.svg', sharedBrandSvg);

  // Large build artifact / dataset CSV
  const csvHeader = 'timestamp,region,service,requests,errors,p95_ms,bytes_out\n';
  const csvRow = '2026-11-18T09:15:00Z,us-west-2,edge-proxy,48210,12,41.8,94812032\n';
  zip.file('datasets/edge-traffic-nov2026.csv', csvHeader + makeRepeatedString(csvRow, 340000));

  // Large binary-like bundle simulation (random-ish deterministic bytes so it doesn't compress to nothing)
  const bundleBytes = new Uint8Array(220000);
  for (let i = 0; i < bundleBytes.length; i++) {
    bundleBytes[i] = (i * 31 + (i >> 3) * 17) & 0xff;
  }
  zip.file('packages/web/dist/vendor-chunk.wasm', bundleBytes);

  // Another binary duplicate pair (real SHA-256 duplicate group #3)
  const fontBytes = new Uint8Array(94000);
  fontBytes.set([0x77, 0x4f, 0x46, 0x32, 0x00, 0x01, 0x00, 0x00]); // wOF2 header magic
  for (let i = 8; i < fontBytes.length; i++) {
    fontBytes[i] = (i * 13 + 7) & 0xff;
  }
  zip.file('packages/web/public/fonts/ui-sans.woff2', fontBytes);
  zip.file('docs/theme/fonts/ui-sans.woff2', fontBytes);

  // Documentation
  zip.file(
    'README.md',
    `# Acme Cloud Platform Monorepo\n\nClient-side sample archive generated locally to demonstrate folder tree analysis, storage treemaps, SHA-256 duplicate detection, and local hygiene auditing.\n\n## Structure\n- \`packages/core/\` — Pipeline runtime and log parser\n- \`packages/web/\` — Frontend application and compiled assets\n- \`infra/\` — Deployment manifests and release scripts\n- \`datasets/\` — Benchmark traffic snapshots\n`
  );
  zip.file(
    'docs/architecture.md',
    makeRepeatedString(
      `## Storage Tiering Strategy\nHot telemetry partitions remain in NVMe-backed storage for 14 days before compacting into columnar Parquet segments.\n\n`,
      24000
    )
  );

  // Config & Hygiene / Audit demonstrations (synthetic clearly-labeled dummy strings)
  zip.file(
    'infra/deploy.sh',
    `#!/usr/bin/env bash\nset -euo pipefail\necho "Deploying release bundle..."\n`
  );
  zip.file(
    'infra/.env.production',
    `NODE_ENV=production\nPUBLIC_API_HOST=https://api.example.internal\n# Synthetic demo token for scanner testing only\nSTRIPE_SECRET_KEY=sk_test_DEMO0000000000000000000000\n`
  );
  zip.file(
    'infra/certs/staging-key.pem',
    `-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC_DEMO_PLACEHOLDER_ONLY\n-----END PRIVATE KEY-----\n`
  );
  zip.file('.DS_Store', new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x42, 0x75, 0x64, 0x31]));
  zip.file('docs/notes/.gitkeep', new Uint8Array(0));

  // Nested ZIP inside the archive to showcase nested archive inspection!
  const nestedZip = new JSZip();
  nestedZip.file(
    'migrations/001_init.sql',
    `CREATE TABLE audit_events (\n  id UUID PRIMARY KEY,\n  actor TEXT NOT NULL,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);\n`
  );
  nestedZip.file(
    'migrations/002_indexes.sql',
    `CREATE INDEX idx_audit_events_created_at ON audit_events (created_at DESC);\n`
  );
  const nestedZipBytes = await nestedZip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  zip.file('infra/sql-migrations.zip', nestedZipBytes);

  const archiveBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const demoFile = new File([archiveBlob], 'acme-cloud-platform-v2.4.zip', {
    type: 'application/zip',
    lastModified: Date.now(),
  });

  const result = await scanFileList([demoFile], options, onProgress);
  result.summary.sourceKind = 'demo';
  return result;
}
