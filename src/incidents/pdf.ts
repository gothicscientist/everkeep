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
import { type Font, openSync } from 'fontkit';
import PDFDocument from 'pdfkit';
import { gapTimes } from '../routes/archive.js';
import { dateAndTime } from '../time.js';
import { laneStatus, layoutLane, type LaneItem } from './lanes.js';
import { endNotKnown, type IncidentTimeline, type TimelineRingClip } from './timeline.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FONTS = {
  heading: resolve(ROOT, 'assets', 'fonts', 'BricolageGrotesque_700Bold.ttf'),
  regular: resolve(ROOT, 'assets', 'fonts', 'HankenGrotesk_400Regular.ttf'),
  semibold: resolve(ROOT, 'assets', 'fonts', 'HankenGrotesk_600SemiBold.ttf'),
};

const COLORS = {
  pineDark: '#0a2d21',
  pine: '#14694a',
  gold: '#b87616',
  goldFill: '#eab243',
  goldBg: '#fdf8ee',
  ink: '#12291e',
  muted: '#52605a',
  border: '#d8e0dc',
  rowAlt: '#f5f8f6',
  track: '#e7efeb',
  // Far apart in lightness, so a black-and-white print keeps them apart too.
  saved: '#14694a',
  unsaved: '#dfe5e2',
  unsavedStroke: '#52605a',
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

const openFonts = new Map<string, Font>();

/** Opens a bundled font once, to ask which characters it has. */
function fontFile(name: keyof typeof FONTS): Font {
  let font = openFonts.get(name);
  if (!font) {
    font = openSync(FONTS[name]) as Font; // these files hold one font, never a collection
    openFonts.set(name, font);
  }
  return font;
}

/** Stands for characters that the PDF fonts do not have, such as emoji or Japanese. */
const MISSING = '[?]';

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Replaces each run of characters that `has` does not know with one visible mark. */
export function markMissing(text: string, has: (codePoint: number) => boolean): string {
  let out = '';
  let inMissing = false;
  for (const { segment } of graphemes.segment(text)) {
    const missing = [...segment].some((char) => {
      // Line breaks and invisible joiners are never drawn.
      if (/[\s\p{Default_Ignorable_Code_Point}]/u.test(char)) return false;
      return !has(char.codePointAt(0)!);
    });
    if (!missing) out += segment;
    else if (!inMissing) out += MISSING;
    inMissing = missing;
  }
  return out;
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

  let someMissing = false;
  /** The text as this font can draw it. A missing character would else be an empty box. */
  function shown(text: string, font: keyof typeof FONTS = 'regular'): string {
    // Without the bundled fonts, PDFKit falls back to Helvetica, which knows Latin only.
    const has = hasFonts
      ? (codePoint: number) => fontFile(font).hasGlyphForCodePoint(codePoint)
      : (codePoint: number) => codePoint < 0x100;
    const result = markMissing(text, has);
    if (result !== text) someMissing = true;
    return result;
  }

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = doc.page.margins.left;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 2;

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
  const titleText = shown(timeline.incident.title, 'heading');
  const noteText = shown(timeline.incident.note.trim());
  const noteMissing = noteText !== timeline.incident.note.trim();
  for (const name of [
    ...timeline.cameras,
    ...timeline.ringClips.flatMap((c) => c.files.map((file) => file.bundleName)),
    ...timeline.manualClips.map((c) => c.file.bundleName),
  ]) {
    shown(name); // the notice about missing characters stands above all of these
  }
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
  const col1W = pageWidth * 0.28;
  const col2W = pageWidth * 0.19;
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

  // ---- What this copy cannot show or hold ----
  const notices: string[] = [];
  if (timeline.zipVideos && timeline.zipVideos.leftOut > 0) {
    const { included, leftOut } = timeline.zipVideos;
    notices.push(
      `The ZIP with this summary holds ${included} of ${included + leftOut} saved videos. The reason is next to each video that is not in it.`,
    );
  }
  if (someMissing) {
    notices.push(
      `This PDF cannot show some characters, such as emoji or some alphabets. They appear as ${MISSING}. The exact text is in Everkeep.`,
    );
  }
  for (const notice of notices) {
    doc.font(fontSemi).fontSize(8).fillColor(COLORS.gapInk).text(notice, left, doc.y + 2, {
      width: pageWidth,
    });
  }

  // ---- Compact visual multi-camera timeline bar ----
  if (
    timeline.cameras.length > 0 &&
    timeline.windowStart !== undefined &&
    timeline.windowEnd !== undefined
  ) {
    sectionHeading(
      'Multi-camera timeline',
      `Dark green = saved · Dashed = copying · Gold = Added by the owner · Light gray = not saved · Hatched orange = offline gap${
        timeline.gaps.some(endNotKnown) ? ' · Fading orange = offline, end not known' : ''
      }`,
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
      const items: LaneItem<string>[] = [];
      const add = (status: LaneItem<string>['status'], from: number, to: number, open = false) =>
        items.push({ status, from: pct(from), to: pct(to), open, item: lane });
      for (const timelineGap of timeline.gaps) {
        const { gap, cameraName } = timelineGap;
        if (cameraName !== lane) continue;
        add('gap', gap.startedAt, gap.endedAt ?? timeline.windowEnd!, endNotKnown(timelineGap));
      }
      for (const c of timeline.ringClips) {
        if (c.cameraName !== lane) continue;
        add(laneStatus(c.clip), c.eventTime, c.eventTime + (c.durationSec ?? 30) * 1000);
      }
      for (const m of timeline.manualClips) {
        if (m.cameraName !== lane) continue;
        add('owner', m.eventTime, m.eventTime + (m.durationSec ?? 30) * 1000);
      }
      const { blocks, rows } = layoutLane(items, { min: 1.5, step: 0.25 });

      const wrappedName = wrapLongTokens(shown(lane, 'semibold'), 21);
      const nameH = doc
        .font(fontSemi)
        .fontSize(7.8)
        .heightOfString(wrappedName, { width: labelW - 10 });
      const hasOwner = timeline.manualClips.some((m) => m.cameraName === lane);
      const trackH = rows * 11;
      const trackBlockH = trackH + (hasOwner ? 10 : 3);
      const rowH = Math.max(trackBlockH, Math.ceil(nameH) + 3) + 3;
      ensureSpace(rowH);

      const y = doc.y;
      doc
        .font(fontSemi)
        .fontSize(7.8)
        .fillColor(COLORS.ink)
        .text(wrappedName, left, y + 2, { width: labelW - 10 });

      // Track background.
      doc.roundedRect(barX, y + 1, barW, trackH, 3).fill(COLORS.track);

      for (const block of blocks) {
        const x = barX + (block.left / 100) * barW;
        const w = (block.width / 100) * barW;
        const top = y + 1 + block.row * 11;
        const clipBox = () => doc.roundedRect(x + 0.4, top + 1, w - 0.8, 9, 2);
        if (block.status === 'gap') {
          // Tinted fill, diagonal hatch and an edge: readable in black and white as well.
          doc.save();
          doc.rect(x, top, w, 11).clip();
          doc.rect(x, top, w, 11).fill(COLORS.gapBg);
          doc.strokeColor(COLORS.gapStroke).lineWidth(0.75);
          for (let hx = x - 12; hx < x + w + 12; hx += 6) {
            doc.moveTo(hx, top + 11).lineTo(hx + 11, top).stroke();
          }
          doc.restore();
          doc.rect(x + 0.3, top + 0.3, w - 0.6, 10.4).strokeColor(COLORS.gapStroke).lineWidth(0.6).stroke();
          if (block.open) {
            // The end is not known, so the block fades into the track instead of ending in a line.
            const fade = doc.linearGradient(x, top, x + w, top);
            fade.stop(0.35, COLORS.track, 0).stop(0.95, COLORS.track, 1);
            doc.rect(x, top, w, 11).fill(fade);
          }
        } else if (block.status === 'waiting') {
          doc.save();
          clipBox().dash(2.5, { space: 1.5 }).strokeColor(COLORS.pine).lineWidth(0.9).stroke();
          doc.undash().restore();
        } else if (block.status === 'saved') {
          clipBox().fill(COLORS.saved);
        } else {
          const [fill, stroke] =
            block.status === 'owner'
              ? [COLORS.goldFill, COLORS.gold]
              : [COLORS.unsaved, COLORS.unsavedStroke];
          clipBox().fill(fill);
          clipBox().strokeColor(stroke).lineWidth(0.6).stroke();
        }
        if (block.items.length > 1 && w >= 14 && block.status !== 'gap') {
          doc
            .font(fontSemi)
            .fontSize(6.8)
            .fillColor(block.status === 'saved' ? COLORS.white : COLORS.ink)
            .text(String(block.items.length), x, top + 1.4, { width: w, align: 'center', lineBreak: false });
        }
      }

      if (hasOwner) {
        doc
          .font(fontSemi)
          .fontSize(6.8)
          .fillColor(COLORS.gold)
          .text('Added by the owner', barX + 2, y + trackH + 2);
      }

      doc.y = y + rowH;
    }
  }

  // ---- Sections 1a and 1b: saved clips, then the clips without a saved video ----
  function ringClipEntry(item: TimelineRingClip) {
    const files = item.files;
    const headLine = `${formatExactTime(item.eventTime, timeline.timeZone)}  ·  ${shown(item.cameraName, 'semibold')}  ·  ${item.eventLabel}${item.durationSec ? ` (${formatDuration(item.durationSec)})` : ''}`;
    const statusLine = `${item.statusLabel}${item.clip.partial ? ' · Ring had only part of it.' : ''}`;
    const fileLines = files.map(
      (file) =>
        `File: ${shown(file.bundleName)} (${formatBytes(file.bytes)}) · SHA-256: ${file.sha256 ?? 'not recorded'}${file.exportNote ? ` · ${file.exportNote}` : ''}`,
    );
    if (item.clip.status === 'saved' && files.length === 0) {
      fileLines.push('File: not in Google Drive. Everkeep has no file details for this clip.');
    }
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

  const savedClips = timeline.ringClips.filter((c) => c.clip.status === 'saved');
  const otherClips = timeline.ringClips.filter((c) => c.clip.status !== 'saved');
  sectionHeading(
    'Clips saved by Everkeep',
    'A SHA-256 fingerprint is worked out from the file when Everkeep saves it. If it still matches, the file has not changed since Everkeep saved it. It says nothing about what happened before that.',
    34,
  );
  if (savedClips.length === 0) {
    doc
      .font(fontRegular)
      .fontSize(8.2)
      .fillColor(COLORS.muted)
      .text(timeline.ringClips.length === 0 ? 'No Ring clips attached.' : 'No saved clips.', left);
  }
  for (const item of savedClips) ringClipEntry(item);

  if (otherClips.length > 0) {
    sectionHeading('Clips without a saved video', undefined, 34);
    for (const item of otherClips) ringClipEntry(item);
  }

  // ---- Section 2: Clips added by the owner (ALWAYS its own separate table) ----
  if (timeline.manualClips.length > 0) {
    sectionHeading(
      'Clips added by the owner',
      'The owner supplied this file and entered its time.',
      34,
    );
    for (const item of timeline.manualClips) {
      const titleLine = `${formatExactTime(item.eventTime, timeline.timeZone)}  ·  ${shown(item.cameraName, 'semibold')}  ·  Added by the owner (${formatDuration(item.durationSec)})`;
      const metaLine = `File: ${shown(item.file.bundleName)} (${formatBytes(item.file.bytes)}) · SHA-256: ${item.file.sha256 ?? 'not recorded'}${item.file.exportNote ? ` · ${item.file.exportNote}` : ''}`;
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
    // The PDF is kept for years, so a time without an end must say when that was true.
    `Only what Ring reported during this incident window.${
      timeline.gaps.some(({ gap }) => gap.endedAt === undefined)
        ? ` Times without an end are as of ${prepared.date}, ${prepared.time}, when this PDF was made.`
        : ''
    }`,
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
      const text = `• ${wrapLongTokens(shown(item.cameraName), 32)} offline ${gapTimes(item.gap, timeline.timeZone, item.current)}`;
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
    const untrackedText = `Not tracked for offline gaps: ${shown(timeline.untrackedCameras.join(', '))}.`;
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
  const noteBody = noteText || 'No notes added.';
  const notePreviewH = Math.min(
    64,
    Math.ceil(doc.font(fontRegular).fontSize(8.2).heightOfString(noteBody, { width: pageWidth })) +
      6,
  );
  sectionHeading(
    "Owner's note",
    noteMissing
      ? `Written by the account owner. Characters that this PDF cannot show appear as ${MISSING}. Nothing else is changed.`
      : 'Written by the account owner, unedited.',
    notePreviewH,
  );
  doc
    .font(fontRegular)
    .fontSize(8.2)
    .fillColor(COLORS.ink)
    .text(noteBody, left, doc.y, { width: pageWidth });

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
