const joinCard = document.getElementById('join-card');
const joinContent = document.getElementById('join-content');
const joinIcon = document.getElementById('join-icon');
const joinBadge = document.getElementById('join-badge');
const joinTitle = document.getElementById('join-title');
const joinMessage = document.getElementById('join-message');
const joinTime = document.getElementById('join-time');
const joinForm = document.getElementById('join-form');
const joinFormError = document.getElementById('join-form-error');
const joinButton = document.getElementById('join-button');
const joinDevice = document.getElementById('join-device');
const studentName = document.getElementById('student-name');
const joinedContent = document.getElementById('joined-content');
const uploadWorkspace = document.getElementById('upload-workspace');
const workspaceTitle = document.getElementById('workspace-title');
const workspaceSubtitle = document.getElementById('workspace-subtitle');
const workspaceModeLabel = document.getElementById('workspace-mode-label');
const uploadModeHelp = document.getElementById('upload-mode-help');
const joinMode = document.getElementById('join-mode');
const scanMode = document.getElementById('scan-mode');
const workspaceStudent = document.getElementById('workspace-student');
const uploadDropzone = document.getElementById('upload-dropzone');
const dropzoneTitle = document.getElementById('dropzone-title');
const dropzoneDescription = document.getElementById('dropzone-description');
const browseLabel = document.getElementById('browse-label');
const fileInput = document.getElementById('file-input');
const uploadCurrent = document.getElementById('upload-current');
const uploadCurrentName = document.getElementById('upload-current-name');
const uploadCurrentStatus = document.getElementById('upload-current-status');
const uploadProgress = document.getElementById('upload-progress');
const uploadError = document.getElementById('upload-error');
const fileCount = document.getElementById('file-count');
const fileListHelp = document.getElementById('file-list-help');
const fileList = document.getElementById('file-list');
const filesEmpty = document.getElementById('files-empty');
const requestReady = document.getElementById('request-ready');
const requestPending = document.getElementById('request-pending');
const requestSelection = document.getElementById('request-selection');
const pendingFileName = document.getElementById('pending-file-name');
const startPresentation = document.getElementById('start-presentation');
const cancelSelection = document.getElementById('cancel-selection');
const workspaceNotice = document.getElementById('workspace-notice');
const studentPresentationCard = document.getElementById('student-presentation-card');
const studentPresentationTitle = document.getElementById('student-presentation-title');
const studentPresentationFile = document.getElementById('student-presentation-file');
const studentPresentationBadge = document.getElementById('student-presentation-badge');
const studentPresentationMessage = document.getElementById('student-presentation-message');
const studentSlideControls = document.getElementById('student-slide-controls');
const previousSlideButton = document.getElementById('previous-slide');
const nextSlideButton = document.getElementById('next-slide');
const studentSlidePosition = document.getElementById('student-slide-position');
const scannerLayout = document.getElementById('scanner-layout');
const scannerVideo = document.getElementById('scanner-video');
const scanSnapshot = document.getElementById('scan-snapshot');
const cameraStatus = document.getElementById('camera-status');
const cameraPlaceholder = document.getElementById('camera-placeholder');
const cameraHelp = document.getElementById('camera-help');
const retryCamera = document.getElementById('retry-camera');
const scanLine = document.getElementById('scan-line');
const scanOverlay = document.getElementById('scan-overlay');
const scanIdle = document.getElementById('scan-idle');
const scanResult = document.getElementById('scan-result');
const scanResultBadge = document.getElementById('scan-result-badge');
const scanResultTitle = document.getElementById('scan-result-title');
const scanResultMessage = document.getElementById('scan-result-message');
const scanReadyBadge = document.getElementById('scan-ready-badge');
const scanContinue = document.getElementById('scan-continue');
const scanError = document.getElementById('scan-error');
const scanErrorTitle = document.getElementById('scan-error-title');
const scanErrorMessage = document.getElementById('scan-error-message');
const scanDeviceLabel = document.getElementById('scan-device-label');

