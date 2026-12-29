const sessionView = document.getElementById('session-view');
const presentationStage = document.getElementById('presentation-stage');
const presentationStudent = document.getElementById('presentation-student');
const presentationFile = document.getElementById('presentation-file');
const presentationSlideStatus = document.getElementById('presentation-slide-status');
const presentationPrevious = document.getElementById('presentation-previous');
const presentationNext = document.getElementById('presentation-next');
const presentationFrame = document.getElementById('presentation-frame');
const presentationImage = document.getElementById('presentation-image');
const presentationVideo = document.getElementById('presentation-video');
const presentationAudioWrap = document.getElementById('presentation-audio-wrap');
const presentationAudio = document.getElementById('presentation-audio');
const presentationAudioTitle = document.getElementById('presentation-audio-title');
const presentationMessage = document.getElementById('presentation-message');
const presentationFullscreen = document.getElementById('presentation-fullscreen');
const presentationStop = document.getElementById('presentation-stop');
const presentationDashboard = document.getElementById('presentation-dashboard');

let currentPresentation = null;
let refreshInFlight = false;
let renderedKey = '';

function resetMediaPlayers() {
  if (presentationVideo) {
    presentationVideo.pause();
    presentationVideo.hidden = true;
    presentationVideo.removeAttribute('src');
    presentationVideo.load();
  }
  if (presentationAudio) {
    presentationAudio.pause();
    presentationAudio.removeAttribute('src');
    presentationAudio.load();
  }
  if (presentationAudioWrap) {
    presentationAudioWrap.hidden = true;
  }
}

function showMessage(title) {
  presentationFrame.hidden = true;
  presentationFrame.removeAttribute('src');
  presentationImage.hidden = true;
  presentationImage.removeAttribute('src');
  resetMediaPlayers();
  presentationMessage.hidden = false;
  presentationMessage.replaceChildren();
  const spinner = document.createElement('span');
  spinner.className = 'dashboard-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  const text = document.createElement('strong');
  text.textContent = title;
  presentationMessage.append(spinner, text);
}

function renderPresentation(data) {
  const presentation = data.active ? data.presentation : null;
  currentPresentation = presentation;
  const isLive = Boolean(presentation);
  sessionView.hidden = isLive;
  presentationStage.hidden = !isLive;
  document.body.classList.toggle('is-presenting', isLive);

  if (!isLive) {
    renderedKey = '';
    if (presentationPrevious) presentationPrevious.hidden = true;
    if (presentationNext) presentationNext.hidden = true;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    presentationFrame.hidden = true;
    presentationFrame.removeAttribute('src');
    presentationImage.hidden = true;
    presentationImage.removeAttribute('src');
    resetMediaPlayers();
    presentationMessage.hidden = true;
    return;
  }

  presentationStudent.textContent = `Presented by ${presentation.studentName} · ${presentation.deviceType === 'phone' ? 'Phone' : 'Laptop'}`;
  presentationFile.textContent = presentation.fileName;
  presentationFile.title = presentation.fileName;
  const isMedia = presentation.contentType === 'video' || presentation.contentType === 'audio';
  presentationSlideStatus.textContent = isMedia
    ? (presentation.contentType === 'video' ? 'Video' : 'Audio')
    : `Slide ${presentation.currentSlide + 1} of ${presentation.slideCount}`;

  if (presentationPrevious) {
    presentationPrevious.hidden = isMedia;
    presentationPrevious.disabled = presentation.currentSlide <= 0;
  }
  if (presentationNext) {
    presentationNext.hidden = isMedia;
    presentationNext.disabled = presentation.currentSlide + 1 >= presentation.slideCount;
  }

  const contentKey = `${presentation.id}:${presentation.contentType}:${presentation.currentSlide}`;
  if (contentKey === renderedKey) {
    return;
  }
  renderedKey = contentKey;
  showMessage('Loading presentation…');

  if (presentation.contentType === 'video' && presentationVideo) {
    presentationFrame.hidden = true;
    presentationImage.hidden = true;
    if (presentationAudioWrap) presentationAudioWrap.hidden = true;
    presentationVideo.hidden = false;
    presentationVideo.src = `${presentation.contentUrl}?id=${encodeURIComponent(presentation.id)}`;
    presentationVideo.addEventListener('loadeddata', () => {
      if (currentPresentation?.id === presentation.id) {
        presentationMessage.hidden = true;
      }
    }, { once: true });
    presentationVideo.addEventListener('error', () => {
      renderedKey = '';
      showMessage('This video format could not be played in this browser.');
    }, { once: true });
    presentationVideo.play().catch(() => {});
    return;
  }

  if (presentation.contentType === 'audio' && presentationAudio && presentationAudioWrap) {
    presentationFrame.hidden = true;
    presentationImage.hidden = true;
    if (presentationVideo) presentationVideo.hidden = true;
    presentationAudioWrap.hidden = false;
    if (presentationAudioTitle) presentationAudioTitle.textContent = presentation.fileName;
    presentationAudio.src = `${presentation.contentUrl}?id=${encodeURIComponent(presentation.id)}`;
    presentationMessage.hidden = true;
    presentationAudio.play().catch(() => {});
    return;
  }

  // PDF slides arrive as images from the server. A Smart TV browser cannot show
  // a PDF file, so the screen must never wait for a PDF viewer.
  const imageUrl = presentation.pageImageUrl ?? (presentation.contentType === 'image' ? presentation.contentUrl : null);

  if (imageUrl) {
    presentationFrame.hidden = true;
    presentationFrame.removeAttribute('src');
    presentationImage.hidden = false;
    presentationImage.alt = `${presentation.fileName}, slide ${presentation.currentSlide + 1}`;
    presentationImage.src = `${imageUrl}?slide=${presentation.currentSlide + 1}`;
    presentationImage.addEventListener('load', () => {
      if (currentPresentation?.id === presentation.id) {
        presentationMessage.hidden = true;
      }
    }, { once: true });
    presentationImage.addEventListener('error', () => {
      renderedKey = '';
      showMessage('The presentation image could not be loaded.');
    }, { once: true });
    return;
  }

  presentationImage.hidden = true;
  presentationImage.removeAttribute('src');
  presentationFrame.hidden = false;
  presentationFrame.title = `${presentation.fileName}, slide ${presentation.currentSlide + 1}`;
  presentationFrame.referrerPolicy = 'no-referrer';

  if (presentation.contentType === 'html') {
    presentationFrame.setAttribute('sandbox', 'allow-scripts');
    presentationFrame.src = presentation.contentUrl;
  } else {
    presentationFrame.removeAttribute('sandbox');
    presentationFrame.src = `${presentation.contentUrl}?slide=${presentation.currentSlide + 1}#page=${presentation.currentSlide + 1}&toolbar=0&navpanes=0&view=FitH`;
  }

  presentationFrame.addEventListener('load', () => {
    if (currentPresentation?.id === presentation.id) {
      presentationMessage.hidden = true;
    }
  }, { once: true });
  presentationFrame.addEventListener('error', () => {
    renderedKey = '';
    showMessage('The presentation could not be loaded.');
  }, { once: true });
}

