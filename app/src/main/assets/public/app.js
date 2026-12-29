const statusPill = document.getElementById('connection-status');
const statusDetail = document.getElementById('connection-detail');
const settingsButton = document.getElementById('settings-button');
const settingsDrawer = document.getElementById('settings-drawer');
const closeSettingsButton = document.getElementById('close-settings');
const authLoading = document.getElementById('auth-loading');
const loginForm = document.getElementById('login-form');
const loginButton = document.getElementById('login-button');
const loginError = document.getElementById('login-error');
const setupHint = document.getElementById('setup-hint');
const lecturerControls = document.getElementById('lecturer-controls');
const lecturerName = document.getElementById('lecturer-name');
const dashboardLink = document.getElementById('dashboard-link');
const startSessionButton = document.getElementById('start-session');
const endSessionButton = document.getElementById('end-session');
const logoutButton = document.getElementById('logout-button');
const uiToast = document.getElementById('ui-toast');
const qrSurface = document.getElementById('qr-surface');
const dashboardLoginRequested = new URLSearchParams(location.search).get('login') === 'dashboard';
const sessionQr = document.getElementById('session-qr');
const sessionEmpty = document.getElementById('session-empty');
const sessionHeading = document.getElementById('session-heading');
const sessionSubtitle = document.getElementById('session-subtitle');
const joinLink = document.getElementById('join-link');
const scanLink = document.getElementById('scan-link');
const sessionEmptyCopy = document.getElementById('session-empty-copy');
const offlineJoinHelp = document.getElementById('offline-join-help');
const offlineJoinAddress = document.getElementById('offline-join-address');
const copyOfflineAddressButton = document.getElementById('copy-offline-address');
const emptyStartSessionButton = document.getElementById('empty-start-session');
const requestPanel = document.getElementById('request-panel');
const requestList = document.getElementById('request-list');
const requestLive = document.getElementById('request-live');
const requestNext = document.getElementById('request-next');
const requestStop = document.getElementById('request-stop');
const requestError = document.getElementById('request-error');

let toastTimeout;
let currentSession = { active: false, session: null };
let offlineBaseUrl = '';
let lecturerSignedIn = false;
let requestsInFlight = false;
let requestsQueued = false;

function renderMode() {
  const active = Boolean(currentSession.active && currentSession.session);

  document.body.dataset.mode = 'offline';
  scanLink.hidden = true;
  offlineJoinHelp.hidden = active;
  offlineJoinAddress.textContent = offlineBaseUrl || 'Detecting Wi-Fi address…';
  emptyStartSessionButton.hidden = active;
}

function setStatus(state, label, detail) {
  statusPill.className = `status-pill is-${state}`;
  statusPill.textContent = label;
  statusDetail.textContent = detail;
  document.body.dataset.connection = state;
}

async function readError(response) {
  try {
    const body = await response.json();
    return body.error ?? 'The request could not be completed.';
  } catch {
    return 'The request could not be completed.';
  }
}

function showToast(message) {
  uiToast.textContent = message;
  uiToast.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    uiToast.hidden = true;
  }, 4200);
}

function hideToast() {
  uiToast.hidden = true;
  clearTimeout(toastTimeout);
}

function renderSession(data) {
  currentSession = data;
  renderMode();
  const active = Boolean(data.active && data.session);

  sessionQr.hidden = !active;
  sessionEmpty.hidden = active;
  qrSurface.setAttribute('aria-label', active ? 'Active UniCast classroom session' : 'No active classroom session');

  if (active) {
    sessionQr.src = data.session.qrCode;
    sessionHeading.textContent = 'Scan Here...';
    sessionSubtitle.textContent = 'Join the session';
    joinLink.href = data.session.joinUrl;
    joinLink.hidden = false;
  } else {
    sessionQr.removeAttribute('src');
    sessionHeading.textContent = 'Waiting for a session';
    sessionEmptyCopy.textContent = 'Offline Wi-Fi is ready. Sign in and start a new session to display the QR code.';
    sessionSubtitle.textContent = 'No internet is needed. Keep the laptop on the same Wi-Fi as the phones.';
    joinLink.hidden = true;
    scanLink.hidden = true;
  }

  renderLecturerSession();
}

function renderLecturerSession() {
  const active = Boolean(currentSession.active && currentSession.session);
  startSessionButton.hidden = active;
  endSessionButton.hidden = !active;
}

