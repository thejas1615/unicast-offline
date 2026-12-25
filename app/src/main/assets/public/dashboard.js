const dashboardLoading = document.getElementById('dashboard-loading');
const dashboardError = document.getElementById('dashboard-error');
const dashboardErrorTitle = document.getElementById('dashboard-error-title');
const dashboardErrorMessage = document.getElementById('dashboard-error-message');
const dashboardRetry = document.getElementById('dashboard-retry');
const dashboardBoard = document.getElementById('dashboard-board');
const dashboardRefresh = document.getElementById('dashboard-refresh');
const dashboardSignout = document.getElementById('dashboard-signout');
const dashboardLiveStatus = document.getElementById('dashboard-live-status');
const dashboardSessionStatus = document.getElementById('dashboard-session-status');
const dashboardSessionTime = document.getElementById('dashboard-session-time');
const dashboardUpdatedAt = document.getElementById('dashboard-updated-at');
const pendingList = document.getElementById('pending-list');
const pendingEmpty = document.getElementById('pending-empty');
const approvedList = document.getElementById('approved-list');
const approvedEmpty = document.getElementById('approved-empty');
const activitySummary = document.getElementById('activity-summary');
const livePresentationCard = document.getElementById('live-presentation-card');
const livePresentationTitle = document.getElementById('live-presentation-title');
const livePresentationDetail = document.getElementById('live-presentation-detail');
const livePresentationNext = document.getElementById('live-presentation-next');
const stopPresentationButton = document.getElementById('stop-presentation');

let refreshInFlight = false;
let refreshQueued = false;
let authExpired = false;

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB'];
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / (1024 ** unitIndex);
  const maximumFractionDigits = unitIndex === 0 || value >= 10 ? 0 : 1;
  return `${value.toLocaleString(undefined, { maximumFractionDigits })} ${units[unitIndex]}`;
}

function formatTime(value) {
  return new Date(value).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function initials(name) {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
  }
  return `${Array.from(parts[0])[0]}${Array.from(parts.at(-1))[0]}`.toUpperCase();
}

function deviceLabel(deviceType) {
  return deviceType === 'phone' ? 'Phone' : 'Laptop';
}

function plural(count, singular, pluralForm = `${singular}s`) {
  return count === 1 ? singular : pluralForm;
}

function appendFileLine(container, file) {
  const line = createElement('div', 'dashboard-file-line');
  const type = createElement('span', 'dashboard-file-type', file.extension.replace('.', '').toUpperCase());
  const name = createElement('span', 'dashboard-file-name', file.name);
  const size = createElement('span', 'dashboard-file-size', formatBytes(file.sizeBytes));
  name.title = file.name;
  line.append(type, name, size);
  container.append(line);
  return line;
}

function renderPendingRequest(request) {
  const item = createElement('li', 'dashboard-request-card');
  const main = createElement('div', 'dashboard-request-main');
  const person = createElement('div', 'dashboard-person');
  const avatar = createElement('span', 'dashboard-avatar', initials(request.student.name));
  const identity = createElement('div', 'dashboard-identity');
  const nameRow = createElement('div', 'dashboard-name-row');
  const name = createElement('strong', 'dashboard-student-name', request.student.name);
  const device = createElement('span', `dashboard-device is-${request.student.deviceType}`, deviceLabel(request.student.deviceType));

  name.title = request.student.name;
  nameRow.append(name, device);
  identity.append(nameRow);
  appendFileLine(identity, request.file);
  person.append(avatar, identity);
  main.append(person);

  const actions = createElement('div', 'dashboard-moderation-actions');
  const accept = createElement('button', 'moderation-preview is-accept', 'Accept');
  const reject = createElement('button', 'moderation-preview is-reject', 'Reject');
  accept.type = 'button';
  reject.type = 'button';
  accept.title = `Accept ${request.student.name} and add ${request.file.name} to the presentation queue`;
  reject.title = `Reject ${request.student.name}'s request`;
  accept.setAttribute('aria-label', `Accept ${request.student.name}`);
  reject.setAttribute('aria-label', `Reject ${request.student.name}`);
  accept.addEventListener('click', () => void moderateRequest(request.id, 'accept', accept, reject));
  reject.addEventListener('click', () => void moderateRequest(request.id, 'reject', accept, reject));
  actions.append(accept, reject);
  item.append(main, actions);
  return item;
}

