console.log("BACKGROUND WORKER LOADED");

let mediaRecorder = null;
let ws = null;
let capturing = false;

/* ----------------------------------------
   SEND STATUS TO POPUP
-----------------------------------------*/
function sendStatus(text) {
  chrome.runtime.sendMessage({ type: "status", text, capturing });
  console.log("[STATUS]", text);
}

function sendChunkInfo(text) {
  chrome.runtime.sendMessage({ type: "chunkInfo", text });
  console.log("[CHUNK]", text);
}

/* ----------------------------------------
   LISTEN FOR POPUP MESSAGES
-----------------------------------------*/
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === "startCapture") {
    startCapture(msg.wsUrl, msg.tabId);
  }
  if (msg.action === "stopCapture") {
    stopCapture();
  }
  if (msg.action === "getStatus") {
    chrome.runtime.sendMessage({
      type: "status",
      text: capturing ? "Recording" : "Idle",
      capturing,
    });
  }
});

/* ----------------------------------------
   START CAPTURE (IMPORTANT: tabId REQUIRED)
-----------------------------------------*/
async function startCapture(wsUrl, tabId) {
  if (capturing) return;
  capturing = true;

  sendStatus("Requesting tab audio...");

  chrome.desktopCapture.chooseDesktopMedia(
    ["tab", "audio"],
    {
      consumerTabId: tabId  // REQUIRED FIX FOR MV3
    },
    async (streamId) => {
      if (!streamId) {
        sendStatus("Permission denied");
        capturing = false;
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            mandatory: {
              chromeMediaSource: "desktop",
              chromeMediaSourceId: streamId,
            },
          },
          video: false,
        });

        sendStatus("Audio acquired. Connecting WebSocket...");

        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          sendStatus("WS connected. Starting MediaRecorder...");
          startRecorder(stream);
        };

        ws.onerror = (e) => {
          console.error("WS error", e);
          sendStatus("WS error: " + e.message);
        };

        ws.onclose = () => sendStatus("WS closed");
      } catch (err) {
        console.error("getUserMedia error", err);
        sendStatus("Audio error: " + err.message);
        capturing = false;
      }
    }
  );
}

/* ----------------------------------------
   START MEDIA RECORDER
-----------------------------------------*/
function startRecorder(stream) {
  try {
    mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
  } catch (err) {
    console.log("Fallback MediaRecorder");
    mediaRecorder = new MediaRecorder(stream);
  }

  let chunkCount = 0;

  mediaRecorder.ondataavailable = async (ev) => {
    if (!ev.data || ev.data.size === 0) return;

    chunkCount++;
    sendChunkInfo("Chunk " + chunkCount + " (" + ev.data.size + " bytes)");

    const buffer = await ev.data.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "audio_chunk",
          seq: chunkCount,
          mime: ev.data.type,
          data_base64: base64,
        })
      );
    }
  };

  mediaRecorder.start(1000); // 1-second chunks
  sendStatus("Recording...");
}

/* ----------------------------------------
   STOP CAPTURE
-----------------------------------------*/
function stopCapture() {
  capturing = false;

  try {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
  } catch (e) {}

  if (ws) {
    try { ws.close(); } catch (e) {}
  }

  sendStatus("Stopped");
}

/* ----------------------------------------
   ARRAY BUFFER TO BASE64
-----------------------------------------*/
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
