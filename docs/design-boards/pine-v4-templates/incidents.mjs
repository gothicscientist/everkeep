// Production templates for Incidents index, Create/Rename/Delete states, Multi-Camera Timeline, Manual MP4 Drop-In, and Case ZIP + SHA-256 PDF export.
import { btn, frame, ico, page, tick } from './parts.mjs';

const thumb = (photo) => `<span><img src="/samples/${photo}.jpg" alt="" width="320" height="180"></span>`;
const incCard = ({ id, title, when, summary, thumbs, added = false, exported = false }) => `<article class="inc-card">
  <div class="row-between"><div><h2><a href="/incidents/${id}">${title}</a></h2><p class="sub">${when}</p></div>${exported ? '<span class="chip">Export ready</span>' : ''}</div>
  <div class="inc-thumbs">${thumbs.join('')}</div>
  <div class="inc-meta"><span>${summary}</span>${added ? '<span class="tag">Added by you</span>' : ''}</div>
  <div class="inc-card-foot">
    <a class="link" href="/incidents/${id}">Open timeline</a>
    <div class="row-inline">
      <a class="txt" href="/incidents/${id}/rename">Rename</a>
      <a class="txt" href="/incidents/${id}/delete">Delete</a>
    </div>
  </div>
</article>`;

const indexBody = `<div class="row-between">
  <div><h1>Incidents</h1><p class="sub">Group clips across cameras into one timeline and a clear record to share.</p></div>
  ${btn(`${ico('plus')}New incident`, 'gold', 'type="button" commandfor="new-inc" command="show-modal"')}
</div>
<div class="inc-grid">
  ${incCard({
    id: 'missing-parcel',
    title: 'Missing parcel',
    when: 'Nov 10, 1:40 to 2:20 PM',
    summary: '5 clips · 1 offline gap · 3 cameras',
    thumbs: [thumb('parcel'), thumb('car'), '<span class="hatch gap-mini">15 min gap</span>'],
    added: true,
    exported: true,
  })}
  ${incCard({
    id: 'fence-damage',
    title: 'Backyard fence damage',
    when: 'Oct 19, 10:55 to 11:35 PM',
    summary: '7 clips · 2 offline gaps · 2 cameras',
    thumbs: [thumb('patio'), thumb('lawn'), thumb('porch')],
  })}
  ${incCard({
    id: 'driveway-scrape',
    title: 'Driveway bumper scrape',
    when: 'Sep 4, 8:10 to 8:28 AM',
    summary: '3 clips · 0 gaps · 2 cameras',
    thumbs: [thumb('car'), thumb('porch'), thumb('parcel')],
  })}
</div>`;