const isScanner = location.pathname.replace(/\/+$/, '') === '/scan';
const isPhone = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const deviceType = isPhone ? 'phone' : 'laptop';
const isInsecureHttp = location.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
let joinToken = '';
let detectedToken = '';
let verificationRequest = 0;
let scannerVerificationRequest = 0;
let cameraStream = null;
let animationFrame = 0;
let lastScanAt = 0;
let cameraStarting = false;
let codeHandled = false;
let barcodeDetector = null;
let joinedStudent = null;
let lastWorkspaceData = null;
let uploadedFiles = [];
let pendingRequest = null;
let presentationRequests = [];
let activePresentationRequest = null;
let slideUpdateInFlight = false;
let selectedFileId = '';
let uploadLimits = { maxFileSizeBytes: 150 * 1024 * 1024, maxFiles: 10, maxTotalSizeBytes: 250 * 1024 * 1024 };
let isUploading = false;
let uploadViewActive = false;
const scanCanvas = document.createElement('canvas');
const scanContext = scanCanvas.getContext('2d', { willReadFrequently: true });

try {
  const match = location.pathname.match(/^\/join\/([^/]+)(?:\/upload)?\/?$/);
  joinToken = match ? decodeURIComponent(match[1]) : '';
} catch {
  joinToken = '';
}

const isUploadWorkspace = /^\/join\/[^/]+\/upload\/?$/.test(location.pathname);
uploadViewActive = isUploadWorkspace;

joinButton.textContent = isPhone ? 'Join via Phone' : 'Enter Presentation Workspace';
joinDevice.textContent = `Joining via ${isPhone ? 'Phone' : 'Laptop'}`;
scanDeviceLabel.textContent = isPhone ? 'Phone camera' : 'Laptop webcam';
scanContinue.textContent = isPhone ? 'Join via Phone' : 'Enter Presentation Workspace';

// UniCast has one mode only: offline Wi-Fi. Every device shows the same text.
function applyMode() {
  joinMode.textContent = 'Offline Wi-Fi';
  scanMode.textContent = 'Offline Wi-Fi';
  document.body.dataset.mode = 'offline';
}

function connectionHelp() {
  return 'Check that this device is on the same Wi-Fi as the lecturer laptop and that the UniCast server is running.';
}

function setJoinState({ icon = 'checking', badge, title, message, time = '' }) {
  joinCard.hidden = false;
  joinContent.hidden = false;
  joinedContent.hidden = true;
  joinForm.hidden = true;
  uploadWorkspace.hidden = true;
  document.body.classList.remove('is-upload');
  joinIcon.className = `join-icon is-${icon}`;
  joinIcon.innerHTML = icon === 'valid'
    ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="m8 12 2.5 2.5L16 9"></path></svg>'
    : icon === 'invalid'
      ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="m9 9 6 6m0-6-6 6"></path></svg>'
      : '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>';
  joinBadge.className = `join-badge${icon === 'valid' ? ' is-valid' : icon === 'invalid' ? ' is-invalid' : ''}`;
  joinBadge.textContent = badge;
  joinTitle.textContent = title;
  joinMessage.textContent = message;
  joinTime.textContent = time;
  joinTime.hidden = !time;
}

function showJoinForm(session) {
  applyMode(session.mode);
  setJoinState({
    icon: 'valid',
    badge: 'Session Verified • Offline Wi-Fi',
    title: 'UniCast Session',
    message: 'Enter your name to join this classroom and upload your presentation.',
    time: `Started at ${new Date(session.startedAt).toLocaleString()}.`
  });
  joinForm.hidden = false;
  joinFormError.hidden = true;
}