async function fetchSession() {
  const response = await fetch('/api/session/public', { cache: 'no-store' });

  if (!response.ok) {
    throw new Error('The session status could not be loaded.');
  }

  renderSession(await response.json());
}

function hideRequestPanel() {
  requestPanel.hidden = true;
  requestError.hidden = true;
}

function formatFileSize(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10240 ? 1 : 0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRequestTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function isVideoExt(ext) {
  return ext === '.mp4' || ext === '.webm';
}

function isAudioExt(ext) {
  return ext === '.mp3' || ext === '.wav' || ext === '.m4a' || ext === '.ogg';
}

function formatPageLabel(file) {
  const ext = String(file.extension ?? '').toLowerCase();
  const count = Number(file.pageCount);
  if (isVideoExt(ext)) return 'Video';
  if (isAudioExt(ext)) return 'Audio';
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') return '1 image';
  if (ext === '.html') return 'Web slide';
  if (Number.isInteger(count) && count > 0) {
    return `${count} ${count === 1 ? 'page' : 'pages'}`;
  }
  if (ext === '.ppt' || ext === '.pptx') return 'PowerPoint deck';
  return 'Document';
}

const requestPreviewPages = new Map();
let activePreviewState = null;

function thumbnailPageUrl(baseUrl, page) {
  if (!baseUrl) return '';
  if (!page || page <= 1) return baseUrl;
  return `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}page=${page}`;
}

function stopPreviewModalMedia(modal) {
  if (!modal) return;
  const vid = modal.querySelector('#thumb-modal-video');
  const aud = modal.querySelector('#thumb-modal-audio');
  if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); }
  if (aud) { aud.pause(); aud.removeAttribute('src'); aud.load(); }
}

function updatePreviewModal() {
  const modal = document.getElementById('request-thumb-modal');
  if (!modal || !activePreviewState) return;
  const { request, pageCount, typeLabel, pageLabel, sizeLabel } = activePreviewState;
  const ext = String(request.file.extension ?? '').toLowerCase();
  const page = activePreviewState.page;
  const img = modal.querySelector('#thumb-modal-img');
  const vid = modal.querySelector('#thumb-modal-video');
  const audWrap = modal.querySelector('#thumb-modal-audio-wrap');
  const aud = modal.querySelector('#thumb-modal-audio');
  const nav = modal.querySelector('#thumb-modal-nav');
  const prevBtn = modal.querySelector('#thumb-modal-prev');
  const nextBtn = modal.querySelector('#thumb-modal-next');
  const status = modal.querySelector('#thumb-modal-page-status');

  modal.querySelector('#thumb-modal-title').textContent = request.file.name;
  modal.querySelector('#thumb-modal-sub').textContent = `${request.student.name} · ${typeLabel} · ${pageLabel} · ${sizeLabel}`;

  stopPreviewModalMedia(modal);
  img.hidden = true;
  vid.hidden = true;
  audWrap.hidden = true;

  if (isVideoExt(ext)) {
    vid.hidden = false;
    vid.src = request.file.thumbnailUrl;
    nav.hidden = true;
  } else if (isAudioExt(ext)) {
    audWrap.hidden = false;
    aud.src = request.file.thumbnailUrl;
    nav.hidden = true;
  } else {
    img.hidden = false;
    img.src = thumbnailPageUrl(request.file.thumbnailUrl, page);
    if (pageCount > 1) {
      nav.hidden = false;
      status.textContent = `Page ${page} of ${pageCount}`;
      prevBtn.disabled = page <= 1;
      nextBtn.disabled = page >= pageCount;
    } else {
      nav.hidden = true;
    }
  }
}

