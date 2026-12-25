const joinStatus = document.getElementById('join-status');

fetch('/api/session/public', { cache: 'no-store' })
  .then((response) => {
    if (!response.ok) {
      throw new Error('The classroom could not be checked.');
    }
    return response.json();
  })
  .then((result) => {
    if (!result.active || !result.session?.joinUrl) {
      joinStatus.textContent = 'No classroom session is active. Ask the lecturer to start one.';
      return;
    }
    window.location.replace(result.session.joinUrl);
  })
  .catch(() => {
    joinStatus.textContent = 'The classroom could not be opened. Check the Wi-Fi connection and try again.';
  });