function openUploadWorkspace() {
  uploadViewActive = true;
  history.replaceState({}, '', `/join/${encodeURIComponent(joinToken)}/upload`);
  void verifyJoin();
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function applyWorkspaceData(data) {
  uploadedFiles = Array.isArray(data.files) ? data.files : [];
  pendingRequest = data.pendingRequest ?? null;
  presentationRequests = Array.isArray(data.presentationRequests) ? data.presentationRequests : [];
  uploadLimits = data.limits ?? uploadLimits;
  lastWorkspaceData = data;

  if (pendingRequest) {
    selectedFileId = pendingRequest.file?.id ?? '';
  } else if (!uploadedFiles.some((file) => file.id === selectedFileId)) {
    selectedFileId = uploadedFiles.length === 1 ? uploadedFiles[0].id : '';
  }

  renderWorkspace();
}

function showUploadWorkspace(data = lastWorkspaceData) {
  if (!data?.student || !data.valid) {
    return;
  }

  joinedStudent = data.student;
  uploadViewActive = true;
  joinCard.hidden = true;
  scannerLayout.hidden = true;
  uploadWorkspace.hidden = false;
  document.body.classList.add('is-upload');
  document.body.classList.toggle('is-phone-device', isPhone);
  applyMode();
  workspaceTitle.textContent = isPhone ? 'UniCast' : 'UniCast Workspace';
  workspaceSubtitle.textContent = isPhone ? 'Same Wi-Fi • No internet needed' : 'Connected via Wi-Fi • Local Session';
  workspaceModeLabel.textContent = isPhone ? 'Offline Wi-Fi' : 'Offline Wi-Fi Active';
  uploadModeHelp.textContent = 'Same Wi-Fi • Stored on the lecturer laptop';
  workspaceStudent.textContent = `Connected as ${data.student.name} · ${data.student.deviceType === 'phone' ? 'Phone' : 'Laptop'}`;
  dropzoneTitle.textContent = isPhone ? 'Tap to Upload File' : 'Drag & Drop Presentation Files';
  dropzoneDescription.textContent = isPhone ? 'Choose PDF, PPT, HTML & other files' : 'Upload PDF, PPT, HTML, or other formats from your laptop';
  browseLabel.textContent = isPhone ? 'Choose File' : 'Browse Laptop Files';
  applyWorkspaceData(data);
}

function renderWorkspace() {
  fileCount.textContent = `${uploadedFiles.length} ${uploadedFiles.length === 1 ? 'file' : 'files'}`;
  fileListHelp.textContent = uploadedFiles.length > 1
    ? 'Select the one file you want to present.'
    : 'Uploaded files will appear here.';
  filesEmpty.hidden = uploadedFiles.length > 0;
  fileList.replaceChildren();

  for (const file of uploadedFiles) {
    const option = document.createElement('label');
    option.className = `file-option${file.id === selectedFileId ? ' is-selected' : ''}`;

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'presentation-file';
    radio.value = file.id;
    radio.checked = file.id === selectedFileId;
    radio.disabled = isUploading || Boolean(pendingRequest);
    radio.addEventListener('change', () => {
      selectedFileId = file.id;
      workspaceNotice.hidden = true;
      renderWorkspace();
    });

    const icon = document.createElement('span');
    icon.className = 'file-type-icon';
    icon.textContent = file.extension === '.jpeg' ? 'JPG' : file.extension.slice(1).toUpperCase();
    icon.setAttribute('aria-hidden', 'true');

    const copy = document.createElement('span');
    copy.className = 'file-option-copy';
    const name = document.createElement('strong');
    name.textContent = file.name;
    name.title = file.name;
    const details = document.createElement('span');
    const converted = file.displayExtension === '.pdf' && file.extension !== '.pdf';
    details.textContent = `${formatBytes(file.sizeBytes)} · ${converted ? 'Converted to PDF ✓' : 'Uploaded ✓'}`;
    copy.append(name, details);

    const check = document.createElement('span');
    check.className = 'file-ready-check';
    check.textContent = '✓';
    check.setAttribute('aria-hidden', 'true');
    option.append(radio, icon, copy, check);
    fileList.append(option);
  }

  const selectedFile = uploadedFiles.find((file) => file.id === selectedFileId);
  requestReady.hidden = Boolean(pendingRequest);
  requestPending.hidden = !pendingRequest;
  startPresentation.disabled = isUploading || !selectedFile || Boolean(pendingRequest);
  cancelSelection.disabled = isUploading || !selectedFile || Boolean(pendingRequest);
  requestSelection.textContent = selectedFile
    ? `Selected: ${selectedFile.name}`
    : uploadedFiles.length > 1
      ? 'Select one uploaded file to request the smartboard.'
      : 'Upload a file, then select it to request the smartboard.';

  if (pendingRequest) {
    pendingFileName.textContent = pendingRequest.file?.name ?? '';
  }

  renderPresentationStatus();
}

function renderPresentationStatus() {
  activePresentationRequest = presentationRequests.find((request) => request.presentationStatus === 'live')
    ?? presentationRequests.find((request) => request.status === 'accepted')
    ?? presentationRequests.find((request) => request.status !== 'pending')
    ?? null;
  studentPresentationCard.hidden = !activePresentationRequest;

  if (!activePresentationRequest) {
    studentSlideControls.hidden = true;
    return;
  }

  const request = activePresentationRequest;
  const isLive = request.presentationStatus === 'live';
  studentPresentationFile.textContent = request.file?.name ?? '';
  studentSlideControls.hidden = !isLive || !request.canControl;

  if (isLive) {
    studentPresentationTitle.textContent = 'You are presenting now';
    studentPresentationBadge.className = 'student-status-badge is-live';
    studentPresentationBadge.textContent = 'Casting Live';
    studentPresentationMessage.textContent = 'Use Previous and Next to control the slides on the classroom smartboard.';
    studentSlidePosition.textContent = `Slide ${request.currentSlide + 1} of ${request.slideCount}`;
    previousSlideButton.disabled = slideUpdateInFlight || request.currentSlide <= 0;
    nextSlideButton.disabled = slideUpdateInFlight || request.currentSlide + 1 >= request.slideCount;
    return;
  }

  if (request.status === 'rejected') {
    studentPresentationTitle.textContent = 'Request rejected';
    studentPresentationBadge.className = 'student-status-badge is-rejected';
    studentPresentationBadge.textContent = 'Rejected';
    studentPresentationMessage.textContent = 'The lecturer rejected this file. You can select another file and send a new request.';
    return;
  }

  if (request.presentationStatus === 'completed') {
    studentPresentationTitle.textContent = 'Presentation completed';
    studentPresentationBadge.className = 'student-status-badge is-completed';
    studentPresentationBadge.textContent = 'Completed';
    studentPresentationMessage.textContent = 'This presentation has ended. You can select another file and send a new request.';
    return;
  }

  studentPresentationTitle.textContent = 'Request accepted';
  studentPresentationBadge.className = 'student-status-badge is-accepted';
  studentPresentationBadge.textContent = request.queueStatus === 'next' ? 'Next Up' : 'Queued';
  studentPresentationMessage.textContent = request.queueStatus === 'next'
    ? 'The lecturer accepted this file. It will start automatically when the current presentation ends.'
    : 'The lecturer accepted this file. It is waiting behind another approved presenter.';
}

function showWorkspaceNotice(message) {
  workspaceNotice.textContent = message;
  workspaceNotice.hidden = false;
}

function validateUploadQueue(files) {
  const supported = new Set(['pdf', 'ppt', 'pptx', 'html', 'png', 'jpg', 'jpeg', 'mp4', 'webm', 'mp3', 'wav', 'm4a', 'ogg']);

  if (files.length === 0) {
    return 'Choose at least one file to upload.';
  }

  if (uploadedFiles.length + files.length > uploadLimits.maxFiles) {
    return `You can upload up to ${uploadLimits.maxFiles} files in this session.`;
  }

  const currentTotal = uploadedFiles.reduce((total, file) => total + file.sizeBytes, 0);
  const queueTotal = files.reduce((total, file) => total + file.size, 0);

  if (currentTotal + queueTotal > uploadLimits.maxTotalSizeBytes) {
    return 'Your uploads cannot exceed 100 MB in total.';
  }

  for (const file of files) {
    const extension = file.name.includes('.') ? file.name.split('.').at(-1).toLowerCase() : '';
    if (!supported.has(extension)) {
      return `${file.name}: unsupported type. Choose PDF, PPT, PPTX, MP4, WEBM, MP3, WAV, M4A, OGG, HTML, PNG or JPG.`;
    }
    if (file.size === 0) {
      return `${file.name}: empty files cannot be uploaded.`;
    }
    if (file.size > uploadLimits.maxFileSizeBytes) {
      return `${file.name}: each file must be ${Math.round(uploadLimits.maxFileSizeBytes / (1024 * 1024))} MB or smaller.`;
    }
  }

  return '';
}

function uploadOne(file, index, total) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const form = new FormData();
    form.append('file', file);
    uploadCurrentName.textContent = file.name;
    uploadCurrent.hidden = false;
    uploadProgress.value = 0;
    uploadCurrentStatus.textContent = `Uploading ${index} of ${total} · 0%`;

    request.open('POST', `/api/session/files/${encodeURIComponent(joinToken)}`);
    request.withCredentials = true;
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.round((event.loaded / event.total) * 100);
        uploadProgress.value = percent;
        uploadCurrentStatus.textContent = `Uploading ${index} of ${total} · ${percent}% (${formatBytes(event.loaded)} of ${formatBytes(event.total)})`;
      } else {
        uploadCurrentStatus.textContent = `Uploading ${index} of ${total} · ${formatBytes(event.loaded)} sent`;
      }
    });
    request.upload.addEventListener('load', () => {
      uploadProgress.value = 100;
      uploadCurrentStatus.textContent = 'Upload complete. Checking the file…';
    });
    request.addEventListener('load', () => {
      let body = {};
      try {
        body = JSON.parse(request.responseText);
      } catch {
        body = {};
      }

      if (request.status >= 200 && request.status < 300) {
        resolve(body);
        return;
      }

      reject(new Error(body.error ?? 'The upload could not be completed.'));
    });
    request.addEventListener('error', () => reject(new Error('The server could not be reached. Check your connection and try again.')));
    request.addEventListener('abort', () => reject(new Error('The upload was cancelled.')));
    request.send(form);
  });
}