function openThumbnailPreview(request, pageCount, typeLabel, pageLabel, sizeLabel, startPage = 1) {
  let modal = document.getElementById('request-thumb-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'request-thumb-modal';
    modal.className = 'request-thumb-modal';
    modal.innerHTML = `
      <div class="request-thumb-modal-card" role="dialog" aria-modal="true">
        <div class="request-thumb-modal-head">
          <div><strong id="thumb-modal-title"></strong><span id="thumb-modal-sub"></span></div>
          <button id="thumb-modal-close" type="button" class="pill-button is-quiet">Close</button>
        </div>
        <div class="request-thumb-modal-body">
          <img id="thumb-modal-img" alt="Document preview" hidden>
          <video id="thumb-modal-video" class="thumb-modal-video" controls playsinline hidden></video>
          <div id="thumb-modal-audio-wrap" class="thumb-modal-audio-wrap" hidden>
            <div class="presentation-audio-icon" aria-hidden="true">♪</div>
            <audio id="thumb-modal-audio" controls></audio>
          </div>
        </div>
        <div class="request-thumb-modal-foot">
          <div id="thumb-modal-nav" class="request-thumb-modal-nav">
            <button id="thumb-modal-prev" type="button" class="pill-button is-quiet">‹ Prev</button>
            <span id="thumb-modal-page-status" class="request-thumb-modal-status">Page 1 of 1</span>
            <button id="thumb-modal-next" type="button" class="pill-button is-quiet">Next ›</button>
          </div>
          <div class="request-thumb-modal-actions">
            <button id="thumb-modal-accept" type="button" class="moderation-preview is-accept">Accept</button>
            <button id="thumb-modal-reject" type="button" class="moderation-preview is-reject">Reject</button>
          </div>
        </div>
      </div>
    `;
    const closeModal = () => {
      stopPreviewModalMedia(modal);
      modal.hidden = true;
    };
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeModal();
    });
    modal.querySelector('#thumb-modal-close').addEventListener('click', closeModal);
    modal.querySelector('#thumb-modal-prev').addEventListener('click', () => {
      if (!activePreviewState || activePreviewState.page <= 1) return;
      activePreviewState.page -= 1;
      requestPreviewPages.set(activePreviewState.request.id, activePreviewState.page);
      updatePreviewModal();
    });
    modal.querySelector('#thumb-modal-next').addEventListener('click', () => {
      if (!activePreviewState || activePreviewState.page >= activePreviewState.pageCount) return;
      activePreviewState.page += 1;
      requestPreviewPages.set(activePreviewState.request.id, activePreviewState.page);
      updatePreviewModal();
    });
    modal.querySelector('#thumb-modal-accept').addEventListener('click', () => {
      if (!activePreviewState) return;
      const reqId = activePreviewState.request.id;
      const btns = [modal.querySelector('#thumb-modal-accept'), modal.querySelector('#thumb-modal-reject')];
      closeModal();
      void moderateRequest(reqId, 'accept', btns);
    });
    modal.querySelector('#thumb-modal-reject').addEventListener('click', () => {
      if (!activePreviewState) return;
      const reqId = activePreviewState.request.id;
      const btns = [modal.querySelector('#thumb-modal-accept'), modal.querySelector('#thumb-modal-reject')];
      closeModal();
      void moderateRequest(reqId, 'reject', btns);
    });
    document.addEventListener('keydown', (event) => {
      if (modal.hidden || !activePreviewState) return;
      if (event.key === 'Escape') {
        closeModal();
      } else if (event.key === 'ArrowLeft' && activePreviewState.page > 1) {
        activePreviewState.page -= 1;
        requestPreviewPages.set(activePreviewState.request.id, activePreviewState.page);
        updatePreviewModal();
      } else if (event.key === 'ArrowRight' && activePreviewState.page < activePreviewState.pageCount) {
        activePreviewState.page += 1;
        requestPreviewPages.set(activePreviewState.request.id, activePreviewState.page);
        updatePreviewModal();
      }
    });
    document.body.append(modal);
  }

  modal.querySelector('#thumb-modal-accept').disabled = false;
  modal.querySelector('#thumb-modal-reject').disabled = false;
  activePreviewState = {
    request,
    pageCount: Math.max(1, pageCount),
    typeLabel,
    pageLabel,
    sizeLabel,
    page: Math.min(Math.max(1, startPage), Math.max(1, pageCount))
  };
  updatePreviewModal();
  modal.hidden = false;
}

