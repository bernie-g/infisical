(function () {
  const playerRoot = document.getElementById("player-root");
  const statusEl = document.getElementById("status");
  const searchParams = new URLSearchParams(window.location.search);
  const recordingKey = searchParams.get("recordingKey");
  let player = null;

  const setStatus = (text, isError) => {
    statusEl.textContent = text;
    statusEl.classList.toggle("error", Boolean(isError));
  };

  const renderEmptyState = (text) => {
    playerRoot.innerHTML = `<div class="empty-state">${text}</div>`;
  };

  const mountPlayer = (recording) => {
    if (!recording || !Array.isArray(recording.events)) {
      throw new Error("Invalid rrweb recording payload");
    }

    playerRoot.innerHTML = "";
    player = new rrwebPlayer({
      target: playerRoot,
      props: {
        events: recording.events,
        autoPlay: false,
        showController: true,
        width: Math.max(Math.min(window.innerWidth - 120, 1100), 820),
        height: Math.max(Math.min(window.innerHeight - 220, 700), 520)
      }
    });

    setStatus(`${recording.events.length} events loaded`, false);
  };

  window.addEventListener("resize", () => {
    if (player && typeof player.triggerResize === "function") {
      player.triggerResize();
    }
  });

  renderEmptyState("Waiting for session replay data...");
  setStatus("Waiting for recording...", false);

  if (!recordingKey) {
    renderEmptyState("No session replay key was provided.");
    setStatus("Replay key missing", true);
    return;
  }

  try {
    const storedRecording = localStorage.getItem(recordingKey);
    if (!storedRecording) {
      throw new Error("Replay data was not found in browser storage");
    }

    const recording = JSON.parse(storedRecording);
    mountPlayer(recording);
    localStorage.removeItem(recordingKey);
  } catch (error) {
    renderEmptyState("Unable to load rrweb replay.");
    setStatus(error instanceof Error ? error.message : "Failed to load replay", true);
  }
})();