async function queueUpload(files) {
  const validationError = validateUploadQueue(files);
  fileInput.value = '';

  if (validationError) {
    uploadError.textContent = validationError;
    uploadError.hidden = false;
    return;
  }

  isUploading = true;
  uploadError.hidden = true;
  workspaceNotice.hidden = true;
  uploadDropzone.setAttribute('aria-busy', 'true');
  renderWorkspace();

  try {
    for (let index = 0; index < files.length; index += 1) {
      const result = await uploadOne(files[index], index + 1, files.length);
      uploadedFiles = [result.file, ...uploadedFiles.filter((file) => file.id !== result.file.id)];
      if (uploadedFiles.length === 1) {
        selectedFileId = result.file.id;
      }
      renderWorkspace();
    }

    showWorkspaceNotice(`${files.length === 1 ? 'File' : `${files.length} files`} uploaded. Select Start Presentation only when you are ready.`);
    await verifyJoin();
  } catch (error) {
    uploadError.textContent = error.message;
    uploadError.hidden = false;
    await verifyJoin();
  } finally {
    isUploading = false;
    uploadCurrent.hidden = true;
    uploadDropzone.removeAttribute('aria-busy');
    fileInput.value = '';
    renderWorkspace();
  }
}

fileInput.addEventListener('change', () => queueUpload(Array.from(fileInput.files ?? [])));