const timelineBody = `<a class="crumb" href="/incidents">${ico('back')}All incidents</a>
<section class="case-bar">
  <div>
    <h1>Missing parcel</h1>
    <p class="sub">Nov 10, 1:40 to 2:20 PM · 5 clips · 1 offline gap · 41.2 MB</p>
  </div>
  <div class="case-bar-actions">
    ${btn('Rename', 'soft small', 'type="button" commandfor="rename-inc" command="show-modal"')}
    <form method="post" action="/incidents/missing-parcel/export">${btn(`${ico('down')}Download case ZIP`, 'gold', 'type="submit"')}</form>
  </div>
</section>

<section class="timeline" aria-label="Multi-camera timeline">
  <div class="row-between">
    <h2>Synchronized timeline</h2>
    <span class="sub">All cameras aligned on one clock (EST)</span>
  </div>
  <div class="rail-ticks">
    <span class="sub">Camera</span>
    <div class="ticks"><span>1:40 PM</span><span>1:50 PM</span><span>2:00 PM</span><span>2:10 PM</span><span>2:20 PM</span></div>
  </div>
  <div class="lanes">
    <div class="lane">
      <div class="lane-name"><b>Front Door</b><span class="sub">3 saved clips</span></div>
      <div class="lane-track">
        <a class="seg saved c4-3" href="#clip-1">1:52 PM</a>
        <a class="seg saved c7-3" href="#clip-2">2:06 PM</a>
        <a class="seg saved c10-3" href="#clip-3">2:18 PM</a>
      </div>
    </div>
    <div class="lane">
      <div class="lane-name"><b>Driveway</b><span class="sub">1 saved clip</span></div>
      <div class="lane-track">
        <a class="seg saved c9-3" href="#clip-4">2:16 PM</a>
      </div>
    </div>
    <div class="lane">
      <div class="lane-name"><b>Garage</b><span class="sub">Offline 15 min</span></div>
      <div class="lane-track">
        <span class="seg gap c1-3">Offline 15 min</span>
      </div>
    </div>
    <div class="lane">
      <div class="lane-name"><b>Side Gate</b><span class="tag">Added by you</span></div>
      <div class="lane-track">
        <a class="seg owner c5-4" href="#clip-5">2:02 PM · Added by you</a>
      </div>
    </div>
  </div>
  <div class="timeline-legend">
    <span class="legend-item"><i class="legend-dot saved"></i>Saved automatically</span>
    <span class="legend-item"><i class="legend-dot owner"></i>Added by you (manual MP4)</span>
    <span class="legend-item"><i class="legend-dot gap"></i>Camera offline (nothing recorded)</span>
  </div>
</section>

<div class="case-split">
  <section class="stack-md" aria-label="Clips and notes">
    <div class="row-between"><h2>Clips &amp; notes</h2><span class="sub">Included in your 1-page case summary</span></div>
    <div class="note-list">
      <article class="note-card" id="clip-1">
        <span class="note-thumb"><img src="/samples/parcel.jpg" alt="" width="240" height="135"></span>
        <form class="note-body" method="post" action="/incidents/missing-parcel/notes">
          <div class="row-between"><b>Front Door · 1:52 PM</b><span class="mono sub">8.1 MB</span></div>
          <label class="sr-only" for="n1">Note for Front Door 1:52 PM</label>
          <input class="note-input" id="n1" name="note" value="Courier leaves brown parcel by the door.">
        </form>
      </article>
      <article class="note-card owner" id="clip-5">
        <span class="note-thumb"><img src="/samples/porch.jpg" alt="" width="240" height="135"></span>
        <form class="note-body" method="post" action="/incidents/missing-parcel/notes">
          <div class="row-between"><span class="row-inline"><b>Side Gate · 2:02 PM</b><span class="tag">Added by you</span></span><span class="mono sub">6.4 MB</span></div>
          <label class="sr-only" for="n5">Note for Side Gate 2:02 PM</label>
          <input class="note-input" id="n5" name="note" value="Clip from neighbor's phone showing side path.">
        </form>
      </article>
      <article class="note-card" id="clip-4">
        <span class="note-thumb"><img src="/samples/car.jpg" alt="" width="240" height="135"></span>
        <form class="note-body" method="post" action="/incidents/missing-parcel/notes">
          <div class="row-between"><b>Driveway · 2:16 PM</b><span class="mono sub">9.6 MB</span></div>
          <label class="sr-only" for="n4">Note for Driveway 2:16 PM</label>
          <input class="note-input" id="n4" name="note" value="White sedan pulls out heading north.">
        </form>
      </article>
    </div>
  </section>

  <aside class="stack-md">
    <form class="dropzone" method="post" action="/incidents/missing-parcel/upload" enctype="multipart/form-data">
      <span class="art gold">${ico('plus')}</span>
      <h2>Add your own MP4</h2>
      <p>Drop a clip from your phone or a neighbor. Stored in your Google Drive and always labeled <strong>Added by you</strong>.</p>
      <label class="btn soft small"><span>Choose MP4 file</span><input class="sr-only" type="file" name="clip" accept="video/mp4"></label>
    </form>

    <section class="export-card">
      <h2>Case export</h2>
      <p class="sub">One ZIP containing every plain MP4 plus a 1-page PDF clear record with timestamps, offline gaps, and SHA-256 hashes.</p>
      <ul class="export-files">
        <li><span>5 plain MP4 clips</span><span class="sub">41.0 MB</span></li>
        <li><span>1-page summary PDF (clear record)</span><span class="sub">198 KB</span></li>
        <li><span>SHA-256 checksums (.txt)</span><span class="sub">1 KB</span></li>
      </ul>
      <form method="post" action="/incidents/missing-parcel/export">${btn(`${ico('down')}Download case ZIP`, 'gold wide', 'type="submit"')}</form>
    </section>
  </aside>
</div>`;

const modalCard = (title, body) => `<div class="auth-wrap"><section class="set-card" aria-label="${title}">${body}</section></div>`;

const createDeleteStates = modalCard('Create, rename and delete incident', `
  <form class="stack-sm" method="post" action="/incidents">
    <h2>New incident</h2>
    <label class="field">Incident name<input class="input" name="name" placeholder="Missing parcel"></label>
    <label class="field">Short note (optional)<textarea class="input" name="note" placeholder="What happened and where"></textarea></label>
    <div class="actions">${btn('Cancel', 'soft', 'type="button"')}${btn('Create incident', '', 'type="submit"')}</div>
  </form>
  <hr class="divider">
  <form class="stack-sm" method="post" action="/incidents/missing-parcel/rename">
    <h2>Rename incident</h2>
    <label class="field">Name<input class="input" name="name" value="Missing parcel — Nov 10"></label>
    <div class="actions">${btn('Cancel', 'soft', 'type="button"')}${btn('Save name', '', 'type="submit"')}</div>
  </form>
  <hr class="divider">
  <form class="stack-sm" method="post" action="/incidents/missing-parcel/delete">
    <h2>Delete incident folder?</h2>
    <p class="sub">Removes only this incident grouping and notes. Your MP4 clips stay safe in Google Drive.</p>
    <div class="actions">${btn('Keep folder', 'soft', 'type="button"')}${btn('Delete folder', 'danger', 'type="submit"')}</div>
  </form>
`);

