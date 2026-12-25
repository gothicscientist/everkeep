/**
 * Case Summary PDF, as many pages as the case needs, matching Design Board
 * 003 §5. Uses bundled Bricolage + Hanken Grotesk OFL fonts, Pine v4 Aurora
 * evergreen and gold accents, save-time SHA-256 fingerprints, separate
 * owner-added provenance table, offline gaps, and unedited owner notes.
 *
 * Always described as a "clear record" — never "court-ready", "evidence-grade",
 * or "tamper-proof". Never drops a clip to fit one page.
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { gapTimes } from '../routes/archive.js';
import { dateAndTime } from '../time.js';
import type { IncidentTimeline } from './timeline.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FONTS = {
  heading: resolve(ROOT, 'assets', 'fonts', 'BricolageGrotesque_700Bold.ttf'),
  regular: resolve(ROOT, 'assets', 'fonts', 'HankenGrotesk_400Regular.ttf'),
  semibold: resolve(ROOT, 'assets', 'fonts', 'HankenGrotesk_600SemiBold.ttf'),
};

const COLORS = {
  pineDark: '#102820',
  pine: '#1b4332',
  aurora: '#2d6a4f',
  gold: '#b07d2b',
  goldBg: '#fdf8ee',
  ink: '#1a2420',
  muted: '#52605a',
  border: '#d8e0dc',
  rowAlt: '#f5f8f6',
  gapBg: '#f3ece4',
  gapInk: '#7c4a15',
  white: '#ffffff',
};

function formatBytes(bytes?: number): string {
  if (bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(sec?: number): string {
  if (sec === undefined) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatExactTime(at: number, timeZone: string): string {
  const { date, time } = dateAndTime(at, timeZone);
  const secs = new Intl.DateTimeFormat('en-US', {
    timeZone,
    second: '2-digit',
  }).format(at);
  return `${date}, ${time.replace(' ', `:${secs.padStart(2, '0')} `)}`;
}

export async function renderCaseSummaryPdf(timeline: IncidentTimeline): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'LETTER',
    margins: { top: 44, bottom: 48, left: 42, right: 42 },
    bufferPages: true,
    info: {
      Title: `Everkeep Case Summary — ${timeline.incident.title}`,
      Author: 'Everkeep',
      Subject: 'Clear record of incident clips, offline gaps, and file fingerprints',
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolvePdf, rejectPdf) => {
    doc.on('end', () => resolvePdf(Buffer.concat(chunks)));
    doc.on('error', rejectPdf);
  });

  const hasFonts =
    existsSync(FONTS.heading) && existsSync(FONTS.regular) && existsSync(FONTS.semibold);
  const fontHeading = hasFonts ? 'Bricolage' : 'Helvetica-Bold';
  const fontRegular = hasFonts ? 'Hanken' : 'Helvetica';
  const fontSemi = hasFonts ? 'HankenSemi' : 'Helvetica-Bold';
  if (hasFonts) {
    doc.registerFont('Bricolage', FONTS.heading);
    doc.registerFont('Hanken', FONTS.regular);
    doc.registerFont('HankenSemi', FONTS.semibold);
  }

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = doc.page.margins.left;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 18;

  function ensureSpace(height: number) {
    if (doc.y + height > bottomLimit()) {
      doc.addPage();
    }
  }

  function sectionHeading(title: string, subtitle?: string) {
    ensureSpace(subtitle ? 36 : 24);
    doc.moveDown(0.5);
    doc.font(fontHeading).fontSize(11.5).fillColor(COLORS.pineDark).text(title, left);
    if (subtitle) {
      doc.font(fontRegular).fontSize(8.5).fillColor(COLORS.muted).text(subtitle, left);
    }
    doc
      .moveTo(left, doc.y + 3)
      .lineTo(left + pageWidth, doc.y + 3)
      .strokeColor(COLORS.border)
      .lineWidth(0.75)
      .stroke();
    doc.y += 8;
  }

  // ---- Header banner ----
  const bannerY = doc.y;
  doc.roundedRect(left, bannerY, pageWidth, 56, 6).fill(COLORS.pineDark);
  doc
    .font(fontHeading)
    .fontSize(15)
    .fillColor(COLORS.white)
    .text(timeline.incident.title, left + 14, bannerY + 11, {
      width: pageWidth - 130,
      ellipsis: true,
    });
  const prepared = dateAndTime(timeline.preparedAt, timeline.timeZone);
  doc
    .font(fontRegular)
    .fontSize(8.5)
    .fillColor('#cfe3da')
    .text(
      `Everkeep clear record · Prepared ${prepared.date}, ${prepared.time} (${timeline.timeZone})`,
      left + 14,
      bannerY + 34,
      { width: pageWidth - 28 },
    );
  doc.y = bannerY + 66;

  // ---- Facts strip ----
  const savedCount = timeline.ringClips.filter((c) => c.clip.status === 'saved').length;
  const notSavedCount = timeline.ringClips.filter((c) => c.clip.status !== 'saved').length;
  const ownerCount = timeline.manualClips.length;
  const windowLabel =
    timeline.windowStart !== undefined && timeline.windowEnd !== undefined
      ? `${dateAndTime(timeline.windowStart, timeline.timeZone).date}, ${dateAndTime(timeline.windowStart, timeline.timeZone).time} – ${dateAndTime(timeline.windowEnd, timeline.timeZone).time}`
      : 'No clips attached yet';

  const factsY = doc.y;
  doc.roundedRect(left, factsY, pageWidth, 34, 4).fill(COLORS.rowAlt);
  const colW = pageWidth / 3;
  const facts: [string, string][] = [
    ['Incident window', windowLabel],
    ['Time zone', timeline.timeZone],
    [
      'Files & records',
      `${savedCount} saved · ${ownerCount} added by owner${notSavedCount ? ` · ${notSavedCount} not saved` : ''}`,
    ],
  ];
  facts.forEach(([label, value], i) => {
    const x = left + 10 + i * colW;
    doc.font(fontSemi).fontSize(7.5).fillColor(COLORS.muted).text(label, x, factsY + 6, {
      width: colW - 14,
    });
    doc.font(fontRegular).fontSize(8.5).fillColor(COLORS.ink).text(value, x, factsY + 17, {
      width: colW - 14,
      ellipsis: true,
    });
  });
  doc.y = factsY + 42;

  // ---- Compact visual multi-camera timeline bar ----
  if (
    timeline.cameras.length > 0 &&
    timeline.windowStart !== undefined &&
    timeline.windowEnd !== undefined
  ) {
    sectionHeading(
      'Multi-camera timeline',
      'Evergreen = saved by Everkeep · Gold = Added by the owner · Tan = Ring-reported offline gap',
    );
    const span = Math.max(timeline.windowEnd - timeline.windowStart, 60_000);
    const labelW = 115;
    const barW = pageWidth - labelW - 12;
    const pct = (at: number) => Math.max(0, Math.min(1, (at - timeline.windowStart!) / span));

    for (const lane of timeline.cameras) {
      ensureSpace(22);
      const y = doc.y;
      const hasOwner = timeline.manualClips.some((m) => m.cameraName === lane);
      doc
        .font(fontSemi)
        .fontSize(8)
        .fillColor(COLORS.ink)
        .text(lane, left, y + 3, { width: labelW - 6, ellipsis: true });
      doc.roundedRect(left + labelW, y + 2, barW, 12, 3).fill('#e9efec');

      for (const item of timeline.gaps.filter((g) => g.cameraName === lane)) {
        const x1 = left + labelW + pct(item.gap.startedAt) * barW;
        const x2 = left + labelW + pct(item.gap.endedAt ?? timeline.windowEnd!) * barW;
        doc.rect(x1, y + 2, Math.max(4, x2 - x1), 12).fill(COLORS.gapBg);
      }
      for (const item of timeline.ringClips.filter((c) => c.cameraName === lane)) {
        const x1 = left + labelW + pct(item.eventTime) * barW;
        const end = item.eventTime + (item.durationSec ?? 30) * 1000;
        const w = Math.max(5, pct(end) * barW - pct(item.eventTime) * barW);
        doc
          .roundedRect(x1, y + 3, w, 10, 2)
          .fill(item.clip.status === 'saved' ? COLORS.aurora : '#9aa6a0');
      }
      for (const item of timeline.manualClips.filter((m) => m.cameraName === lane)) {
        const x1 = left + labelW + pct(item.eventTime) * barW;
        const end = item.eventTime + (item.durationSec ?? 30) * 1000;
        const w = Math.max(6, pct(end) * barW - pct(item.eventTime) * barW);
        doc.roundedRect(x1, y + 3, w, 10, 2).fill(COLORS.gold);
      }
      if (hasOwner) {
        doc
          .font(fontSemi)
          .fontSize(7)
          .fillColor(COLORS.gold)
          .text('Added by the owner', left + labelW + 4, y + 15);
        doc.y = y + 25;
      } else {
        doc.y = y + 18;
      }
    }
  }

  // ---- Section 1: Clips saved by Everkeep (plus any not-saved clips) ----
  sectionHeading(
    'Clips saved by Everkeep',
    'A SHA-256 fingerprint is worked out from the file when Everkeep saves it. If it still matches, the file has not changed since Everkeep saved it. It says nothing about what happened before that.',
  );

  if (timeline.ringClips.length === 0) {
    doc.font(fontRegular).fontSize(8.5).fillColor(COLORS.muted).text('No Ring clips attached.', left);
  } else {
    for (const item of timeline.ringClips) {
      const files = item.files;
      const estimated = 34 + files.length * 26;
      ensureSpace(estimated);
      doc
        .font(fontSemi)
        .fontSize(8.5)
        .fillColor(COLORS.ink)
        .text(
          `${formatExactTime(item.eventTime, timeline.timeZone)}  ·  ${item.cameraName}  ·  ${item.eventLabel} (${formatDuration(item.durationSec)})`,
          left + 4,
          doc.y + 2,
          { width: pageWidth - 8 },
        );
      doc
        .font(fontRegular)
        .fontSize(8)
        .fillColor(item.clip.status === 'saved' ? COLORS.pine : COLORS.gapInk)
        .text(
          `${item.statusLabel}${item.clip.partial ? ' · Ring had only part of it.' : ''}`,
          left + 4,
          doc.y + 1,
          { width: pageWidth - 8 },
        );
      for (const file of files) {
        doc
          .font(fontRegular)
          .fontSize(7.5)
          .fillColor(COLORS.muted)
          .text(
            `File: ${file.bundleName} (${formatBytes(file.bytes)}) · SHA-256: ${file.sha256 ?? 'not recorded'}${file.exportNote ? ` · ${file.exportNote}` : ''}`,
            left + 10,
            doc.y + 1,
            { width: pageWidth - 14 },
          );
      }
      doc
        .moveTo(left, doc.y + 4)
        .lineTo(left + pageWidth, doc.y + 4)
        .strokeColor(COLORS.border)
        .lineWidth(0.5)
        .stroke();
      doc.y += 8;
    }
  }

  // ---- Section 2: Clips added by the owner (ALWAYS its own separate table) ----
  if (timeline.manualClips.length > 0) {
    sectionHeading(
      'Clips added by the owner',
      'The owner supplied this file and entered its time.',
    );
    for (const item of timeline.manualClips) {
      const titleLine = `${formatExactTime(item.eventTime, timeline.timeZone)}  ·  ${item.cameraName}  ·  Added by the owner (${formatDuration(item.durationSec)})`;
      const metaLine = `File: ${item.file.bundleName} (${formatBytes(item.file.bytes)}) · SHA-256: ${item.file.sha256 ?? 'not recorded'}${item.file.exportNote ? ` · ${item.file.exportNote}` : ''}`;
      const textWidth = pageWidth - 16;
      const titleH = doc.font(fontSemi).fontSize(8.5).heightOfString(titleLine, { width: textWidth });
      const metaH = doc.font(fontRegular).fontSize(7.5).heightOfString(metaLine, { width: textWidth });
      const cardH = Math.ceil(titleH + metaH + 14);
      ensureSpace(cardH + 6);
      const y = doc.y;
      doc.roundedRect(left, y, pageWidth, cardH, 3).fill(COLORS.goldBg);
      doc.rect(left, y, 3, cardH).fill(COLORS.gold);
      doc
        .font(fontSemi)
        .fontSize(8.5)
        .fillColor(COLORS.ink)
        .text(titleLine, left + 9, y + 5, { width: textWidth });
      doc
        .font(fontRegular)
        .fontSize(7.5)
        .fillColor(COLORS.muted)
        .text(metaLine, left + 9, y + 7 + titleH, { width: textWidth });
      doc.y = y + cardH + 6;
    }
  }

  // ---- Section 3: Times a camera was offline ----
  sectionHeading(
    'Times a camera was offline',
    'Only what Ring reported during this incident window.',
  );
  if (timeline.gaps.length === 0) {
    doc
      .font(fontRegular)
      .fontSize(8.5)
      .fillColor(COLORS.muted)
      .text('Ring reported no offline gaps for tracked cameras during this window.', left);
  } else {
    for (const item of timeline.gaps) {
      ensureSpace(16);
      doc
        .font(fontRegular)
        .fontSize(8.5)
        .fillColor(COLORS.gapInk)
        .text(`• ${item.cameraName} offline ${gapTimes(item.gap, timeline.timeZone)}`, left + 4);
    }
  }
  if (timeline.untrackedCameras.length > 0) {
    ensureSpace(16);
    doc
      .font(fontRegular)
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(`Not tracked for offline gaps: ${timeline.untrackedCameras.join(', ')}.`, left);
  }

  // ---- Section 4: Owner's note ----
  sectionHeading("Owner's note", 'Written by the account owner, unedited.');
  ensureSpace(24);
  doc
    .font(fontRegular)
    .fontSize(8.5)
    .fillColor(COLORS.ink)
    .text(timeline.incident.note.trim() || 'No notes added.', left, doc.y, {
      width: pageWidth,
    });

  // ---- Page numbers on every page ("Page 1 of N") ----
  const range = doc.bufferedPageRange();
  const totalPages = range.count;
  for (let i = 0; i < totalPages; i++) {
    doc.switchToPage(i);
    // The footer stands in the bottom margin, where PDFKit would start a new page for it.
    doc.page.margins.bottom = 0;
    doc
      .font(fontRegular)
      .fontSize(7.5)
      .fillColor(COLORS.muted)
      .text(
        `Everkeep Case Summary  ·  Page ${i + 1} of ${totalPages}`,
        left,
        doc.page.height - 30,
        { width: pageWidth, align: 'right' },
      );
  }

  doc.end();
  return finished;
}