for (const eventName of ['dragenter', 'dragover']) {
  uploadDropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    uploadDropzone.classList.add('is-dragging');
  });
}

for (const eventName of ['dragleave', 'drop']) {
  uploadDropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    uploadDropzone.classList.remove('is-dragging');
  });
}

uploadDropzone.addEventListener('drop', (event) => {
  if (!isUploading) {
    queueUpload(Array.from(event.dataTransfer?.files ?? []));
  }
});

startPresentation.addEventListener('click', async () => {
  if (!selectedFileId || isUploading || pendingRequest) {
    return;
  }

  startPresentation.disabled = true;
  cancelSelection.disabled = true;
  uploadError.hidden = true;
  workspaceNotice.hidden = true;

  try {
    const response = await fetch(`/api/session/request/${encodeURIComponent(joinToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileId: selectedFileId })
    });

    if (response.status === 404) {
      showInvalidSession();
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      if (response.status === 409) {
        await verifyJoin();
      }
      throw new Error(result.error ?? 'The presentation request could not be sent.');
    }

    pendingRequest = result.request;
    selectedFileId = result.request.file.id;
    renderWorkspace();
  } catch (error) {
    uploadError.textContent = error.message;
    uploadError.hidden = false;
    renderWorkspace();
  }
});

cancelSelection.addEventListener('click', () => {
  selectedFileId = '';
  renderWorkspace();
  showWorkspaceNotice('Selection cleared. No presentation request was sent.');
});

async function changeSlide(targetSlide) {
  if (!activePresentationRequest?.canControl || slideUpdateInFlight) {
    return;
  }

  slideUpdateInFlight = true;
  renderPresentationStatus();
  workspaceNotice.hidden = true;

  try {
    const response = await fetch(`/api/presentation/slides/${encodeURIComponent(joinToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slide: targetSlide })
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error ?? 'The slide could not be changed.');
    }

    presentationRequests = presentationRequests.map((request) => request.id === activePresentationRequest.id
      ? { ...request, currentSlide: result.presentation.currentSlide, slideCount: result.presentation.slideCount }
      : request);
    renderPresentationStatus();
  } catch (error) {
    showWorkspaceNotice(error.message);
  } finally {
    slideUpdateInFlight = false;
    renderPresentationStatus();
  }
}

