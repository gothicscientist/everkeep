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
  pineDark: '#0a2d21',
  pine: '#14694a',
  aurora: '#1f9a62',
  gold: '#b87616',
  goldFill: '#eab243',
  goldBg: '#fdf8ee',
  ink: '#12291e',
  muted: '#52605a',
  border: '#d8e0dc',
  rowAlt: '#f5f8f6',
  track: '#e7efeb',
  unsaved: '#8c9c94',
  gapBg: '#fbe3d6',
  gapStroke: '#b43c14',
  gapInk: '#8f2e0e',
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

/**
 * Splits an unbroken token (such as a 44-character camera name with no spaces)
 * with soft breaks so PDFKit wraps it cleanly inside the lane label column
 * without overflowing or overlapping adjacent elements.
 */
function wrapLongTokens(text: string, maxCharsPerSegment = 20): string {
  return text
    .split(/(\s+)/)
    .map((part) => {
      if (part.length <= maxCharsPerSegment || /^\s+$/.test(part)) return part;
      const pieces: string[] = [];
      for (let i = 0; i < part.length; i += maxCharsPerSegment) {
        pieces.push(part.slice(i, i + maxCharsPerSegment));
      }
      return pieces.join('\u200b');
    })
    .join('');
}

export async function renderCaseSummaryPdf(timeline: IncidentTimeline): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'LETTER',
    margins: { top: 36, bottom: 42, left: 40, right: 40 },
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
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 14;

  function ensureSpace(height: number) {
    if (doc.y + height > bottomLimit()) {
      doc.addPage();
    }
  }

  function sectionHeading(title: string, subtitle?: string, keepWithBodyHeight = 28) {
    const titleH = doc.font(fontHeading).fontSize(10.5).heightOfString(title, { width: pageWidth });
    const subH = subtitle
      ? doc.font(fontRegular).fontSize(7.8).heightOfString(subtitle, { width: pageWidth })
      : 0;
    const totalHeadingH = titleH + subH + 14;
    ensureSpace(totalHeadingH + keepWithBodyHeight);
    doc.y += 6;
    doc.font(fontHeading).fontSize(10.5).fillColor(COLORS.pineDark).text(title, left, doc.y, {
      width: pageWidth,
    });
    if (subtitle) {
      doc.font(fontRegular).fontSize(7.8).fillColor(COLORS.muted).text(subtitle, left, doc.y + 1, {
        width: pageWidth,
      });
    }
    const ruleY = doc.y + 3;
    doc
      .moveTo(left, ruleY)
      .lineTo(left + pageWidth, ruleY)
      .strokeColor(COLORS.border)
      .lineWidth(0.6)
      .stroke();
    doc.y = ruleY + 6;
  }

  // ---- Header banner ----
  const bannerY = doc.y;
  const titleText = timeline.incident.title;
  const titleH = Math.min(
    36,
    doc.font(fontHeading).fontSize(14.5).heightOfString(titleText, { width: pageWidth - 28 }),
  );
  const bannerH = Math.max(48, Math.ceil(titleH) + 28);
  doc.roundedRect(left, bannerY, pageWidth, bannerH, 6).fill(COLORS.pineDark);
  doc
    .font(fontHeading)
    .fontSize(14.5)
    .fillColor(COLORS.white)
    .text(titleText, left + 14, bannerY + 9, {
      width: pageWidth - 28,
      height: 36,
      ellipsis: true,
    });
  const prepared = dateAndTime(timeline.preparedAt, timeline.timeZone);
  doc
    .font(fontRegular)
    .fontSize(8)
    .fillColor('#cfe3da')
    .text(
      `Everkeep clear record  ·  Prepared ${prepared.date}, ${prepared.time} (${timeline.timeZone})`,
      left + 14,
      bannerY + bannerH - 17,
      { width: pageWidth - 28 },
    );
  doc.y = bannerY + bannerH + 8;

  // ---- Facts strip ----
  const savedCount = timeline.ringClips.filter((c) => c.clip.status === 'saved').length;
  const copyingCount = timeline.ringClips.filter((c) => c.clip.status === 'waiting').length;
  const notSavedCount = timeline.ringClips.filter((c) => c.clip.status === 'not_saved').length;
  const ownerCount = timeline.manualClips.length;

  let windowLabel = 'No clips attached yet';
  if (timeline.windowStart !== undefined && timeline.windowEnd !== undefined) {
    const startDt = dateAndTime(timeline.windowStart, timeline.timeZone);
    const endDt = dateAndTime(timeline.windowEnd, timeline.timeZone);
    windowLabel =
      startDt.date === endDt.date
        ? `${startDt.date}, ${startDt.time} – ${endDt.time}`
        : `${startDt.date}, ${startDt.time} – ${endDt.date}, ${endDt.time}`;
  }

  const recordParts = [
    `${savedCount} saved`,
    ...(ownerCount ? [`${ownerCount} added by owner`] : []),
    ...(copyingCount ? [`${copyingCount} copying`] : []),
    ...(notSavedCount ? [`${notSavedCount} not saved`] : []),
    ...(timeline.gaps.length
      ? [`${timeline.gaps.length} offline ${timeline.gaps.length === 1 ? 'gap' : 'gaps'}`]
      : []),
  ];

  const factsY = doc.y;
  const col1W = pageWidth * 0.34;
  const col2W = pageWidth * 0.22;
  const col3W = pageWidth - col1W - col2W;
  const facts: [string, string, number, number][] = [
    ['Incident window', windowLabel, left + 10, col1W - 14],
    ['Time zone', timeline.timeZone, left + col1W + 6, col2W - 10],
    ['Files & records', recordParts.join(' · '), left + col1W + col2W + 6, col3W - 14],
  ];
  const maxValH = Math.max(
    ...facts.map(([, val, , w]) => doc.font(fontRegular).fontSize(8).heightOfString(val, { width: w })),
  );
  const factsH = Math.max(30, Math.ceil(maxValH) + 18);
  doc.roundedRect(left, factsY, pageWidth, factsH, 4).fill(COLORS.rowAlt);
  for (const [label, value, x, w] of facts) {
    doc.font(fontSemi).fontSize(7.2).fillColor(COLORS.muted).text(label, x, factsY + 5, {
      width: w,
    });
    doc.font(fontRegular).fontSize(8).fillColor(COLORS.ink).text(value, x, factsY + 15, {
      width: w,
    });
  }
  doc.y = factsY + factsH + 4;

  // ---- Compact visual multi-camera timeline bar ----
  if (
    timeline.cameras.length > 0 &&
    timeline.windowStart !== undefined &&
    timeline.windowEnd !== undefined
  ) {
    sectionHeading(
      'Multi-camera timeline',
      'Evergreen = saved · Dashed = copying · Gold = Added by the owner · Grey = not saved · Hatched ember = offline gap',
      40,
    );
    const span = Math.max(timeline.windowEnd - timeline.windowStart, 60_000);
    const labelW = 128;
    const barX = left + labelW;
    const barW = pageWidth - labelW;
    const pct = (at: number) => Math.max(0, Math.min(1, (at - timeline.windowStart!) / span));

    // Clock axis row above tracks.
    const startT = dateAndTime(timeline.windowStart, timeline.timeZone).time;
    const endT = dateAndTime(timeline.windowEnd, timeline.timeZone).time;
    const midT = dateAndTime(
      Math.round((timeline.windowStart + timeline.windowEnd) / 2),
      timeline.timeZone,
    ).time;
    const axisY = doc.y;
    doc.font(fontSemi).fontSize(7).fillColor(COLORS.muted);
    doc.text(startT, barX, axisY, { width: barW / 3, align: 'left' });
    if (span >= 120_000) {
      doc.text(midT, barX + barW / 3, axisY, { width: barW / 3, align: 'center' });
    }
    doc.text(endT, barX + (barW * 2) / 3, axisY, { width: barW / 3, align: 'right' });
    doc.y = axisY + 11;

    for (const lane of timeline.cameras) {
      const wrappedName = wrapLongTokens(lane, 21);
      const nameH = doc
        .font(fontSemi)
        .fontSize(7.8)
        .heightOfString(wrappedName, { width: labelW - 10 });
      const hasOwner = timeline.manualClips.some((m) => m.cameraName === lane);
      const trackBlockH = hasOwner ? 21 : 14;
      const rowH = Math.max(trackBlockH, Math.ceil(nameH) + 3) + 3;
      ensureSpace(rowH);

      const y = doc.y;
      doc
        .font(fontSemi)
        .fontSize(7.8)
        .fillColor(COLORS.ink)
        .text(wrappedName, left, y + 2, { width: labelW - 10 });

      // Track background.
      doc.roundedRect(barX, y + 1, barW, 11, 3).fill(COLORS.track);

      // Offline gaps: tinted ember fill + crisp diagonal hatch + top/bottom edge so readable even in B&W.
      for (const item of timeline.gaps.filter((g) => g.cameraName === lane)) {
        const x1 = barX + pct(item.gap.startedAt) * barW;
        const x2 = barX + pct(item.gap.endedAt ?? timeline.windowEnd!) * barW;
        const w = Math.min(barX + barW - x1, Math.max(5, x2 - x1));
        doc.save();
        doc.rect(x1, y + 1, w, 11).clip();
        doc.rect(x1, y + 1, w, 11).fill(COLORS.gapBg);
        doc.strokeColor(COLORS.gapStroke).lineWidth(0.75);
        for (let hx = x1 - 12; hx < x1 + w + 12; hx += 6) {
          doc.moveTo(hx, y + 12).lineTo(hx + 11, y + 1).stroke();
        }
        doc.restore();
        doc.rect(x1, y + 1, w, 11).strokeColor(COLORS.gapStroke).lineWidth(0.6).stroke();
      }

      // Ring clips (saved, waiting, not_saved), clamped strictly inside track bounds.
      for (const item of timeline.ringClips.filter((c) => c.cameraName === lane)) {
        const x1 = Math.min(barX + barW - 5, barX + pct(item.eventTime) * barW);
        const end = item.eventTime + (item.durationSec ?? 30) * 1000;
        const rawW = Math.max(5, pct(end) * barW - pct(item.eventTime) * barW);
        const w = Math.min(barX + barW - x1, rawW);
        if (item.clip.status === 'waiting') {
          doc
            .save()
            .roundedRect(x1, y + 2, w, 9, 2)
            .dash(2.5, { space: 1.5 })
            .strokeColor(COLORS.pine)
            .lineWidth(0.9)
            .stroke()
            .undash()
            .restore();
        } else {
          doc
            .roundedRect(x1, y + 2, w, 9, 2)
            .fill(item.clip.status === 'saved' ? COLORS.aurora : COLORS.unsaved);
        }
      }

      // Owner-added clips in gold, clamped strictly inside track bounds.
      for (const item of timeline.manualClips.filter((m) => m.cameraName === lane)) {
        const x1 = Math.min(barX + barW - 6, barX + pct(item.eventTime) * barW);
        const end = item.eventTime + (item.durationSec ?? 30) * 1000;
        const rawW = Math.max(6, pct(end) * barW - pct(item.eventTime) * barW);
        const w = Math.min(barX + barW - x1, rawW);
        doc.roundedRect(x1, y + 2, w, 9, 2).fill(COLORS.goldFill);
        doc.roundedRect(x1, y + 2, w, 9, 2).strokeColor(COLORS.gold).lineWidth(0.6).stroke();
      }

      if (hasOwner) {
        doc
          .font(fontSemi)
          .fontSize(6.8)
          .fillColor(COLORS.gold)
          .text('Added by the owner', barX + 2, y + 13);
      }

      doc.y = y + rowH;
    }
  }

  // ---- Section 1: Clips saved by Everkeep (plus any copying / not-saved clips) ----
  sectionHeading(
    'Clips saved by Everkeep',
    'A SHA-256 fingerprint is worked out from the file when Everkeep saves it. If it still matches, the file has not changed since Everkeep saved it. It says nothing about what happened before that.',
    34,
  );

  if (timeline.ringClips.length === 0) {
    doc.font(fontRegular).fontSize(8.2).fillColor(COLORS.muted).text('No Ring clips attached.', left);
  } else {
    for (const item of timeline.ringClips) {
      const files = item.files;
      const headLine = `${formatExactTime(item.eventTime, timeline.timeZone)}  ·  ${item.cameraName}  ·  ${item.eventLabel} (${formatDuration(item.durationSec)})`;
      const statusLine = `${item.statusLabel}${item.clip.partial ? ' · Ring had only part of it.' : ''}`;
      const fileLines = files.map(
        (file) =>
          `File: ${file.bundleName} (${formatBytes(file.bytes)}) · SHA-256: ${file.sha256 ?? 'not recorded'}${file.exportNote ? ` · ${file.exportNote}` : ''}`,
      );
      const headH = doc.font(fontSemi).fontSize(8.2).heightOfString(headLine, { width: pageWidth - 6 });
      const statusH = doc
        .font(fontRegular)
        .fontSize(7.6)
        .heightOfString(statusLine, { width: pageWidth - 6 });
      const filesH = fileLines.reduce(
        (sum, line) =>
          sum + doc.font(fontRegular).fontSize(7.1).heightOfString(line, { width: pageWidth - 12 }) + 1,
        0,
      );
      const itemH = Math.ceil(headH + statusH + filesH + 10);
      ensureSpace(itemH);

      doc
        .font(fontSemi)
        .fontSize(8.2)
        .fillColor(COLORS.ink)
        .text(headLine, left + 2, doc.y + 1, { width: pageWidth - 6 });
      doc
        .font(fontRegular)
        .fontSize(7.6)
        .fillColor(
          item.clip.status === 'saved'
            ? COLORS.pine
            : item.clip.status === 'waiting'
              ? COLORS.muted
              : COLORS.gapInk,
        )
        .text(statusLine, left + 2, doc.y, { width: pageWidth - 6 });
      for (const line of fileLines) {
        doc
          .font(fontRegular)
          .fontSize(7.1)
          .fillColor(COLORS.muted)
          .text(line, left + 8, doc.y + 1, { width: pageWidth - 12 });
      }
      const sepY = doc.y + 3;
      doc
        .moveTo(left, sepY)
        .lineTo(left + pageWidth, sepY)
        .strokeColor(COLORS.border)
        .lineWidth(0.45)
        .stroke();
      doc.y = sepY + 4;
    }
  }

  // ---- Section 2: Clips added by the owner (ALWAYS its own separate table) ----
  if (timeline.manualClips.length > 0) {
    sectionHeading(
      'Clips added by the owner',
      'The owner supplied this file and entered its time.',
      34,
    );
    for (const item of timeline.manualClips) {
      const titleLine = `${formatExactTime(item.eventTime, timeline.timeZone)}  ·  ${item.cameraName}  ·  Added by the owner (${formatDuration(item.durationSec)})`;
      const metaLine = `File: ${item.file.bundleName} (${formatBytes(item.file.bytes)}) · SHA-256: ${item.file.sha256 ?? 'not recorded'}${item.file.exportNote ? ` · ${item.file.exportNote}` : ''}`;
      const textWidth = pageWidth - 16;
      const titleH = doc.font(fontSemi).fontSize(8.2).heightOfString(titleLine, { width: textWidth });
      const metaH = doc.font(fontRegular).fontSize(7.1).heightOfString(metaLine, { width: textWidth });
      const cardH = Math.ceil(titleH + metaH + 11);
      ensureSpace(cardH + 5);
      const y = doc.y;
      doc.roundedRect(left, y, pageWidth, cardH, 3).fill(COLORS.goldBg);
      doc.rect(left, y, 3, cardH).fill(COLORS.gold);
      doc
        .font(fontSemi)
        .fontSize(8.2)
        .fillColor(COLORS.ink)
        .text(titleLine, left + 9, y + 4, { width: textWidth });
      doc
        .font(fontRegular)
        .fontSize(7.1)
        .fillColor(COLORS.muted)
        .text(metaLine, left + 9, y + 6 + titleH, { width: textWidth });
      doc.y = y + cardH + 4;
    }
  }

  // ---- Section 3: Times a camera was offline ----
  sectionHeading(
    'Times a camera was offline',
    'Only what Ring reported during this incident window.',
    22,
  );
  if (timeline.gaps.length === 0) {
    doc
      .font(fontRegular)
      .fontSize(8.2)
      .fillColor(COLORS.muted)
      .text('Ring reported no offline gaps for tracked cameras during this window.', left, doc.y, {
        width: pageWidth,
      });
  } else {
    for (const item of timeline.gaps) {
      const text = `• ${wrapLongTokens(item.cameraName, 32)} offline ${gapTimes(item.gap, timeline.timeZone)}`;
      const h = doc.font(fontRegular).fontSize(8.2).heightOfString(text, { width: pageWidth - 8 });
      ensureSpace(Math.ceil(h) + 4);
      doc
        .font(fontRegular)
        .fontSize(8.2)
        .fillColor(COLORS.gapInk)
        .text(text, left + 4, doc.y, { width: pageWidth - 8 });
    }
  }
  if (timeline.untrackedCameras.length > 0) {
    const untrackedText = `Not tracked for offline gaps: ${timeline.untrackedCameras.join(', ')}.`;
    const h = doc
      .font(fontRegular)
      .fontSize(7.6)
      .heightOfString(untrackedText, { width: pageWidth });
    ensureSpace(Math.ceil(h) + 4);
    doc
      .font(fontRegular)
      .fontSize(7.6)
      .fillColor(COLORS.muted)
      .text(untrackedText, left, doc.y + 2, { width: pageWidth });
  }

  // ---- Section 4: Owner's note (keep heading + note together so heading never orphans) ----
  const noteText = timeline.incident.note.trim() || 'No notes added.';
  const notePreviewH = Math.min(
    64,
    Math.ceil(doc.font(fontRegular).fontSize(8.2).heightOfString(noteText, { width: pageWidth })) +
      6,
  );
  sectionHeading("Owner's note", 'Written by the account owner, unedited.', notePreviewH);
  doc
    .font(fontRegular)
    .fontSize(8.2)
    .fillColor(COLORS.ink)
    .text(noteText, left, doc.y, { width: pageWidth });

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
        doc.page.height - 26,
        { width: pageWidth, align: 'right' },
      );
  }

  doc.end();
  return finished;
}