async function refreshPresentation() {
  if (refreshInFlight) {
    return;
  }

  refreshInFlight = true;
  try {
    const response = await fetch('/api/presentation/public', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error('The live presentation status could not be loaded.');
    }
    renderPresentation(await response.json());
  } catch {
    if (currentPresentation) {
      renderedKey = '';
      showMessage('Live updates are temporarily unavailable. Retrying…');
    }
  } finally {
    refreshInFlight = false;
  }
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await presentationStage.requestFullscreen();
  } catch {
    presentationFullscreen.textContent = 'Full screen unavailable';
  }
}

// The Dashboard link is for a signed-in lecturer only.
async function syncLecturerControls() {
  try {
    const response = await fetch('/api/auth/session', { cache: 'no-store' });
    if (!response.ok) {
      return;
    }
    const { authenticated } = await response.json();
    presentationDashboard.hidden = !authenticated;
  } catch {
    // The connection check on this screen reports server problems separately.
  }
}

window.syncLecturerControls = syncLecturerControls;

async function endPresentation(deleteFile = false) {
  presentationStop.disabled = true;

  try {
    resetMediaPlayers();
    const response = await fetch('/api/presentation/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deleteFile: Boolean(deleteFile) })
    });

    if (!response.ok) {
      throw new Error('The presentation could not be ended. Try again.');
    }

    renderedKey = '';
    await refreshPresentation();
  } catch (error) {
    void window.showToast?.(error.message);
  } finally {
    presentationStop.disabled = false;
  }
}

async function changeBoardSlide(targetSlide) {
  if (!currentPresentation || !Number.isInteger(targetSlide)) {
    return;
  }
  if (targetSlide < 0 || targetSlide >= currentPresentation.slideCount) {
    return;
  }

  try {
    const response = await fetch('/api/presentation/slides/live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slide: targetSlide })
    });

    if (!response.ok) {
      throw new Error('The slide could not be changed. Try again.');
    }

    renderedKey = '';
    await refreshPresentation();
  } catch (error) {
    void window.showToast?.(error.message);
  }
}

if (presentationPrevious) {
  presentationPrevious.addEventListener('click', () => {
    if (currentPresentation) {
      void changeBoardSlide(currentPresentation.currentSlide - 1);
    }
  });
}
if (presentationNext) {
  presentationNext.addEventListener('click', () => {
    if (currentPresentation) {
      void changeBoardSlide(currentPresentation.currentSlide + 1);
    }
  });
}

let endModalElement = null;