previousSlideButton.addEventListener('click', () => {
  if (activePresentationRequest) {
    void changeSlide(activePresentationRequest.currentSlide - 1);
  }
});

nextSlideButton.addEventListener('click', () => {
  if (activePresentationRequest) {
    void changeSlide(activePresentationRequest.currentSlide + 1);
  }
});

window.addEventListener('popstate', () => {
  uploadViewActive = /^\/join\/[^/]+\/upload\/?$/.test(location.pathname);
  verifyJoin();
});

const refreshVisibleSession = () => {
  if (!isScanner && !document.hidden) {
    void verifyJoin();
  }
};

window.addEventListener('focus', refreshVisibleSession);
document.addEventListener('visibilitychange', refreshVisibleSession);

function showInvalidSession() {
  uploadViewActive = false;
  setJoinState({
    icon: 'invalid',
    badge: 'Session unavailable',
    title: 'This session is not active',
    message: 'Ask the lecturer to start a new session, then scan the new QR code.'
  });
}

function showConnectionError() {
  setJoinState({
    icon: 'invalid',
    badge: 'Server disconnected',
    title: 'Unable to verify this session',
    message: connectionHelp()
  });
}

async function readError(response) {
  try {
    const body = await response.json();
    return body.error ?? 'The request could not be completed.';
  } catch {
    return 'The request could not be completed.';
  }
}

async function verifyJoin() {
  if (!joinToken) {
    showInvalidSession();
    return;
  }

  const request = ++verificationRequest;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(`/api/session/verify/${encodeURIComponent(joinToken)}`, {
      cache: 'no-store',
      signal: controller.signal
    });
    const result = await response.json();

    if (request !== verificationRequest) {
      return;
    }

    applyMode(result.mode ?? result.session?.mode);

    if (!response.ok || !result.valid) {
      showInvalidSession();
      return;
    }

    if (result.student) {
      lastWorkspaceData = result;
      if (uploadViewActive) {
        showUploadWorkspace(result);
      } else {
        openUploadWorkspace();
      }
      return;
    }

    showJoinForm(result.session);
  } catch {
    if (request === verificationRequest) {
      showConnectionError();
    }
  } finally {
    clearTimeout(timeout);
  }
}

if (window.io) {
  const socket = window.io();
  socket.on('connect', () => {
    if (joinedStudent) {
      void verifyJoin();
    }
  });
  socket.on('presentation:updated', () => {
    if (joinedStudent) {
      void verifyJoin();
    }
  });
  socket.on('session:updated', () => {
    if (joinedStudent) {
      void verifyJoin();
    }
  });
}

joinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  joinButton.disabled = true;
  joinFormError.hidden = true;

  try {
    const response = await fetch(`/api/session/join/${encodeURIComponent(joinToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: studentName.value, deviceType })
    });

    if (response.status === 404) {
      showInvalidSession();
      return;
    }

    if (!response.ok) {
      joinFormError.textContent = await readError(response);
      joinFormError.hidden = false;
      return;
    }

    const result = await response.json();
    applyMode(result.session.mode);
    lastWorkspaceData = { ...result, files: [], pendingRequest: null, presentationRequests: [], limits: uploadLimits };
    openUploadWorkspace();
  } catch {
    joinFormError.textContent = connectionHelp();
    joinFormError.hidden = false;
  } finally {
    joinButton.disabled = false;
  }
});

function setCameraStatus(state, label) {
  cameraStatus.className = `camera-status is-${state}`;
  cameraStatus.textContent = label;
}

function showScanError(title, message) {
  scanIdle.hidden = true;
  scanResult.hidden = true;
  scanError.hidden = false;
  scanErrorTitle.textContent = title;
  scanErrorMessage.textContent = message;
  retryCamera.hidden = false;
}

function stopCamera() {
  cancelAnimationFrame(animationFrame);
  animationFrame = 0;

  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }

  scannerVideo.srcObject = null;
  scanLine.hidden = true;
}

function extractJoinToken(value) {
  try {
    const url = new URL(value, location.origin);
    return url.pathname.match(/^\/join\/([A-Za-z0-9_-]{32})\/?$/)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function decodeCameraFrame() {
  if (barcodeDetector) {
    try {
      const results = await barcodeDetector.detect(scanCanvas);
      if (results[0]?.rawValue) {
        return results[0].rawValue;
      }
    } catch {
      barcodeDetector = null;
    }
  }

  if (window.jsQR) {
    const frame = scanContext.getImageData(0, 0, scanCanvas.width, scanCanvas.height);
    return window.jsQR(frame.data, frame.width, frame.height)?.data ?? null;
  }

  return null;
}

async function scanFrame() {
  if (!cameraStream || codeHandled) {
    return;
  }

  const now = performance.now();

  if (scannerVideo.readyState >= 2 && scannerVideo.videoWidth > 0 && now - lastScanAt >= 180) {
    lastScanAt = now;
    const width = Math.min(720, scannerVideo.videoWidth);
    const height = Math.round(scannerVideo.videoHeight * (width / scannerVideo.videoWidth));
    scanCanvas.width = width;
    scanCanvas.height = height;
    scanContext.drawImage(scannerVideo, 0, 0, width, height);

    try {
      const value = await decodeCameraFrame();

      if (value) {
        codeHandled = true;
        await handleScannedCode(value);
        return;
      }
    } catch {
      animationFrame = requestAnimationFrame(scanFrame);
      return;
    }
  }

  animationFrame = requestAnimationFrame(scanFrame);
}

async function handleScannedCode(value) {
  scanSnapshot.src = scanCanvas.toDataURL('image/png');
  scanSnapshot.hidden = false;
  stopCamera();
  scanOverlay.hidden = false;

  const token = extractJoinToken(value);

  if (!token) {
    scanOverlay.textContent = 'Not UniCast';
    setCameraStatus('invalid', 'QR not recognized');
    showScanError('Not a UniCast QR code', 'Point the camera at the classroom session QR code and try again.');
    return;
  }

  scanOverlay.textContent = 'QR Detected';
  setCameraStatus('valid', 'QR Detected');
  scanIdle.hidden = true;
  scanError.hidden = true;
  scanResult.hidden = false;
  scanResultBadge.textContent = 'QR Detected';
  scanResultTitle.textContent = isPhone ? 'UniCast Session' : 'QR Code Scanned via Laptop Webcam';
  detectedToken = token;
  await verifyScannedToken(token);
}

async function verifyScannedToken(token) {
  const request = ++scannerVerificationRequest;
  scanResultMessage.textContent = 'Checking this session with the server.';
  scanReadyBadge.className = 'scan-ready-badge is-checking';
  scanReadyBadge.textContent = 'Verifying session';
  scanContinue.disabled = true;
  retryCamera.hidden = true;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(`/api/session/verify/${encodeURIComponent(token)}`, {
      cache: 'no-store',
      signal: controller.signal
    });
    const result = await response.json();

    if (request !== scannerVerificationRequest) {
      return;
    }

    if (!response.ok || !result.valid) {
      detectedToken = '';
      scanReadyBadge.className = 'scan-ready-badge is-invalid';
      scanReadyBadge.textContent = 'Session unavailable';
      scanResultMessage.textContent = 'This QR code belongs to an inactive session. Ask the lecturer for a new code.';
      retryCamera.hidden = false;
      return;
    }

    applyMode(result.session.mode);
    detectedToken = token;
    scanReadyBadge.className = 'scan-ready-badge is-valid';
    scanReadyBadge.textContent = 'Ready';
    scanResultMessage.textContent = isPhone
      ? 'Session verified. Join this classroom using your phone.'
      : 'Connects laptop wirelessly to the smartboard session in one click—ready to share PDF, PPT, HTML, and other files.';
    scanContinue.disabled = false;
  } catch {
    if (request === scannerVerificationRequest) {
      detectedToken = '';
      scanReadyBadge.className = 'scan-ready-badge is-invalid';
      scanReadyBadge.textContent = 'Server disconnected';
      scanResultMessage.textContent = `The session could not be verified. ${connectionHelp()}`;
      retryCamera.hidden = false;
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function waitForVideo() {
  if (scannerVideo.readyState >= 2 && scannerVideo.videoWidth > 0) {
    return;
  }

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('The camera preview took too long to start.'));
    }, 5000);
    const cleanup = () => {
      clearTimeout(timeout);
      scannerVideo.removeEventListener('loadeddata', ready);
      scannerVideo.removeEventListener('error', failed);
    };
    const ready = () => {
      cleanup();
      resolve();
    };
    const failed = () => {
      cleanup();
      reject(new Error('The camera preview could not start.'));
    };
    scannerVideo.addEventListener('loadeddata', ready);
    scannerVideo.addEventListener('error', failed);
  });
}

async function startCamera() {
  if (cameraStarting) {
    return;
  }

  cameraStarting = true;
  scannerVerificationRequest += 1;
  stopCamera();
  lastScanAt = 0;
  codeHandled = false;
  detectedToken = '';
  scanOverlay.hidden = true;
  scanOverlay.textContent = 'QR Detected';
  scanSnapshot.hidden = true;
  scanSnapshot.removeAttribute('src');
  cameraPlaceholder.hidden = false;
  scanIdle.hidden = false;
  scanResult.hidden = true;
  scanError.hidden = true;
  retryCamera.hidden = true;
  cameraHelp.textContent = 'The camera starts only after you allow access.';
  setCameraStatus('checking', 'Starting camera');

  if (isInsecureHttp || !navigator.mediaDevices?.getUserMedia) {
    setCameraStatus('invalid', 'Use phone camera');
    cameraHelp.textContent = 'Webcam scanning needs HTTPS or localhost. The phone camera can scan this QR normally.';
    showScanError('Webcam scanning unavailable', 'Open the same Wi-Fi page in a modern browser over HTTPS, or scan the classroom QR code with your phone camera.');
    cameraStarting = false;
    return;
  }

  try {
    if (!barcodeDetector && 'BarcodeDetector' in window) {
      try {
        barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        barcodeDetector = null;
      }
    }

    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: isPhone ? 'environment' : 'user' },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    });
    scannerVideo.srcObject = cameraStream;
    await scannerVideo.play();
    await waitForVideo();
    cameraPlaceholder.hidden = true;
    scanLine.hidden = false;
    cameraHelp.textContent = 'Keep the QR code inside the blue brackets.';
    setCameraStatus('valid', 'Camera Ready');
    animationFrame = requestAnimationFrame(scanFrame);
  } catch (error) {
    stopCamera();
    setCameraStatus('invalid', 'Camera unavailable');
    const message = error.name === 'NotAllowedError'
      ? 'Camera permission was denied. Allow camera access in your browser settings, then retry.'
      : error.name === 'NotFoundError'
        ? 'No camera was found on this device. Use a phone camera or another device with a webcam.'
        : error.name === 'NotReadableError'
          ? 'The camera is already in use by another app. Close that app and retry.'
          : error.message;
    cameraHelp.textContent = message;
    showScanError('Camera unavailable', message);
  } finally {
    cameraStarting = false;
  }
}

retryCamera.addEventListener('click', startCamera);
scanContinue.addEventListener('click', () => {
  if (detectedToken) {
    location.assign(`/join/${encodeURIComponent(detectedToken)}`);
  }
});
window.addEventListener('pagehide', stopCamera);

if (isScanner) {
  joinCard.hidden = true;
  scannerLayout.hidden = false;
  document.body.classList.add('is-scanner');
  fetch('/api/health', { cache: 'no-store' })
    .then((response) => response.ok ? response.json() : null)
    .then((health) => {
      if (health) {
        applyMode(health.mode);
      }
    })
    .catch(() => {})
    .finally(startCamera);
} else {
  scannerLayout.hidden = true;
  verifyJoin();
}

if (window.io) {
  const socket = window.io();
  const refreshVerification = () => {
    if (isScanner && detectedToken) {
      verifyScannedToken(detectedToken);
    } else if (!isScanner) {
      verifyJoin();
    }
  };
  socket.on('session:updated', refreshVerification);
  socket.on('presentation:updated', refreshVerification);
  socket.on('connect', refreshVerification);
  socket.on('disconnect', () => {
    if (isScanner && detectedToken) {
      scanReadyBadge.className = 'scan-ready-badge is-invalid';
      scanReadyBadge.textContent = 'Server disconnected';
      scanResultMessage.textContent = 'The live session connection was lost. Reconnecting will verify it again.';
      scanContinue.disabled = true;
      retryCamera.hidden = false;
    } else if (!isScanner) {
      showConnectionError();
    }
  });
}
