// Signed-in shell: sidebar, topbar and role based view routing.
import { state, $, $$, esc, initials, closeModal } from './core.js';
import { svg, errBox, loading } from './ui.js';
import { studentDashboard, profileView } from './student.js';
import { adminDashboard, teacherDashboard, studentsView, teachersView, adminsView, auditView } from './admin.js?v=20261119-second-admin';
import { coursesView } from './courses.js?v=20261120-gallery-upload-2';
import { lecturesView } from './lectures.js';
import { playlistsView } from './playlists.js?v=20261204-playlist-fullscreen-final';
import { materialsView } from './materials.js';
import { classesView } from './classes.js?v=20261119-classroom-record';
import { recorderView, stopRecording, isRecording } from './recorder.js';

const NAV = {
  student: [['dashboard', 'Dashboard', 'home'], ['courses', 'My Courses', 'book'], ['classes', 'Live Classes', 'live'], ['lectures', 'Recorded Lectures', 'play'], ['playlists', 'Course Playlists', 'list'], ['materials', 'Study Materials', 'doc'], ['profile', 'My Profile', 'user']],
  teacher: [['dashboard', 'Dashboard', 'home'], ['courses', 'My Courses', 'book'], ['materials', 'Study Materials', 'doc'], ['lectures', 'Recorded Lectures', 'play'], ['playlists', 'Course Playlists', 'list'], ['classes', 'Live Classes', 'live'], ['recorder', 'Record Screen', 'rec'], ['profile', 'My Profile', 'user']],
  admin: [['dashboard', 'Dashboard', 'home'], ['students', 'Students', 'users'], ['teachers', 'Teachers', 'user'], ['admins', 'Administrators', 'shield'], ['courses', 'Courses & Subjects', 'book'], ['materials', 'Study Materials', 'doc'], ['lectures', 'Recorded Lectures', 'play'], ['playlists', 'Course Playlists', 'list'], ['classes', 'Live Classes', 'live'], ['audit', 'Audit Log', 'list'], ['profile', 'My Profile', 'shield']],
};
const VIEWS = {
  dashboard: () => ({ student: studentDashboard, teacher: teacherDashboardLite, admin: adminDashboard })[state.profile.role],
  students: () => studentsView, teachers: () => teachersView, admins: () => adminsView, audit: () => auditView,
  courses: () => coursesView, lectures: () => lecturesView, playlists: () => playlistsView, materials: () => materialsView,
  classes: () => classesView, recorder: () => recorderView, profile: () => profileView,
};

// Teacher dashboard: real counts of their own content + shortcuts.
const teacherDashboardLite = (el, ctx) => teacherDashboard(el, ctx);

let token = 0, current = null;
let detachedPublicSite = null;
const sidebar = () => $('#sidebar');

export function mountPortal() {
  const p = state.profile;
  document.body.dataset.view = 'app';
  document.documentElement.classList.add('edusphere-app');
  const publicSite = $('#site');
  if (publicSite && publicSite.isConnected) {
    detachedPublicSite = publicSite;
    publicSite.remove();
  }
  $('#app').hidden = false;
  $('#app').style.setProperty('display', 'block', 'important');
  $('#avatar').textContent = initials(p.full_name);
  $('#whoName').textContent = ' ' + (p.full_name || p.role);
  $('#sideNav').innerHTML = NAV[p.role].map(([id, label, ic]) => `<button type="button" data-nav="${id}">${svg(ic, 22)}<span>${esc(label)}</span></button>`).join('');
  go('dashboard');
  window.scrollTo(0, 0);
}

export function unmountPortal() {
  document.body.classList.remove('playlist-fullscreen');
  token++; if (isRecording()) stopRecording(true);
  closeModal(); $('#confirmDlg').open && $('#confirmDlg').close();
  closeSidebar();
  $('#view').innerHTML = ''; $('#sideNav').innerHTML = ''; $('#whoName').textContent = ''; $('#avatar').textContent = '';
  document.body.dataset.view = 'site';
  document.documentElement.classList.remove('edusphere-app');
  $('#app').hidden = true; $('#app').style.display = 'none';
  if (detachedPublicSite && !detachedPublicSite.isConnected) {
    $('#app').before(detachedPublicSite);
  }
  detachedPublicSite = null;
  window.scrollTo(0, 0);
}

export async function go(id) {
  if (!state.profile) return;
  if (current === 'recorder' && id !== 'recorder' && isRecording() && !confirm('A recording is in progress. Leave this page and stop recording?')) return;
  if (current === 'recorder' && id !== 'recorder') stopRecording(true);
  // Always restore the normal EduSphere shell before rendering another section.
  // This prevents the focused playlist screen styles from leaking into Dashboard.
  document.body.classList.remove('playlist-fullscreen');
  current = id; const my = ++token;
  $$('#sideNav button').forEach(b => { if (b.dataset.nav === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  closeSidebar();
  const el = $('#view');
  // fresh node each time so old event listeners disappear
  const fresh = el.cloneNode(false); el.replaceWith(fresh);
  loading(fresh);
  try {
    const render = VIEWS[id]?.();
    if (!render) throw new Error('This page is not available for your role.');
    await render(fresh, { go });
    if (my !== token) return;
  } catch (e) {
    if (my === token) fresh.innerHTML = errBox(e);
  }
  fresh.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

function openSidebar() { sidebar().classList.add('open'); $('#scrim').hidden = false; $('#hamb').setAttribute('aria-expanded', 'true'); }
export function closeSidebar() { sidebar().classList.remove('open'); $('#scrim').hidden = true; $('#hamb').setAttribute('aria-expanded', 'false'); }

export function initPortal() {
  $('#sideNav').addEventListener('click', e => { const b = e.target.closest('[data-nav]'); if (b) go(b.dataset.nav); });
  $('#sideBrand').addEventListener('click', e => { e.preventDefault(); go('dashboard'); });
  $('#hamb').addEventListener('click', () => sidebar().classList.contains('open') ? closeSidebar() : openSidebar());
  $('#scrim').addEventListener('click', closeSidebar);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSidebar(); });
}