function renderApprovedRequest(request, index) {
  const item = createElement('li', 'dashboard-approved-card');
  const queueNumber = createElement('span', 'dashboard-queue-number', String(index + 1));
  const main = createElement('div', 'dashboard-request-main');
  const identity = createElement('div', 'dashboard-identity');
  const nameRow = createElement('div', 'dashboard-name-row');
  const name = createElement('strong', 'dashboard-student-name', request.student.name);
  const device = createElement('span', `dashboard-device is-${request.student.deviceType}`, deviceLabel(request.student.deviceType));
  name.title = request.student.name;
  nameRow.append(name, device);
  identity.append(nameRow);
  appendFileLine(identity, request.file);

  const status = createElement('div', 'dashboard-approved-status');
  const accepted = createElement('span', 'dashboard-accepted-badge', 'Accepted');
  const statusLabels = {
    live: 'Casting Live',
    next: 'Next Up',
    queued: 'Queued',
    completed: 'Completed'
  };
  const live = createElement('span', `dashboard-queue-status is-${request.queueStatus}`, statusLabels[request.queueStatus] ?? 'Queued');
  accepted.title = `Accepted at ${formatTime(request.acceptedAt)}`;
  status.append(accepted, live);
  main.append(identity, status);
  item.append(queueNumber, main);
  return item;
}

function renderDashboard(data) {
  const { analytics } = data;
  dashboardLoading.hidden = true;
  dashboardError.hidden = true;
  dashboardBoard.hidden = false;
  authExpired = false;
  dashboardRetry.textContent = 'Try again';

  document.getElementById('metric-joined').textContent = String(analytics.joined);
  document.getElementById('metric-asking').textContent = String(analytics.asking);
  document.getElementById('metric-accepted').textContent = String(analytics.accepted);
  document.getElementById('waiting-count').textContent = `${analytics.asking} Waiting`;
  document.getElementById('approved-count').textContent = `${analytics.accepted} Accepted`;

  livePresentationCard.hidden = !data.livePresentation;
  stopPresentationButton.disabled = false;
  if (data.livePresentation) {
    const next = data.approvedQueue.find((request) => request.queueStatus === 'next');
    livePresentationTitle.textContent = `Casting Live · Slide ${data.livePresentation.currentSlide + 1} of ${data.livePresentation.slideCount}`;
    livePresentationDetail.textContent = `${data.livePresentation.student.name} · ${data.livePresentation.file.name}`;
    livePresentationNext.textContent = next
      ? `Next Up: ${next.student.name} · ${next.file.name}`
      : 'No other approved presenter is waiting.';
    stopPresentationButton.textContent = next ? 'End & start next' : 'End presentation';
  }

  dashboardSessionStatus.className = `status-pill ${data.active ? 'is-online' : 'is-checking'}`;
  dashboardSessionStatus.textContent = data.active ? 'Session live' : 'No active session';
  dashboardSessionTime.textContent = data.active
    ? `Started at ${formatTime(data.session.startedAt)}`
    : 'Start a session from the classroom display';

  pendingList.replaceChildren(...data.pendingRequests.map(renderPendingRequest));
  approvedList.replaceChildren(...data.approvedQueue.map(renderApprovedRequest));
  pendingEmpty.hidden = data.pendingRequests.length > 0;
  approvedEmpty.hidden = data.approvedQueue.length > 0;

  if (!data.active) {
    document.getElementById('pending-empty-title').textContent = 'No active classroom session';
    document.getElementById('pending-empty-copy').textContent = 'Start a session from the classroom display to receive presentation requests.';
  } else {
    document.getElementById('pending-empty-title').textContent = 'No students are waiting';
    document.getElementById('pending-empty-copy').textContent = 'A request appears here after a joined student selects a file and chooses Start Presentation.';
  }

  activitySummary.textContent = `${analytics.joined} total ${plural(analytics.joined, 'join')} `
    + `(${analytics.phone} ${plural(analytics.phone, 'Phone')} + ${analytics.laptop} ${plural(analytics.laptop, 'Laptop')})`
    + ` · ${analytics.watching} watching, ${analytics.asking} asking, ${analytics.accepted} accepted`;
  dashboardUpdatedAt.textContent = `Updated at ${formatTime(data.updatedAt)}`;
}

function showDashboardError(title, message, expired = false) {
  dashboardLoading.hidden = true;
  dashboardError.hidden = false;
  dashboardErrorTitle.textContent = title;
  dashboardErrorMessage.textContent = message;
  dashboardRetry.textContent = expired ? 'Return to sign in' : 'Try again';
  authExpired = expired;
  if (expired) {
    dashboardBoard.hidden = true;
  }
}

