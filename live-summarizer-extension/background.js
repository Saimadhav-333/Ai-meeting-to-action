// background.js
let offscreenPort = null;
let lastPortConnectTs = 0;

// When offscreen connects it will open a long-lived port named 'offscreen'
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "offscreen") {
    console.log("[BG] offscreen port connected.");
    offscreenPort = port;
    lastPortConnectTs = Date.now();

    port.onDisconnect.addListener(() => {
      console.log("[BG] offscreen port disconnected.");
      offscreenPort = null;
    });
  }
});

async function createOffscreen() {
  try {
    if (await chrome.offscreen.hasDocument()) {
      console.log("[BG] offscreen already exists.");
      return;
    }
    console.log("[BG] creating offscreen document...");
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA"],
      justification: "Recording tab audio"
    });
  } catch (e) {
    console.error("[BG] createOffscreen error:", e);
  }
}

// Wait up to `timeoutMs` for offscreenPort to be non-null
function waitForPort(timeoutMs = 3000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const iv = setInterval(() => {
      if (offscreenPort) {
        clearInterval(iv);
        return resolve(true);
      }
      if (Date.now() - started > timeoutMs) {
        clearInterval(iv);
        return resolve(false);
      }
    }, 100);
  });
}

chrome.runtime.onMessage.addListener(async (msg) => {
  try {
    if (msg.type === "START_RECORDING") {
      const backendUrl = msg.data.url;
      console.log("[BG] START_RECORDING requested (url):", backendUrl);

      await chrome.storage.local.set({ isRecording: true, report: null, pendingStop: false });

      await createOffscreen();
      const portReady = await waitForPort(3000);
      if (!portReady) console.warn("[BG] offscreen port not ready after createOffscreen.");

      // Get current active tab stream id
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) {
        console.error("[BG] No active tab found.");
        await chrome.storage.local.set({ isRecording: false });
        return;
      }
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });

      console.log("[BG] Sending START_CAPTURE to offscreen (portReady:", !!offscreenPort, ")");
      if (offscreenPort) {
        offscreenPort.postMessage({ type: "START_CAPTURE", streamId, backendUrl });
      } else {
        // Fallback: also send runtime message (some paths still receive it)
        chrome.runtime.sendMessage({ type: "START_CAPTURE", target: "offscreen", streamId, backendUrl }).catch(() => {});
      }

      chrome.runtime.sendMessage({ type: "STATUS_UPDATE", isRecording: true }).catch(() => {});
    }

    else if (msg.type === "STOP_RECORDING") {
      console.log("[BG] STOP_RECORDING requested.");

      // Mark pendingStop in storage so offscreen will honor it even if currently disconnected
      await chrome.storage.local.set({ pendingStop: true, isRecording: false });

      await createOffscreen(); // ensure offscreen exists
      const portReady = await waitForPort(3000);
      if (!portReady) console.warn("[BG] offscreen port not ready when sending STOP.");

      if (offscreenPort) {
        console.log("[BG] Posting STOP_CAPTURE via port.");
        offscreenPort.postMessage({ type: "STOP_CAPTURE" });
      } else {
        console.log("[BG] Fallback: runtime.sendMessage STOP_CAPTURE");
        chrome.runtime.sendMessage({ type: "STOP_CAPTURE", target: "offscreen" }).catch(() => {});
      }

      chrome.runtime.sendMessage({ type: "STATUS_UPDATE", isRecording: false }).catch(() => {});
    }

    else if (msg.type === "REPORT_RECEIVED") {
      console.log("[BG] REPORT_RECEIVED -> saving to storage and notifying popup.");
      await chrome.storage.local.set({ report: msg.data, isRecording: false, pendingStop: false });

      chrome.runtime.sendMessage({ type: "REPORT_READY", data: msg.data }).catch(() => {});
      chrome.runtime.sendMessage({ type: "STATUS_UPDATE", isRecording: false }).catch(() => {});
    }
  } catch (e) {
    console.error("[BG] onMessage error:", e);
  }
});