function buildRequestItem(request) {
  const item = document.createElement('li');
  item.className = 'request-item';

  const ext = String(request.file.extension ?? '').toLowerCase();
  const typeLabel = request.file.typeLabel || ext.replace(/^\./, '').toUpperCase() || 'FILE';
  const isMultiPageType = ext === '.pdf' || ext === '.ppt' || ext === '.pptx';
  const pageCount = isMultiPageType && Number.isInteger(Number(request.file.pageCount)) && Number(request.file.pageCount) > 0
    ? Number(request.file.pageCount)
    : 1;
  const pageLabel = formatPageLabel(request.file);
  const sizeLabel = formatFileSize(request.file.sizeBytes);
  const deviceLabel = request.student.deviceType === 'phone' ? 'Phone' : 'Laptop';
  const timeLabel = formatRequestTime(request.createdAt);

  const thumb = document.createElement('div');
  thumb.className = `request-thumb is-type-${typeLabel.toLowerCase()}`;

  if (request.file.thumbnailUrl && isVideoExt(ext)) {
    const vid = document.createElement('video');
    vid.className = 'request-thumb-img';
    vid.src = `${request.file.thumbnailUrl}#t=0.5`;
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'metadata';
    const playTag = document.createElement('span');
    playTag.className = 'request-thumb-media-badge';
    playTag.textContent = `▶ ${typeLabel}`;
    thumb.title = 'Click to preview video';
    thumb.classList.add('is-clickable');
    thumb.addEventListener('click', () => {
      openThumbnailPreview(request, 1, typeLabel, pageLabel, sizeLabel, 1);
    });
    thumb.append(vid, playTag);
  } else if (request.file.thumbnailUrl && isAudioExt(ext)) {
    const badge = document.createElement('span');
    badge.className = 'request-thumb-fallback';
    badge.textContent = `♪ ${typeLabel}`;
    thumb.title = 'Click to listen before accepting';
    thumb.classList.add('is-clickable');
    thumb.addEventListener('click', () => {
      openThumbnailPreview(request, 1, typeLabel, pageLabel, sizeLabel, 1);
    });
    thumb.append(badge);
  } else if (request.file.thumbnailUrl) {
    let currentPage = Math.min(pageCount, Math.max(1, requestPreviewPages.get(request.id) ?? 1));
    const img = document.createElement('img');
    img.className = 'request-thumb-img';
    img.src = thumbnailPageUrl(request.file.thumbnailUrl, currentPage);
    img.alt = `Preview of ${request.file.name}, page ${currentPage}`;
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      thumb.replaceChildren();
      const fallback = document.createElement('span');
      fallback.className = 'request-thumb-fallback';
      fallback.textContent = typeLabel;
      thumb.append(fallback);
    });
    thumb.title = pageCount > 1
      ? 'Use ‹ › to flip pages or click to inspect full preview'
      : 'Click to enlarge preview';
    thumb.classList.add('is-clickable');
    img.addEventListener('click', () => {
      openThumbnailPreview(request, pageCount, typeLabel, pageLabel, sizeLabel, currentPage);
    });
    thumb.append(img);

    if (pageCount > 1) {
      const pager = document.createElement('div');
      pager.className = 'request-thumb-pager';
      const prev = document.createElement('button');
      prev.type = 'button';
      prev.className = 'request-thumb-nav';
      prev.textContent = '‹';
      prev.setAttribute('aria-label', 'Previous page preview');
      const label = document.createElement('span');
      label.className = 'request-thumb-page';
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'request-thumb-nav';
      next.textContent = '›';
      next.setAttribute('aria-label', 'Next page preview');

      const syncThumbPage = () => {
        requestPreviewPages.set(request.id, currentPage);
        img.src = thumbnailPageUrl(request.file.thumbnailUrl, currentPage);
        img.alt = `Preview of ${request.file.name}, page ${currentPage}`;
        label.textContent = `${currentPage}/${pageCount}`;
        prev.disabled = currentPage <= 1;
        next.disabled = currentPage >= pageCount;
      };

      prev.addEventListener('click', (event) => {
        event.stopPropagation();
        if (currentPage > 1) {
          currentPage -= 1;
          syncThumbPage();
        }
      });
      next.addEventListener('click', (event) => {
        event.stopPropagation();
        if (currentPage < pageCount) {
          currentPage += 1;
          syncThumbPage();
        }
      });
      label.addEventListener('click', (event) => {
        event.stopPropagation();
        openThumbnailPreview(request, pageCount, typeLabel, pageLabel, sizeLabel, currentPage);
      });

      syncThumbPage();
      pager.append(prev, label, next);
      thumb.append(pager);
    }
  } else {
    const fallback = document.createElement('span');
    fallback.className = 'request-thumb-fallback';
    fallback.textContent = typeLabel;
    thumb.append(fallback);
  }

  const copy = document.createElement('div');
  copy.className = 'request-item-copy';

  const headRow = document.createElement('div');
  headRow.className = 'request-item-student-row';
  const name = document.createElement('strong');
  name.textContent = request.student.name;
  const studentMeta = document.createElement('span');
  studentMeta.className = 'request-student-meta';
  studentMeta.textContent = timeLabel ? `${deviceLabel} · ${timeLabel}` : deviceLabel;
  headRow.append(name, studentMeta);

  const file = document.createElement('span');
  file.className = 'request-file-title';
  file.textContent = request.file.name;
  file.title = request.file.name;

  const details = document.createElement('div');
  details.className = 'request-file-details';

  const typeChip = document.createElement('span');
  typeChip.className = `request-detail-chip is-type is-type-${typeLabel.toLowerCase()}`;
  typeChip.textContent = typeLabel;

  const pageChip = document.createElement('span');
  pageChip.className = 'request-detail-chip';
  pageChip.textContent = pageLabel;

  const sizeChip = document.createElement('span');
  sizeChip.className = 'request-detail-chip';
  sizeChip.textContent = sizeLabel;

  details.append(typeChip, pageChip, sizeChip);
  copy.append(headRow, file, details);

  const actions = document.createElement('div');
  actions.className = 'request-item-actions';
  if (request.file.thumbnailUrl && isVideoExt(ext)) {
    const vid = document.createElement('video');
    vid.className = 'request-thumb-img';
    vid.src = `${request.file.thumbnailUrl}#t=0.5`;
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'metadata';
    const playTag = document.createElement('span');
    playTag.className = 'request-thumb-media-badge';
    playTag.textContent = `▶ ${typeLabel}`;
    thumb.title = 'Click to preview video';
    thumb.classList.add('is-clickable');
    thumb.addEventListener('click', () => {
      openThumbnailPreview(request, 1, typeLabel, pageLabel, sizeLabel, 1);
    });
    thumb.append(vid, playTag);
  } else if (request.file.thumbnailUrl && isAudioExt(ext)) {
    const badge = document.createElement('span');
    badge.className = 'request-thumb-fallback';
    badge.textContent = `♪ ${typeLabel}`;
    thumb.title = 'Click to listen before accepting';
    thumb.classList.add('is-clickable');
    thumb.addEventListener('click', () => {
      openThumbnailPreview(request, 1, typeLabel, pageLabel, sizeLabel, 1);
    });
    thumb.append(badge);
  } else if (request.file.thumbnailUrl) {
    const previewBtn = document.createElement('button');
    previewBtn.className = 'moderation-preview is-view';
    previewBtn.type = 'button';
    previewBtn.textContent = 'Preview';
    previewBtn.setAttribute('aria-label', `Preview ${request.file.name}`);
    previewBtn.addEventListener('click', () => {
      const activePage = Math.min(pageCount, Math.max(1, requestPreviewPages.get(request.id) ?? 1));
      openThumbnailPreview(request, pageCount, typeLabel, pageLabel, sizeLabel, activePage);
    });
    actions.append(previewBtn);
  }
  const accept = document.createElement('button');
  accept.className = 'moderation-preview is-accept';
  accept.type = 'button';
  accept.textContent = 'Accept';
  accept.setAttribute('aria-label', `Accept ${request.student.name}`);
  const reject = document.createElement('button');
  reject.className = 'moderation-preview is-reject';
  reject.type = 'button';
  reject.textContent = 'Reject';
  reject.setAttribute('aria-label', `Reject ${request.student.name}`);
  accept.addEventListener('click', () => void moderateRequest(request.id, 'accept', [accept, reject]));
  reject.addEventListener('click', () => void moderateRequest(request.id, 'reject', [accept, reject]));
  actions.append(accept, reject);

  item.append(thumb, copy, actions);
  return item;
}