const exportPreparing = modalCard('Preparing case export', `
  <div class="row-inline">${tick('copying')}<h2>Building your case ZIP</h2></div>
  <p class="sub">Packaging 5 MP4 clips, timeline, offline gap audit, and 1-page SHA-256 clear record PDF.</p>
  <label class="field">Packing 24.8 of 41.2 MB<progress class="bar" value="24.8" max="41.2"></progress></label>
  <ul class="export-files">
    <li><span>1-page summary PDF (clear record)</span><span class="chip">Done</span></li>
    <li><span>SHA-256 hashes verified</span><span class="chip">Done</span></li>
    <li><span>Bundling 5 plain MP4 files</span><span class="chip gold">Packing</span></li>
  </ul>
  ${btn('Preparing ZIP', 'wide', 'aria-busy="true"')}
`);

const exportReady = modalCard('Case export ready', `
  <div class="export-ready">
    <div class="row-inline">${tick('saved')}<h2>Clear record ready</h2></div>
    <p>Includes 5 plain MP4s (1 labeled <strong>Added by you</strong>), offline gap audit, and 1-page SHA-256 PDF summary.</p>
    <div class="hash-box">ZIP SHA-256: 9f4c2b81e0a7d3c6514b8e2f0a19c7d4e6b2a3f8c1d0e5a7b9c2d4e6f8a1b3c5</div>
    <a class="btn gold wide" href="/incidents/missing-parcel/download"><span>${ico('down')}Save missing-parcel-case.zip (41.2 MB)</span></a>
  </div>
  <div class="row-between">
    <a class="link" href="/incidents/missing-parcel/summary.pdf">Preview 1-page PDF</a>
    <a class="link" href="/incidents/missing-parcel">Back to timeline</a>
  </div>
`);

const phoneTimeline = `<a class="crumb" href="/incidents">${ico('back')}Incidents</a>
<section class="case-bar">
  <div><h1>Missing parcel</h1><p class="sub">Nov 10 · 5 clips · 1 gap</p></div>
  <form method="post" action="/incidents/missing-parcel/export">${btn(`${ico('down')}Download case ZIP`, 'gold wide', 'type="submit"')}</form>
</section>
<section class="timeline">
  <h2>Timeline</h2>
  <div class="lanes">
    <div class="lane"><div class="lane-name"><b>Front Door</b><span class="sub">3 clips</span></div><div class="lane-track"><span class="seg saved c4-3">1:52</span><span class="seg saved c7-3">2:06</span><span class="seg saved c10-3">2:18</span></div></div>
    <div class="lane"><div class="lane-name"><b>Garage</b><span class="sub">Offline</span></div><div class="lane-track"><span class="seg gap c1-3">15 min</span></div></div>
    <div class="lane"><div class="lane-name"><b>Side Gate</b><span class="tag">Added by you</span></div><div class="lane-track"><span class="seg owner c6-3">2:02</span></div></div>
  </div>
</section>
<form class="dropzone" method="post" action="/incidents/missing-parcel/upload" enctype="multipart/form-data">
  <span class="art gold">${ico('plus')}</span>
  <h2>Add your own MP4</h2>
  <p>Always labeled <strong>Added by you</strong> in your timeline and PDF.</p>
  <label class="btn soft small"><span>Choose MP4 file</span><input class="sr-only" type="file" name="clip" accept="video/mp4"></label>
</form>`;

const phoneExport = `<a class="crumb" href="/incidents/missing-parcel">${ico('back')}Missing parcel</a>
<section class="export-card">
  <div class="export-ready">
    <div class="row-inline">${tick('saved')}<h2>Clear record ready</h2></div>
    <p>5 MP4s (1 labeled <strong>Added by you</strong>), offline gap log, and 1-page SHA-256 PDF.</p>
    <div class="hash-box">SHA-256: 9f4c2b81e0a7d3c6514b8e2f0a19c7d4</div>
    <a class="btn gold wide" href="/incidents/missing-parcel/download"><span>${ico('down')}Save case ZIP (41.2 MB)</span></a>
  </div>
  <a class="link" href="/incidents/missing-parcel/summary.pdf">Preview 1-page PDF</a>
</section>`;

export const INCIDENTS = {
  'incidents-index': page('Incidents', frame('Incidents', indexBody)),
  'incidents-timeline': page('Missing parcel', frame('Incidents', timelineBody)),
  'incidents-manage': page('Manage incident', createDeleteStates),
  'incidents-export-preparing': page('Preparing case', exportPreparing),
  'incidents-export-ready': page('Case ready', exportReady),
  'incidents-phone-timeline': page('Missing parcel', frame('Incidents', phoneTimeline)),
  'incidents-phone-export': page('Case ready', frame('Incidents', phoneExport)),
};
