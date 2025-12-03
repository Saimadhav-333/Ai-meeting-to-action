require('dotenv').config();
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const activeSessions = new Map();

wss.on('connection', (ws) => {
  console.log("Client connected.");

  const filename = `session_${Date.now()}.webm`;
  const filepath = path.join(uploadDir, filename);
  const fileStream = fs.createWriteStream(filepath);
  activeSessions.set(ws, { fileStream, filepath });

  ws.on('message', (message) => {
    const session = activeSessions.get(ws);
    if (!session) return;

    if (Buffer.isBuffer(message)) {
      console.log("Server: Received audio buffer chunk size=", message.length);
      session.fileStream.write(message);
    } else {
      const text = message.toString();
      console.log("Server: Received TEXT message:", text);
      // existing logic, e.g. parse JSON STOP...
      try {
        const data = JSON.parse(text);
        if (data.type === 'STOP') {
          console.log("Server: STOP received!");
          session.fileStream.end();
          session.fileStream.on('finish', () => {
            processAudio(ws, session.filepath);
          });
        }
      } catch (e) {
        console.warn("Server: Non-JSON text received or parse error:", e);
      }
    }
  });

  ws.on('close', () => {
    console.log("Client disconnected.");
    const session = activeSessions.get(ws);
    if (session) {
      if (!session.fileStream.destroyed) session.fileStream.end();
      activeSessions.delete(ws);
    }
  });
});


async function processAudio(ws, filepath) {
    if (ws.readyState !== WebSocket.OPEN) {
        console.log("⚠️ Client disconnected before processing.");
        return;
    }

    sendJson(ws, { type: 'STATUS', message: 'Transcribing Audio...' });

    const fileDir = path.dirname(filepath);
    const command = `whisper "${filepath}" --model base --output_format txt --output_dir "${fileDir}" --verbose False`;

    console.log("Running:", command);

    exec(command, async (error) => {
        if (error) {
            console.error("Whisper error:", error.message);
            sendJson(ws, { type: 'ERROR', message: "Whisper failed." });
            return;
        }

        const txtFile = path.join(
            fileDir,
            path.basename(filepath, path.extname(filepath)) + ".txt"
        );

        if (!fs.existsSync(txtFile)) {
            sendJson(ws, { type: 'ERROR', message: "Transcript file not found." });
            return;
        }

        const transcript = fs.readFileSync(txtFile, "utf-8");
        fs.unlinkSync(txtFile);

        await generateGeminiReport(ws, transcript);
    });
}

async function generateGeminiReport(ws, transcript) {
    try {
        if (ws.readyState !== WebSocket.OPEN) {
            console.log("⚠️ Client gone. Skipping Gemini.");
            return;
        }

        console.log("Sending to Gemini...");
        const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

        const prompt = `
        Return ONLY valid JSON in this format:
        {"summary": "...", "action_items": ["..."], "key_topics": ["..."]}

        Transcript:
        ${transcript}
        `;

        const result = await model.generateContent(prompt);
        const response = await result.response;

        let text = response.text()
            .replace(/```json/g, '')
            .replace(/```/g, '')
            .trim();

        // Extract pure JSON (sometimes Gemini adds text around it)
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error("Gemini returned non-JSON output.");

        const report = JSON.parse(jsonMatch[0]);

        console.log("Report ready. Sending to Chrome extension.");

        sendJson(ws, { type: 'FINAL_REPORT', data: report });

    } catch (err) {
        console.error("Gemini error:", err);
        sendJson(ws, { type: 'ERROR', message: "Gemini processing failed." });
    }
}

function sendJson(ws, obj) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(obj));
    } else {
        console.log("⚠️ Tried sending to closed WS.");
    }
}

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