function renderRequests(data) {
  const pending = Array.isArray(data.pendingRequests) ? data.pendingRequests : [];
  const live = data.livePresentation ?? null;
  const next = (data.approvedQueue ?? []).find((request) => request.queueStatus === 'next') ?? null;
  const actionable = Boolean(data.active) && (pending.length > 0 || live);

  requestPanel.hidden = !actionable;

  if (!actionable) {
    return;
  }

  requestList.replaceChildren(...pending.map(buildRequestItem));
  requestLive.hidden = !live;
  requestLive.textContent = live ? `Live: ${live.student.name} · ${live.file.name}` : '';
  requestStop.hidden = !live;
  requestNext.hidden = !next;
  requestNext.textContent = next ? `Next up: ${next.student.name} · ${next.file.name}` : '';
}

async function refreshRequests() {
  if (!lecturerSignedIn) {
    hideRequestPanel();
    return;
  }
  if (requestsInFlight) {
    requestsQueued = true;
    return;
  }

  requestsInFlight = true;

  try {
    const response = await fetch('/api/dashboard', { cache: 'no-store' });

    if (response.status === 401) {
      lecturerSignedIn = false;
      hideRequestPanel();
      return;
    }
    if (!response.ok) {
      return;
    }

    renderRequests(await response.json());
  } catch {
    // Keep the last known requests; the next refresh or socket event retries.
  } finally {
    requestsInFlight = false;
    if (requestsQueued) {
      requestsQueued = false;
      void refreshRequests();
    }
  }
}

