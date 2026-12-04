// EduSphere course playlists. Videos use the same YouTube Unlisted format as Recorded Lectures.
import { sb, state, $, esc, toast, fail, confirmDialog, ytId, subjectArt, openModal } from './core.js';
import { empty, actions, loading, options } from './ui.js';
import { getCourses } from './data.js';

const BUCKET = 'lecture-thumbnails';
const MAX_IMAGE = 2 * 1024 * 1024;
const imagePath = (uid, file) => `${uid}/playlists/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

async function uploadThumb(file, uid) {
  if (!file) return null;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG or WEBP thumbnail.');
  if (file.size > MAX_IMAGE) throw new Error('Thumbnail must be 2 MB or smaller.');
  const path = imagePath(uid, file);
  const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: '3600' });
  if (error) throw error;
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

const ytThumb = id => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;

export async function playlistsView(el) {
  const role = state.profile.role;
  const staff = role !== 'student';
  const admin = role === 'admin';
  const me = state.user.id;
  const courses = staff ? await getCourses() : [];
  let playlists = [], selected = null, videos = [], existingLectures = [];
  let addMode = '';

  el.innerHTML = `<header id="playlistPageHeader"><h1>Course Playlists</h1>
    <p class="page-sub">${staff ? 'Organize your recorded YouTube lessons into course playlists.' : 'Watch recorded lessons grouped into playlists.'}</p></header>
    ${staff ? '<section class="card" id="playlistCreateCard"></section>' : ''}
    <section id="playlistList"></section><section id="playlistDetail" hidden></section>`;

  if (staff) drawPlaylistForm();

  function drawPlaylistForm() {
    const card = $('#playlistCreateCard', el);
    if (!card) return;
    card.innerHTML = `<h3>Create a playlist</h3>
      <form id="playlistForm" class="form">
        <label>Playlist title<input name="title" required maxlength="120" placeholder="e.g. Anatomy - Unit 1"></label>
        <label>Course<select name="course_id" required>${options(courses.filter(c => c.is_active).map(c => ({value:c.id,label:c.title})), '', 'Choose course')}</select></label>
        <label>Description<textarea name="description" maxlength="600"></textarea></label>
        <label>Playlist thumbnail <small>JPG/PNG/WEBP · max 2 MB</small><input name="thumb" type="file" accept="image/jpeg,image/png,image/webp" required></label>
        <label class="check"><input name="publish" type="checkbox" checked> Publish to approved students</label>
        <button class="btn btn-primary" type="submit">Create playlist</button>
      </form>`;
    $('#playlistForm', el).addEventListener('submit', savePlaylist);
  }

  async function savePlaylist(e) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form), btn = e.submitter;
    btn.disabled = true;
    try {
      const thumbnail_url = await uploadThumb(form.elements.thumb.files[0], me);
      const row = { title: String(f.get('title') || '').trim(), course_id: f.get('course_id'), description: String(f.get('description') || '').trim(), thumbnail_url, is_published: !!f.get('publish'), created_by: me };
      if (!row.title || !row.course_id) throw new Error('Enter a title and choose a course.');
      const { data, error } = await sb.from('course_playlists').insert(row).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('You are not allowed to create a playlist for this course.');
      toast('Playlist created.', 'good');
      form.reset();
      await loadPlaylists();
    } catch (err) { fail(err); }
    finally { btn.disabled = false; }
  }

  function showPlaylistDetailMode(show) {
    const header = $('#playlistPageHeader', el);
    const create = $('#playlistCreateCard', el);
    const list = $('#playlistList', el);
    const detail = $('#playlistDetail', el);
    // Inline !important deliberately overrides legacy page/card display rules.
    [header, create, list].filter(Boolean).forEach(node => {
      node.hidden = show;
      if (show) node.style.setProperty('display', 'none', 'important');
      else { node.style.removeProperty('display'); node.hidden = false; }
    });
    if (detail) {
      detail.hidden = !show;
      if (show) detail.style.setProperty('display', 'block', 'important');
      else { detail.style.removeProperty('display'); detail.hidden = true; }
    }
    el.classList.toggle('playlist-detail-open', show);
    // A playlist is a focused, full-screen destination: hide the signed-in app header too.
    document.body.classList.toggle('playlist-fullscreen', show);
    if (show) window.scrollTo({ top: 0, behavior: 'instant' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadPlaylists() {
    loading($('#playlistList', el));
    const { data, error } = await sb.from('course_playlists')
      .select('id,course_id,title,description,thumbnail_url,created_by,is_published,created_at,courses(title)')
      .order('created_at', { ascending: false });
    if (error) { $('#playlistList', el).innerHTML = `<div class="note warn">${esc(error.message)}</div>`; return; }
    playlists = data || [];
    $('#playlistList', el).innerHTML = playlists.length
      ? `<div class="course-grid">${playlists.map(p => `<article class="course-card" data-act="openPlaylist" data-id="${esc(p.id)}" style="cursor:pointer">
          <img src="${esc(p.thumbnail_url || subjectArt(p.courses?.title))}" alt="" loading="lazy">
          <div><h3>${esc(p.title)}</h3><p>${esc(p.courses?.title || 'Course')}</p>
            <p>${esc(p.description || '')}</p>
            <div class="actions">${staff && (admin || p.created_by === me) ? `<button class="btn btn-outline-danger btn-sm" type="button" data-act="deletePlaylist" data-id="${esc(p.id)}">Delete</button>` : '<span class="fine">Tap to open playlist →</span>'}
            </div></div></article>`).join('')}</div>`
      : empty('No playlists have been created yet.');
  }

  async function openPlaylist(id) {
    selected = playlists.find(p => p.id === id);
    if (!selected) return;
    addMode = '';
    showPlaylistDetailMode(true);
    $('#playlistDetail', el).innerHTML = '<section class="card"><p>Loading playlist videos…</p></section>';
    const { data, error } = await sb.from('playlist_videos').select('*').eq('playlist_id', id).order('sort_order').order('created_at');
    if (error) { $('#playlistDetail', el).innerHTML = `<button class="playlist-back-btn" type="button" data-act="closePlaylist">← Back to playlists</button><div class="note warn">${esc(error.message)}</div>`; return; }
    videos = data || [];
    drawDetail();
    $('#playlistDetail', el).scrollIntoView({behavior:'smooth', block:'start'});
  }

  async function loadExistingLectures() {
    // RLS already limits teachers to their own lectures plus published lectures;
    // admins can see all. Do not add a client-side owner filter here.
    const q = sb.from('recorded_lectures')
      .select('id,title,subject,description,video_id,thumbnail_url,is_published,created_by,created_at')
      .order('created_at', {ascending:false});
    const { data, error } = await q;
    if (error) throw error;
    existingLectures = (data || []).filter(l => !videos.some(v => v.video_id === l.video_id));
  }

  const progressKey = id => `edusphere:playlist-progress:${me}:${id}`;
  const bookmarkKey = 'edusphere:playlist-bookmarks:' + me;
  const readProgress = id => {
    try { return JSON.parse(localStorage.getItem(progressKey(id)) || '{"completed":[],"last":""}'); }
    catch { return { completed: [], last: '' }; }
  };
  const writeProgress = (id, patch) => {
    const current = readProgress(id);
    localStorage.setItem(progressKey(id), JSON.stringify({ ...current, ...patch }));
  };
  const readBookmarks = () => {
    try { return JSON.parse(localStorage.getItem(bookmarkKey) || '[]'); }
    catch { return []; }
  };
  function markComplete(id) {
    const progress = readProgress(selected.id);
    const completed = [...new Set([...(progress.completed || []), id])];
    writeProgress(selected.id, { completed, last: id });
    drawDetail();
    toast('Lesson marked as complete.', 'good');
  }

  function drawDetail() {
    if (!selected) return;
    const own = admin || selected.created_by === me;
    const visibleVideos = videos.filter(v => staff ? (own || v.is_published) : v.is_published);
    const progress = readProgress(selected.id);
    const completed = (progress.completed || []).filter(id => visibleVideos.some(v => v.id === id));
    const doneCount = completed.length;
    const percent = visibleVideos.length ? Math.round(doneCount / visibleVideos.length * 100) : 0;
    const nextVideo = visibleVideos.find(v => !completed.includes(v.id)) || visibleVideos[0];
    const isBookmarked = readBookmarks().includes(selected.id);
    const addPanel = staff && own ? `
      <div class="actions" style="margin:14px 0"><button class="btn btn-primary" type="button" data-act="showAddOptions">＋ Add Video</button></div>
      ${addMode === 'options' ? `<div class="card" style="margin:12px 0"><h3>Add a video</h3><div class="actions">
        <button class="btn btn-soft" type="button" data-act="chooseExisting">Add Existing Video</button>
        <button class="btn btn-soft" type="button" data-act="chooseNew">Add New Video</button>
        <button class="btn btn-soft" type="button" data-act="cancelAdd">Cancel</button></div></div>` : ''}
      ${addMode === 'existing' ? existingPanel() : ''}
      ${addMode === 'new' ? newVideoPanel() : ''}
    ` : '';
    $('#playlistDetail', el).innerHTML = `<div class="playlist-detail-shell">
      <button class="playlist-back-btn" type="button" data-act="closePlaylist">← Back to playlists</button>
      <section class="playlist-watch-page">
      <div class="playlist-hero">
        <img class="playlist-hero-image" src="${esc(selected.thumbnail_url || subjectArt(selected.courses?.title))}" alt="" loading="lazy">
        <div class="playlist-hero-shade"></div>
        <div class="playlist-hero-content">
          <span class="playlist-eyebrow">EDUSPHERE COURSE PLAYLIST</span>
          <h2>${esc(selected.title)}</h2>
          <p>${esc(selected.courses?.title || 'Course')} ${selected.description ? ' · ' + esc(selected.description) : ''}</p>
          <div class="playlist-stats"><span>${visibleVideos.length} lessons</span><span>${doneCount} completed</span></div>
          <div class="playlist-progress-track"><span style="width:${percent}%"></span></div>
          <div class="playlist-progress-label">${percent}% course progress</div>
          <div class="playlist-hero-actions">
            <button class="playlist-play-btn" type="button" data-act="playPlaylist" ${nextVideo ? '' : 'disabled'}>▶ <span>${doneCount ? 'Continue learning' : 'Play'}</span></button>
            <button class="playlist-icon-btn" type="button" data-act="toggleBookmark" aria-label="${isBookmarked ? 'Remove bookmark' : 'Bookmark playlist'}" title="${isBookmarked ? 'Remove bookmark' : 'Bookmark playlist'}">${isBookmarked ? '🔖' : '♧'}</button>
            <button class="playlist-icon-btn" type="button" data-act="closePlaylist" aria-label="Close playlist" title="Back to playlists">✕</button>
          </div>
        </div>
      </div>
      ${addPanel}
      <div class="playlist-lessons-head"><div><span class="playlist-eyebrow">YOUR LEARNING PATH</span><h3>Lessons</h3></div><span class="playlist-count">${doneCount} of ${visibleVideos.length} complete</span></div>
      ${visibleVideos.length ? `<div class="playlist-lesson-list">${visibleVideos.map((v,i) => {
        const isDone = completed.includes(v.id);
        const isLast = progress.last === v.id;
        return `<article class="playlist-lesson ${isDone ? 'is-complete' : ''}">
          <button class="playlist-lesson-main" type="button" data-act="watchPlaylistVideo" data-id="${esc(v.id)}">
            <span class="playlist-lesson-number">${isDone ? '✓' : String(i+1).padStart(2,'0')}</span>
            <span class="playlist-lesson-thumb"><img src="${esc(v.thumbnail_url || ytThumb(v.video_id))}" alt="" loading="lazy"><i>▶</i></span>
            <span class="playlist-lesson-copy"><b>${esc(v.title)}</b><small>${esc(v.description || 'Video lesson')}${isLast && !isDone ? ' · Last opened' : ''}</small></span>
            <span class="playlist-lesson-status">${isDone ? 'Completed' : 'Watch'} <span>›</span></span>
          </button>
          ${!isDone ? `<button class="playlist-mark-btn" type="button" data-act="markPlaylistComplete" data-id="${esc(v.id)}">Mark complete</button>` : ''}
          ${staff && own ? `<button class="playlist-remove-btn" type="button" data-act="removePlaylistVideo" data-id="${esc(v.id)}" aria-label="Remove lesson">⋯</button>` : ''}
        </article>`;
      }).join('')}</div>` : empty('No videos have been added to this playlist yet.')}
    </section></div>`;
    const existingAddButton = $('[data-act="addExistingVideo"]', el);
    if (existingAddButton) existingAddButton.addEventListener('click', () => addExistingById(existingAddButton));
    const newForm = $('#newPlaylistVideoForm', el);
    if (newForm) newForm.addEventListener('submit', addNew);
  }

  function existingPanel() {
    return `<div class="card" style="margin:12px 0"><h3>Add Existing Video</h3>
      <p class="page-sub">Choose a lecture already saved in EduSphere’s Recorded Lectures. Its existing YouTube video and thumbnail will appear in this playlist.</p>
      <form id="existingLectureForm" class="form">
        <label>Recorded lecture<select name="lecture_id" required>${options(existingLectures.map(l => ({value:l.id,label:l.title + (l.subject ? ' · ' + l.subject : '')})), '', 'Choose an existing lecture')}</select></label>
        <div class="actions"><button class="btn btn-primary" type="button" data-act="addExistingVideo" ${existingLectures.length ? '' : 'disabled'}>Add selected video</button><button class="btn btn-soft" type="button" data-act="cancelAdd">Cancel</button></div>
        <p class="fine" id="existingVideoStatus" role="status" aria-live="polite"></p><p class="fine" data-existing-status role="status" aria-live="polite"></p>
        ${existingLectures.length ? '' : '<small>No unused recorded lectures are available for this playlist.</small>'}
      </form></div>`;
  }

  function newVideoPanel() {
    return `<div class="card" style="margin:12px 0"><h3>Add New Video</h3>
      <p class="page-sub">Use the same YouTube Unlisted link method as Recorded Lectures. Add a separate thumbnail for this video.</p>
      <form id="newPlaylistVideoForm" class="form">
        <label>Video title<input name="title" required maxlength="120"></label>
        <label>YouTube link or video ID<input name="video" required placeholder="https://youtu.be/xxxxxxxxxxx"></label>
        <label>Description<textarea name="description" maxlength="1000"></textarea></label>
        <label>Video thumbnail <small>JPG/PNG/WEBP · max 2 MB</small><input name="thumb" type="file" accept="image/jpeg,image/png,image/webp" required></label>
        <label class="check"><input name="publish" type="checkbox" checked> Publish this video to approved students</label>
        <div class="actions"><button class="btn btn-primary" type="submit">Save video in playlist</button><button class="btn btn-soft" type="button" data-act="cancelAdd">Cancel</button></div>
      </form></div>`;
  }

  async function addExistingById(button) {
    const select = $('#existingLectureForm select[name="lecture_id"]', el);
    const status = $('#existingVideoStatus', el);
    const id = select?.value || '';
    const lecture = existingLectures.find(l => l.id === id);
    if (!lecture) {
      if (status) status.textContent = 'Please select a recorded lecture first.';
      toast('Choose an existing recorded lecture.', 'bad');
      return;
    }
    if (!selected?.id) {
      if (status) status.textContent = 'Playlist not selected. Reopen it and try again.';
      return;
    }
    if (videos.some(v => v.video_id === lecture.video_id)) {
      if (status) status.textContent = 'This video is already in this playlist.';
      toast('This video is already in the playlist.', 'bad');
      return;
    }
    button.disabled = true;
    button.textContent = 'Adding video…';
    if (status) status.textContent = 'Saving video to playlist…';
    try {
      const { data, error } = await sb.from('playlist_videos').insert({
        playlist_id: selected.id, created_by: me, sort_order: videos.length,
        title: lecture.title, description: lecture.description || '', video_id: lecture.video_id,
        thumbnail_url: lecture.thumbnail_url || null, is_published: !!lecture.is_published
      }).select('id').single();
      if (error) throw error;
      if (!data?.id) throw new Error('The database did not confirm that the video was saved.');
      toast('Existing Recorded Lecture added to playlist.', 'good');
      addMode = '';
      await openPlaylist(selected.id);
    } catch (err) {
      const message = err?.message || String(err);
      if (status) status.textContent = 'Save failed: ' + message;
      fail(err, 'Could not add this recorded lecture to the playlist.');
    } finally {
      if (button.isConnected) { button.disabled = false; button.textContent = 'Add selected video'; }
    }
  }

  async function addNew(e) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    const videoId = ytId(f.get('video'));
    if (!videoId) return toast('Enter a valid YouTube link or 11-character video ID.', 'bad');
    const title = String(f.get('title') || '').trim();
    if (!title) return toast('Enter a video title.', 'bad');
    const btn = e.submitter; btn.disabled = true;
    try {
      const thumbnail_url = await uploadThumb(form.elements.thumb.files[0], me);
      const { data, error } = await sb.from('playlist_videos').insert({
        playlist_id: selected.id, created_by: me, sort_order: videos.length,
        title, description: String(f.get('description') || '').trim(), video_id: videoId,
        thumbnail_url, is_published: !!f.get('publish')
      }).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('You are not allowed to add a video to this playlist.');
      toast('New video added to playlist.', 'good');
      await openPlaylist(selected.id);
    } catch (err) { fail(err); }
    finally { btn.disabled = false; }
  }

  function watchVideo(id) {
    const v = videos.find(x => x.id === id);
    if (!v) return;
    writeProgress(selected.id, { last: id });
    openModal(`<div class="playlist-modal-title"><div><span class="playlist-eyebrow">NOW PLAYING</span><h2 id="modalTitle">${esc(v.title)}</h2></div><button class="btn btn-soft btn-sm" id="playlistExpand" type="button">⛶ Full screen</button></div>
      <div class="player playlist-player"><iframe title="${esc(v.title)}" src="https://www.youtube-nocookie.com/embed/${esc(v.video_id)}?rel=0&modestbranding=1&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen webkitallowfullscreen mozallowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
      ${v.description ? `<p class="playlist-video-description">${esc(v.description)}</p>` : ''}
      <div class="playlist-player-actions"><span>Remember to mark this lesson complete when you finish watching.</span><button class="btn btn-primary" id="playlistMarkComplete" type="button">✓ Mark as complete</button></div>`, {xl:true});
    const player = document.querySelector('#modalBody .playlist-player');
    const expand = document.querySelector('#playlistExpand');
    expand?.addEventListener('click', () => {
      const full = player.classList.toggle('playlist-player-fullscreen');
      expand.classList.toggle('playlist-expand-fixed', full);
      expand.textContent = full ? '✕ Exit full screen' : '⛶ Full screen';
    });
    document.querySelector('#playlistMarkComplete')?.addEventListener('click', () => {
      markComplete(v.id);
      document.querySelector('#modalDlg')?.close();
    });
  }

  await loadPlaylists();
  actions(el, {
    openPlaylist: ({id}) => openPlaylist(id),
    closePlaylist: () => { selected = null; videos = []; $('#playlistDetail', el).innerHTML = ''; showPlaylistDetailMode(false); },
    showAddOptions: () => { addMode = 'options'; drawDetail(); },
    chooseExisting: async () => {
      addMode = 'existing'; existingLectures = []; drawDetail();
      const panel = $('#playlistDetail', el);
      const hint = document.createElement('p'); hint.className = 'page-sub'; hint.textContent = 'Loading available recorded lectures…';
      const form = panel.querySelector('#existingLectureForm');
      if (form) form.before(hint);
      try { await loadExistingLectures(); drawDetail(); }
      catch (err) { hint.textContent = err?.message || 'Could not load recorded lectures.'; hint.className = 'note warn'; }
    },
    chooseNew: () => { addMode = 'new'; drawDetail(); },
    cancelAdd: () => { addMode = ''; drawDetail(); },
    watchPlaylistVideo: ({id}) => watchVideo(id),
    playPlaylist: () => {
      const progress = readProgress(selected.id);
      const available = videos.filter(v => staff ? (admin || selected.created_by === me || v.is_published) : v.is_published);
      const next = available.find(v => !(progress.completed || []).includes(v.id)) || available[0];
      if (next) watchVideo(next.id);
    },
    markPlaylistComplete: ({id}) => markComplete(id),
    toggleBookmark: () => {
      const current = readBookmarks();
      const next = current.includes(selected.id) ? current.filter(x => x !== selected.id) : [...current, selected.id];
      localStorage.setItem(bookmarkKey, JSON.stringify(next));
      drawDetail();
      toast(next.includes(selected.id) ? 'Playlist bookmarked.' : 'Bookmark removed.', 'good');
    },
    removePlaylistVideo: async ({id}) => {
      if (!await confirmDialog({title:'Remove this video from the playlist?', text:'The original Recorded Lecture will remain in EduSphere.', confirm:'Remove video'})) return;
      const {error} = await sb.from('playlist_videos').delete().eq('id', id);
      if (error) return fail(error);
      toast('Video removed from playlist.', 'good');
      await openPlaylist(selected.id);
    },
    deletePlaylist: async ({id}) => {
      const p = playlists.find(x => x.id === id);
      if (!await confirmDialog({title:'Delete this playlist?', text:`"${p?.title || 'Playlist'}" and its playlist entries will be deleted. Original Recorded Lectures will remain unchanged.`, confirm:'Delete playlist'})) return;
      const {error} = await sb.from('course_playlists').delete().eq('id', id);
      if (error) return fail(error);
      if (selected?.id === id) { selected = null; $('#playlistDetail', el).innerHTML = ''; showPlaylistDetailMode(false); }
      toast('Playlist deleted.', 'good');
      await loadPlaylists();
    }
  });

}
