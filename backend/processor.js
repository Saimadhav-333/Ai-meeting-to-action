const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { GoogleGenerativeAI } = require("@google/generative-ai");

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

class AudioProcessor {
    constructor(wsClient, filepath) {
        this.ws = wsClient;
        this.filepath = filepath; // e.g., .../uploads/session_123.webm
    }

    async generateAIReport() {
        if (this.ws.readyState !== 1) {
            console.log("Client disconnected, skipping report send.");
            return;
        }

        console.log(`Processing file locally: ${this.filepath}`);
        
        try {
            this.sendToClient({ type: 'STATUS', message: 'Transcribing locally (this takes time)...' });

            // STEP 1: Run Local Whisper via CLI
            // We use the 'base' model. 
            // --output_format txt ensures we get a simple text file.
            // --verbose False keeps logs clean.
            
            const uploadDir = path.dirname(this.filepath);
            // Whisper usually names the output file same as input but with .txt extension
            const fileNameNoExt = path.basename(this.filepath, path.extname(this.filepath)); 
            
            // Build the command
            // Note: If 'whisper' command isn't found, ensure Python scripts are in your PATH.
            const command = `whisper "${this.filepath}" --model base --output_format txt --output_dir "${uploadDir}" --verbose False`;

            console.log("Running command:", command);

            exec(command, async (error, stdout, stderr) => {
                if (error) {
                    console.error(`Local Whisper Error: ${error.message}`);
                    this.sendToClient({ type: 'ERROR', message: "Local Whisper failed. Is it installed? (pip install openai-whisper)" });
                    return;
                }

                // Construct expected path of the output text file
                const txtPath = path.join(uploadDir, `${fileNameNoExt}.txt`);

                if (fs.existsSync(txtPath)) {
                    const transcriptText = fs.readFileSync(txtPath, 'utf-8');
                    console.log("Transcript generated:", transcriptText.substring(0, 50) + "...");
                    
                    // Cleanup: Delete the generated text file to keep folder clean
                    fs.unlinkSync(txtPath);

                    // STEP 2: Analyze with Gemini
                    await this.analyzeWithGemini(transcriptText);

                } else {
                    console.error("Transcript file not found at:", txtPath);
                    this.sendToClient({ type: 'ERROR', message: "Transcript file creation failed." });
                }
            });

        } catch (error) {
            console.error("Processing Error:", error);
            this.sendToClient({ type: 'ERROR', message: error.message });
        }
    }

    async analyzeWithGemini(transcriptText) {
        try {
            this.sendToClient({ type: 'STATUS', message: 'Analyzing with Gemini AI...' });

            const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

            const prompt = `
            You are a professional meeting secretary. Analyze the following transcript.
            
            Return ONLY a valid JSON object (no markdown formatting) with these fields:
            - "summary": A concise paragraph summarizing the conversation.
            - "action_items": An array of strings listing tasks or to-dos.
            - "key_topics": An array of strings listing main topics.

            Transcript:
            ${transcriptText}
            `;

            const result = await model.generateContent(prompt);
            const response = await result.response;
            let text = response.text();

            // Clean up Markdown if Gemini wraps it (e.g., \`\`\`json ... \`\`\`)
            text = text.replace(/```json/g, '').replace(/```/g, '').trim();

            const report = JSON.parse(text);

            console.log("Gemini Report Generated.");

            this.sendToClient({
                type: 'FINAL_REPORT',
                data: report
            });

        } catch (err) {
            console.error("Gemini Error:", err);
            this.sendToClient({ type: 'ERROR', message: "Gemini analysis failed." });
        }
    }

    sendToClient(data) {
        try {
            if (this.ws.readyState === 1) {
                this.ws.send(JSON.stringify(data));
            }
        } catch(e) {
            console.error("Socket send error", e);
        }
    }
}

module.exports = { AudioProcessor };


// // processor.js
// // Logic for handling audio chunks, generating transcripts, and summaries.

// class AudioProcessor {
//     constructor(wsClient) {
//         this.ws = wsClient;
//         this.chunkCount = 0;
//         this.totalBytes = 0;
//     }

//     /**
//      * Called every time a 1-second audio chunk arrives.
//      * @param {Buffer} audioBuffer - The raw audio data (WebM/Opus)
//      */
//     async processAudioChunk(audioBuffer) {
//         this.chunkCount++;
//         this.totalBytes += audioBuffer.length;

//         // --- REAL-TIME LOGIC ---
//         // TODO: Send audioBuffer to Google Speech-to-Text / OpenAI Whisper Stream here.
        
//         console.log(`Processing chunk #${this.chunkCount} (${audioBuffer.length} bytes)`);

//         // Mock: Send a "transcript" update every 5 chunks (approx 5 seconds)
//         if (this.chunkCount % 5 === 0) {
//             const mockTranscript = `Transcript segment for seconds ${this.chunkCount-5}-${this.chunkCount}...`;
            
//             this.sendToClient({
//                 type: 'REALTIME_TRANSCRIPT',
//                 text: mockTranscript
//             });
//         }
//     }

//     /**
//      * Called when the recording stops.
//      */
//     async generateFinalReport() {
//         console.log("Generating final summary report...");

//         // --- SUMMARY LOGIC ---
//         // TODO: Send full accumulated text to GPT-4/Claude here.

//         const mockSummary = {
//             duration: `${this.chunkCount} seconds`,
//             fileSize: `${this.totalBytes} bytes`,
//             summary: "The meeting discussed backend architecture using WebSockets. Key decisions included using Node.js and the 'ws' library for low-latency streaming.",
//             actionItems: ["Install dependencies", "Run server", "Test extension"]
//         };
        
//         console.log("FINAL REPORT GENERATED:", mockSummary);

//         // Optionally send the final report back to the client if they are still connected
//         // (Usually they disconnect on stop, so you might save this to a DB)
//     }

//     sendToClient(data) {
//         if (this.ws.readyState === 1) { // WebSocket.OPEN
//             this.ws.send(JSON.stringify(data));
//         }
//     }
// }

// module.exports = { AudioProcessor };