// popup.js
document.addEventListener("DOMContentLoaded", async () => {
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  const statusDiv = document.getElementById("statusDiv");
  const backendUrlInput = document.getElementById("backendUrl");
  const resultArea = document.getElementById("resultArea");
  const summaryText = document.getElementById("summaryText");
  const actionItemsList = document.getElementById("actionItemsList");

  let isProcessing = false;

  const { isRecording, savedUrl, report } = await chrome.storage.local.get(['isRecording', 'savedUrl', 'report']);
  if (savedUrl) backendUrlInput.value = savedUrl;
  updateUI(isRecording);
  if (report) displayReport(report);

  startBtn.addEventListener("click", async () => {
    let url = backendUrlInput.value;
    if (!url) return alert("Enter the WebSocket URL");

    if (url.startsWith("https://")) url = url.replace("https://", "wss://");
    if (url.startsWith("http://")) url = url.replace("http://", "ws://");

    await chrome.storage.local.set({ savedUrl: url, report: null, pendingStop: false });

    hideReport();
    chrome.runtime.sendMessage({ type: "START_RECORDING", data: { url } });
  });

  stopBtn.addEventListener("click", async () => {
    isProcessing = true;
    chrome.runtime.sendMessage({ type: "STOP_RECORDING" });
    showProcessingState();
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "STATUS_UPDATE" && !isProcessing) {
      updateUI(message.isRecording);
    }
    if (message.type === "REPORT_READY") {
      isProcessing = false;
      displayReport(message.data);
      statusDiv.textContent = "Report Ready ✅";
      statusDiv.className = "status idle";
      statusDiv.style.background = "#e8f5e9";
      statusDiv.style.color = "#2e7d32";
    }
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.report?.newValue) {
      displayReport(changes.report.newValue);
      statusDiv.textContent = "Report Ready ✅";
      statusDiv.className = "status idle";
      statusDiv.style.background = "#e8f5e9";
      statusDiv.style.color = "#2e7d32";
      isProcessing = false;
    }
  });

  function showProcessingState() {
    statusDiv.textContent = "⏳ Processing Audio...";
    statusDiv.className = "status processing";
    statusDiv.style.background = "#e3f2fd";
    statusDiv.style.color = "#0d47a1";
    startBtn.disabled = true;
    stopBtn.disabled = true;
  }

  function updateUI(isRec) {
    if (isProcessing) return;
    if (isRec) {
      statusDiv.textContent = "🔴 LIVE RECORDING";
      statusDiv.className = "status recording";
      startBtn.disabled = true;
      stopBtn.disabled = false;
      backendUrlInput.disabled = true;
      hideReport();
    } else {
      statusDiv.textContent = "Idle";
      statusDiv.className = "status idle";
      startBtn.disabled = false;
      stopBtn.disabled = true;
      backendUrlInput.disabled = false;
    }
  }

  function displayReport(data) {
    resultArea.style.display = "block";
    summaryText.textContent = data.summary || "No summary available.";
    actionItemsList.innerHTML = "";
    if (Array.isArray(data.action_items)) {
      data.action_items.forEach(item => {
        const li = document.createElement("li");
        li.textContent = item;
        actionItemsList.appendChild(li);
      });
    }
  }

  function hideReport() {
    resultArea.style.display = "none";
  }
});