async function moderateRequest(requestId, action, buttons) {
  buttons.forEach((button) => {
    button.disabled = true;
  });
  requestError.hidden = true;

  try {
    const response = await fetch(`/api/presentation/requests/${encodeURIComponent(requestId)}/${action}`, {
      method: 'POST'
    });

    if (response.status === 401) {
      lecturerSignedIn = false;
      hideRequestPanel();
      return;
    }
    if (!response.ok) {
      throw new Error(await readError(response));
    }

    await refreshRequests();

    if (action === 'accept') {
      void window.startPresentationView?.();
    }
  } catch (error) {
    buttons.forEach((button) => {
      button.disabled = false;
    });
    requestError.textContent = error.message;
    requestError.hidden = false;
  }
}

function showLogin(configured) {
  authLoading.hidden = true;
  settingsButton.hidden = false;
  lecturerControls.hidden = true;
  dashboardLink.hidden = true;
  loginForm.hidden = false;
  setupHint.hidden = configured;
  document.getElementById('lecturer-username').disabled = !configured;
  document.getElementById('lecturer-password').disabled = !configured;
  loginButton.disabled = !configured;
  loginButton.textContent = configured ? 'Sign in securely' : 'Lecturer setup required';
}

async function loadLecturerState() {
  authLoading.hidden = false;
  loginForm.hidden = true;
  lecturerControls.hidden = true;
  dashboardLink.hidden = true;
  setupHint.hidden = true;

  try {
    const response = await fetch('/api/auth/session', { cache: 'no-store' });

    if (!response.ok) {
      throw new Error(await readError(response));
    }

    const { authenticated, lecturer, configured } = await response.json();

    if (authenticated) {
      if (dashboardLoginRequested) {
        location.assign('/dashboard');
        return;
      }

      lecturerSignedIn = true;
      lecturerName.textContent = lecturer.username;
      authLoading.hidden = true;
      settingsButton.hidden = true;
      lecturerControls.hidden = false;
      dashboardLink.hidden = false;
      renderLecturerSession();

      if (settingsDrawer.open) {
        settingsDrawer.close();
      }
      void refreshRequests();
      void window.syncLecturerControls?.();
      return;
    }

    lecturerSignedIn = false;
    hideRequestPanel();
    showLogin(configured);
  } catch (error) {
    authLoading.textContent = error.message;
  }
}