async function readError(response) {
  try {
    const body = await response.json();
    return body.error ?? 'The request could not be completed.';
  } catch {
    return 'The request could not be completed.';
  }
}

async function moderateRequest(requestId, action, acceptButton, rejectButton) {
  acceptButton.disabled = true;
  rejectButton.disabled = true;

  try {
    const response = await fetch(`/api/presentation/requests/${encodeURIComponent(requestId)}/${action}`, {
      method: 'POST'
    });

    if (response.status === 401) {
      showDashboardError(
        'Lecturer sign-in required',
        'Your lecturer session has expired. Return to the classroom display and sign in again.',
        true
      );
      return;
    }
    if (!response.ok) {
      throw new Error(await readError(response));
    }

    await refreshDashboard();
  } catch (error) {
    acceptButton.disabled = false;
    rejectButton.disabled = false;
    showDashboardError(
      'Request update failed',
      error instanceof Error ? error.message : 'The request could not be updated.'
    );
  }
}

async function refreshDashboard() {
  if (authExpired) {
    return;
  }
  if (refreshInFlight) {
    refreshQueued = true;
    return;
  }

  refreshInFlight = true;
  dashboardRefresh.disabled = true;
  dashboardBoard.setAttribute('aria-busy', 'true');

  try {
    const response = await fetch('/api/dashboard', { cache: 'no-store' });
    if (response.status === 401) {
      showDashboardError(
        'Lecturer sign-in required',
        'Your lecturer session has expired. Return to the classroom display and sign in again.',
        true
      );
      return;
    }
    if (!response.ok) {
      throw new Error(await readError(response));
    }
    renderDashboard(await response.json());
  } catch (error) {
    showDashboardError(
      'Dashboard update failed',
      error instanceof Error ? error.message : 'The server could not be reached. Try again.'
    );
  } finally {
    refreshInFlight = false;
    dashboardRefresh.disabled = false;
    dashboardBoard.removeAttribute('aria-busy');
    if (refreshQueued) {
      refreshQueued = false;
      void refreshDashboard();
    }
  }
}

dashboardRefresh.addEventListener('click', refreshDashboard);
stopPresentationButton.addEventListener('click', async () => {
  stopPresentationButton.disabled = true;
  try {
    const response = await fetch('/api/presentation/stop', { method: 'POST' });
    if (response.status === 401) {
      showDashboardError(
        'Lecturer sign-in required',
        'Your lecturer session has expired. Return to the classroom display and sign in again.',
        true
      );
      return;
    }
    if (!response.ok) {
      throw new Error(await readError(response));
    }
    await refreshDashboard();
  } catch (error) {
    stopPresentationButton.disabled = false;
    showDashboardError(
      'Presentation could not be ended',
      error instanceof Error ? error.message : 'The server could not be reached.'
    );
  }
});

dashboardRetry.addEventListener('click', () => {
  if (authExpired) {
    window.location.assign('/');
    return;
  }
  void refreshDashboard();
});

dashboardSignout.addEventListener('click', async () => {
  dashboardSignout.disabled = true;
  try {
    const response = await fetch('/api/auth/logout', { method: 'POST' });
    if (!response.ok) {
      throw new Error(await readError(response));
    }
    window.location.assign('/');
  } catch (error) {
    showDashboardError(
      'Sign out failed',
      error instanceof Error ? error.message : 'The server could not be reached. Try again.'
    );
    dashboardSignout.disabled = false;
  }
});

if (window.io) {
  const socket = window.io();
  socket.on('connect', () => {
    dashboardLiveStatus.className = 'dashboard-live-status is-online';
    dashboardLiveStatus.textContent = 'Live updates connected';
    void refreshDashboard();
  });
  socket.on('disconnect', () => {
    dashboardLiveStatus.className = 'dashboard-live-status is-offline';
    dashboardLiveStatus.textContent = 'Live updates disconnected · retrying';
  });
  socket.on('connect_error', () => {
    dashboardLiveStatus.className = 'dashboard-live-status is-offline';
    dashboardLiveStatus.textContent = 'Live updates unavailable · refresh manually';
  });
  socket.on('session:updated', refreshDashboard);
  socket.on('student:joined', refreshDashboard);
  socket.on('presentation:updated', refreshDashboard);
} else {
  dashboardLiveStatus.className = 'dashboard-live-status is-offline';
  dashboardLiveStatus.textContent = 'Live updates unavailable · refresh manually';
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    void refreshDashboard();
  }
});

void refreshDashboard();
setInterval(refreshDashboard, 15000);
