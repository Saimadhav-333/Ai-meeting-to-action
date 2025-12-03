const express = require('express');
const multer = require('multer'); // Middleware for handling multipart/form-data
const cors = require('cors');     // Middleware to allow Chrome Extension to talk to localhost
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;

// 1. Enable CORS so the extension can hit this endpoint
app.use(cors());

// 2. Setup storage logic
// We will simply hold the file in memory buffer for this test
const storage = multer.memoryStorage();
const upload = multer({ storage: storage });

// Ensure uploads directory exists
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)){
    fs.mkdirSync(uploadDir);
}

// Path to the final combined audio file
const outputFile = path.join(uploadDir, 'complete_recording.webm');

// Reset the file on server start (Optional: remove this if you want to append across restarts)
if (fs.existsSync(outputFile)) {
    fs.unlinkSync(outputFile);
    console.log("Previous recording deleted. Ready for new stream.");
}

// 3. The Endpoint
// The extension sends a field named 'audio_chunk'
app.post('/upload-audio', upload.single('audio_chunk'), (req, res) => {
    
    if (!req.file) {
        return res.status(400).send('No file uploaded.');
    }

    // Log the received chunk size
    console.log(`Received chunk: ${req.file.size} bytes at ${new Date().toISOString()}`);

    // 4. Append the chunk to the file
    // Note: WebM is streamable, so appending binary data usually works for playback 
    // in VLC, though strictly speaking, a container fix might be needed for perfect seeking.
    fs.appendFileSync(outputFile, req.file.buffer);

    res.status(200).send('Chunk received');
});

app.listen(PORT, () => {
    console.log(`Test Backend running at http://localhost:${PORT}`);
    console.log(`Audio will be saved to: ${outputFile}`);
});