async function checkServer() {
  setStatus('checking', 'Checking server connection', 'Contacting the UniCast API.');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    const response = await fetch('/api/health', {
      cache: 'no-store',
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Health check returned ${response.status}`);
    }

    const health = await response.json();

    if (health.status !== 'ok') {
      throw new Error('The server did not report a healthy UniCast state');
    }

    offlineBaseUrl = health.publicBaseUrl || location.origin;
    renderMode();
    renderSession(currentSession);
    setStatus(
      'online',
      'Offline Wi-Fi ready',
      'Connected on this Wi-Fi. No internet is needed. Keep the lecturer laptop and server running.'
    );
  } catch {
    setStatus(
      'offline',
      'Server disconnected',
      'Check the Wi-Fi connection and keep the lecturer laptop and UniCast server running. Reconnecting automatically.'
    );
  } finally {
    clearTimeout(timeout);
  }
}

settingsButton.addEventListener('click', () => {
  settingsDrawer.showModal();
  loadLecturerState();
});

emptyStartSessionButton.addEventListener('click', () => {
  if (lecturerSignedIn) {
    startSessionButton.click();
    return;
  }

  settingsDrawer.showModal();
  loadLecturerState();
});

copyOfflineAddressButton.addEventListener('click', async () => {
  const activeSession = currentSession.active && currentSession.session ? currentSession.session : null;
  const linkToCopy = activeSession ? activeSession.joinUrl : offlineBaseUrl;

  if (!linkToCopy) {
    return;
  }

  try {
    await navigator.clipboard.writeText(linkToCopy);
    copyOfflineAddressButton.textContent = 'Copied';
  } catch {
    window.prompt('Copy this join link:', linkToCopy);
  }
  setTimeout(() => {
    copyOfflineAddressButton.textContent = 'Copy';
  }, 1800);
});

closeSettingsButton.addEventListener('click', () => settingsDrawer.close());

settingsDrawer.addEventListener('click', (event) => {
  if (event.target !== settingsDrawer) {
    return;
  }

  const bounds = settingsDrawer.getBoundingClientRect();
  const outside = event.clientX < bounds.left || event.clientX > bounds.right
    || event.clientY < bounds.top || event.clientY > bounds.bottom;

  if (outside) {
    settingsDrawer.close();
  }
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginButton.disabled = true;
  loginError.hidden = true;

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: document.getElementById('lecturer-username').value,
        password: document.getElementById('lecturer-password').value
      })
    });

    if (!response.ok) {
      loginError.textContent = await readError(response);
      loginError.hidden = false;
      return;
    }

    document.getElementById('lecturer-password').value = '';
    await loadLecturerState();
  } catch {
    loginError.textContent = 'The server could not be reached. Try again.';
    loginError.hidden = false;
  } finally {
    loginButton.disabled = false;
  }
});

startSessionButton.addEventListener('click', async () => {
  startSessionButton.disabled = true;
  endSessionButton.disabled = true;
  hideToast();

  try {
    const response = await fetch('/api/session/start', { method: 'POST' });

    if (!response.ok) {
      throw new Error(await readError(response));
    }

    renderSession(await response.json());
  } catch (error) {
    showToast(error.message);
  } finally {
    startSessionButton.disabled = false;
    endSessionButton.disabled = false;
  }
});

endSessionButton.addEventListener('click', async () => {
  startSessionButton.disabled = true;
  endSessionButton.disabled = true;
  hideToast();

  try {
    const response = await fetch('/api/session/end', { method: 'POST' });

    if (!response.ok) {
      throw new Error(await readError(response));
    }

    renderSession(await response.json());
  } catch (error) {
    showToast(error.message);
  } finally {
    startSessionButton.disabled = false;
    endSessionButton.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  hideToast();

  try {
    const response = await fetch('/api/auth/logout', { method: 'POST' });

    if (!response.ok) {
      throw new Error(await readError(response));
    }

    await loadLecturerState();
  } catch (error) {
    showToast(error.message);
  } finally {
    logoutButton.disabled = false;
  }
});

requestStop.addEventListener('click', async () => {
  if (typeof window.openEndPresentationModal === 'function') {
    window.openEndPresentationModal();
    return;
  }
  requestStop.disabled = true;
  requestError.hidden = true;

  try {
    const response = await fetch('/api/presentation/stop', { method: 'POST' });

    if (response.status === 401) {
      lecturerSignedIn = false;
      hideRequestPanel();
      return;
    }
    if (!response.ok) {
      throw new Error(await readError(response));
    }

    await refreshRequests();
  } catch (error) {
    requestError.textContent = error.message;
    requestError.hidden = false;
  } finally {
    requestStop.disabled = false;
  }
});

fetchSession().catch(() => {
  sessionHeading.textContent = 'Session status unavailable';
  sessionSubtitle.textContent = 'The server will be checked again automatically.';
});

if (window.io) {
  const socket = window.io();
  socket.on('session:updated', (data) => {
    renderSession(data);
    if (lecturerSignedIn) {
      void refreshRequests();
    }
  });
  socket.on('student:joined', () => {
    if (lecturerSignedIn) {
      void refreshRequests();
    }
  });
  socket.on('presentation:updated', () => {
    if (lecturerSignedIn) {
      void refreshRequests();
    }
  });
  socket.on('connect', () => {
    fetchSession().catch(() => {});
    if (lecturerSignedIn) {
      void refreshRequests();
    }
  });
}

if (dashboardLoginRequested) {
  settingsButton.click();
}

void loadLecturerState();
checkServer();
setInterval(checkServer, 10000);
setInterval(() => fetchSession().catch(() => {}), 15000);
setInterval(() => {
  if (lecturerSignedIn) {
    void refreshRequests();
  }
}, 8000);