function ensureCloseCornerButton() {
  if (!presentationStage || document.getElementById('presentation-close-x')) return;
  const closeBtn = document.createElement('button');
  closeBtn.id = 'presentation-close-x';
  closeBtn.className = 'presentation-close-x';
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.title = 'Save or End Presentation';
  closeBtn.setAttribute('aria-label', 'Save or End Presentation');
  closeBtn.addEventListener('click', () => openEndPresentationModal());
  presentationStage.append(closeBtn);
}

function openEndPresentationModal() {
  if (!currentPresentation) {
    void endPresentation();
    return;
  }

  if (!endModalElement) {
    endModalElement = document.createElement('div');
    endModalElement.id = 'end-presentation-modal';
    endModalElement.className = 'end-presentation-modal';
    endModalElement.innerHTML = `
      <div class="end-presentation-card" role="dialog" aria-modal="true" aria-labelledby="end-modal-title">
        <div class="end-presentation-head">
          <strong id="end-modal-title">Finish Presentation</strong>
          <span id="end-modal-sub"></span>
        </div>
        <p id="end-modal-status" class="end-presentation-status" hidden></p>
        <div class="end-presentation-actions">
          <button id="end-modal-save" type="button" class="pill-button is-primary">1. Save the File</button>
          <button id="end-modal-confirm" type="button" class="pill-button is-danger">2. Delete and Close</button>
          <button id="end-modal-cancel" type="button" class="pill-button is-quiet">Cancel</button>
        </div>
      </div>
    `;

    endModalElement.addEventListener('click', (event) => {
      if (event.target === endModalElement) {
        endModalElement.hidden = true;
      }
    });

    endModalElement.querySelector('#end-modal-cancel').addEventListener('click', () => {
      endModalElement.hidden = true;
    });

    endModalElement.querySelector('#end-modal-save').addEventListener('click', () => {
      const link = document.createElement('a');
      link.href = `/api/presentation/live/download?t=${Date.now()}`;
      if (currentPresentation?.fileName) {
        link.download = currentPresentation.fileName;
      }
      document.body.append(link);
      link.click();
      link.remove();

      const status = endModalElement.querySelector('#end-modal-status');
      status.textContent = `Saved "${currentPresentation?.fileName ?? 'document'}" to your device Downloads folder.`;
      status.hidden = false;
    });

    endModalElement.querySelector('#end-modal-confirm').addEventListener('click', () => {
      endModalElement.hidden = true;
      void endPresentation(true);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && endModalElement && !endModalElement.hidden) {
        endModalElement.hidden = true;
      }
    });
  }

  const host = document.fullscreenElement || document.body;
  if (endModalElement.parentElement !== host) {
    host.append(endModalElement);
  }

  endModalElement.querySelector('#end-modal-sub').textContent =
    `${currentPresentation.fileName} · Presented by ${currentPresentation.studentName}`;
  const status = endModalElement.querySelector('#end-modal-status');
  status.hidden = true;
  status.textContent = '';
  endModalElement.hidden = false;
}

window.openEndPresentationModal = openEndPresentationModal;

window.addEventListener('beforeunload', (event) => {
  if (currentPresentation) {
    event.preventDefault();
    event.returnValue = '';
  }
});

ensureCloseCornerButton();
presentationFullscreen.addEventListener('click', () => void toggleFullscreen());
presentationStop.addEventListener('click', () => openEndPresentationModal());

// Called after the lecturer presses Accept on this screen: refresh the slides and
// then open them full screen while the click still counts as a user action.
window.startPresentationView = async () => {
  await refreshPresentation();
  void syncLecturerControls();

  if (!currentPresentation || document.fullscreenElement) {
    return;
  }

  try {
    await presentationStage.requestFullscreen();
  } catch {
    // The slides still fill the window; Esc or the button handles the rest.
  }
};

// The lecturer can press F on the classroom keyboard, like a slideshow.
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey) {
    return;
  }

  const target = event.target;
  if (target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
    return;
  }

  if (event.key === 'f' || event.key === 'F') {
    event.preventDefault();
    void toggleFullscreen();
    return;
  }

  if (event.key === 'ArrowLeft' && currentPresentation) {
    event.preventDefault();
    void changeBoardSlide(currentPresentation.currentSlide - 1);
  }
  if (event.key === 'ArrowRight' && currentPresentation) {
    event.preventDefault();
    void changeBoardSlide(currentPresentation.currentSlide + 1);
  }
});

document.addEventListener('fullscreenchange', () => {
  presentationFullscreen.lastChild.textContent = document.fullscreenElement ? ' Exit full screen' : ' Full screen';
});

if (window.io) {
  const socket = window.io();
  socket.on('connect', refreshPresentation);
  socket.on('presentation:updated', refreshPresentation);
  socket.on('session:updated', refreshPresentation);
}

void syncLecturerControls();
void refreshPresentation();
setInterval(refreshPresentation, 10000);
