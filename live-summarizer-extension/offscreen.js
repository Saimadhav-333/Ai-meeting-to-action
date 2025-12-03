// offscreen.js (FINAL WORKING VERSION)

console.log("🔥 OFFSCREEN JS LOADED 🔥");

let mediaRecorder = null;
let audioContext = null;
let audioStream = null;
let socket = null;
let isStreaming = false;
let socketOpen = false;

// Connect to background
const port = chrome.runtime.connect({ name: "offscreen" });
console.log("[OFF] Port connected to background.");

port.onMessage.addListener((msg) => {
  console.log("[OFF] port.onMessage:", msg);
  if (!msg || !msg.type) return;

  if (msg.type === "START_CAPTURE") {
    startCapture(msg.streamId, msg.backendUrl);
  }

  if (msg.type === "STOP_CAPTURE") {
    stopCapture();
  }
});

// Fallback listener
chrome.runtime.onMessage.addListener((msg) => {
  console.log("[OFF] runtime.onMessage:", msg);
  if (!msg || !msg.type) return;

  if (msg.type === "START_CAPTURE") {
    startCapture(msg.streamId, msg.backendUrl);
  }

  if (msg.type === "STOP_CAPTURE") {
    stopCapture();
  }
});


/* ---------------------------------------------------------
    START CAPTURE
----------------------------------------------------------*/
async function startCapture(streamId, backendUrl) {
  try {
    console.log("[OFF] startCapture → backend:", backendUrl);

    if (socket) {
      try { socket.close(); } catch {}
    }

    socket = new WebSocket(backendUrl);

    socket.onopen = () => {
      console.log("[OFF] WebSocket OPEN");
      socketOpen = true;
      initAudio(streamId);
    };

    socket.onerror = (err) => {
      console.error("[OFF] WebSocket ERROR:", err);
    };

    socket.onclose = (ev) => {
      console.log("[OFF] WebSocket CLOSED code=", ev?.code);
      socketOpen = false;
    };

    socket.onmessage = (event) => {
      console.log("[OFF] WS → message:", event.data);

      try {
        const d = JSON.parse(event.data);

        if (d.type === "FINAL_REPORT") {
          console.log("[OFF] FINAL_REPORT received.");

          chrome.runtime.sendMessage({
            type: "REPORT_RECEIVED",
            data: d.data
          });

          cleanup();
        }

        if (d.type === "ERROR") {
          console.log("[OFF] SERVER ERROR:", d.message);
          cleanup();
        }

      } catch (e) {
        // Not JSON
      }
    };

  } catch (err) {
    console.error("[OFF] startCapture ERROR:", err);
  }
}



/* ---------------------------------------------------------
    INIT AUDIO
----------------------------------------------------------*/
async function initAudio(streamId) {
  try {
    console.log("[OFF] initAudio → capturing TAB audio");

    audioStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId
        }
      },
      video: false
    });

    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(audioStream);

    // ❌ IMPORTANT: DO NOT CONNECT TO destination
    // source.connect(audioContext.destination);

    mediaRecorder = new MediaRecorder(audioStream, {
      mimeType: "audio/webm;codecs=opus",
      audioBitsPerSecond: 128000
    });

    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0 && socket && socketOpen) {
        console.log("[OFF] Sending chunk size:", ev.data.size);
        try {
          socket.send(ev.data);
        } catch (err) {
          console.error("[OFF] chunk send error:", err);
        }
      } else {
        console.log("[OFF] Dropped chunk → socketOpen:", socketOpen);
      }
    };

    mediaRecorder.onstart = () => console.log("[OFF] MediaRecorder started");
    mediaRecorder.onstop = () => console.log("[OFF] MediaRecorder stopped");

    mediaRecorder.start(500);
    isStreaming = true;

  } catch (e) {
    console.error("[OFF] initAudio ERROR:", e);
  }
}



/* ---------------------------------------------------------
    STOP CAPTURE
----------------------------------------------------------*/
async function stopCapture() {
  console.log("[OFF] stopCapture → called. Streaming:", isStreaming);

  isStreaming = false;

  // Request the final buffer
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    try {
      console.log("[OFF] Requesting final data");
      mediaRecorder.requestData();
    } catch (e) {
      console.warn("[OFF] requestData error:", e);
    }
  }

  // Wait for final chunk
  await new Promise((res) => setTimeout(res, 300));

  if (socket && socket.readyState === WebSocket.OPEN) {
    try {
      console.log("[OFF] Sending STOP to server");
      socket.send(JSON.stringify({ type: "STOP" }));
    } catch (e) {
      console.error("[OFF] STOP send error:", e);
    }
  } else {
    console.warn("[OFF] Cannot send STOP → socket not open");
  }

  // Safety cleanup
  setTimeout(cleanup, 2000);
}



/* ---------------------------------------------------------
    CLEANUP
----------------------------------------------------------*/
function cleanup() {
  console.log("[OFF] cleanup() triggered");

  try {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
  } catch {}

  try {
    if (audioStream) {
      audioStream.getTracks().forEach((t) => t.stop());
    }
  } catch {}

  try {
    if (audioContext) audioContext.close();
  } catch {}

  try {
    if (socket) socket.close();
  } catch {}

  socket = null;
  socketOpen = false;
  isStreaming = false;
}
